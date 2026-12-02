import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgentSpec, ANTIGRAVITY_DESKTOP_AGENT, type TranscriptLocation } from "@fleet/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isSafeRef, readSessionTranscript } from "../../src/sessions/transcriptReader.js";
import { createSessionRecord } from "../store/sessionFactories.js";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fleet-transcript-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function specWith(location: Partial<TranscriptLocation>): AgentSpec {
  return {
    ...ANTIGRAVITY_DESKTOP_AGENT,
    transcript: {
      format: "claude-jsonl",
      dir: root,
      file: "{sessionRef}.jsonl",
      maxDepth: 0,
      ...location,
    },
  };
}

const userLine = (text: string): string =>
  JSON.stringify({ type: "user", message: { content: text } });

describe("readSessionTranscript", () => {
  it("按描述的位置往下找文件，名字可以只对结尾", async () => {
    const dir = join(root, "2026", "12", "02");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "rollout-2026-12-02-abc123.jsonl"), `${userLine("你好")}\n`);
    const session = createSessionRecord({ agentRef: "abc123" });
    const result = await readSessionTranscript(
      specWith({ file: "*{sessionRef}.jsonl", maxDepth: 3 }),
      session,
      root,
      10,
    );
    expect(result.found).toBe(true);
    expect(result.entries.map((entry) => entry.text)).toEqual(["你好"]);
  });

  it("编号带斜杠或点点的不读，免得读到约定目录以外", async () => {
    writeFileSync(join(root, "x.jsonl"), `${userLine("不该读到")}\n`);
    const session = createSessionRecord({ agentRef: "../x" });
    const result = await readSessionTranscript(
      specWith({ dir: join(root, "sub") }),
      session,
      root,
      10,
    );
    expect(result.found).toBe(false);
    expect(isSafeRef("01a23512-7c1d-7e70-b5a4")).toBe(true);
    expect(isSafeRef("..")).toBe(false);
    expect(isSafeRef("a/b")).toBe(false);
  });

  it("只读最后一段时：截在行中间丢半行，正好截在行首整行留着", async () => {
    const lines = [userLine("第一"), userLine("第二"), userLine("第三")];
    writeFileSync(join(root, "r1.jsonl"), `${lines.join("\n")}\n`);
    const session = createSessionRecord({ agentRef: "r1" });
    const spec = specWith({});
    // 正好从「第二」那行开头截
    const fromLineStart = Buffer.byteLength(`${lines[1]}\n${lines[2]}\n`);
    const exact = await readSessionTranscript(spec, session, root, 10, fromLineStart);
    expect(exact.truncated).toBe(true);
    expect(exact.entries.map((entry) => entry.text)).toEqual(["第二", "第三"]);
    // 从「第二」那行中间截：那半行不要
    const inMiddle = await readSessionTranscript(spec, session, root, 10, fromLineStart - 3);
    expect(inMiddle.entries.map((entry) => entry.text)).toEqual(["第三"]);
  });

  it("段数超过上限只给最后几段并标明", async () => {
    const lines = ["一", "二", "三"].map(userLine);
    writeFileSync(join(root, "r2.jsonl"), `${lines.join("\n")}\n`);
    const result = await readSessionTranscript(
      specWith({}),
      createSessionRecord({ agentRef: "r2" }),
      root,
      2,
    );
    expect(result.truncated).toBe(true);
    expect(result.entries.map((entry) => entry.text)).toEqual(["二", "三"]);
  });
});
