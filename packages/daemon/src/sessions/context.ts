import type { AgentStore } from "./agentStore.js";
import type { InboxWaiters } from "./inbox.js";
import type { RoleStore } from "./roleStore.js";
import type { AgentDriver, DriverTurn, SessionsDeps } from "./types.js";

/** 会话这一块各文件共用的运行状态。 */
export interface SessionsContext {
  readonly deps: SessionsDeps;
  readonly now: () => number;
  /** agent 编号 → 驱动；遇到新放进去的描述文件时补上 */
  readonly drivers: Map<string, AgentDriver>;
  /** 能接的 agent */
  readonly agents: AgentStore;
  /** 按编号取驱动；没有时重读一次描述文件再找 */
  driverFor(agentId: string): Promise<AgentDriver | undefined>;
  /** 角色文件和工作流文件 */
  readonly roles: RoleStore;
  /** 正在跟踪的轮次：轮次编号 → 所属会话和跟踪句柄 */
  readonly active: Map<string, { sessionId: string; handle: DriverTurn }>;
  /** 正在开第一轮或正在开新一轮、还没进 active 的会话；送达泵把它们当作在忙 */
  readonly starting: Set<string>;
  /** 正在后台挂着等消息的会话（fleet inbox --wait） */
  readonly inboxWaiters: InboxWaiters;
  /** 跑一遍送达泵；返回这一遍跑完的时刻 */
  pump(): Promise<void>;
  /** 名册、消息、轮次有变化：通知看板的推送 */
  changed(): void;
  /** 和送达泵串着跑一段（等正在跑的那一遍跑完再开始，期间不开新的一遍） */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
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
