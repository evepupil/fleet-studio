import { describe, expect, it } from "vitest";
import { parseTranscript, TRANSCRIPT_ENTRY_MAX_CHARS } from "../../src/agents/transcripts.js";

const line = (value: unknown): string => JSON.stringify(value);

describe("parseTranscript", () => {
  it("Claude Code：人说的、模型说的、调用工具和结果；别的行跳过", () => {
    const entries = parseTranscript("claude-jsonl", [
      line({ type: "custom-title", customTitle: "开发" }),
      line({
        type: "user",
        timestamp: "2026-12-02T04:00:00Z",
        message: { role: "user", content: "你好" },
      }),
      line({
        type: "assistant",
        timestamp: "2026-12-02T04:00:01Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "想一想" },
            { type: "text", text: "我看一下" },
            { type: "tool_use", name: "Bash", input: { command: "ls" } },
          ],
        },
      }),
      line({
        type: "user",
        message: {
          role: "user",
          content: [{ type: "tool_result", content: [{ type: "text", text: "a.txt" }] }],
        },
      }),
      "半行{",
    ]);
    expect(entries).toEqual([
      { who: "user", at: "2026-12-02T04:00:00Z", text: "你好" },
      { who: "assistant", at: "2026-12-02T04:00:01Z", text: "我看一下" },
      { who: "tool", at: "2026-12-02T04:00:01Z", text: '调用 Bash：{"command":"ls"}' },
      { who: "tool", at: null, text: "a.txt" },
    ]);
  });

  it("Codex：response_item 里的对话和工具调用，跳过 developer、它自己插的 AGENTS.md 和环境信息、别的事件", () => {
    const entries = parseTranscript("codex-jsonl", [
      line({ type: "session_meta", payload: { id: "t" } }),
      line({
        type: "response_item",
        timestamp: "t0",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "# AGENTS.md instructions for C:/x" }],
        },
      }),
      line({
        type: "response_item",
        timestamp: "t0",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "<environment_context>cwd</environment_context>" }],
        },
      }),
      line({
        type: "response_item",
        timestamp: "t1",
        payload: {
          type: "message",
          role: "developer",
          content: [{ type: "input_text", text: "规矩" }],
        },
      }),
      line({
        type: "response_item",
        timestamp: "t2",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "只回复：好" }],
        },
      }),
      line({
        type: "response_item",
        timestamp: "t3",
        payload: { type: "custom_tool_call", name: "shell", input: "dir" },
      }),
      line({
        type: "response_item",
        timestamp: "t4",
        payload: { type: "custom_tool_call_output", output: "ok" },
      }),
      line({
        type: "response_item",
        timestamp: "t5",
        payload: {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "好" }],
        },
      }),
    ]);
    expect(entries.map((entry) => [entry.who, entry.text])).toEqual([
      ["user", "只回复：好"],
      ["tool", "调用 shell：dir"],
      ["tool", "ok"],
      ["assistant", "好"],
    ]);
  });

  it("反重力：用户请求去掉外壳，送进来的消息取 content= 后面的原话，钩子插的系统提示不要", () => {
    const entries = parseTranscript("antigravity-jsonl", [
      line({
        step_index: 0,
        type: "USER_INPUT",
        created_at: "c0",
        content:
          "<USER_REQUEST>\n开工\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>",
      }),
      line({
        step_index: 1,
        type: "SYSTEM_MESSAGE",
        created_at: "c1",
        content:
          "<SYSTEM_MESSAGE>\nThe following system message was injected by a PreInvocation hook\n</SYSTEM_MESSAGE>",
      }),
      line({
        step_index: 2,
        type: "SYSTEM_MESSAGE",
        created_at: "c2",
        content:
          "<SYSTEM_MESSAGE>\n[Message] timestamp=x sender=system content=[设计 · s1] 看下规格\n</SYSTEM_MESSAGE>",
      }),
      line({
        step_index: 3,
        type: "PLANNER_RESPONSE",
        created_at: "c3",
        content: "好的",
        tool_calls: JSON.stringify([{ name: "read_file", args: { Path: "a" } }]),
      }),
      line({ step_index: 4, type: "GENERIC", created_at: "c4", content: "文件内容" }),
    ]);
    expect(entries.map((entry) => [entry.who, entry.text])).toEqual([
      ["user", "开工"],
      ["system", "[设计 · s1] 看下规格"],
      ["assistant", "好的"],
      ["tool", '调用 read_file：{"Path":"a"}'],
      ["tool", "文件内容"],
    ]);
  });

  it("太长的一段截断并标明还剩多少字", () => {
    const [only] = parseTranscript("claude-jsonl", [
      line({ type: "user", message: { content: "字".repeat(TRANSCRIPT_ENTRY_MAX_CHARS + 10) } }),
    ]);
    expect(only?.text.endsWith("（后面还有 10 字）")).toBe(true);
  });
});
