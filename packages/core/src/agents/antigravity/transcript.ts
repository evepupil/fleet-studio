import { addUsage, type Usage, ZERO_USAGE } from "../../domain/usage.js";

/**
 * 读反重力桌面端的逐行记录 `brain/<对话号>/.system_generated/logs/transcript.jsonl`（调研 5.3）。
 * 每行一步：step_index、type（USER_INPUT、SYSTEM_MESSAGE、PLANNER_RESPONSE、GENERIC…）、
 * 模型的回复在 PLANNER_RESPONSE 的 content 里，用量在它的 input_tokens、output_tokens、cache_read_tokens。
 * 行写进文件之后不会再改（状态字段不回写），所以只拿它读内容，不拿它判断忙闲。
 */

export interface TranscriptSummary {
  /** fromStep 之后最后一段模型回复；没有为 null */
  finalText: string | null;
  /** fromStep 之后的用量合计 */
  usage: Usage;
}

/** fromStep 为 null 时从头算。读不懂的行跳过。 */
export function summarizeTranscript(
  lines: readonly string[],
  fromStep: number | null,
): TranscriptSummary {
  let finalText: string | null = null;
  let usage: Usage = ZERO_USAGE;
  for (const line of lines) {
    const step = parseStep(line);
    if (step === null || step.type !== "PLANNER_RESPONSE") {
      continue;
    }
    if (fromStep !== null && step.index < fromStep) {
      continue;
    }
    if (step.content !== null && step.content.trim() !== "") {
      finalText = step.content;
    }
    usage = addUsage(usage, step.usage);
  }
  return { finalText, usage };
}

interface ParsedStep {
  index: number;
  type: string;
  content: string | null;
  usage: Usage;
}

function parseStep(line: string): ParsedStep | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const shape: {
    step_index?: unknown;
    type?: unknown;
    content?: unknown;
    input_tokens?: unknown;
    output_tokens?: unknown;
    cache_read_tokens?: unknown;
  } = value;
  if (typeof shape.step_index !== "number" || typeof shape.type !== "string") {
    return null;
  }
  const inputTokens = count(shape.input_tokens);
  const outputTokens = count(shape.output_tokens);
  const cacheReadTokens = count(shape.cache_read_tokens);
  return {
    index: shape.step_index,
    type: shape.type,
    content: typeof shape.content === "string" ? shape.content : null,
    usage: {
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens: 0,
      totalTokens: inputTokens + outputTokens + cacheReadTokens,
      costUsd: null,
    },
  };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}
