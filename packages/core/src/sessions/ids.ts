import { WORKER_ID_ALPHABET } from "../domain/ids.js";

/**
 * 会话编号和轮次编号。会话编号是 s + 4 个字母表字符（例如 s3f9k），
 * 比苦工编号（w + 5 个）短一位、开头不同，两者在 fleet send 里不会混。
 */

const SESSION_ID_SUFFIX_LENGTH = 4;
const SESSION_ID_PATTERN = new RegExp(`^s[${WORKER_ID_ALPHABET}]{${SESSION_ID_SUFFIX_LENGTH}}$`);

export function createSessionId(random: () => number = Math.random): string {
  let suffix = "";
  for (let i = 0; i < SESSION_ID_SUFFIX_LENGTH; i++) {
    const index = Math.floor(random() * WORKER_ID_ALPHABET.length);
    suffix += WORKER_ID_ALPHABET.charAt(index);
  }
  return `s${suffix}`;
}

export function isSessionId(value: string): boolean {
  return SESSION_ID_PATTERN.test(value);
}

/** 轮次编号 = 会话编号 + 序号，例如 s3f9k.2。 */
export function turnIdOf(sessionId: string, seq: number): string {
  return `${sessionId}.${seq}`;
}
