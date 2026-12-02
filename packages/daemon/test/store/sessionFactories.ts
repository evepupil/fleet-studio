import type { MessageRecord, SessionRecord, TurnRecord } from "@fleet/core";
import { ZERO_USAGE } from "@fleet/core";
import type { NewMessage } from "../../src/store/types.js";

/** 会话相关三张表的默认记录，测试里只覆盖关心的字段。 */

export function createSessionRecord(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: "s0001",
    name: "开发-视频",
    role: "开发",
    description: "",
    groupName: "视频",
    projectKey: "p1",
    agent: "claude-code",
    agentRef: null,
    cwd: "C:\\code\\demo",
    model: null,
    agentEnv: {},
    extraArgs: [],
    origin: "created",
    createdAt: "2026-01-01T00:00:00.000Z",
    removedAt: null,
    latestTurnSeq: 0,
    workflow: "",
    ...overrides,
  };
}

export function createTurnRecord(overrides: Partial<TurnRecord> = {}): TurnRecord {
  return {
    id: "s0001.1",
    sessionId: "s0001",
    seq: 1,
    prompt: "开场",
    status: "running",
    startedAt: "2026-01-01T00:00:00.000Z",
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
    ...overrides,
  };
}

export function createNewMessage(overrides: Partial<NewMessage> = {}): NewMessage {
  return {
    fromSessionId: null,
    toSessionId: "s1",
    content: "你好",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "queued",
    turnId: null,
    deliveredAt: null,
    error: null,
    ...overrides,
  };
}

export type { MessageRecord };
