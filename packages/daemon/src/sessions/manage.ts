import {
  FleetError,
  type PatchSessionRequest,
  resolveSessionRef,
  type SessionRecord,
  validateSessionName,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { stopSessionTurn } from "./turns.js";

/** 按名字或编号找会话；找不到抛 not_found。allowRemoved 为 false 时移出名册的也算找不到。 */
export function requireSession(
  ctx: SessionsContext,
  ref: string,
  allowRemoved: boolean,
): SessionRecord {
  const session = resolveSessionRef(ref, ctx.deps.repos.sessions.listAll());
  if (session === null || (!allowRemoved && session.removedAt !== null)) {
    throw new FleetError("not_found", `名册里没有「${ref}」`);
  }
  return session;
}

/** 改名字、改说明（需求 W1.4）。名字是发消息的地址，只在没移出的会话之间唯一。 */
export function patchSession(
  ctx: SessionsContext,
  ref: string,
  patch: PatchSessionRequest,
): SessionRecord {
  const { repos } = ctx.deps;
  const session = requireSession(ctx, ref, false);
  if (patch.name !== undefined && patch.name !== session.name) {
    const problem = validateSessionName(patch.name);
    if (problem !== null) {
      throw new FleetError("invalid_request", problem);
    }
    const clash = repos.sessions
      .listAll()
      .some(
        (other) => other.removedAt === null && other.id !== session.id && other.name === patch.name,
      );
    if (clash) {
      throw new FleetError("conflict", `名字「${patch.name}」已经有会话在用`);
    }
  }
  repos.sessions.update(session.id, {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
  });
  return repos.sessions.get(session.id) ?? session;
}

/**
 * 移出名册（需求 W1.4）：只是不再登记，工具里的会话原样留着，人照样能打开。
 * 还排着发给它的消息记成失败；它正在跑的这一轮不打断。
 */
export function removeSession(ctx: SessionsContext, ref: string): SessionRecord {
  const { repos } = ctx.deps;
  const session = requireSession(ctx, ref, false);
  repos.transaction(() => {
    repos.sessions.update(session.id, { removedAt: new Date(ctx.now()).toISOString() });
    repos.messages.failQueuedTo(session.id, "对方已移出名册");
  });
  return repos.sessions.get(session.id) ?? session;
}

export async function stopSession(ctx: SessionsContext, ref: string): Promise<SessionRecord> {
  const session = requireSession(ctx, ref, false);
  await stopSessionTurn(ctx, session);
  return session;
}
