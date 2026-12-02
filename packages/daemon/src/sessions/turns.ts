import {
  FleetError,
  type SessionRecord,
  type TurnRecord,
  turnIdOf,
  usageSince,
  ZERO_USAGE,
} from "@fleet/core";
import type { TurnPatch } from "../store/types.js";
import { activeTurnOf, messageOf, type SessionsContext } from "./context.js";
import type { TurnOutcome } from "./types.js";

export interface StartTurnResult {
  turn: TurnRecord;
  /** 没能开起来时的原因（这一轮已记为失败，带的消息已记为送达失败）；开起来了为 null */
  startError: string | null;
}

/**
 * 开一轮：先在库里记下这一轮和它带的消息（同一个事务），再交给驱动真正送进去。
 * 送不进去就把这一轮和它带的消息都记成失败，原因写清楚。
 */
export async function startTurn(
  ctx: SessionsContext,
  session: SessionRecord,
  prompt: string,
  messageIds: readonly number[],
  isFirst: boolean,
): Promise<StartTurnResult | null> {
  const driver = ctx.drivers.get(session.agent);
  if (driver === undefined) {
    throw new FleetError("invalid_request", `不认识的 agent：${session.agent}`);
  }
  const { repos } = ctx.deps;
  // 送达泵算计划时会等驱动查忙闲，这期间会话可能刚被移出名册：重读一次，移出了就不开。
  const current = repos.sessions.get(session.id);
  if (current === null || current.removedAt !== null) {
    return null;
  }
  const startedAt = new Date(ctx.now()).toISOString();
  const seq = current.latestTurnSeq + 1;
  const turn: TurnRecord = {
    id: turnIdOf(session.id, seq),
    sessionId: session.id,
    seq,
    prompt,
    status: "running",
    startedAt,
    endedAt: null,
    pid: null,
    processImage: null,
    spawnedAt: null,
    exitCode: null,
    killedBy: null,
    finalText: null,
    usage: ZERO_USAGE,
    errorMessage: null,
    baselineSteps: null,
    reportedUsage: null,
  };
  repos.transaction(() => {
    repos.turns.insert(turn);
    repos.sessions.update(session.id, { latestTurnSeq: seq });
    if (messageIds.length > 0) {
      repos.messages.markDelivered(messageIds, turn.id, startedAt);
    }
  });

  ctx.changed();
  ctx.starting.add(session.id);
  try {
    const started = await driver.startTurn({ session: current, turn, isFirst, prompt });
    const patch: TurnPatch = {
      pid: started.pid,
      processImage: started.processImage,
      spawnedAt: started.spawnedAt,
      baselineSteps: started.baselineSteps,
    };
    repos.turns.update(turn.id, patch);
    if (started.agentRef !== null && started.agentRef !== current.agentRef) {
      repos.sessions.update(session.id, { agentRef: started.agentRef });
    }
    ctx.active.set(turn.id, { sessionId: session.id, handle: started.handle });
    return { turn: repos.turns.get(turn.id) ?? turn, startError: null };
  } catch (error) {
    const reason = messageOf(error);
    ctx.deps.logger.warn(`会话 ${session.name}（${session.id}）这一轮没能开起来：${reason}`);
    // 工具暂时不可用（例如反重力桌面端刚关、本机接口一时连不上）：话没送进去，消息退回排队，
    // 等工具回来再送，不记成失败。第一轮除外：建会话失败要当场报给发起者。
    if (!isFirst && messageIds.length > 0 && driver.isTransient?.(error) === true) {
      repos.messages.requeue(turn.id);
    }
    finishTurn(ctx, turn.id, {
      status: "failed",
      finalText: null,
      usage: ZERO_USAGE,
      errorMessage: reason,
      exitCode: null,
      agentRef: null,
    });
    return { turn: repos.turns.get(turn.id) ?? turn, startError: reason };
  } finally {
    ctx.starting.delete(session.id);
  }
}

/**
 * 一轮结束：写结果；这一轮出错时，它带的消息记成送达失败（叫停的不算，话已经送进去了）；
 * 然后再跑一遍送达泵，把这期间排着的消息送进去。
 */
