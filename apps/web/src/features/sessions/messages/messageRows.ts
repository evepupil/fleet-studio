import type { MessageView } from "@fleet/core";

/** 同一对会话相隔多久以内的连续消息合并头部 */
export const COMPACT_WINDOW_MS = 5 * 60_000;

export type MessageRow =
  | { kind: "day"; key: string; label: string }
  | { kind: "message"; key: string; message: MessageView; compact: boolean };

/**
 * 把消息（从旧到新）排成消息流的行：跨天插一条日期分隔；
 * 和上一条发送者、接收者都相同、相隔不到 5 分钟、又在同一天的，合并头部（compact）；
 * 排队中和送达失败的不合并。
 */
export function buildMessageRows(messages: readonly MessageView[], nowMs: number): MessageRow[] {
  const rows: MessageRow[] = [];
  let previous: MessageView | null = null;
  let previousDay: string | null = null;
  for (const message of messages) {
    const day = localDayKey(message.createdAt);
    if (day !== previousDay) {
      rows.push({ kind: "day", key: `day-${day}`, label: dayLabel(message.createdAt, nowMs) });
      previousDay = day;
      previous = null;
    }
    // 排队中、送达失败的要看得到状态，总是画头部。
    const compact =
      message.status === "delivered" &&
      previous !== null &&
      (previous.from?.id ?? null) === (message.from?.id ?? null) &&
      previous.to.id === message.to.id &&
      Date.parse(message.createdAt) - Date.parse(previous.createdAt) < COMPACT_WINDOW_MS;
    rows.push({ kind: "message", key: `m-${message.id}`, message, compact });
    previous = message;
  }
  return rows;
}

/** 把分页拿到的几页（每页新的在前）合成从旧到新的一串，按编号去重。 */
export function mergeMessagePages(pages: readonly (readonly MessageView[])[]): MessageView[] {
  const byId = new Map<number, MessageView>();
  for (const page of pages) {
    for (const message of page) {
      byId.set(message.id, message);
    }
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

function localDayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** 今天、昨天，其余写「12月2日」（不是今年的加年份）。 */
export function dayLabel(iso: string, nowMs: number): string {
  const date = new Date(iso);
  const today = new Date(nowMs);
  const startOf = (value: Date): number =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  if (days === 0) {
    return "今天";
  }
  if (days === 1) {
    return "昨天";
  }
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === today.getFullYear()
    ? monthDay
    : `${date.getFullYear()}年${monthDay}`;
}
