/**
 * 会话在工具里的完整记录（需求 W6.3、功能 13.21）：读工具自己的记录文件，整理成
 * 「谁说的、什么时候、一段文字」。只取文字，不取图片和附件；每段太长的截断。
 * 各家格式不同，只认下面几种（描述文件里写用哪种），对任何输入都不抛异常，读不懂的行跳过。
 */

export const TRANSCRIPT_FORMATS = ["claude-jsonl", "codex-jsonl", "antigravity-jsonl"] as const;
export type TranscriptFormat = (typeof TRANSCRIPT_FORMATS)[number];

export interface TranscriptEntry {
  /** user：人或 fleet 送进去的话；assistant：模型说的；tool：调用工具和它的结果；system：工具或 fleet 插进来的系统消息 */
  who: "user" | "assistant" | "tool" | "system";
  /** ISO 时间；记录里没有为 null */
  at: string | null;
  text: string;
}

/** 每段最多留这么多字，超出的截掉并标明。 */
export const TRANSCRIPT_ENTRY_MAX_CHARS = 4000;

export function parseTranscript(
  format: TranscriptFormat,
  lines: readonly string[],
): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  for (const line of lines) {
    const value = parseLine(line);
    if (value === null) {
      continue;
    }
    switch (format) {
      case "claude-jsonl":
        entries.push(...fromClaude(value));
        break;
      case "codex-jsonl":
        entries.push(...fromCodex(value));
        break;
      case "antigravity-jsonl":
        entries.push(...fromAntigravity(value));
        break;
    }
  }
  return entries.filter((entry) => entry.text.trim() !== "");
}

/** Claude Code：type 为 user / assistant 的行；内容是字符串，或 text / tool_use / tool_result 片段。 */
function fromClaude(value: Record<string, unknown>): TranscriptEntry[] {
  const type = get(value, "type");
  if (type !== "user" && type !== "assistant") {
    return [];
  }
  const at = stringOf(get(value, "timestamp"));
  const message = objectOf(get(value, "message"));
  const content = get(message, "content");
  if (typeof content === "string") {
    return [entry(type, at, content)];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const result: TranscriptEntry[] = [];
  for (const part of content) {
    const piece = objectOf(part);
    if (piece === null) {
      continue;
    }
    if (get(piece, "type") === "text") {
      result.push(entry(type, at, stringOf(get(piece, "text")) ?? ""));
    } else if (get(piece, "type") === "tool_use") {
      result.push(
        entry(
          "tool",
          at,
          `调用 ${stringOf(get(piece, "name")) ?? "工具"}：${shortJson(get(piece, "input"))}`,
        ),
      );
    } else if (get(piece, "type") === "tool_result") {
      result.push(entry("tool", at, textOfToolResult(get(piece, "content"))));
    }
  }
  return result;
}

/** Codex 自己插进对话开头的「用户消息」（2026-12-02 真实记录里看到的两种）。 */
const CODEX_INJECTED_PREFIXES = ["# AGENTS.md instructions", "<environment_context>"];

/** Codex：response_item 里的 message（user / assistant，跳过 developer 和它自己插的上下文）、工具调用和结果。 */
function fromCodex(value: Record<string, unknown>): TranscriptEntry[] {
  if (get(value, "type") !== "response_item") {
    return [];
  }
  const at = stringOf(get(value, "timestamp"));
  const payload = objectOf(get(value, "payload"));
  if (payload === null) {
    return [];
  }
  const kind = get(payload, "type");
  if (kind === "message") {
    const role = get(payload, "role");
    if (role !== "user" && role !== "assistant") {
      return [];
    }
    const text = joinTextParts(get(payload, "content"));
    // Codex 把 AGENTS.md 和环境信息当成用户消息塞在每条会话开头，不是人说的
    if (role === "user" && CODEX_INJECTED_PREFIXES.some((prefix) => text.startsWith(prefix))) {
      return [];
    }
    return [entry(role, at, text)];
  }
  if (kind === "function_call" || kind === "custom_tool_call") {
    const input = get(payload, "arguments") ?? get(payload, "input");
    return [
      entry("tool", at, `调用 ${stringOf(get(payload, "name")) ?? "工具"}：${shortJson(input)}`),
    ];
  }
  if (kind === "function_call_output" || kind === "custom_tool_call_output") {
    return [entry("tool", at, textOfToolResult(get(payload, "output")))];
  }
  return [];
}

/** 反重力（桌面端、命令行）：逐步记录，USER_INPUT、PLANNER_RESPONSE、SYSTEM_MESSAGE、GENERIC。 */
function fromAntigravity(value: Record<string, unknown>): TranscriptEntry[] {
  const at = stringOf(get(value, "created_at"));
  const content = stringOf(get(value, "content")) ?? "";
  switch (get(value, "type")) {
    case "USER_INPUT":
      return [entry("user", at, unwrapUserRequest(content))];
    case "PLANNER_RESPONSE": {
      const result: TranscriptEntry[] = [];
      if (content !== "") {
        result.push(entry("assistant", at, content));
      }
      const calls = parseJsonArray(get(value, "tool_calls"));
      for (const call of calls) {
        const item = objectOf(call);
        result.push(
          entry(
            "tool",
            at,
            `调用 ${stringOf(get(item, "name")) ?? "工具"}：${shortJson(get(item, "args"))}`,
          ),
        );
      }
      return result;
    }
    case "SYSTEM_MESSAGE": {
      // 送进对话的消息在系统消息里，形如「[Message] … content=原话」；钩子插的提示不要
      const marker = content.indexOf("content=");
      if (!content.includes("[Message]") || marker < 0) {
        return [];
      }
      return [
        entry(
          "system",
          at,
          content.slice(marker + "content=".length).replace(/<\/SYSTEM_MESSAGE>\s*$/, ""),
        ),
      ];
    }
    case "GENERIC":
      return [entry("tool", at, content)];
    default:
      return [];
  }
}

function unwrapUserRequest(text: string): string {
  const match = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(text);
  return (match?.[1] ?? text).trim();
}

function textOfToolResult(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return joinTextParts(content);
  }
  return shortJson(content);
}

/** 片段数组里每段的 text 拼起来。 */
function joinTextParts(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return "";
  }
  const texts: string[] = [];
  for (const part of parts) {
    const text = stringOf(get(objectOf(part), "text"));
    if (text !== null && text !== "") {
      texts.push(text);
    }
  }
  return texts.join("\n");
}

function entry(who: TranscriptEntry["who"], at: string | null, text: string): TranscriptEntry {
  const trimmed = text.trim();
  return {
    who,
    at,
    text:
      trimmed.length > TRANSCRIPT_ENTRY_MAX_CHARS
        ? `${trimmed.slice(0, TRANSCRIPT_ENTRY_MAX_CHARS)}…（后面还有 ${trimmed.length - TRANSCRIPT_ENTRY_MAX_CHARS} 字）`
        : trimmed,
  };
}

function shortJson(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

function parseLine(line: string): Record<string, unknown> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    return null;
  }
  try {
    return objectOf(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value !== "string") {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 按名字取字段（对象为 null 时是 undefined）；键名走参数，严格模式和 lint 两边都满意。 */
function get(record: Record<string, unknown> | null, key: string): unknown {
  return record === null ? undefined : record[key];
}

function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
