import { BUILTIN_AGENTS } from "./builtin.js";
import type { AgentSpec } from "./types.js";

/** 按编号取 agent 描述；不认识返回 null。 */
export function findAgent(id: string): AgentSpec | null {
  return BUILTIN_AGENTS.find((agent) => agent.id === id) ?? null;
}

export function listAgents(): readonly AgentSpec[] {
  return BUILTIN_AGENTS;
}

/** 所有 agent 在会话里跑命令时自带的身份环境变量（命令行用它认出发送者是哪条会话）。 */
export function agentIdentityEnvs(): Array<{ agent: string; env: string }> {
  const result: Array<{ agent: string; env: string }> = [];
  for (const agent of BUILTIN_AGENTS) {
    if (agent.identityEnv !== null) {
      result.push({ agent: agent.id, env: agent.identityEnv });
    }
  }
  return result;
}

/**
 * 说明「命令是在某个 agent 的会话里跑的」的环境变量名，全部 agent 合在一起。
 * AI_AGENT 是一些工具通用的标记（Claude Code 也会设）。
 */
export function agentMarkerEnvs(): string[] {
  const names = new Set<string>(["AI_AGENT"]);
  for (const agent of BUILTIN_AGENTS) {
    for (const name of agent.markerEnv) {
      names.add(name);
    }
  }
  return [...names];
}
