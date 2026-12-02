import { USER_SENDER_NAME } from "./naming.js";
import type { SessionRecord } from "./records.js";
import { resolveSessionRef } from "./resolve.js";

/**
 * 认出谁在发消息。底层会话的话被标成「[用户]」，收到的会话会当成用户的指示，
 * 这是最不该出的错，所以认不出时宁可报错，也不默认记成用户：
 * 只有人直接在终端里敲的命令（不在任何 agent 会话里、标准输入是终端）才算用户发的。
 */

/** fleet 自己拉起会话进程时放进环境里的会话编号。 */
export const FLEET_SESSION_ENV = "FLEET_SESSION_ID";

export interface SenderHint {
  /** --from 写的名字或编号；写「用户」表示明确是用户发的；没写为 null */
  explicit: string | null;
  /** 环境里的 FLEET_SESSION_ID；没有为 null */
  fleetSessionId: string | null;
  /** 工具自带的身份环境变量里读到的会话编号，例如 Claude Code 的 CLAUDE_CODE_SESSION_ID */
  agentRefs: ReadonlyArray<{ agent: string; ref: string }>;
  /** 命令是在某个 agent 的会话里跑的（出现了该工具的标记环境变量），或者标准输入不是终端 */
  insideAgent: boolean;
}

export type SenderResolution =
  | { kind: "user" }
  | { kind: "session"; session: SessionRecord }
  | { kind: "error"; message: string };

const ADD_FROM_HINT = `加 --from <你的名字或编号>；人发的写 --from ${USER_SENDER_NAME}`;

export function resolveSender(
  hint: SenderHint,
  sessions: readonly SessionRecord[],
): SenderResolution {
  if (hint.explicit !== null) {
    return resolveExplicit(hint.explicit, sessions);
  }
  if (hint.fleetSessionId !== null) {
    const session = sessions.find((item) => item.id === hint.fleetSessionId);
    if (session !== undefined) {
      return session.removedAt === null
        ? { kind: "session", session }
        : { kind: "error", message: `你（${session.name}）已移出名册，不能再发消息` };
    }
  }
  for (const { agent, ref } of hint.agentRefs) {
    const session = sessions.find(
      (item) => item.removedAt === null && item.agent === agent && item.agentRef === ref,
    );
    if (session !== undefined) {
      return { kind: "session", session };
    }
  }
  if (hint.fleetSessionId !== null || hint.agentRefs.length > 0 || hint.insideAgent) {
    return { kind: "error", message: `认不出你是名册里的哪条会话。${ADD_FROM_HINT}` };
  }
  return { kind: "user" };
}

function resolveExplicit(text: string, sessions: readonly SessionRecord[]): SenderResolution {
  if (text.trim() === USER_SENDER_NAME) {
    return { kind: "user" };
  }
  const session = resolveSessionRef(text, sessions);
  if (session === null) {
    return { kind: "error", message: `名册里没有「${text}」` };
  }
  if (session.removedAt !== null) {
    return { kind: "error", message: `「${session.name}」已移出名册` };
  }
  return { kind: "session", session };
}
