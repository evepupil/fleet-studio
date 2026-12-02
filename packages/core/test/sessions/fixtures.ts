import type { SessionRecord } from "../../src/sessions/records.js";

export function session(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: "s2222",
    name: "开发-视频",
    role: "开发",
    description: "",
    groupName: "视频",
    projectKey: "p",
    agent: "claude-code",
    agentRef: null,
    cwd: "/work",
    model: null,
    agentEnv: {},
    extraArgs: [],
    origin: "created",
    createdAt: "2026-12-01T00:00:00Z",
    removedAt: null,
    latestTurnSeq: 0,
    workflow: "",
    ...overrides,
  };
}
