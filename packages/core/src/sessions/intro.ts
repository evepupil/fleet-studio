import { USER_SENDER_NAME } from "./naming.js";

/**
 * fleet 新建会话时，第一句话前面加的一段开场（需求 W3.3「装角色」）：
 * 它在名册里叫什么；有角色文件就带上自己的职责；在组里就带上这个组的工作流和同组有谁；
 * 最后是查名册和发消息两条命令怎么写。之后找谁、说什么，会话自己定。
 * 写进第一句话而不是系统提示：人之后在工具里打开接着聊，这段话还在对话记录里。
 */

export interface IntroMember {
  name: string;
  id: string;
  role: string;
  /** 给人看的 agent 名，例如 Claude Code */
  agentLabel: string;
}

export interface SessionIntroInput {
  name: string;
  id: string;
  role: string;
  groupName: string;
  /** 会话里调用 fleet 的写法，平时就是 fleet；数据目录不是默认的时候会带上 --home */
  cli: string;
  /** 角色文件里的职责说明；没有角色文件为 null */
  duty?: string | null;
  /** 这个组的工作流原文；不在组里或组没有工作流为 null */
  workflow?: string | null;
  /** 同组的其他会话（不含自己） */
  members?: readonly IntroMember[];
}

export function buildSessionIntro(input: SessionIntroInput): string {
  const facts = [`名字「${input.name}」`, `编号 ${input.id}`];
  if (input.role !== "") {
    facts.push(`角色「${input.role}」`);
  }
  if (input.groupName !== "") {
    facts.push(`组「${input.groupName}」`);
  }
  const parts = [`（fleet）你登记在 fleet 会话名册里：${facts.join("，")}。`];
  const duty = input.duty?.trim() ?? "";
  if (duty !== "") {
    parts.push(`你的职责：\n${duty}`);
  }
  const workflow = input.workflow?.trim() ?? "";
  if (workflow !== "") {
    parts.push(`这个组的工作流：\n${workflow}`);
  }
  const members = input.members ?? [];
  if (members.length > 0) {
    const lines = members.map(
      (member) =>
        `- ${member.name}（${member.id}）：${member.role === "" ? "没有角色" : member.role}，${member.agentLabel}`,
    );
    parts.push(`同组还有：\n${lines.join("\n")}`);
  }
  parts.push(
    [
      `看名册里有谁：${input.cli} sessions`,
      `给别的会话发消息：${input.cli} send --from ${input.id} <名字或编号> "<内容>"`,
      `别的会话发给你的消息以「[发送者名字 · 编号]」开头，用户发的以「[${USER_SENDER_NAME}]」开头。`,
    ].join("\n"),
  );
  return parts.join("\n\n");
}

/** 在后台挂着等消息的完整命令。 */
export function inboxWaitCommand(cli: string, id: string): string {
  return `${cli} inbox --wait --from ${id}`;
}

/**
 * 手动开、再登记进来的会话多一段：人开着交互窗口时 fleet 送不进去，会话可以在后台挂一条
 * 等消息的命令，有消息它打印出来就退出，工具会因此把会话叫起来（Claude Code 的后台命令就是这样）。
 */
export function buildInboxHint(cli: string, id: string): string {
  return [
    "你开在交互窗口里时，fleet 没法直接把消息送进来。想及时收到：",
    `在后台运行 ${inboxWaitCommand(cli, id)}（例如 Claude Code 的后台命令）。`,
    "有消息时它会打印出来然后退出；你处理完要继续等，就再这样挂一次。",
  ].join("\n");
}

/**
 * 没有第一句话时接在开场后面，只交代现状。M9 实测：不说的话，新建的会话第一轮会自己去翻工作区、
 * 找派活的会话要规格，在大仓库和贵模型上这一轮很贵，派活的会话也被提前叫醒一次。
 */
export const NO_TASK_YET = "现在还没有交给你的任务。";

/** 第一轮的全文：开场一段，加上发起者给的第一句话；没有第一句话时说明还没有任务。 */
export function buildFirstTurnPrompt(intro: string, firstMessage: string | null): string {
  if (firstMessage === null || firstMessage.trim() === "") {
    return `${intro}\n\n${NO_TASK_YET}`;
  }
  return `${intro}\n\n${firstMessage}`;
}
