import type { SessionOrigin, SessionState, TranscriptEntry, TurnStatus } from "@fleet/core";

/** 会话页用到的固定文案。 */

export const STATE_LABEL: Readonly<Record<SessionState, string>> = {
  idle: "空闲",
  busy: "在忙",
  unknown: "查不到",
};

export const TURN_STATUS_LABEL: Readonly<Record<TurnStatus, string>> = {
  running: "进行中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

export const ORIGIN_LABEL: Readonly<Record<SessionOrigin, string>> = {
  created: "fleet 建的",
  registered: "手动登记",
};

export const WHO_LABEL: Readonly<Record<TranscriptEntry["who"], string>> = {
  user: "人",
  assistant: "模型",
  tool: "工具",
  system: "系统",
};

/** 一段文字的第一行（去掉首尾空白）。 */
export function firstLine(text: string): string {
  return text.trim().split("\n", 1)[0]?.trim() ?? "";
}
