import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import {
  buildFirstTurnPrompt,
  buildSessionIntro,
  type CreateSessionRequest,
  createSessionId,
  defaultSessionName,
  FleetError,
  findAgent,
  formatEnvelope,
  listAgents,
  normalizeProjectPath,
  type ProjectRecord,
  pickColorIndex,
  projectKeyOf,
  projectNameOf,
  resolveSender,
  type SessionRecord,
  uniqueSessionName,
  validateSessionName,
} from "@fleet/core";
import type { SessionsContext } from "./context.js";
import { assertMessageFits } from "./send.js";
import { startTurn } from "./turns.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ID_ATTEMPTS = 50;

/**
 * 新建一条会话（需求 W1、W4）：在指定的 agent 里建好、起好名字、登记进名册，第一轮送进去开场那段话
 * （它叫什么、编号、查名册和发消息怎么写）和发起者给的第一句话。第一句话按消息留底，带着发送者。
 * 第一轮没能开起来（工具没装、桌面端没开……）就把它移出名册并报错，不留一条打不开的会话。
 */
export async function createSession(
  ctx: SessionsContext,
  request: CreateSessionRequest,
): Promise<SessionRecord> {
  const { repos } = ctx.deps;
  const spec = findAgent(request.agent);
  if (spec === null || !ctx.drivers.has(request.agent)) {
    const known = listAgents()
      .map((agent) => agent.id)
      .join("、");
    throw new FleetError("invalid_request", `不认识的 agent：${request.agent}；能用的有 ${known}`);
  }

  const platform = ctx.deps.platform;
  const projectPath = normalizeProjectPath(request.projectPath, platform);
  const cwd = normalizeProjectPath(request.cwd, platform);
  await assertDirectory(cwd);

  const all = repos.sessions.listAll();
  if (request.firstMessage !== undefined) {
    assertMessageFits(request.firstMessage);
  }
  // 第一句话按消息留底，发送者必须说清楚：不给线索就当用户，正是要避免的错。
  if (request.firstMessage !== undefined && request.from === undefined) {
    throw new FleetError("invalid_request", "带第一句话时要说明发送者（from）");
  }
  const sender =
    request.firstMessage === undefined || request.from === undefined
      ? null
      : resolveSender(request.from, all);
  if (sender?.kind === "error") {
    throw new FleetError("invalid_request", sender.message);
  }

  const nowMs = ctx.now();
  const now = new Date(nowMs).toISOString();
  const project = ensureProject(ctx, projectPath, nowMs);
  const id = uniqueSessionId(new Set(all.map((session) => session.id)));
  const activeNames = new Set(all.filter((s) => s.removedAt === null).map((s) => s.name));
  const name = pickName(request, id, activeNames);

  const archiveNames = spec.kind === "cli" ? spec.archiveEnv : [];
  const agentEnv: Record<string, string> = {};
  for (const key of archiveNames) {
    const value = request.agentEnv[key];
    if (value !== undefined && value !== "") {
      agentEnv[key] = value;
    }
  }

  const session: SessionRecord = {
    id,
    name,
    role: request.role,
    description: request.description,
    groupName: request.groupName,
    projectKey: project.record.key,
    agent: spec.id,
    agentRef: spec.kind === "cli" && spec.sessionRef === "generated" ? randomUUID() : null,
    cwd,
    model: request.model ?? null,
    agentEnv,
    extraArgs: spec.kind === "cli" ? request.extraArgs : [],
    origin: "created",
    createdAt: now,
    removedAt: null,
    latestTurnSeq: 0,
  };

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

  const intro = buildSessionIntro({
    name,
    id,
    role: session.role,
    groupName: session.groupName,
    cli: ctx.deps.cliCommand(),
  });
  const envelope =
    messageId === null || request.firstMessage === undefined
      ? null
      : formatEnvelope(
          sender?.kind === "session" ? { name: sender.session.name, id: sender.session.id } : null,
          request.firstMessage,
        );
  const result = await startTurn(
    ctx,
    session,
    buildFirstTurnPrompt(intro, envelope),
    messageId === null ? [] : [messageId],
    true,
  );
  if (result === null) {
    throw new FleetError("internal", "刚建的会话找不到了");
  }
  if (result.startError !== null) {
    repos.sessions.update(id, { removedAt: new Date(ctx.now()).toISOString() });
    throw new FleetError("runtime_unavailable", `建不起来：${result.startError}`);
  }
  return repos.sessions.get(id) ?? session;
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

function uniqueSessionId(taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
    const id = createSessionId();
    if (!taken.has(id)) {
      return id;
    }
  }
  throw new FleetError("internal", "生成会话编号失败");
}

function ensureProject(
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

async function assertDirectory(path: string): Promise<void> {
  try {
    if ((await stat(path)).isDirectory()) {
      return;
    }
  } catch {
    // 落到下面统一报错
  }
  throw new FleetError("invalid_request", `工作目录不存在：${path}`);
}
