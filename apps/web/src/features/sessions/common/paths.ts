/** 会话三页的地址（哈希路由里的路径部分）。 */

export const SESSIONS_PATH = "/sessions";

export function sessionPath(id: string): string {
  return `/sessions/${encodeURIComponent(id)}`;
}

export function groupChatPath(projectKey: string, groupName: string): string {
  return `/sessions/groups/${encodeURIComponent(projectKey)}/${encodeURIComponent(groupName)}`;
}
