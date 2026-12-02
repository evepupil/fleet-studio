import { open, readdir } from "node:fs/promises";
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

/**
 * 工具给会话的编号只认字母、数字、下划线、点和连字符（各家实际都是 UUID 一类）。
 * 编号会拼进目录模板，带斜杠或 `..` 的一律不读，免得读到约定目录以外去。
 */
const SAFE_REF = /^[A-Za-z0-9_.-]+$/;

export interface TranscriptRead {
  /** 找到了记录文件 */
  found: boolean;
  /** 只给了最后一部分 */
  truncated: boolean;
  entries: TranscriptEntry[];
}

const NOT_FOUND: TranscriptRead = { found: false, truncated: false, entries: [] };

/**
 * 读会话在工具里的完整记录（需求 W6.3）：按 agent 描述里写的位置找到文件，读出来交给核心层整理。
 * 只读，不改工具的任何文件。找不到文件（还没建好、工具把它挪走了）时 found 为 false。
 */
export async function readSessionTranscript(
  spec: AgentSpec,
  session: SessionRecord,
  homeDir: string,
  limit: number,
  /** 只读最后这么多字节；测试用小值 */
  tailBytes = TAIL_BYTES,
): Promise<TranscriptRead> {
  const location = spec.transcript;
  const ref = session.agentRef;
  if (location === null || ref === null || !isSafeRef(ref)) {
    return NOT_FOUND;
  }
  const path = await findFile(location, ref, session, homeDir);
  if (path === null) {
    return NOT_FOUND;
  }
  const { text, cut } = await readTail(path, tailBytes);
  const all = parseTranscript(location.format, text.split(/\r?\n/));
  return {
    found: true,
    truncated: cut || all.length > limit,
    entries: all.slice(-limit),
  };
}

export function isSafeRef(ref: string): boolean {
  return SAFE_REF.test(ref) && ref !== "." && ref !== "..";
}

async function findFile(
  location: TranscriptLocation,
  ref: string,
  session: SessionRecord,
  homeDir: string,
): Promise<string | null> {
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
  let entries: Awaited<ReturnType<typeof readDirEntries>>;
  try {
    entries = await readDirEntries(dir);
  } catch {
    return null;
  }
  entries.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  const subdirs: string[] = [];
  for (const entry of entries) {
    if (entry.isFile() && matches(entry.name)) {
      return join(dir, entry.name);
    }
    if (entry.isDirectory() && depth > 0) {
      subdirs.push(join(dir, entry.name));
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

function readDirEntries(dir: string) {
  return readdir(dir, { withFileTypes: true });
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

/**
 * 读文件的最后一段。从中间截断时多读前面一个字节，丢掉第一个换行符之前的内容：
 * 截在行中间就丢掉那半行，正好截在行首就只丢那个换行符，整行留着。
 */
async function readTail(path: string, tailBytes: number): Promise<{ text: string; cut: boolean }> {
  const handle = await open(path, "r");
  try {
    const size = (await handle.stat()).size;
    const cut = size > tailBytes;
    const start = cut ? size - tailBytes - 1 : 0;
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const bytes = buffer.subarray(0, bytesRead);
    if (!cut) {
      return { text: bytes.toString("utf8"), cut: false };
    }
    const firstBreak = bytes.indexOf(0x0a);
    return {
      text: firstBreak < 0 ? "" : bytes.subarray(firstBreak + 1).toString("utf8"),
      cut: true,
    };
  } finally {
    await handle.close();
  }
}
