import { describe, expect, it } from "vitest";
import {
  commandLineLength,
  type DeliveryTarget,
  planDeliveries,
  type QueuedEnvelope,
} from "../../src/sessions/delivery.js";

const IDLE_LOCAL: DeliveryTarget = { busy: false, midTurn: false, localProcess: true };
const BUSY_LOCAL: DeliveryTarget = { busy: true, midTurn: false, localProcess: true };
const MID_TURN: DeliveryTarget = { busy: false, midTurn: true, localProcess: false };

function msg(messageId: number, toSessionId: string, envelope = `m${messageId}`): QueuedEnvelope {
  return { messageId, toSessionId, envelope };
}

function targets(entries: Record<string, DeliveryTarget>): Map<string, DeliveryTarget> {
  return new Map(Object.entries(entries));
}

describe("planDeliveries", () => {
  it("中途能接话的会话每条消息各送一次，忙也送", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a"), msg(2, "a")],
      targets: targets({ a: { ...MID_TURN, busy: true } }),
      runningLocalTurns: 0,
      maxRunningTurns: 1,
    });
    expect(plans).toEqual([
      { sessionId: "a", messageIds: [1], prompt: "m1" },
      { sessionId: "a", messageIds: [2], prompt: "m2" },
    ]);
  });

  it("中途接话的会话不占进程名额", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a"), msg(2, "b")],
      targets: targets({ a: MID_TURN, b: IDLE_LOCAL }),
      runningLocalTurns: 1,
      maxRunningTurns: 2,
    });
    expect(plans.map((p) => p.sessionId)).toEqual(["a", "b"]);
  });

  it("中途接不了话且在忙的会话跳过", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a")],
      targets: targets({ a: BUSY_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
    });
    expect(plans).toEqual([]);
  });

  it("空闲会话把排着的几条合成一段，中间隔一个空行", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a", "[x] 一"), msg(2, "a", "[y] 二")],
      targets: targets({ a: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
    });
    expect(plans).toEqual([{ sessionId: "a", messageIds: [1, 2], prompt: "[x] 一\n\n[y] 二" }]);
  });

  it("合成到上限前停下，剩下的留到下一轮", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a", "aaaa"), msg(2, "a", "bbbb"), msg(3, "a", "cccc")],
      targets: targets({ a: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
      maxChars: 10,
    });
    // 4 + 2 + 4 = 10 刚好放下两条，第三条会超
    expect(plans).toEqual([{ sessionId: "a", messageIds: [1, 2], prompt: "aaaa\n\nbbbb" }]);
  });

  it("第一条再长也整条送，后面的不跟着送", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a", "x".repeat(50)), msg(2, "a", "y")],
      targets: targets({ a: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
      maxChars: 10,
    });
    expect(plans).toEqual([{ sessionId: "a", messageIds: [1], prompt: "x".repeat(50) }]);
  });

  it("会话按它最早排队的那条消息先后排", () => {
    const plans = planDeliveries({
      queued: [msg(1, "b"), msg(2, "a"), msg(3, "b")],
      targets: targets({ a: IDLE_LOCAL, b: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
    });
    expect(plans.map((p) => p.sessionId)).toEqual(["b", "a"]);
    expect(plans[0]?.messageIds).toEqual([1, 3]);
  });

  it("本机名额用完后不再开新进程，先排的优先", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a"), msg(2, "b"), msg(3, "c")],
      targets: targets({ a: IDLE_LOCAL, b: IDLE_LOCAL, c: IDLE_LOCAL }),
      runningLocalTurns: 1,
      maxRunningTurns: 3,
    });
    expect(plans.map((p) => p.sessionId)).toEqual(["a", "b"]);
  });

  it("已经跑满或超过上限时一个都不开", () => {
    const plans = planDeliveries({
      queued: [msg(1, "a")],
      targets: targets({ a: IDLE_LOCAL }),
      runningLocalTurns: 5,
      maxRunningTurns: 2,
    });
    expect(plans).toEqual([]);
  });

  it("不在本机拉进程的空闲会话不占名额", () => {
    const remote: DeliveryTarget = { busy: false, midTurn: false, localProcess: false };
    const plans = planDeliveries({
      queued: [msg(1, "r"), msg(2, "a")],
      targets: targets({ r: remote, a: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 1,
    });
    expect(plans.map((p) => p.sessionId)).toEqual(["r", "a"]);
  });

  it("不在 targets 里的会话跳过", () => {
    const plans = planDeliveries({
      queued: [msg(1, "ghost"), msg(2, "a")],
      targets: targets({ a: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 5,
    });
    expect(plans.map((p) => p.sessionId)).toEqual(["a"]);
  });
});

describe("commandLineLength", () => {
  it("双引号和反斜杠各多算一个字，其余照字数", () => {
    expect(commandLineLength("abc")).toBe(3);
    expect(commandLineLength('a"b')).toBe(4);
    expect(commandLineLength(String.raw`a\b`)).toBe(4);
    expect(commandLineLength("中文")).toBe(2);
  });

  it("合成一段时按转义后的长度算上限：满是引号的两条凑不进一段", () => {
    const quoted = '"'.repeat(10);
    const plans = planDeliveries({
      queued: [msg(1, "s1", quoted), msg(2, "s1", quoted)],
      targets: targets({ s1: IDLE_LOCAL }),
      runningLocalTurns: 0,
      maxRunningTurns: 4,
      maxChars: 30,
    });
    expect(plans).toHaveLength(1);
    expect(plans[0]?.messageIds).toEqual([1]);
  });
});
