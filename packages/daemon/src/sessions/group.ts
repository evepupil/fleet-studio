import {
  type AgentSpec,
  type CreateGroupRequest,
  defaultSessionName,
  FleetError,
  projectKeyOf,
  type SessionRecord,
  validateSessionName,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { FALLBACK_AGENT } from "./create.js";
import {
  preflightAgent,
  projectFor,
  requireAgent,
  resolveDirs,
  sessionFromDraft,
  startFirstTurn,
  uniqueSessionId,
} from "./sessionSetup.js";

export interface GroupResult {
  sessions: SessionRecord[];
  failed: Array<{ role: string; error: string }>;
}

/**
 * 一句话建组（需求 W4.1）：按工作流里用到的角色，每个角色一条会话，名字「角色-组名」，
 * 在各自的 agent 里建好、装好角色。每个角色用哪个 agent 和模型：命令里指定的优先，
 * 其次角色文件里的默认，再没有就是 Claude Code 和工具自己的默认模型。
 *
 * 先把整组一起登记进名册（一个事务），再逐个开第一轮：这样每条会话的开场里「同组还有」都是全的。
 * 某一条开不起来不影响别的，结果里分开列出。
 */
export async function createGroup(
  ctx: SessionsContext,
  request: CreateGroupRequest,
): Promise<GroupResult> {
  const { repos } = ctx.deps;
  const workflow = await ctx.roles.workflow(request.workflow);
  if (workflow === null) {
    throw new FleetError("not_found", `没有工作流「${request.workflow}」`);
  }
  if (workflow.roles.length === 0) {
    throw new FleetError("invalid_request", `工作流「${workflow.name}」里认不出用到的角色`);
  }
  for (const role of [...Object.keys(request.agents), ...Object.keys(request.models)]) {
    if (!workflow.roles.includes(role)) {
      throw new FleetError("invalid_request", `工作流「${workflow.name}」里没有角色「${role}」`);
    }
  }

  const dirs = await resolveDirs(ctx, request.projectPath, request.cwd);
  const projectKey = projectKeyOf(dirs.projectPath, ctx.deps.platform);
  const all = repos.sessions.listAll();
  const clash = all.some(
    (session) =>
      session.removedAt === null &&
      session.projectKey === projectKey &&
      session.groupName === request.groupName,
  );
  if (clash) {
    throw new FleetError(
      "conflict",
      `组「${request.groupName}」已经有会话了；单独加人用 fleet session new --group ${request.groupName} --role <角色>`,
    );
  }

  // 先把每个角色的 agent、模型、名字都定下来并校验，全部没问题才落库。
  const activeNames = new Set(all.filter((s) => s.removedAt === null).map((s) => s.name));
  const takenIds = new Set(all.map((s) => s.id));
  const nowMs = ctx.now();
  const now = new Date(nowMs).toISOString();
  const planned: SessionRecord[] = [];
  for (const role of workflow.roles) {
    const roleFile = await ctx.roles.role(role);
    const spec: AgentSpec = await requireAgent(
      ctx,
      request.agents[role] ?? roleFile?.agent ?? FALLBACK_AGENT,
    );
    const name = defaultSessionName({ role, groupName: request.groupName, sessionId: "" });
    const problem = validateSessionName(name);
    if (problem !== null) {
      throw new FleetError("invalid_request", `「${name}」不能当名字：${problem}`);
    }
    if (activeNames.has(name)) {
      throw new FleetError("conflict", `名字「${name}」已经有会话在用`);
    }
    activeNames.add(name);
    const id = uniqueSessionId(takenIds);
    takenIds.add(id);
    planned.push(
      sessionFromDraft(
        {
          agent: spec.id,
          name,
          role,
          description: "",
          groupName: request.groupName,
          workflow: workflow.name,
          projectKey,
          cwd: dirs.cwd,
          model: request.models[role] ?? roleFile?.model ?? null,
          agentEnv: request.agentEnv,
          extraArgs: request.extraArgs,
        },
        id,
        spec,
        now,
      ),
    );
  }

  // 先把用到的每个工具都查一遍，有一个不能用就整组不建：不然先建的几条开场里已经列着
  // 后来没建成的那条，发消息给它只会失败。
  for (const agentId of new Set(planned.map((session) => session.agent))) {
    await preflightAgent(ctx, agentId, dirs.cwd);
  }

  const project = projectFor(ctx, dirs.projectPath, nowMs);
  repos.transaction(() => {
    if (project.isNew) {
      repos.projects.insert(project.record);
    }
    for (const session of planned) {
      repos.sessions.insert(session);
    }
  });

  const result: GroupResult = { sessions: [], failed: [] };
  for (const session of planned) {
    const error = await startFirstTurn(ctx, session, null, []);
    if (error === null) {
      result.sessions.push(repos.sessions.get(session.id) ?? session);
    } else {
      result.failed.push({ role: session.role, error });
    }
  }
  return result;
}