export function finishTurn(ctx: SessionsContext, turnId: string, outcome: TurnOutcome): void {
  const { repos } = ctx.deps;
  ctx.active.delete(turnId);
  const turn = repos.turns.get(turnId);
  if (turn === null || turn.status !== "running") {
    return;
  }
  // 工具报的是整条会话的累计用量时，这一轮的 = 这次的 − 上一轮报的累计数（人在工具里自己聊过的几轮也会算进差值）。
  const previous =
    outcome.cumulative === true
      ? (repos.turns
          .listBySession(turn.sessionId, 50)
          .find((other) => other.seq < turn.seq && other.reportedUsage !== null)?.reportedUsage ??
        null)
      : null;
  repos.transaction(() => {
    repos.turns.update(turnId, {
      status: outcome.status,
      endedAt: new Date(ctx.now()).toISOString(),
      finalText: outcome.finalText,
      usage: outcome.cumulative === true ? usageSince(outcome.usage, previous) : outcome.usage,
      reportedUsage: outcome.cumulative === true ? outcome.usage : null,
      errorMessage: outcome.errorMessage,
      exitCode: outcome.exitCode,
      ...(outcome.status === "cancelled" ? { killedBy: "stop" as const } : {}),
    });
    if (outcome.agentRef !== null) {
      const session = repos.sessions.get(turn.sessionId);
      if (session !== null && session.agentRef === null) {
        repos.sessions.update(session.id, { agentRef: outcome.agentRef });
      }
    }
    if (outcome.status === "failed") {
      repos.messages.markTurnFailed(turnId, `这一轮出错：${outcome.errorMessage ?? "原因不明"}`);
    }
  });
  ctx.changed();
  void ctx.pump();
}

/** 轮询全部在跟的轮次，结束的收尾。一轮出错不影响别的。 */
export async function pollActiveTurns(ctx: SessionsContext): Promise<void> {
  const nowMs = ctx.now();
  for (const [turnId, entry] of [...ctx.active]) {
    try {
      const outcome = await entry.handle.poll(nowMs);
      if (outcome !== null) {
        finishTurn(ctx, turnId, outcome);
      }
    } catch (error) {
      ctx.deps.logger.error(`跟踪会话轮次 ${turnId} 出错`, error);
    }
  }
}

/** 服务启动时：库里还标着在跑的轮次，交给各自的驱动重新跟上。 */
export function adoptRunningTurns(ctx: SessionsContext): void {
  const { repos } = ctx.deps;
  for (const turn of repos.turns.listRunning()) {
    const session = repos.sessions.get(turn.sessionId);
    const driver = session === null ? undefined : ctx.drivers.get(session.agent);
    if (session === null || driver === undefined) {
      finishTurn(ctx, turn.id, {
        status: "failed",
        finalText: null,
        usage: turn.usage,
        errorMessage: "服务重启后接管不了：会话或 agent 已不在",
        exitCode: null,
        agentRef: null,
      });
      continue;
    }
    ctx.active.set(turn.id, { sessionId: session.id, handle: driver.adopt(session, turn) });
  }
}

/**
 * 叫停（需求 13.10）：fleet 正在跟的那一轮交给驱动结束，结果仍由轮询报出来；
 * fleet 没在跟、但工具自己能叫停的（例如人在反重力桌面端里发起的一轮），直接叫停。
 */
export async function stopSessionTurn(ctx: SessionsContext, session: SessionRecord): Promise<void> {
  const turnId = activeTurnOf(ctx, session.id);
  if (turnId !== null) {
    const entry = ctx.active.get(turnId);
    ctx.deps.repos.turns.update(turnId, { killedBy: "stop" });
    await entry?.handle.stop();
    return;
  }
  const driver = ctx.drivers.get(session.agent);
  if (driver?.stopSession !== undefined) {
    await driver.stopSession(session);
    return;
  }
  throw new FleetError("conflict", `「${session.name}」现在没有在跑的一轮`);
}
