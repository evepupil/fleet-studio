import { type Usage, ZERO_USAGE } from "../../domain/usage.js";
import type { CliTurnResult } from "./types.js";

/**
 * 读 `claude -p --output-format json` 的输出（调研 2.1）：整段 stdout 是一个 JSON 对象，
 * 用得上的字段有 session_id、result、is_error、subtype、usage、total_cost_usd。
 * 出错时（例如 --resume 找不到会话）stdout 是空的，原因在 stderr，退出码非 0。
 */
export function parseClaudeJsonOutput(stdout: string, stderr: string): CliTurnResult {
  const parsed = parseLastJsonObject(stdout);
  if (parsed === null) {
    return {
      sessionRef: null,
      finalText: null,
      ok: false,
      usage: ZERO_USAGE,
      errorMessage: tailLine(stderr) ?? tailLine(stdout) ?? "没有输出结果",
    };
  }
  const sessionRef = stringField(parsed, "session_id");
  const result = stringField(parsed, "result");
  const isError = parsed.is_error === true;
  const subtype = stringField(parsed, "subtype");
  return {
    sessionRef,
    finalText: result,
    ok: !isError,
    usage: readUsage(parsed),
    errorMessage: isError ? (result ?? subtype ?? "Claude Code 报告这一轮出错") : null,
  };
}

interface ClaudeResultShape {
  session_id?: unknown;
  result?: unknown;
  is_error?: unknown;
  subtype?: unknown;
  usage?: unknown;
  total_cost_usd?: unknown;
}

interface ClaudeUsageShape {
  input_tokens?: unknown;
  output_tokens?: unknown;
  cache_read_input_tokens?: unknown;
  cache_creation_input_tokens?: unknown;
}

function readUsage(parsed: ClaudeResultShape): Usage {
  const usage: ClaudeUsageShape = isObject(parsed.usage) ? parsed.usage : {};
  const inputTokens = count(usage.input_tokens);
  const outputTokens = count(usage.output_tokens);
  const cacheReadTokens = count(usage.cache_read_input_tokens);
  const cacheWriteTokens = count(usage.cache_creation_input_tokens);
  const cost = parsed.total_cost_usd;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    costUsd: typeof cost === "number" && Number.isFinite(cost) ? cost : null,
  };
}

/** stdout 里可能混着别的行（例如工具的警告），从后往前找第一行能解析的 JSON 对象；整段本身是一个对象时直接用。 */
function parseLastJsonObject(text: string): ClaudeResultShape | null {
  const whole = tryParseObject(text.trim());
  if (whole !== null) {
    return whole;
  }
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line === undefined) {
      continue;
    }
    const parsed = tryParseObject(line.trim());
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

function tryParseObject(text: string): ClaudeResultShape | null {
  if (!text.startsWith("{")) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(
  parsed: ClaudeResultShape,
  key: "session_id" | "result" | "subtype",
): string | null {
  const value = parsed[key];
  return typeof value === "string" ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function tailLine(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const last = lines[lines.length - 1];
  return last === undefined ? null : last.slice(0, 500);
}
