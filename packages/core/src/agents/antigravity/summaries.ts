/**
 * 读反重力桌面端内部接口 GetAllCascadeTrajectories 的返回（2026-12-02 实测）：
 * `{ trajectorySummaries: { <对话号>: { status, stepCount, latestExecutorTerminationReason, ... } } }`。
 * status 见过 CASCADE_RUN_STATUS_IDLE、_RUNNING；二进制里还有 _BUSY、_CANCELING。
 * 一次调用拿到全部对话（约 300KB / 200 条），比逐条取完整记录（一条就几百 KB）便宜得多。
 */

export interface ConversationState {
  /** idle：空闲；running：在跑（含 BUSY、CANCELING） */
  status: "idle" | "running";
  /** 对话里已有的步数 */
  stepCount: number;
  /** 上一次一轮为什么停，例如 EXECUTOR_TERMINATION_REASON_NO_TOOL_CALL、_USER_CANCELED；没有为 null */
  terminationReason: string | null;
}

/** 读不懂的条目跳过；整段读不懂返回空表。 */
export function parseTrajectorySummaries(value: unknown): Map<string, ConversationState> {
  const result = new Map<string, ConversationState>();
  if (!isObject(value)) {
    return result;
  }
  const holder: { trajectorySummaries?: unknown } = value;
  const summaries = holder.trajectorySummaries;
  if (!isObject(summaries)) {
    return result;
  }
  for (const [conversationId, summary] of Object.entries(summaries)) {
    if (!isObject(summary)) {
      continue;
    }
    const shape: SummaryShape = summary;
    const status = shape.status;
    const steps = shape.stepCount;
    const reason = shape.latestExecutorTerminationReason;
    result.set(conversationId, {
      status: status === "CASCADE_RUN_STATUS_IDLE" || status === undefined ? "idle" : "running",
      stepCount: typeof steps === "number" && Number.isFinite(steps) ? steps : 0,
      terminationReason: typeof reason === "string" ? reason : null,
    });
  }
  return result;
}

interface SummaryShape {
  status?: unknown;
  stepCount?: unknown;
  latestExecutorTerminationReason?: unknown;
}

/** 叫停之后的停止原因。 */
export const USER_CANCELED_REASON = "EXECUTOR_TERMINATION_REASON_USER_CANCELED";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
