import { isWorkerId } from "../domain/ids.js";
import { isSessionId } from "./ids.js";

/** 会话名字最长几个字符。 */
export const SESSION_NAME_MAX_CHARS = 40;

/** 用户发消息时的发送者显示名，会话不能叫这个。 */
export const USER_SENDER_NAME = "用户";

export interface DefaultNameInput {
  role: string;
  groupName: string;
  sessionId: string;
}

/**
 * 默认名字（需求 W1.1）：有角色有组是「角色-组名」，只有角色就是角色名，
 * 只有组是「会话-组名」，都没有是「会话-编号」。名字里的空白换成短横，保证命令行好敲。
 */
export function defaultSessionName(input: DefaultNameInput): string {
  const role = squash(input.role);
  const group = squash(input.groupName);
  if (role !== "" && group !== "") {
    return `${role}-${group}`;
  }
  if (role !== "") {
    return role;
  }
  if (group !== "") {
    return `会话-${group}`;
  }
  return `会话-${input.sessionId}`;
}

/** 名字已被占用时依次试 名字-2、名字-3……，返回第一个没被占用的。 */
export function uniqueSessionName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}

/**
 * 校验名字，合法返回 null，不合法返回给人看的原因。
 * 名字是发消息的地址，所以不能有空白、不能长得像会话或苦工编号、不能和「用户」撞。
 * 方括号和「·」是消息开头「[名字 · 编号]」的分隔符，名字里也不许有。
 */
export function validateSessionName(name: string): string | null {
  if (name.length === 0) {
    return "名字不能为空";
  }
  if ([...name].length > SESSION_NAME_MAX_CHARS) {
    return `名字最长 ${SESSION_NAME_MAX_CHARS} 个字`;
  }
  if (/\s/.test(name)) {
    return "名字里不能有空格或换行";
  }
  if (name.startsWith("-")) {
    return "名字不能以「-」开头（会被当成命令行选项）";
  }
  if (/[[\]·]/.test(name)) {
    return "名字里不能有方括号或「·」";
  }
  if (isSessionId(name.toLowerCase()) || isWorkerId(name.toLowerCase())) {
    return "名字不能长得像编号";
  }
  if (name === USER_SENDER_NAME) {
    return `「${USER_SENDER_NAME}」留给用户发消息时用`;
  }
  return null;
}

function squash(text: string): string {
  return text.trim().replace(/\s+/g, "-");
}
