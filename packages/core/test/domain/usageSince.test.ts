import { describe, expect, it } from "vitest";
import { type Usage, usageSince } from "../../src/domain/usage.js";

function usage(input: number, output = 0, cacheRead = 0, cost: number | null = null): Usage {
  return {
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: 0,
    totalTokens: input + output + cacheRead,
    costUsd: cost,
  };
}

describe("usageSince：累计用量折成每一轮的", () => {
  it("Codex 验证丙-可删前五轮报的累计输入，折回每轮自己的，加起来等于最后的累计数", () => {
    // 2026-12-02 测试服务里 sbevj 第 1～5 轮 turn.completed 报的 input_tokens（整条会话累计）
    const reported = [25_239, 50_530, 101_432, 127_022, 178_461];
    let previous: Usage | null = null;
    const perTurn: number[] = [];
    for (const input of reported) {
      const current = usage(input);
      perTurn.push(usageSince(current, previous).inputTokens);
      previous = current;
    }
    expect(perTurn).toEqual([25_239, 25_291, 50_902, 25_590, 51_439]);
    expect(perTurn.reduce((sum, n) => sum + n, 0)).toBe(178_461);
  });

  it("没有上一轮的累计数就整个算这一轮的；某项变小按 0；合计重算", () => {
    expect(usageSince(usage(100, 5), null)).toEqual(usage(100, 5));
    const result = usageSince(usage(50, 30, 10), usage(80, 10, 4));
    expect(result.inputTokens).toBe(0);
    expect(result.outputTokens).toBe(20);
    expect(result.cacheReadTokens).toBe(6);
    expect(result.totalTokens).toBe(26);
  });

  it("费用：两边都知道才相减，否则按这次报的", () => {
    expect(usageSince(usage(1, 0, 0, 0.5), usage(1, 0, 0, 0.2)).costUsd).toBeCloseTo(0.3);
    expect(usageSince(usage(1, 0, 0, 0.5), usage(1)).costUsd).toBe(0.5);
  });
});
