import type { Usage } from "../domain/usage.js";

/**
 * 第四版：会话名册与互发消息的三种记录（需求设计第十一节 W1、W2）。
 * 会话是某个 agent 工具里的一条对话，登记进名册后有名字、角色、说明；
 * 消息是名册里的会话之间（或用户发给会话）的一句原话；
 * 轮次是 fleet 叫醒会话的一次：把排着的消息送进去，等它这一轮干完。
 */

/** 会话从哪来：fleet 按要求新建的，或用户在工具里手动开、再登记进来的。 */
export const SESSION_ORIGINS = ["created", "registered"] as const;
export type SessionOrigin = (typeof SESSION_ORIGINS)[number];

export interface SessionRecord {
  /** 例如 s3f9k */
  id: string;
  /** 名册里唯一（只在没移出的会话之间比），默认「角色-组名」 */
  name: string;
  /** 角色名，例如「开发」；没有时为空串 */
  role: string;
  /** 一句说明，给人看；没有时为空串 */
  description: string;
  /** 组名，例如「视频」；没有时为空串 */
  groupName: string;
  /** 这个组照哪份工作流配的（工作流文件名，例如「标准」）；没有时为空串 */
  workflow: string;
  projectKey: string;
  /** agent 编号，例如 claude-code、antigravity-desktop */
  agent: string;
  /** 它在那个 agent 里的会话编号；建好之前（等工具返回编号时）为 null */
  agentRef: string | null;
  /** 会话的工作目录（绝对路径） */
  cwd: string;
  /** 指定的模型；null 表示用工具自己的默认 */
  model: string | null;
  /**
   * 决定会话落在哪份存档的环境变量（例如 Claude Code 的 CLAUDE_CONFIG_DIR），
   * 建会话时从发起者的环境里取下来，之后每一轮都带上，保证人能在同一份存档里打开它。
   */
  agentEnv: Record<string, string>;
  /**
   * 每一轮额外加的启动参数（例如 Claude Code 的 --strict-mcp-config），内存或启动时间吃紧时用；
   * 只对一轮一个进程的 agent 有效
   */
  extraArgs: string[];
  origin: SessionOrigin;
  createdAt: string;
  /** 移出名册的时间；没移出为 null。移出不删记录，消息记录里还要显示它的名字 */
  removedAt: string | null;
  /** 最新一轮的序号；还没有任何一轮时为 0 */
  latestTurnSeq: number;
}

export const MESSAGE_STATUSES = ["queued", "delivered", "failed"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export interface MessageRecord {
  /** 自增编号 */
  id: number;
  /** 发送的会话；null 表示用户从命令行发的 */
  fromSessionId: string | null;
  toSessionId: string;
  /** 原话，fleet 不改写 */
  content: string;
  createdAt: string;
  status: MessageStatus;
  /** 送进去的那一轮；还没送为 null */
  turnId: string | null;
  deliveredAt: string | null;
  /** 送不进去时的原因；其余为 null */
  error: string | null;
}

export const TURN_STATUSES = ["running", "completed", "failed", "cancelled"] as const;
export type TurnStatus = (typeof TURN_STATUSES)[number];

export interface TurnRecord {
  /** <会话编号>.<序号>，例如 s3f9k.2 */
  id: string;
  sessionId: string;
  seq: number;
  /** 这一轮送进去的全文（第一轮是建会话时的开场，之后是排着的消息合成的一段） */
  prompt: string;
  status: TurnStatus;
  startedAt: string;
  endedAt: string | null;
  /** 一轮一个进程的 agent 才有；其余为 null */
  pid: number | null;
  processImage: string | null;
  spawnedAt: string | null;
  exitCode: number | null;
  /** 人用 fleet session stop 叫停时为 stop */
  killedBy: "stop" | null;
  /** 这一轮最后一段话 */
  finalText: string | null;
  /** 这一轮自己的用量 */
  usage: Usage;
  /**
   * 工具报的原始用量：报的是整条会话累计数的工具（Codex、反重力命令行）留在这里备查，
   * 下一轮拿它算差值。其余为 null
   */
  reportedUsage: Usage | null;
  errorMessage: string | null;
  /**
   * 送话那一刻 agent 报告的步数（反重力桌面端用来判断「这一轮真的开始过」）；
   * 其余 agent 为 null
   */
  baselineSteps: number | null;
}
