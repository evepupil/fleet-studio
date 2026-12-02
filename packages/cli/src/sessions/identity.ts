import {
  agentIdentityEnvs,
  agentMarkerEnvs,
  FLEET_SESSION_ENV,
  findAgent,
  listAgents,
  type SenderHint,
} from "@fleet/core";
import { readEnv } from "../env.js";

/**
 * 替服务收集「是谁在发」的线索（规则在 core 的 sessions/sender.ts）：
 * --from 写了就用它；fleet 拉起的会话进程环境里有 FLEET_SESSION_ID；
 * 各工具在自己的会话里跑命令时自带身份变量（Claude Code 的 CLAUDE_CODE_SESSION_ID、
 * 反重力桌面端的 ANTIGRAVITY_CONVERSATION_ID）。
 * 认不出时，只有人直接在终端里敲的（不在任何工具的会话里、标准输入是终端）才算用户发的。
 */
export function collectSenderHint(
  env: NodeJS.ProcessEnv,
  explicitFrom: string | undefined,
  stdinIsTerminal: boolean,
): SenderHint {
  const agentRefs: Array<{ agent: string; ref: string }> = [];
  for (const { agent, env: name } of agentIdentityEnvs()) {
    const ref = nonEmpty(readEnv(env, name));
    if (ref !== null) {
      agentRefs.push({ agent, ref });
    }
  }
  const insideAgent = agentMarkerEnvs().some((name) => nonEmpty(readEnv(env, name)) !== null);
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
): Record<string, string> {
  const specs = agentId === undefined ? listAgents() : [findAgent(agentId)];
  const result: Record<string, string> = {};
  for (const spec of specs) {
    if (spec === null || spec.kind !== "cli") {
      continue;
    }
    for (const name of spec.archiveEnv) {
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
