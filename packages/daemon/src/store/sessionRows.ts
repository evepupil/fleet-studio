import {
  FleetError,
  MESSAGE_STATUSES,
  type MessageRecord,
  SESSION_ORIGINS,
  type SessionRecord,
  TURN_STATUSES,
  type TurnRecord,
  type Usage,
} from "@fleet/core";
import {
  readEnum,
  readInteger,
  readNullableEnum,
  readNullableInteger,
  readNullableString,
  readString,
  readUsage,
} from "./rowMappers.js";

/**
 * 第四版三张表（sessions、session_turns、messages）的行和记录互转。
 * 和 rowMappers.ts 一样逐列收窄，读到不合法的值说明库被外部改坏了，抛 internal。
 */

const KILLED_BY_STOP = ["stop"] as const;

export function mapSessionRow(row: Record<string, unknown>): SessionRecord {
  return {
    id: readString(row, "id", "sessions"),
    name: readString(row, "name", "sessions"),
    role: readString(row, "role", "sessions"),
    description: readString(row, "description", "sessions"),
    groupName: readString(row, "group_name", "sessions"),
    workflow: readString(row, "workflow", "sessions"),
    projectKey: readString(row, "project_key", "sessions"),
    agent: readString(row, "agent", "sessions"),
    agentRef: readNullableString(row, "agent_ref", "sessions"),
    cwd: readString(row, "cwd", "sessions"),
    model: readNullableString(row, "model", "sessions"),
    agentEnv: readStringRecord(readString(row, "agent_env_json", "sessions"), "agent_env_json"),
    extraArgs: readStringArray(readString(row, "extra_args_json", "sessions"), "extra_args_json"),
    origin: readEnum(row, "origin", "sessions", SESSION_ORIGINS),
    createdAt: readString(row, "created_at", "sessions"),
    removedAt: readNullableString(row, "removed_at", "sessions"),
    latestTurnSeq: readInteger(row, "latest_turn_seq", "sessions"),
  };
}

export function mapTurnRow(row: Record<string, unknown>): TurnRecord {
  return {
    id: readString(row, "id", "session_turns"),
    sessionId: readString(row, "session_id", "session_turns"),
    seq: readInteger(row, "seq", "session_turns"),
    prompt: readString(row, "prompt", "session_turns"),
    status: readEnum(row, "status", "session_turns", TURN_STATUSES),
    startedAt: readString(row, "started_at", "session_turns"),
    endedAt: readNullableString(row, "ended_at", "session_turns"),
    pid: readNullableInteger(row, "pid", "session_turns"),
    processImage: readNullableString(row, "process_image", "session_turns"),
    spawnedAt: readNullableString(row, "spawned_at", "session_turns"),
    exitCode: readNullableInteger(row, "exit_code", "session_turns"),
    killedBy: readNullableEnum(row, "killed_by", "session_turns", KILLED_BY_STOP),
    finalText: readNullableString(row, "final_text", "session_turns"),
    usage: readUsage(row, "session_turns"),
    errorMessage: readNullableString(row, "error_message", "session_turns"),
    reportedUsage: readReportedUsage(
      readNullableString(row, "reported_usage_json", "session_turns"),
    ),
    baselineSteps: readNullableInteger(row, "baseline_steps", "session_turns"),
  };
}

export function mapMessageRow(row: Record<string, unknown>): MessageRecord {
  return {
    id: readInteger(row, "id", "messages"),
    fromSessionId: readNullableString(row, "from_session_id", "messages"),
    toSessionId: readString(row, "to_session_id", "messages"),
    content: readString(row, "content", "messages"),
    createdAt: readString(row, "created_at", "messages"),
    status: readEnum(row, "status", "messages", MESSAGE_STATUSES),
    turnId: readNullableString(row, "turn_id", "messages"),
    deliveredAt: readNullableString(row, "delivered_at", "messages"),
    error: readNullableString(row, "error", "messages"),
  };
}

/** 原始累计用量存成 JSON；读不懂按没有处理（只影响下一轮的差值，不让整条记录读不出来）。 */
function readReportedUsage(text: string | null): Usage | null {
  if (text === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const shape: Partial<Record<keyof Usage, unknown>> = value;
    const count = (item: unknown): number =>
      typeof item === "number" && Number.isFinite(item) && item >= 0 ? item : 0;
    return {
      inputTokens: count(shape.inputTokens),
      outputTokens: count(shape.outputTokens),
      cacheReadTokens: count(shape.cacheReadTokens),
      cacheWriteTokens: count(shape.cacheWriteTokens),
      totalTokens: count(shape.totalTokens),
      costUsd: typeof shape.costUsd === "number" ? shape.costUsd : null,
    };
  } catch {
    return null;
  }
}

function readStringRecord(text: string, column: string): Record<string, string> {
  const value = parseJson(text, column);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw corrupted(column, text);
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== "string") {
      throw corrupted(column, text);
    }
    result[key] = item;
  }
  return result;
}

function readStringArray(text: string, column: string): string[] {
  const value = parseJson(text, column);
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw corrupted(column, text);
  }
  return value.map(String);
}

function parseJson(text: string, column: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw corrupted(column, text);
  }
}

function corrupted(column: string, value: string): FleetError {
  return new FleetError("internal", `数据库记录损坏：sessions.${column} = ${value.slice(0, 100)}`);
}
