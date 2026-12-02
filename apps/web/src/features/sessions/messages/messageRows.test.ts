import type { MessageParty, MessageView } from "@fleet/core";
import { describe, expect, it } from "vitest";
import { buildMessageRows, COMPACT_WINDOW_MS, dayLabel, mergeMessagePages } from "./messageRows";

const party = (id: string): MessageParty => ({
  id,
  name: id,
  role: "",
  groupName: "",
  projectName: "p",
  agent: "claude-code",
  removed: false,
});

let nextId = 1;
function msg(
  at: Date,
  opts: { from?: string | null; to?: string; status?: MessageView["status"]; id?: number } = {},
): MessageView {
  const from = opts.from === undefined ? null : opts.from;
  return {
    id: opts.id ?? nextId++,
    createdAt: at.toISOString(),
    status: opts.status ?? "delivered",
    deliveredAt: null,
    error: null,
    from: from === null ? null : party(from),
    to: party(opts.to ?? "b"),
    content: "hi",
    turnId: null,
  };
}

const at = (d: number, h: number, min: number, m = 11, y = 2026): Date => new Date(y, m, d, h, min);
const NOW = at(20, 12, 0).getTime();

function compacts(rows: ReturnType<typeof buildMessageRows>): boolean[] {
  return rows.flatMap((row) => (row.kind === "message" ? [row.compact] : []));
}

describe("buildMessageRows", () => {
  it("第一条消息前有日期分隔", () => {
    const rows = buildMessageRows([msg(at(20, 9, 0))], NOW);
    expect(rows.map((r) => r.kind)).toEqual(["day", "message"]);
  });

  it("没有消息就没有行", () => {
    expect(buildMessageRows([], NOW)).toEqual([]);
  });

  it("换天时再插一条日期分隔", () => {
    const rows = buildMessageRows([msg(at(19, 9, 0)), msg(at(19, 10, 0)), msg(at(20, 9, 0))], NOW);
    expect(rows.map((r) => r.kind)).toEqual(["day", "message", "message", "day", "message"]);
  });

  it("同发送者同接收者 5 分钟内合并头部", () => {
    const rows = buildMessageRows(
      [msg(at(20, 9, 0), { from: "a" }), msg(at(20, 9, 4), { from: "a" })],
      NOW,
    );
    expect(compacts(rows)).toEqual([false, true]);
  });

  it("用户发的（发送者都为空）也能合并", () => {
    const rows = buildMessageRows([msg(at(20, 9, 0)), msg(at(20, 9, 1))], NOW);
    expect(compacts(rows)).toEqual([false, true]);
  });

  it("刚好 5 分钟不合并", () => {
    const rows = buildMessageRows([msg(at(20, 9, 0)), msg(at(20, 9, 5))], NOW);
    expect(COMPACT_WINDOW_MS).toBe(5 * 60_000);
    expect(compacts(rows)).toEqual([false, false]);
  });

  it("超过 5 分钟不合并", () => {
    const rows = buildMessageRows([msg(at(20, 9, 0)), msg(at(20, 9, 30))], NOW);
    expect(compacts(rows)).toEqual([false, false]);
  });

  it("接收者不同不合并", () => {
    const rows = buildMessageRows(
      [msg(at(20, 9, 0), { to: "b" }), msg(at(20, 9, 1), { to: "c" })],
      NOW,
    );
    expect(compacts(rows)).toEqual([false, false]);
  });

  it("发送者不同不合并（含用户和会话之间）", () => {
    const rows = buildMessageRows(
      [msg(at(20, 9, 0), { from: "a" }), msg(at(20, 9, 1), { from: "x" }), msg(at(20, 9, 2))],
      NOW,
    );
    expect(compacts(rows)).toEqual([false, false, false]);
  });

  it("跨过午夜即使只差 2 分钟也不合并", () => {
    const rows = buildMessageRows(
      [msg(new Date(2026, 11, 19, 23, 59)), msg(new Date(2026, 11, 20, 0, 1))],
      NOW,
    );
    expect(rows.map((r) => r.kind)).toEqual(["day", "message", "day", "message"]);
    expect(compacts(rows)).toEqual([false, false]);
  });

  it("排队中和送达失败的总是画头部", () => {
    const rows = buildMessageRows(
      [
        msg(at(20, 9, 0)),
        msg(at(20, 9, 1), { status: "queued" }),
        msg(at(20, 9, 2), { status: "failed" }),
        msg(at(20, 9, 3)),
      ],
      NOW,
    );
    expect(compacts(rows)).toEqual([false, false, false, true]);
  });
});

describe("dayLabel", () => {
  it("今天", () => {
    expect(dayLabel(at(20, 0, 5).toISOString(), NOW)).toBe("今天");
  });

  it("昨天", () => {
    expect(dayLabel(at(19, 23, 55).toISOString(), NOW)).toBe("昨天");
  });

  it("今年更早的写月日", () => {
    expect(dayLabel(at(2, 8, 0).toISOString(), NOW)).toBe("12月2日");
  });

  it("不是今年的带年份", () => {
    expect(dayLabel(at(2, 8, 0, 11, 2025).toISOString(), NOW)).toBe("2025年12月2日");
  });
});

describe("mergeMessagePages", () => {
  it("新的在前的几页合成从旧到新，并按编号去重", () => {
    const m = (id: number): MessageView => msg(at(20, 9, 0), { id });
    const merged = mergeMessagePages([[m(6), m(5), m(4)], [m(4), m(3), m(2)], []]);
    expect(merged.map((x) => x.id)).toEqual([2, 3, 4, 5, 6]);
  });

  it("没有页返回空", () => {
    expect(mergeMessagePages([])).toEqual([]);
  });
});
