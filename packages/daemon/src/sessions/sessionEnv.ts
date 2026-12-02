import { type AgentCatalog, FLEET_SESSION_ENV, type SessionRecord } from "@fleet/core";

/**
 * 给会话进程准备环境变量。
 *
 * 服务可能是被某条 agent 会话里的 fleet 命令顺手拉起来的，它的环境里会带着那条会话的标记
 * （CLAUDECODE、CLAUDE_CODE_SESSION_ID、ANTIGRAVITY_* 等，后者还含访问口令）。
 * 去掉哪些由各家描述里的 dropEnv、dropEnvPrefixes 定；工具本身的设置（登录凭据、Git Bash 路径）照常传。
 * 这些原样传下去，新会话里跑的 fleet send 会被认成别的会话，Claude Code 也可能把自己当成嵌套启动，
 * 所以一律去掉，再放上这条会话自己的身份：FLEET_SESSION_ID、FLEET_HOME。
 *
 * 决定存档位置的变量（例如 CLAUDE_CONFIG_DIR）只用名册里这条会话记下的值：
 * 建会话时记下了就用它，没记就删掉，不跟着服务自己的环境走，保证每一轮都续在同一份存档里。
 */
const FLEET_HOME_ENV = "FLEET_HOME";

export function buildSessionEnv(
  base: Readonly<Record<string, string>>,
  session: SessionRecord,
  home: string,
  catalog: AgentCatalog,
): Record<string, string> {
  const env = stripAgentEnv(base, catalog);
  for (const [key, value] of Object.entries(session.agentEnv)) {
    env[key] = value;
  }
  env[FLEET_SESSION_ENV] = session.id;
  env[FLEET_HOME_ENV] = home;
  return env;
}

/** 去掉各家 agent 给自己会话设的标记、身份和存档变量（见上面的说明）。 */
export function stripAgentEnv(
  base: Readonly<Record<string, string>>,
  catalog: AgentCatalog,
): Record<string, string> {
  const drop = new Set<string>(catalog.markerEnvs().map((name) => name.toUpperCase()));
  drop.add(FLEET_SESSION_ENV);
  const prefixes: string[] = [];
  for (const agent of catalog.list()) {
    if (agent.identityEnv !== null) {
      drop.add(agent.identityEnv.toUpperCase());
    }
    for (const name of agent.dropEnv) {
      drop.add(name.toUpperCase());
    }
    for (const prefix of agent.dropEnvPrefixes) {
      prefixes.push(prefix.toUpperCase());
    }
    if (agent.kind === "cli") {
      for (const name of agent.archiveEnv) {
        drop.add(name.toUpperCase());
      }
    }
  }
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    const upper = key.toUpperCase();
    if (drop.has(upper) || prefixes.some((prefix) => upper.startsWith(prefix))) {
      continue;
    }
    env[key] = value;
  }
  return env;
}

/** 按名字读环境变量，Windows 上不分大小写。 */
export function readEnvVar(
  env: Readonly<Record<string, string>>,
  name: string,
): string | undefined {
  const upper = name.toUpperCase();
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === upper);
  return key === undefined ? undefined : env[key];
}
