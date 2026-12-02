import type { AgentSpec } from "./types.js";

/**
 * 能接的全部 agent：写在代码里的（反重力桌面端）加上从描述文件读到的命令行类。
 * 服务启动时组装一份；命令行从 GET /api/agents 拿同样的信息。
 */
export interface AgentCatalog {
  /** 按编号取；不认识返回 null */
  find(id: string): AgentSpec | null;
  list(): readonly AgentSpec[];
  /** 各家在会话里跑命令时自带的身份环境变量（认发送者用） */
  identityEnvs(): Array<{ agent: string; env: string }>;
  /**
   * 说明「命令是在某个 agent 的会话里跑的」的环境变量名，全部 agent 合在一起。
   * AI_AGENT 是一些工具通用的标记（Claude Code 也会设）。
   */
  markerEnvs(): string[];
}

/** 同编号时排在后面的盖过前面的（用户的描述文件盖过仓库自带的）。 */
export function createAgentCatalog(specs: readonly AgentSpec[]): AgentCatalog {
  const byId = new Map<string, AgentSpec>();
  for (const spec of specs) {
    byId.set(spec.id, spec);
  }
  const list = [...byId.values()];
  return {
    find(id: string): AgentSpec | null {
      return byId.get(id) ?? null;
    },
    list(): readonly AgentSpec[] {
      return list;
    },
    identityEnvs(): Array<{ agent: string; env: string }> {
      const result: Array<{ agent: string; env: string }> = [];
      for (const agent of list) {
        if (agent.identityEnv !== null) {
          result.push({ agent: agent.id, env: agent.identityEnv });
        }
      }
      return result;
    },
    markerEnvs(): string[] {
      const names = new Set<string>(["AI_AGENT"]);
      for (const agent of list) {
        for (const name of agent.markerEnv) {
          names.add(name);
        }
      }
      return [...names];
    },
  };
}
