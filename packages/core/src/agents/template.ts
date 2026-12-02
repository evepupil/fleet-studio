import { FleetError } from "../domain/errors.js";
import type { SessionRecord } from "../sessions/records.js";
import {
  AGENT_TEMPLATE_KEYS,
  type AgentSpec,
  type AgentTemplateKey,
  type AgentTemplateValues,
  type CliAgentSpec,
} from "./types.js";

const PLACEHOLDER = /\{([a-zA-Z]+)\}/g;

function isTemplateKey(value: string): value is AgentTemplateKey {
  const keys: readonly string[] = AGENT_TEMPLATE_KEYS;
  return keys.includes(value);
}

/** 把模板里的 {占位符} 换成值。用到了没给值的占位符算描述写错了，抛 internal。 */
export function renderTemplate(template: string, values: AgentTemplateValues): string {
  return template.replace(PLACEHOLDER, (whole, key: string) => {
    if (!isTemplateKey(key)) {
      throw new FleetError("internal", `agent 描述里有不认识的占位符：${whole}`);
    }
    const value = values[key];
    if (value === undefined) {
      throw new FleetError("internal", `agent 描述里的占位符 ${whole} 没有值`);
    }
    return value;
  });
}

export interface CliTurnArgsInput {
  /** 第一轮（新建会话）还是之后的送话 */
  isFirst: boolean;
  sessionRef: string | null;
  name: string;
  prompt: string;
  model: string | null;
  cwd: string;
  /** 每一轮额外加的启动参数（配置里按 agent 的 + 会话自己的），原样放进去，不替换占位符 */
  extraArgs?: readonly string[];
}

/**
 * 按描述拼出这一轮的参数（不含可执行文件本身）。模板里单独一个 "{modelArgs}" / "{extraArgs}"
 * 展开成那一组参数（有的工具要求选项写在子命令后面）；模板里没有这两个位置时放在最前面。
 */
export function buildCliTurnArgs(spec: CliAgentSpec, input: CliTurnArgsInput): string[] {
  const values: AgentTemplateValues = {
    name: input.name,
    prompt: input.prompt,
    cwd: input.cwd,
  };
  if (input.sessionRef !== null) {
    values.sessionRef = input.sessionRef;
  }
  if (input.model !== null) {
    values.model = input.model;
  }
  const templates = input.isFirst ? spec.createArgs : spec.resumeArgs;
  const modelArgs =
    input.model === null ? [] : spec.modelArgs.map((token) => renderTemplate(token, values));
  const extraArgs = [...(input.extraArgs ?? [])];
  const args: string[] = [];
  if (!templates.includes(EXTRA_SLOT)) {
    args.push(...extraArgs);
  }
  if (!templates.includes(MODEL_SLOT)) {
    args.push(...modelArgs);
  }
  for (const token of templates) {
    if (token === MODEL_SLOT) {
      args.push(...modelArgs);
    } else if (token === EXTRA_SLOT) {
      args.push(...extraArgs);
    } else {
      args.push(renderTemplate(token, values));
    }
  }
  return args;
}

const MODEL_SLOT = "{modelArgs}";
const EXTRA_SLOT = "{extraArgs}";

/**
 * 人接着聊的办法（需求 W1、13.9）。会话带着存档环境变量时一并写出来，
 * 不然人在默认存档里找不到这条会话。
 */
export function renderOpenHint(spec: AgentSpec, session: SessionRecord): string {
  if (session.agentRef === null) {
    return "会话还没建好，稍后再看";
  }
  const hint = renderTemplate(spec.openHint, {
    sessionRef: session.agentRef,
    name: session.name,
    cwd: session.cwd,
  });
  const envParts = Object.entries(session.agentEnv).map(([key, value]) => `${key}=${value}`);
  if (envParts.length === 0) {
    return hint;
  }
  return `${hint}（环境变量 ${envParts.join("，")}）`;
}
