import type { MessageView, SessionView } from "@fleet/core";
import type { SessionMessagesQuery } from "../dataSource";

const DEFAULT_LIMIT = 50;

/** 演示数据里按名字或编号找会话，找不到报和服务一样的错。 */
export function findDemoSession(sessions: readonly SessionView[], ref: string): SessionView {
  const found = sessions.find((session) => session.id === ref || session.name === ref);
  if (found === undefined) {
    throw new Error(`名册里没有「${ref}」`);
  }
  return found;
}

/** 和服务的 GET /api/messages 同样的筛法：按会话、两条之间、项目目录和组；新的在前。 */
export function queryDemoMessages(
  messages: readonly MessageView[],
  sessions: readonly SessionView[],
  query: SessionMessagesQuery,
): MessageView[] {
  let list: readonly MessageView[] = messages;
  if (query.session !== undefined) {
    const one = findDemoSession(sessions, query.session).id;
    if (query.with !== undefined) {
      const other = findDemoSession(sessions, query.with).id;
      list = list.filter(
        (message) =>
          (message.from?.id === one && message.to.id === other) ||
          (message.from?.id === other && message.to.id === one),
      );
    } else {
      list = list.filter((message) => message.from?.id === one || message.to.id === one);
    }
  } else if (query.project !== undefined || query.group !== undefined) {
    const ids = new Set(
      sessions
        .filter(
          (session) =>
            (query.project === undefined || session.projectPath === query.project) &&
            (query.group === undefined || session.groupName === query.group),
        )
        .map((session) => session.id),
    );
    list = list.filter(
      (message) => (message.from !== null && ids.has(message.from.id)) || ids.has(message.to.id),
    );
  }
  const before = query.before;
  if (before !== undefined) {
    list = list.filter((message) => message.id < before);
  }
  return [...list].sort((a, b) => b.id - a.id).slice(0, query.limit ?? DEFAULT_LIMIT);
}
