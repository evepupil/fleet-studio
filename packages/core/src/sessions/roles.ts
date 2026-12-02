/**
 * 第四版 W3：给长期会话用的角色和工作流（苦工的角色照旧在配置里，和这里无关）。
 *
 * 角色一个文件，文件名就是角色名（例如 设计.md），正文是一段职责说明；
 * 开头可以有一小段 `---` 包起来的设置，写默认用哪个 agent 和模型：
 *
 * ```text
 * ---
 * agent: claude-code
 * model: haiku
 * ---
 * 你负责……
 * ```
 *
 * 工作流一个文件，几句大白话，每句以「角色名：」开头，写这个角色做什么、做完交给谁。
 * 用到哪些角色就从这些开头里读出来，不另写清单；只认有角色文件的名字，
 * 「备注：」「注意：」这类句子照样留在原文里给会话看，不会被当成角色建出会话。
 */

export interface SessionRole {
  name: string;
  /** 默认的 agent 编号；没写为 null */
  agent: string | null;
  /** 默认的模型；没写为 null */
  model: string | null;
  /** 职责说明正文 */
  duty: string;
}

export interface Workflow {
  name: string;
  /** 原文（去掉首尾空白） */
  text: string;
  /** 用到的角色，按第一次出现的先后 */
  roles: string[];
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** 读一个角色文件。设置段里认不得的键忽略。 */
export function parseSessionRole(name: string, text: string): SessionRole {
  const body = text.replace(/^﻿/, "");
  const match = FRONT_MATTER.exec(body);
  const settings = match === null ? new Map<string, string>() : parseSettings(match[1] ?? "");
  const duty = (match === null ? body : body.slice(match[0].length)).trim();
  return {
    name,
    agent: nonEmpty(settings.get("agent")),
    model: nonEmpty(settings.get("model")),
    duty,
  };
}

/**
 * 读一个工作流文件：每一行「角色名：……」或「角色名:……」算这个角色的一句。
 * 角色名里不能有空白；行首的列表符号（-、*、数字加点）先去掉再认。
 * 给了 knownRoles 时只认其中的名字（有角色文件的）；不给就凡是这种开头都算。
 */
export function parseWorkflow(
  name: string,
  text: string,
  knownRoles?: ReadonlySet<string>,
): Workflow {
  const roles: string[] = [];
  const cleaned = text.replace(/^﻿/, "").trim();
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^(?:[-*]|\d+[.、])\s*/, "");
    const match = /^([^\s：:]{1,20})[：:]/.exec(line);
    const role = match?.[1];
    if (
      role !== undefined &&
      !roles.includes(role) &&
      (knownRoles === undefined || knownRoles.has(role))
    ) {
      roles.push(role);
    }
  }
  return { name, text: cleaned, roles };
}

function parseSettings(block: string): Map<string, string> {
  const settings = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index <= 0) {
      continue;
    }
    // 值两头的引号去掉：agent: "claude-code" 和 agent: claude-code 一样。
    const value = line
      .slice(index + 1)
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2");
    settings.set(line.slice(0, index).trim().toLowerCase(), value);
  }
  return settings;
}

function nonEmpty(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}
