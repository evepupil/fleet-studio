import { type AgentView, FLEET_SESSION_ENV, type SenderHint } from "@fleet/core";
import { readEnv } from "../env.js";

/**
 * 替服务收集「是谁在发」的线索（规则在 core 的 sessions/sender.ts）：
 * --from 写了就用它；fleet 拉起的会话进程环境里有 FLEET_SESSION_ID；
 * 各工具在自己的会话里跑命令时自带身份变量（Claude Code 的 CLAUDE_CODE_SESSION_ID、
 * 反重力的 ANTIGRAVITY_CONVERSATION_ID、Codex 的 CODEX_THREAD_ID）。各家用哪个变量由服务的
 * GET /api/agents 告诉命令行（描述文件里写的），命令行不写死。
 * 认不出时，只有人直接在终端里敲的（不在任何工具的会话里、标准输入是终端）才算用户发的。
 */
export function collectSenderHint(
  env: NodeJS.ProcessEnv,
  explicitFrom: string | undefined,
  stdinIsTerminal: boolean,
  agents: readonly AgentView[],
): SenderHint {
  const agentRefs: Array<{ agent: string; ref: string }> = [];
  for (const agent of agents) {
    if (agent.identityEnv === null) {
      continue;
    }
    const ref = nonEmpty(readEnv(env, agent.identityEnv));
    if (ref !== null) {
      agentRefs.push({ agent: agent.id, ref });
    }
  }
  const markers = new Set<string>(["AI_AGENT"]);
  for (const agent of agents) {
    for (const name of agent.markerEnv) {
      markers.add(name);
    }
  }
  const insideAgent = [...markers].some((name) => nonEmpty(readEnv(env, name)) !== null);
  return {
    explicit: nonEmpty(explicitFrom),
    fleetSessionId: nonEmpty(readEnv(env, FLEET_SESSION_ENV)),
    agentRefs,
    insideAgent: insideAgent || !stdinIsTerminal,
  };
}

/**
 * 建会话时，从发起者环境里取决定存档位置的变量（例如 CLAUDE_CONFIG_DIR），之后每一轮都用它。
 * 没指定 agent（由角色文件定）时把各家的都带上，服务按最后选定的 agent 只留它自己的。
 */
export function collectAgentEnv(
  agentId: string | undefined,
  env: NodeJS.ProcessEnv,
  agents: readonly AgentView[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const agent of agents) {
    if (agentId !== undefined && agent.id !== agentId) {
      continue;
    }
    for (const name of agent.archiveEnv) {
      const value = nonEmpty(readEnv(env, name));
      if (value !== null) {
        result[name] = value;
      }
    }
  }
  return result;
}

/** 标准输入是不是终端（人在敲）。测试注入的假输入流没有这个标记，按「不是」处理。 */
export function isTerminal(stream: unknown): boolean {
  if (typeof stream !== "object" || stream === null) {
    return false;
  }
  const shape: { isTTY?: unknown } = stream;
  return shape.isTTY === true;
}

function nonEmpty(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}
