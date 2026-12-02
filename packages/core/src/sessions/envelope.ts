import { USER_SENDER_NAME } from "./naming.js";

/**
 * 收到的会话看到的是「[发送者名字 · 编号] 原话」（需求 W2.2）。
 * 原话一个字不改；项目、组、角色、时间这些 fleet 自己记，不塞进来。
 */

export interface EnvelopeSender {
  name: string;
  id: string;
}

/** sender 为 null 表示用户从命令行发的。 */
export function formatEnvelope(sender: EnvelopeSender | null, content: string): string {
  const head = sender === null ? `[${USER_SENDER_NAME}]` : `[${sender.name} · ${sender.id}]`;
  return `${head} ${content}`;
}

/** 一轮送进去几条时，按顺序隔一个空行拼起来。 */
export const ENVELOPE_SEPARATOR = "\n\n";

export function joinEnvelopes(envelopes: readonly string[]): string {
  return envelopes.join(ENVELOPE_SEPARATOR);
}
