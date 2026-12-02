import {
  type DeliveryTarget,
  formatEnvelope,
  type MessageRecord,
  planDeliveries,
  type QueuedEnvelope,
  type SessionRecord,
} from "@fleet/core";
import { activeTurnOf, messageOf, type SessionsContext } from "./context.js";
import { handOverToWaiters } from "./inbox.js";
import { startTurn } from "./turns.js";
import type { ProbeState } from "./types.js";

/**
 * 送达泵：把排着的消息送出去（需求 W2.3）。在这些时刻跑：有人发消息、一轮结束、每秒兜底一次。
 * 谁在忙由这里算好（fleet 正在跟的轮次 + 工具自己报告的忙闲），送哪几条、怎么合由核心层 planDeliveries 定。
 */
export async function deliverQueued(ctx: SessionsContext): Promise<void> {
  const { repos } = ctx.deps;
  const queued = repos.messages.listQueued();
  if (queued.length === 0) {
    return;
  }
  const sessions = new Map(repos.sessions.listAll().map((session) => [session.id, session]));
  // 这一遍里把消息记成失败、交给收件箱或中途送进去，排着的就少了：这时通知看板一次。
  // 消息等着人关窗口时送达泵每秒都跑，什么都没变就不通知，免得看板每秒重拉。
  try {
    await deliverWithin(ctx, queued, sessions);
  } finally {
    if (repos.messages.listQueued().length !== queued.length) {
      ctx.changed();
    }
  }
}

async function deliverWithin(
  ctx: SessionsContext,
  queued: readonly MessageRecord[],
  sessions: ReadonlyMap<string, SessionRecord>,
): Promise<void> {
  const { repos } = ctx.deps;
  // 会话自己挂着收件箱等的，直接交给它；剩下的照常送。
  const deliverable = handOverToWaiters(ctx, dropUndeliverable(ctx, queued, sessions), sessions);
  if (deliverable.length === 0) {
    return;
  }

  const targets = await buildTargets(ctx, deliverable, sessions);
  const plans = planDeliveries({
    queued: deliverable.map((message) => toEnvelope(message, sessions)),
    targets,
    runningLocalTurns: countLocalTurns(ctx, sessions),
    maxRunningTurns: ctx.deps.config.current().sessions.maxRunningTurns,
  });

  for (const plan of plans) {
    // 等驱动查忙闲的这段时间里会话可能刚被移出名册，重读一次。
    const session = repos.sessions.get(plan.sessionId);
    if (session === null || session.removedAt !== null) {
      continue;
    }
    const runningTurnId = activeTurnOf(ctx, session.id);
    const driver = ctx.drivers.get(session.agent);
    if (runningTurnId !== null && driver?.deliverMidTurn !== undefined) {
      try {
        await driver.deliverMidTurn(session, plan.prompt);
        repos.messages.markDelivered(
          plan.messageIds,
          runningTurnId,
          new Date(ctx.now()).toISOString(),
        );
      } catch (error) {
        // 工具暂时不可用就留着排队，下一遍再送。
        if (driver.isTransient?.(error) !== true) {
          repos.messages.markFailed(plan.messageIds, `送不进去：${messageOf(error)}`);
        }
      }
      continue;
    }
    await startTurn(ctx, session, plan.prompt, plan.messageIds, false);
  }
}

/** 收件会话已移出名册、或 agent 不认识的消息直接记成失败，不再排着。 */
function dropUndeliverable(
  ctx: SessionsContext,
  queued: readonly MessageRecord[],
  sessions: ReadonlyMap<string, SessionRecord>,
): MessageRecord[] {
  const kept: MessageRecord[] = [];
  for (const message of queued) {
    const target = sessions.get(message.toSessionId);
    if (target === undefined || target.removedAt !== null) {
      ctx.deps.repos.messages.markFailed([message.id], "对方已移出名册");
      continue;
    }
    if (!ctx.drivers.has(target.agent)) {
      ctx.deps.repos.messages.markFailed([message.id], `不认识的 agent：${target.agent}`);
      continue;
    }
    kept.push(message);
  }
  return kept;
}

/**
 * 每个收件会话这一刻的情况。fleet 正在跟它的一轮、或正在开一轮，算在忙；
 * 再问工具：人正开着它（Claude Code）或它自己在跑（反重力桌面端）也算在忙；
 * 工具查不到（例如桌面端没开）的会话不放进结果，消息继续排着。
 */
async function buildTargets(
  ctx: SessionsContext,
  messages: readonly MessageRecord[],
  sessions: ReadonlyMap<string, SessionRecord>,
): Promise<Map<string, DeliveryTarget>> {
  const byAgent = new Map<string, SessionRecord[]>();
  for (const id of new Set(messages.map((message) => message.toSessionId))) {
    const session = sessions.get(id);
    if (session === undefined) {
      continue;
    }
    const list = byAgent.get(session.agent) ?? [];
    list.push(session);
    byAgent.set(session.agent, list);
  }

  const targets = new Map<string, DeliveryTarget>();
  for (const [agentId, list] of byAgent) {
    const driver = ctx.drivers.get(agentId);
    const spec = ctx.agents.catalog().find(agentId) ?? driver?.spec;
    if (driver === undefined || spec === undefined) {
      continue;
    }
    const fleetBusy = (session: SessionRecord): boolean =>
      ctx.starting.has(session.id) || activeTurnOf(ctx, session.id) !== null;
    // 中途能接话的要查一下工具在不在；中途接不了话的，fleet 已知在忙就不必再问。
    const toProbe = spec.midTurnDelivery ? list : list.filter((session) => !fleetBusy(session));
    let probes = new Map<string, ProbeState>();
    try {
      probes = await driver.probe(toProbe, true);
    } catch (error) {
      ctx.deps.logger.warn(`查 ${spec.label} 的会话忙闲失败：${messageOf(error)}`);
    }
    for (const session of list) {
      const probe = probes.get(session.id);
      if (probe === "unavailable") {
        continue;
      }
      // 第一轮还在开（工具里的会话编号还没拿到）时，中途送话也无处可送，先排着。
      if (spec.midTurnDelivery && ctx.starting.has(session.id)) {
        continue;
      }
      targets.set(session.id, {
        busy: fleetBusy(session) || probe === "busy",
        midTurn: spec.midTurnDelivery,
        localProcess: spec.kind === "cli",
      });
    }
  }
  return targets;
}

function toEnvelope(
  message: MessageRecord,
  sessions: ReadonlyMap<string, SessionRecord>,
): QueuedEnvelope {
  // 发件会话找不到（库被改过）时也绝不当成用户发的：用编号顶替名字。
  const fromId = message.fromSessionId;
  const sender = fromId === null ? null : (sessions.get(fromId) ?? { name: fromId, id: fromId });
  return {
    messageId: message.id,
    toSessionId: message.toSessionId,
    envelope: formatEnvelope(
      sender === null ? null : { name: sender.name, id: sender.id },
      message.content,
    ),
  };
}

/** 本机正在跑的会话进程数（一轮一个进程的 agent 才占）。 */
function countLocalTurns(
  ctx: SessionsContext,
  sessions: ReadonlyMap<string, SessionRecord>,
): number {
  let count = 0;
  for (const entry of ctx.active.values()) {
    const session = sessions.get(entry.sessionId);
    if (session !== undefined && ctx.agents.catalog().find(session.agent)?.kind === "cli") {
      count += 1;
    }
  }
  return count;
}
