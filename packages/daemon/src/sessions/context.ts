import type { RoleStore } from "./roleStore.js";
import type { AgentDriver, DriverTurn, SessionsDeps } from "./types.js";

/** 会话这一块各文件共用的运行状态。 */
export interface SessionsContext {
  readonly deps: SessionsDeps;
  readonly now: () => number;
  readonly drivers: ReadonlyMap<string, AgentDriver>;
  /** 角色文件和工作流文件 */
  readonly roles: RoleStore;
  /** 正在跟踪的轮次：轮次编号 → 所属会话和跟踪句柄 */
  readonly active: Map<string, { sessionId: string; handle: DriverTurn }>;
  /** 正在开第一轮或正在开新一轮、还没进 active 的会话；送达泵把它们当作在忙 */
  readonly starting: Set<string>;
  /** 跑一遍送达泵；返回这一遍跑完的时刻 */
  pump(): Promise<void>;
}

/** 某会话正在跟踪的那一轮的编号；没有为 null。 */
export function activeTurnOf(ctx: SessionsContext, sessionId: string): string | null {
  for (const [turnId, entry] of ctx.active) {
    if (entry.sessionId === sessionId) {
      return turnId;
    }
  }
  return null;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type { AgentDriver };
