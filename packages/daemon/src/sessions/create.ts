import {
  type CreateSessionRequest,
  defaultSessionName,
  FleetError,
  formatEnvelope,
  projectKeyOf,
  resolveSender,
  type SessionRecord,
  uniqueSessionName,
  validateSessionName,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { assertMessageFits } from "./send.js";
import {
  preflightAgent,
  projectFor,
  requireAgent,
  resolveDirs,
  sessionFromDraft,
  startFirstTurn,
  uniqueSessionId,
} from "./sessionSetup.js";

/** 没指定 agent、角色文件里也没写时用它。 */
export const FALLBACK_AGENT = "claude-code";

/**
 * 新建一条会话（需求 W1、W4.3）：在指定的 agent 里建好、起好名字、登记进名册，第一轮送进去开场
 * （它叫什么、职责、组的工作流、同组有谁、查名册和发消息怎么写）和发起者给的第一句话。
 * 第一句话按消息留底，带着发送者。往已有的组里加人时沿用组的工作流。
 * 第一轮没能开起来（工具没装、桌面端没开……）就把它移出名册并报错，不留一条打不开的会话。
 */
export async function createSession(
  ctx: SessionsContext,
  request: CreateSessionRequest,
): Promise<SessionRecord> {
  const { repos } = ctx.deps;
  const roleFile = request.role === "" ? null : await ctx.roles.role(request.role);
  const spec = await requireAgent(ctx, request.agent ?? roleFile?.agent ?? FALLBACK_AGENT);
  const dirs = await resolveDirs(ctx, request.projectPath, request.cwd);

  if (request.firstMessage !== undefined) {
    assertMessageFits(request.firstMessage);
  }
  // 第一句话按消息留底，发送者必须说清楚：不给线索就当用户，正是要避免的错。
  if (request.firstMessage !== undefined && request.from === undefined) {
    throw new FleetError("invalid_request", "带第一句话时要说明发送者（from）");
  }
  const all = repos.sessions.listAll();
  const sender =
    request.firstMessage === undefined || request.from === undefined
      ? null
      : resolveSender(request.from, all);
  if (sender?.kind === "error") {
    throw new FleetError("invalid_request", sender.message);
  }

  const projectKey = projectKeyOf(dirs.projectPath, ctx.deps.platform);
  const workflow = await pickWorkflow(ctx, request, all, projectKey);
  await preflightAgent(ctx, spec.id, dirs.cwd);

  const nowMs = ctx.now();
  const now = new Date(nowMs).toISOString();
  const project = projectFor(ctx, dirs.projectPath, nowMs);
  const id = uniqueSessionId(new Set(all.map((session) => session.id)));
  const activeNames = new Set(all.filter((s) => s.removedAt === null).map((s) => s.name));
  const session = sessionFromDraft(
    {
      agent: spec.id,
      name: pickName(request, id, activeNames),
      role: request.role,
      description: request.description,
      groupName: request.groupName,
      workflow,
      projectKey,
      cwd: dirs.cwd,
      model: request.model ?? roleFile?.model ?? null,
      agentEnv: request.agentEnv,
      extraArgs: request.extraArgs,
    },
    id,
    spec,
    now,
  );

  let messageId: number | null = null;
  repos.transaction(() => {
    if (project.isNew) {
      repos.projects.insert(project.record);
    }
    repos.sessions.insert(session);
    if (request.firstMessage !== undefined && request.firstMessage.trim() !== "") {
      messageId = repos.messages.insert({
        fromSessionId: sender?.kind === "session" ? sender.session.id : null,
        toSessionId: id,
        content: request.firstMessage,
        createdAt: now,
        status: "queued",
        turnId: null,
        deliveredAt: null,
        error: null,
      }).id;
    }
  });

  const envelope =
    messageId === null || request.firstMessage === undefined
      ? null
      : formatEnvelope(
          sender?.kind === "session" ? { name: sender.session.name, id: sender.session.id } : null,
          request.firstMessage,
        );
  const startError = await startFirstTurn(
    ctx,
    session,
    envelope,
    messageId === null ? [] : [messageId],
  );
  if (startError !== null) {
    throw new FleetError("runtime_unavailable", `建不起来：${startError}`);
  }
  return repos.sessions.get(id) ?? session;
}

/**
 * 组的工作流：明确给了就用它（必须存在；组里已有会话用的是别的就冲突）；
 * 没给就沿用组里已有会话的；新组、也没给，就没有工作流。
 */
export async function pickWorkflow(
  ctx: SessionsContext,
  request: { groupName: string; workflow?: string | undefined },
  all: readonly SessionRecord[],
  projectKey: string,
): Promise<string> {
  const members =
    request.groupName === ""
      ? []
      : all.filter(
          (session) =>
            session.removedAt === null &&
            session.projectKey === projectKey &&
            session.groupName === request.groupName,
        );
  const existing = members.find((session) => session.workflow !== "")?.workflow;
  if (request.workflow === undefined) {
    return existing ?? "";
  }
  if (request.groupName === "") {
    throw new FleetError("invalid_request", "指定工作流时要同时给出组名");
  }
  if (members.length > 0 && existing === undefined) {
    throw new FleetError(
      "conflict",
      `组「${request.groupName}」原来没有工作流，不能中途给新加的人配「${request.workflow}」`,
    );
  }
  if (existing !== undefined && existing !== request.workflow) {
    throw new FleetError(
      "conflict",
      `组「${request.groupName}」照的是工作流「${existing}」，不是「${request.workflow}」`,
    );
  }
  if ((await ctx.roles.workflow(request.workflow)) === null) {
    throw new FleetError("not_found", `没有工作流「${request.workflow}」`);
  }
  return request.workflow;
}

function pickName(request: CreateSessionRequest, id: string, taken: ReadonlySet<string>): string {
  if (request.name === undefined) {
    const base = defaultSessionName({
      role: request.role,
      groupName: request.groupName,
      sessionId: id,
    });
    return uniqueSessionName(base, taken);
  }
  const problem = validateSessionName(request.name);
  if (problem !== null) {
    throw new FleetError("invalid_request", problem);
  }
  if (taken.has(request.name)) {
    throw new FleetError("conflict", `名字「${request.name}」已经有会话在用`);
  }
  return request.name;
}
