import {
  formatEnvelope,
  type InboxItem,
  type MessageRecord,
  type SessionRecord,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";

/**
 * 收件箱（功能 13.25）：人在工具的交互窗口里开着的会话，fleet 没法把话送进去；
 * 会话自己在后台挂一条 `fleet inbox --wait`，有消息时这条命令打印出来就退出，工具会因此把会话叫起来
 * （Claude Code 的后台命令一退出，harness 就会叫醒会话处理输出）。
 *
 * 会话挂着等的时候，送达泵把发给它的消息全交给这条命令（记为已送达，不算 fleet 开的一轮）；
 * 没挂着时照旧：人开着就排着，关了就用工具自己的命令送。
 */

export interface InboxResult {
  items: InboxItem[];
  /** 同一条会话后来又挂了一条，这一条被顶替了，应该安静地退出 */
  superseded: boolean;
}

interface InboxWaiter {
  /** 请求还连着；断开了就不再往它手里交消息，免得消息记成已送达却没人看到 */
  alive(): boolean;
  resolve(result: InboxResult): void;
}

/** 正挂着等消息的会话：会话编号 → 等着的那一个（同一会话后挂的顶替先挂的）。 */
export type InboxWaiters = Map<string, InboxWaiter>;

/** 把消息套上发送者开头，记为已送达。 */
function handOver(
  ctx: SessionsContext,
  messages: readonly MessageRecord[],
  sessions: ReadonlyMap<string, SessionRecord>,
): InboxItem[] {
  if (messages.length === 0) {
    return [];
  }
  ctx.deps.repos.messages.markDeliveredDirect(
    messages.map((message) => message.id),
    new Date(ctx.now()).toISOString(),
  );
  ctx.changed();
  return messages.map((message) => {
    const fromId = message.fromSessionId;
    // 发件会话找不到（库被改过）时也绝不当成用户发的：用编号顶替名字。
    const sender = fromId === null ? null : (sessions.get(fromId) ?? { name: fromId, id: fromId });
    return {
      id: message.id,
      envelope: formatEnvelope(
        sender === null ? null : { name: sender.name, id: sender.id },
        message.content,
      ),
    };
  });
}

/**
 * 取发给这条会话、还排着的消息；没有并且 waitMs 大于 0 时挂着等，直到送达泵交来消息、超时或请求断开。
 * 「先看有没有现成的」这一步和送达泵串着跑（ctx.exclusive）：不然送达泵一遍里刚读到这条消息、
 * 正在问工具忙闲时，这里把它取走，那边又开一轮送进去，同一条就送了两次。
 */
export async function takeInbox(
  ctx: SessionsContext,
  session: SessionRecord,
  waitMs: number,
  signal: AbortSignal,
): Promise<InboxResult> {
  const ready = await ctx.exclusive(async () => {
    const sessions = new Map(ctx.deps.repos.sessions.listAll().map((s) => [s.id, s]));
    const queued = ctx.deps.repos.messages
      .listQueued()
      .filter((message) => message.toSessionId === session.id);
    return handOver(ctx, queued, sessions);
  });
  if (ready.length > 0 || waitMs <= 0 || signal.aborted) {
    return { items: ready, superseded: false };
  }
  return new Promise<InboxResult>((resolve) => {
    let settled = false;
    const finish = (result: InboxResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (ctx.inboxWaiters.get(session.id) === waiter) {
        ctx.inboxWaiters.delete(session.id);
      }
      resolve(result);
    };
    const waiter: InboxWaiter = {
      alive: () => !signal.aborted && !settled,
      resolve: finish,
    };
    const onAbort = (): void => finish({ items: [], superseded: false });
    const timer = setTimeout(() => finish({ items: [], superseded: false }), waitMs);
    // 同一条会话又挂了一次：先挂的那个告诉它「被顶替了」，让它安静退出，不然两条会来回顶替。
    ctx.inboxWaiters.get(session.id)?.resolve({ items: [], superseded: true });
    ctx.inboxWaiters.set(session.id, waiter);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 送达泵每一遍先调它：收件会话正挂着等、并且请求还连着的，把消息直接交给它。返回剩下要照常送的消息。
 */
export function handOverToWaiters(
  ctx: SessionsContext,
  queued: readonly MessageRecord[],
  sessions: ReadonlyMap<string, SessionRecord>,
): MessageRecord[] {
  if (ctx.inboxWaiters.size === 0) {
    return [...queued];
  }
  for (const [sessionId, waiter] of [...ctx.inboxWaiters]) {
    if (!waiter.alive()) {
      ctx.inboxWaiters.delete(sessionId);
    }
  }
  const rest: MessageRecord[] = [];
  const bySession = new Map<string, MessageRecord[]>();
  for (const message of queued) {
    if (ctx.inboxWaiters.has(message.toSessionId)) {
      const list = bySession.get(message.toSessionId) ?? [];
      list.push(message);
      bySession.set(message.toSessionId, list);
    } else {
      rest.push(message);
    }
  }
  for (const [sessionId, messages] of bySession) {
    const waiter = ctx.inboxWaiters.get(sessionId);
    ctx.inboxWaiters.delete(sessionId);
    waiter?.resolve({ items: handOver(ctx, messages, sessions), superseded: false });
  }
  return rest;
}
