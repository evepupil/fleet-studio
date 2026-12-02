import {
  findAgent,
  type MessageParty,
  type MessageRecord,
  type MessageView,
  type ProjectRecord,
  type SessionRecord,
  type SessionState,
  type SessionView,
  type TurnRecord,
  type TurnView,
} from "@fleet/core";
import type { ProbeState } from "./types.js";

/**
 * 把名册、轮次、消息的记录拼成接口返回的样子。项目名、组、角色这些「给人看」的信息在这里补上，
 * 消息原话不动。
 */

export interface ViewLookups {
  projects: ReadonlyMap<string, ProjectRecord>;
  sessions: ReadonlyMap<string, SessionRecord>;
}

export function toTurnView(turn: TurnRecord): TurnView {
  return {
    id: turn.id,
    seq: turn.seq,
    status: turn.status,
    startedAt: turn.startedAt,
    endedAt: turn.endedAt,
    finalText: turn.finalText,
    errorMessage: turn.errorMessage,
    usage: turn.usage,
  };
}

export interface SessionViewInput {
  session: SessionRecord;
  project: ProjectRecord | undefined;
  /** fleet 正在跟它的一轮 */
  fleetBusy: boolean;
  /** 工具报告的情况；没问或问不到为 undefined */
  probe: ProbeState | undefined;
  queuedCount: number;
  lastTurn: TurnRecord | null;
}

export function toSessionView(input: SessionViewInput): SessionView {
  const { session, project } = input;
  return {
    id: session.id,
    name: session.name,
    role: session.role,
    description: session.description,
    groupName: session.groupName,
    workflow: session.workflow,
    projectKey: session.projectKey,
    projectName: project?.name ?? session.projectKey,
    projectPath: project?.path ?? session.projectKey,
    agent: session.agent,
    agentLabel: findAgent(session.agent)?.label ?? session.agent,
    agentRef: session.agentRef,
    cwd: session.cwd,
    model: session.model,
    origin: session.origin,
    createdAt: session.createdAt,
    removedAt: session.removedAt,
    state: stateOf(input.fleetBusy, input.probe),
    queuedCount: input.queuedCount,
    lastTurn: input.lastTurn === null ? null : toTurnView(input.lastTurn),
  };
}

function stateOf(fleetBusy: boolean, probe: ProbeState | undefined): SessionState {
  if (fleetBusy || probe === "busy") {
    return "busy";
  }
  if (probe === "unavailable") {
    return "unknown";
  }
  return "idle";
}

export function toMessageView(message: MessageRecord, lookups: ViewLookups): MessageView {
  return {
    id: message.id,
    createdAt: message.createdAt,
    status: message.status,
    deliveredAt: message.deliveredAt,
    error: message.error,
    from: message.fromSessionId === null ? null : partyOf(message.fromSessionId, lookups),
    to: partyOf(message.toSessionId, lookups),
    content: message.content,
    turnId: message.turnId,
  };
}

function partyOf(sessionId: string, lookups: ViewLookups): MessageParty {
  const session = lookups.sessions.get(sessionId);
  if (session === undefined) {
    return {
      id: sessionId,
      name: sessionId,
      role: "",
      groupName: "",
      projectName: "",
      agent: "",
      removed: true,
    };
  }
  return {
    id: session.id,
    name: session.name,
    role: session.role,
    groupName: session.groupName,
    projectName: lookups.projects.get(session.projectKey)?.name ?? session.projectKey,
    agent: session.agent,
    removed: session.removedAt !== null,
  };
}
