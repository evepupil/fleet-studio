/** 一次或多次运行消耗的 token 与费用。 */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  /** 美元。运行时没有报费用时为 null。 */
  costUsd: number | null;
}

export const ZERO_USAGE: Readonly<Usage> = Object.freeze({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  totalTokens: 0,
  costUsd: null,
});

/** 两份用量相加。费用只要有一方已知就按已知的加；两方都未知才是 null。 */
export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costUsd: a.costUsd === null && b.costUsd === null ? null : (a.costUsd ?? 0) + (b.costUsd ?? 0),
  };
}

/**
 * 工具报的是整条会话到现在的累计用量时，这一轮自己的 = 这次报的 − 上一轮报的（第四版：Codex、反重力命令行）。
 * 没有上一轮的累计数（第一轮、或上一轮没报）就整个算这一轮的。某一项变小了（工具把会话重置了）按 0 算。
 * 费用同理；两边有一边不知道就是不知道。
 */
export function usageSince(current: Usage, previous: Usage | null): Usage {
  if (previous === null) {
    return current;
  }
  const minus = (a: number, b: number): number => Math.max(0, a - b);
  const inputTokens = minus(current.inputTokens, previous.inputTokens);
  const outputTokens = minus(current.outputTokens, previous.outputTokens);
  const cacheReadTokens = minus(current.cacheReadTokens, previous.cacheReadTokens);
  const cacheWriteTokens = minus(current.cacheWriteTokens, previous.cacheWriteTokens);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    costUsd:
      current.costUsd === null || previous.costUsd === null
        ? current.costUsd
        : Math.max(0, current.costUsd - previous.costUsd),
  };
}
