import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import {
  type AgentSpec,
  buildFirstTurnPrompt,
  buildSessionIntro,
  createSessionId,
  FleetError,
  type IntroMember,
  normalizeProjectPath,
  type ProjectRecord,
  pickColorIndex,
  projectKeyOf,
  projectNameOf,
  type SessionRecord,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { type StartTurnResult, startTurn } from "./turns.js";

/**
 * 建会话的公共步骤，单建一条（create.ts）和一次建齐一个组（group.ts）都用：
 * 认 agent、找目录、建项目记录、生成会话记录、拼开场、开第一轮。
 */

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ID_ATTEMPTS = 50;

export interface SessionDraft {
  agent: string;
  name: string;
  role: string;
  description: string;
  groupName: string;
  workflow: string;
  projectKey: string;
  cwd: string;
  model: string | null;
  /** 发起者环境里的变量，只留下这个 agent 描述里列的存档变量 */
  agentEnv: Readonly<Record<string, string>>;
  extraArgs: readonly string[];
}

/** 认 agent；不认识（重读描述文件后也没有）抛 invalid_request，列出能用的。 */
export async function requireAgent(ctx: SessionsContext, agentId: string): Promise<AgentSpec> {
  const driver = await ctx.driverFor(agentId);
  const spec = ctx.agents.catalog().find(agentId);
  if (spec === null || driver === undefined) {
    const known = ctx.agents
      .catalog()
      .list()
      .map((agent) => agent.id)
      .join("、");
    throw new FleetError("invalid_request", `不认识的 agent：${agentId}；能用的有 ${known}`);
  }
  return spec;
}

/** 落库之前先查用到的工具在这个目录能不能用，避免建出打不开的会话。 */
export async function preflightAgent(
  ctx: SessionsContext,
  agentId: string,
  cwd: string,
): Promise<void> {
  await ctx.drivers.get(agentId)?.preflight?.(cwd);
}

/** 归一化项目目录和工作目录，工作目录必须存在。 */
export async function resolveDirs(
  ctx: SessionsContext,
  projectPath: string,
  cwd: string,
): Promise<{ projectPath: string; cwd: string }> {
  const platform = ctx.deps.platform;
  const result = {
    projectPath: normalizeProjectPath(projectPath, platform),
    cwd: normalizeProjectPath(cwd, platform),
  };
  try {
    if ((await stat(result.cwd)).isDirectory()) {
      return result;
    }
  } catch {
    // 落到下面统一报错
  }
  throw new FleetError("invalid_request", `工作目录不存在：${result.cwd}`);
}

/** 项目记录：已有就用，没有就生成一份（调用方在事务里插入）。 */
export function projectFor(
  ctx: SessionsContext,
  projectPath: string,
  nowMs: number,
): { record: ProjectRecord; isNew: boolean } {
  const { repos, platform } = ctx.deps;
  const key = projectKeyOf(projectPath, platform);
  const existing = repos.projects.get(key);
  if (existing !== null) {
    return { record: existing, isNew: false };
  }
  return {
    isNew: true,
    record: {
      key,
      path: projectPath,
      name: projectNameOf(projectPath),
      colorIndex: pickColorIndex(
        repos.projects.colorIndicesInUse(new Date(nowMs - SEVEN_DAYS_MS).toISOString()),
        key,
      ),
      createdAt: new Date(nowMs).toISOString(),
    },
  };
}

export function uniqueSessionId(taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
    const id = createSessionId();
    if (!taken.has(id)) {
      return id;
    }
  }
  throw new FleetError("internal", "生成会话编号失败");
}

/** 由草稿生成会话记录：编号、工具里的会话编号（自己生成的那种 agent）、存档变量只留描述里列的。 */
export function sessionFromDraft(
  draft: SessionDraft,
  id: string,
  spec: AgentSpec,
  nowIso: string,
): SessionRecord {
  const agentEnv: Record<string, string> = {};
  if (spec.kind === "cli") {
    for (const key of spec.archiveEnv) {
      const value = draft.agentEnv[key];
      if (value !== undefined && value !== "") {
        agentEnv[key] = value;
      }
    }
  }
  return {
    id,
    name: draft.name,
    role: draft.role,
    description: draft.description,
    groupName: draft.groupName,
    workflow: draft.workflow,
    projectKey: draft.projectKey,
    agent: spec.id,
    agentRef: spec.kind === "cli" && spec.sessionRef === "generated" ? randomUUID() : null,
    cwd: draft.cwd,
    model: draft.model,
    agentEnv,
    extraArgs: spec.kind === "cli" ? [...draft.extraArgs] : [],
    origin: "created",
    createdAt: nowIso,
    removedAt: null,
    latestTurnSeq: 0,
  };
}

/** 同组的其他会话（没移出名册的），给开场里的「同组还有」用。 */
export function groupMembersOf(ctx: SessionsContext, session: SessionRecord): IntroMember[] {
  if (session.groupName === "") {
    return [];
  }
  return ctx.deps.repos.sessions
    .list({ projectKey: session.projectKey, groupName: session.groupName, includeRemoved: false })
    .filter((other) => other.id !== session.id)
    .map((other) => ({
      name: other.name,
      id: other.id,
      role: other.role,
      agentLabel: ctx.agents.catalog().find(other.agent)?.label ?? other.agent,
    }));
}

/**
 * 拼开场（W3.3「装角色」）并开第一轮：有角色文件就带职责，组有工作流就带工作流原文，再带同组有谁。
 * 第一轮没能开起来就把会话移出名册，返回原因；开起来了返回 null。
 */
export async function startFirstTurn(
  ctx: SessionsContext,
  session: SessionRecord,
  firstEnvelope: string | null,
  messageIds: readonly number[],
): Promise<string | null> {
  const role = session.role === "" ? null : await ctx.roles.role(session.role);
  const workflow = session.workflow === "" ? null : await ctx.roles.workflow(session.workflow);
  const intro = buildSessionIntro({
    name: session.name,
    id: session.id,
    role: session.role,
    groupName: session.groupName,
    cli: ctx.deps.cliCommand(),
    duty: role?.duty ?? null,
    workflow: workflow?.text ?? null,
    members: groupMembersOf(ctx, session),
  });
  const result: StartTurnResult | null = await startTurn(
    ctx,
    session,
    buildFirstTurnPrompt(intro, firstEnvelope),
    messageIds,
    true,
  );
  if (result === null) {
    return "刚建的会话找不到了";
  }
  if (result.startError !== null) {
    ctx.deps.repos.sessions.update(session.id, { removedAt: new Date(ctx.now()).toISOString() });
    return result.startError;
  }
  return null;
}
