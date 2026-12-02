import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type AgentSpec,
  parseTranscript,
  type SessionRecord,
  type TranscriptEntry,
  type TranscriptLocation,
} from "@fleet/core";

/** 记录文件太大时只读最后这么多字节（够看最近的几百段）。 */
const TAIL_BYTES = 8 * 1024 * 1024;

export interface TranscriptRead {
  /** 找到了记录文件 */
  found: boolean;
  /** 只给了最后一部分 */
  truncated: boolean;
  entries: TranscriptEntry[];
}

/**
 * 读会话在工具里的完整记录（需求 W6.3）：按 agent 描述里写的位置找到文件，读出来交给核心层整理。
 * 只读，不改工具的任何文件。找不到文件（还没建好、工具把它挪走了）时 found 为 false。
 */
export async function readSessionTranscript(
  spec: AgentSpec,
  session: SessionRecord,
  homeDir: string,
  limit: number,
): Promise<TranscriptRead> {
  const location = spec.transcript;
  if (location === null || session.agentRef === null) {
    return { found: false, truncated: false, entries: [] };
  }
  const path = await findFile(location, session, homeDir);
  if (path === null) {
    return { found: false, truncated: false, entries: [] };
  }
  const { text, cut } = await readTail(path);
  const lines = text.split(/\r?\n/);
  if (cut) {
    lines.shift(); // 从中间截断的第一行不完整
  }
  const all = parseTranscript(location.format, lines);
  return {
    found: true,
    truncated: cut || all.length > limit,
    entries: all.slice(-limit),
  };
}

async function findFile(
  location: TranscriptLocation,
  session: SessionRecord,
  homeDir: string,
): Promise<string | null> {
  const ref = session.agentRef ?? "";
  const dir = expandDir(location.dir, ref, session.agentEnv, homeDir);
  const pattern = location.file.split("{sessionRef}").join(ref);
  const endsWith = pattern.startsWith("*") ? pattern.slice(1) : null;
  const matches = (name: string): boolean =>
    endsWith === null ? name === pattern : name.endsWith(endsWith);
  return search(dir, matches, location.maxDepth);
}

/** 在目录下找第一个名字对得上的文件，往下最多 depth 层；先看新的（名字倒序，按日期分的目录新的在后）。 */
async function search(
  dir: string,
  matches: (name: string) => boolean,
  depth: number,
): Promise<string | null> {
  let names: string[];
  try {
    names = (await readdir(dir)).sort().reverse();
  } catch {
    return null;
  }
  const subdirs: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    let isDir: boolean;
    try {
      isDir = (await stat(path)).isDirectory();
    } catch {
      continue;
    }
    if (!isDir && matches(name)) {
      return path;
    }
    if (isDir && depth > 0) {
      subdirs.push(path);
    }
  }
  for (const sub of subdirs) {
    const found = await search(sub, matches, depth - 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/** 展开 ~、{sessionRef}、{env:变量名|默认值}（变量取这条会话记下的存档变量）。 */
export function expandDir(
  template: string,
  ref: string,
  agentEnv: Readonly<Record<string, string>>,
  homeDir: string,
): string {
  const withEnv = template.replace(
    /\{env:([A-Za-z0-9_]+)\|([^}]*)\}/g,
    (_whole, name: string, fallback: string) => {
      const value = agentEnv[name];
      return value !== undefined && value !== "" ? value : fallback;
    },
  );
  const withRef = withEnv.split("{sessionRef}").join(ref);
  return withRef.startsWith("~") ? join(homeDir, withRef.slice(1)) : withRef;
}

async function readTail(path: string): Promise<{ text: string; cut: boolean }> {
  const handle = await open(path, "r");
  try {
    const size = (await handle.stat()).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    return { text: buffer.toString("utf8"), cut: start > 0 };
  } finally {
    await handle.close();
  }
}
