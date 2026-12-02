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
}

/** 按描述拼出这一轮的参数（不含可执行文件本身）。 */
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
  const modelArgs = input.model === null ? [] : spec.modelArgs;
  return [...modelArgs, ...templates].map((token) => renderTemplate(token, values));
}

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
