import type { SessionRecord } from "./records.js";

/**
 * 「给谁」可以写名字或编号（需求 W2.1）。先按编号找（不分大小写，移出名册的也找得到，
 * 由调用方决定能不能对它做事）；再按名字找，名字只在没移出的会话之间比。
 * 都找不到返回 null。
 */
export function resolveSessionRef(
  text: string,
  sessions: readonly SessionRecord[],
): SessionRecord | null {
  const ref = text.trim();
  if (ref.length === 0) {
    return null;
  }
  const lowered = ref.toLowerCase();
  const byId = sessions.find((session) => session.id === lowered);
  if (byId !== undefined) {
    return byId;
  }
  return sessions.find((session) => session.removedAt === null && session.name === ref) ?? null;
}
