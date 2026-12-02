import {
  commandLineLength,
  FleetError,
  MESSAGE_MAX_CHARS,
  type MessageRecord,
  resolveSender,
  resolveSessionRef,
  type SendMessageRequest,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";

/**
 * 发一条消息（需求 W2）：认出发送者、找到收件会话、原话写进库，再跑一遍送达泵。
 * 对方空闲就在这一遍里送进去并叫醒它；在忙就排着。返回时消息已经是这一遍之后的状态。
 */
export async function sendMessage(
  ctx: SessionsContext,
  request: SendMessageRequest,
): Promise<MessageRecord> {
  const { repos } = ctx.deps;
  assertMessageFits(request.content);
  const all = repos.sessions.listAll();

  const sender = resolveSender(request.from, all);
  if (sender.kind === "error") {
    throw new FleetError("invalid_request", sender.message);
  }
  const target = resolveSessionRef(request.to, all);
  if (target === null) {
    throw new FleetError("not_found", `名册里没有「${request.to}」`);
  }
  if (target.removedAt !== null) {
    throw new FleetError("conflict", `「${target.name}」已移出名册`);
  }
  if (sender.kind === "session" && sender.session.id === target.id) {
    throw new FleetError("invalid_request", "不能发给自己");
  }

  const message = repos.messages.insert({
    fromSessionId: sender.kind === "session" ? sender.session.id : null,
    toSessionId: target.id,
    content: request.content,
    createdAt: new Date(ctx.now()).toISOString(),
    status: "queued",
    turnId: null,
    deliveredAt: null,
    error: null,
  });
  ctx.changed();
  await ctx.pump();
  return repos.messages.get(message.id) ?? message;
}

/**
 * 原话要作为一个命令行参数交给工具，引号和反斜杠转义后还得放得下（核心层 commandLineLength）。
 * 太长就拒绝，让发送者把长内容写进文件、消息里发路径。
 */
export function assertMessageFits(content: string): void {
  if (commandLineLength(content) > MESSAGE_MAX_CHARS) {
    throw new FleetError(
      "invalid_request",
      `消息太长（引号和反斜杠各算两个字，上限 ${MESSAGE_MAX_CHARS}）；长内容写进文件，消息里发路径`,
    );
  }
}
