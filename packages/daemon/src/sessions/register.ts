import {
  type AgentSpec,
  buildInboxHint,
  buildSessionIntro,
  defaultSessionName,
  FleetError,
  projectKeyOf,
  type RegisterSessionRequest,
  type SessionRecord,
  uniqueSessionName,
  validateSessionName,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { pickWorkflow } from "./create.js";
import {
  groupMembersOf,
  projectFor,
  resolveDirs,
  sessionFromDraft,
  uniqueSessionId,
} from "./sessionSetup.js";

export interface RegisterResult {
  session: SessionRecord;
  intro: string;
}

/**
 * 把人在工具里手动开的会话登记进名册（需求 W1.2、功能 13.25）。命令在那条会话里运行，
 * 服务按身份线索认出是哪个工具的哪条会话；登记之后和 fleet 建的会话没有区别：
 * 能收消息（工具自己的命令送，人开着窗口时靠它自己挂的收件箱），也能发消息。
 * 不开新的一轮：开场那段话由命令直接打印给这条会话看。
 */
export async function registerSession(
  ctx: SessionsContext,
  request: RegisterSessionRequest,
): Promise<RegisterResult> {
  const { repos } = ctx.deps;
  const { spec, ref } = await identify(ctx, request);
  const dirs = await resolveDirs(ctx, request.projectPath, request.cwd);
  const all = repos.sessions.listAll();
  const existing = all.find(
    (session) =>
      session.removedAt === null && session.agent === spec.id && session.agentRef === ref,
  );
  if (existing !== undefined) {
    throw new FleetError("conflict", `这条会话已经登记过了：${existing.name}（${existing.id}）`);
  }

  const projectKey = projectKeyOf(dirs.projectPath, ctx.deps.platform);
  const workflow = await pickWorkflow(ctx, request, all, projectKey);
  const nowMs = ctx.now();
  const id = uniqueSessionId(new Set(all.map((session) => session.id)));
  const taken = new Set(all.filter((s) => s.removedAt === null).map((s) => s.name));
  const session: SessionRecord = {
    ...sessionFromDraft(
      {
        agent: spec.id,
        name: pickName(request, id, taken),
        role: request.role,
        description: request.description,
        groupName: request.groupName,
        workflow,
        projectKey,
        cwd: dirs.cwd,
        model: null,
        agentEnv: request.agentEnv,
        extraArgs: [],
      },
      id,
      spec,
      new Date(nowMs).toISOString(),
    ),
    agentRef: ref,
    origin: "registered",
  };

  const project = projectFor(ctx, dirs.projectPath, nowMs);
  repos.transaction(() => {
    if (project.isNew) {
      repos.projects.insert(project.record);
    }
    repos.sessions.insert(session);
  });

  const role = session.role === "" ? null : await ctx.roles.role(session.role);
  const workflowFile = workflow === "" ? null : await ctx.roles.workflow(workflow);
  const cli = ctx.deps.cliCommand();
  const intro = [
    buildSessionIntro({
      name: session.name,
      id: session.id,
      role: session.role,
      groupName: session.groupName,
      cli,
      duty: role?.duty ?? null,
      workflow: workflowFile?.text ?? null,
      members: groupMembersOf(ctx, session),
    }),
    buildInboxHint(cli, session.id),
  ].join("\n\n");
  return { session, intro };
}

/**
 * 认出是哪个工具的哪条会话：明确给了 agent + ref 就用它；否则看命令行带上来的身份变量。
 * 两个工具用同一个身份变量时（反重力桌面端和反重力命令行都是 ANTIGRAVITY_CONVERSATION_ID），
 * 问驱动「这条是不是你的」；还分不出来就请人用 --agent 写明。
 */
async function identify(
  ctx: SessionsContext,
  request: RegisterSessionRequest,
): Promise<{ spec: AgentSpec; ref: string }> {
  const catalog = ctx.agents.catalog();
  if (request.ref !== undefined) {
    if (request.agent === undefined) {
      throw new FleetError("invalid_request", "写了 --ref 就要同时用 --agent 写明是哪个工具");
    }
    const spec = catalog.find(request.agent);
    if (spec === null || (await ctx.driverFor(request.agent)) === undefined) {
      throw new FleetError("invalid_request", `不认识的 agent：${request.agent}`);
    }
    return { spec, ref: request.ref };
  }
  const candidates = request.from.agentRefs.filter(
    (item) =>
      catalog.find(item.agent) !== null &&
      (request.agent === undefined || item.agent === request.agent),
  );
  if (candidates.length === 0) {
    throw new FleetError(
      "invalid_request",
      "认不出这是哪个工具的哪条会话：在那条会话里运行这条命令，或者用 --agent 和 --ref 写明",
    );
  }
  // 能分辨的驱动说「是我的」就选它；说「不是我的」就排除它；分辨不了的留着。
  let picked = candidates;
  if (candidates.length > 1) {
    const owned: typeof candidates = [];
    const unknown: typeof candidates = [];
    for (const item of candidates) {
      const driver = await ctx.driverFor(item.agent);
      if (driver?.owns === undefined) {
        unknown.push(item);
      } else if (await driver.owns(item.ref)) {
        owned.push(item);
      }
    }
    picked = owned.length > 0 ? owned : unknown;
  }
  const [only] = picked;
  if (only === undefined || picked.length > 1) {
    const names = picked.map((item) => item.agent).join("、");
    throw new FleetError("invalid_request", `分不出是哪个工具（${names}），用 --agent 写明`);
  }
  const spec = catalog.find(only.agent);
  if (spec === null) {
    throw new FleetError("invalid_request", `不认识的 agent：${only.agent}`);
  }
  return { spec, ref: only.ref };
}

function pickName(request: RegisterSessionRequest, id: string, taken: ReadonlySet<string>): string {
  if (request.name === undefined) {
    return uniqueSessionName(
      defaultSessionName({ role: request.role, groupName: request.groupName, sessionId: id }),
      taken,
    );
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
