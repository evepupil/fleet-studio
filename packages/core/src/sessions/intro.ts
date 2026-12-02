import { USER_SENDER_NAME } from "./naming.js";

/**
 * fleet 新建会话时，第一句话前面加的一小段：它在名册里叫什么、查名册和发消息两条命令怎么写。
 * 只讲用法，不讲怎么干活（职责和工作流是第九节 W3「装角色」的事，M9 再加）。
 * 写进第一句话而不是系统提示：人之后在工具里打开接着聊，这段话还在对话记录里。
 */

export interface SessionIntroInput {
  name: string;
  id: string;
  role: string;
  groupName: string;
  /** 会话里调用 fleet 的写法，平时就是 fleet；数据目录不是默认的时候会带上 --home */
  cli: string;
}

export function buildSessionIntro(input: SessionIntroInput): string {
  const facts = [`名字「${input.name}」`, `编号 ${input.id}`];
  if (input.role !== "") {
    facts.push(`角色「${input.role}」`);
  }
  if (input.groupName !== "") {
    facts.push(`组「${input.groupName}」`);
  }
  return [
    `（fleet）你登记在 fleet 会话名册里：${facts.join("，")}。`,
    `看名册里有谁：${input.cli} sessions`,
    `给别的会话发消息：${input.cli} send --from ${input.id} <名字或编号> "<内容>"`,
    `别的会话发给你的消息以「[发送者名字 · 编号]」开头，用户发的以「[${USER_SENDER_NAME}]」开头。`,
  ].join("\n");
}

/** 第一轮的全文：开场一段，加上发起者给的第一句话（可以没有）。 */
export function buildFirstTurnPrompt(intro: string, firstMessage: string | null): string {
  if (firstMessage === null || firstMessage.trim() === "") {
    return intro;
  }
  return `${intro}\n\n${firstMessage}`;
}
