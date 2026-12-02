import { z } from "zod";
import type { TranscriptEntry } from "../agents/transcripts.js";
import type { Usage } from "../domain/usage.js";
import { MESSAGE_MAX_CHARS } from "../sessions/delivery.js";
import { SESSION_NAME_MAX_CHARS } from "../sessions/naming.js";
import type { MessageStatus, SessionOrigin, TurnStatus } from "../sessions/records.js";

/**
 * 第四版：会话名册与互发消息的接口契约（请求校验 + 返回形状）。命令行、看板、服务三方共用。
 */

// ───────────── 返回形状 ─────────────

/** 会话现在忙不忙：idle 空闲；busy 正在跑（fleet 开的一轮没完、工具报告在忙、或人正开着）；unknown 查不到（例如反重力桌面端没开） */
export type SessionState = "idle" | "busy" | "unknown";

export interface TurnView {
  id: string;
  seq: number;
  status: TurnStatus;
  startedAt: string;
  endedAt: string | null;
  finalText: string | null;
  errorMessage: string | null;
  usage: Usage;
}

export interface SessionView {
  id: string;
  name: string;
  role: string;
  description: string;
  groupName: string;
  /** 这个组照哪份工作流配的；没有为空串 */
  workflow: string;
  projectKey: string;
  projectName: string;
  projectPath: string;
  agent: string;
  agentLabel: string;
  /** 它在工具里的会话编号；建好之前为 null */
  agentRef: string | null;
  cwd: string;
  model: string | null;
  origin: SessionOrigin;
  createdAt: string;
  removedAt: string | null;
  state: SessionState;
  /** 排着还没送的消息条数 */
  queuedCount: number;
  lastTurn: TurnView | null;
}

/** 消息的一方：会话。用户发的消息 from 为 null。 */
export interface MessageParty {
  id: string;
  name: string;
  role: string;
  groupName: string;
  projectName: string;
  agent: string;
  removed: boolean;
}

export interface MessageView {
  id: number;
  createdAt: string;
  status: MessageStatus;
  deliveredAt: string | null;
  error: string | null;
  /** null 表示用户发的 */
  from: MessageParty | null;
  to: MessageParty;
  content: string;
  turnId: string | null;
}

export interface SessionDetail {
  session: SessionView;
  /** 人在它自己的工具里接着聊的办法 */
  openHint: string;
  /** 最近的轮次，新的在前 */
  turns: TurnView[];
  /** 和它有关的最近消息（它发的、发给它的），新的在前 */
  messages: MessageView[];
}

export interface CreateSessionResponse {
  session: SessionView;
  openHint: string;
}

export interface SendMessageResponse {
  message: MessageView;
}

/** 角色文件（给长期会话用的）。 */
export interface SessionRoleView {
  name: string;
  /** 默认的 agent；没写为 null */
  agent: string | null;
  /** 默认的模型；没写为 null */
  model: string | null;
  duty: string;
}

export interface WorkflowView {
  name: string;
  /** 用到的角色，按出现先后 */
  roles: string[];
  text: string;
}

export interface SessionRolesResponse {
  roles: SessionRoleView[];
  workflows: WorkflowView[];
}

export interface CreateGroupResponse {
  /** 建成的会话，按工作流里角色的先后 */
  sessions: CreateSessionResponse[];
  /** 没建成的角色和原因 */
  failed: Array<{ role: string; error: string }>;
}

export interface RegisterSessionResponse {
  session: SessionView;
  /** 开场那段话：它叫什么、职责、工作流、同组有谁、两条命令，以及怎么在交互窗口里挂着收消息 */
  intro: string;
}

/** 收件箱里的一条：已经套好「[发送者名字 · 编号]」开头 */
export interface InboxItem {
  id: number;
  envelope: string;
}

export interface InboxResponse {
  /** 收件的会话 */
  session: { id: string; name: string };
  messages: InboxItem[];
  /** 同一条会话后来又挂了一条收件箱，这一条被顶替了，命令行应该安静退出 */
  superseded: boolean;
  /** 处理完要继续等时，再挂一次的完整命令 */
  again: string;
}

/** GET /api/sessions/:ref/transcript：它在工具里的完整记录 */
export interface TranscriptResponse {
  /** 找到了工具的记录文件 */
  found: boolean;
  /** 只给了最近的一部分 */
  truncated: boolean;
  entries: TranscriptEntry[];
}

/** 会话推送里每次变化发的内容：页面据此重新拉名册、消息、详情 */
export interface SessionsChange {
  /** 变化的序号，单调增加 */
  seq: number;
}

export interface AgentView {
  id: string;
  label: string;
  kind: "cli" | "antigravity-desktop";
  /** 能中途接话（实时送） */
  midTurnDelivery: boolean;
  /** 在它的会话里跑命令时自带的身份环境变量；命令行靠它认出发送者 */
  identityEnv: string | null;
  /** 出现就说明命令是在它的会话里跑的 */
  markerEnv: string[];
  /** 决定存档位置的环境变量；建会话时命令行从发起者环境里取 */
  archiveEnv: string[];
}

// ───────────── 请求 ─────────────

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(SESSION_NAME_MAX_CHARS * 4);
const labelSchema = z.string().trim().max(60);

/** 命令行替服务收集的「发送者线索」，服务据此认出是谁发的（规则见 sessions/sender.ts） */
export const senderHintSchema = z.object({
  explicit: z.string().trim().min(1).max(200).nullable().default(null),
  fleetSessionId: z.string().trim().min(1).max(100).nullable().default(null),
  agentRefs: z
    .array(z.object({ agent: z.string().min(1), ref: z.string().min(1).max(200) }))
    .max(10)
    .default([]),
  insideAgent: z.boolean().default(false),
});

/** POST /api/sessions：在某个 agent 里新建一条会话并登记进名册 */
export const createSessionRequestSchema = z.object({
  /** 不给就用角色文件里写的默认 agent，再没有就是 claude-code */
  agent: z.string().min(1).optional(),
  /** 会话归属的项目目录（绝对路径） */
  projectPath: z.string().min(1),
  /** 会话的工作目录（绝对路径） */
  cwd: z.string().min(1),
  /** 不给就用「角色-组名」 */
  name: nameSchema.optional(),
  role: labelSchema.default(""),
  groupName: labelSchema.default(""),
  description: z.string().trim().max(500).default(""),
  /** 不给就用工具自己的默认模型 */
  model: z.string().trim().min(1).max(100).optional(),
  /** 第一句话，接在开场那段后面；可以不给 */
  firstMessage: z.string().max(MESSAGE_MAX_CHARS).optional(),
  /** 决定存档位置的环境变量（从发起者环境里取），之后每一轮都带上 */
  agentEnv: z.record(z.string().min(1), z.string()).default({}),
  /** 每一轮额外加的启动参数 */
  extraArgs: z.array(z.string().min(1)).max(50).default([]),
  /** 谁在建（第一句话按消息留底，要知道发送者）；带第一句话时必须给 */
  from: senderHintSchema.optional(),
  /**
   * 这个组照哪份工作流配。不给时：组里已经有会话就沿用它们的；新组就没有工作流。
   * 给了而组里已有会话用的是别的工作流，报冲突
   */
  workflow: z.string().trim().min(1).max(60).optional(),
});
export type CreateSessionRequest = z.output<typeof createSessionRequestSchema>;

/** PATCH /api/sessions/:ref：改名字、改说明 */
export const patchSessionRequestSchema = z
  .object({
    name: nameSchema.optional(),
    description: z.string().trim().max(500).optional(),
  })
  .refine((patch) => patch.name !== undefined || patch.description !== undefined, {
    message: "至少要改一项",
  });
export type PatchSessionRequest = z.output<typeof patchSessionRequestSchema>;

/** POST /api/messages：发一条消息 */
export const sendMessageRequestSchema = z.object({
  /** 收件会话的名字或编号 */
  to: z.string().trim().min(1).max(200),
  content: z
    .string()
    .min(1)
    .max(MESSAGE_MAX_CHARS, `消息最长 ${MESSAGE_MAX_CHARS} 个字；长内容写进文件，消息里发路径`),
  from: senderHintSchema,
});
export type SendMessageRequest = z.output<typeof sendMessageRequestSchema>;

/**
 * POST /api/sessions/register：把人在工具里手动开的会话登记进名册（需求 W1.2、功能 13.25）。
 * 在那条会话里运行命令，命令行把身份线索带上来，服务据此认出是哪个工具的哪条会话；
 * 也可以用 agent + ref 明确指定
 */
export const registerSessionRequestSchema = z.object({
  agent: z.string().min(1).optional(),
  ref: z.string().trim().min(1).max(200).optional(),
  from: senderHintSchema,
  projectPath: z.string().min(1),
  cwd: z.string().min(1),
  name: nameSchema.optional(),
  role: labelSchema.default(""),
  groupName: labelSchema.default(""),
  description: z.string().trim().max(500).default(""),
  workflow: z.string().trim().min(1).max(60).optional(),
  agentEnv: z.record(z.string().min(1), z.string()).default({}),
});
export type RegisterSessionRequest = z.output<typeof registerSessionRequestSchema>;

/** 收件箱最多挂多久（秒）；命令行带 --wait 时循环发请求，一直等到有消息 */
export const INBOX_WAIT_MAX_SECONDS = 50;

/** POST /api/inbox：取发给自己的、还排着的消息；waitSec 大于 0 时没有就挂着等 */
export const inboxRequestSchema = z.object({
  me: senderHintSchema,
  waitSec: z.number().int().min(0).max(INBOX_WAIT_MAX_SECONDS).default(0),
});
export type InboxRequest = z.output<typeof inboxRequestSchema>;

/** POST /api/groups：按工作流一次建齐一个组，每个角色一条会话 */
export const createGroupRequestSchema = z.object({
  projectPath: z.string().min(1),
  cwd: z.string().min(1),
  groupName: z.string().trim().min(1).max(60),
  workflow: z.string().trim().min(1).max(60).default("标准"),
  /** 按角色指定 agent；没指定的用角色文件里的默认，再没有就是 claude-code */
  agents: z.record(z.string().min(1), z.string().min(1)).default({}),
  /** 按角色指定模型；没指定的用角色文件里的默认，再没有就用工具自己的默认 */
  models: z.record(z.string().min(1), z.string().min(1)).default({}),
  agentEnv: z.record(z.string().min(1), z.string()).default({}),
  extraArgs: z.array(z.string().min(1)).max(50).default([]),
});
export type CreateGroupRequest = z.output<typeof createGroupRequestSchema>;

/** GET /api/sessions?project=&group=&removed= */
export const listSessionsQuerySchema = z.object({
  /** 项目目录（任意大小写、斜杠方向均可，服务会归一化）；不给就列全部项目 */
  project: z.string().min(1).optional(),
  group: z.string().min(1).optional(),
  /** 1 表示连移出名册的也列 */
  removed: z.enum(["0", "1"]).default("0"),
});
export type ListSessionsQuery = z.output<typeof listSessionsQuerySchema>;

/** GET /api/sessions/:ref/transcript?limit= */
export const transcriptQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(2000).default(300),
});

/** GET /api/messages?session=&with=&group=&project=&before=&limit= */
export const listMessagesQuerySchema = z.object({
  /** 名字或编号：只看它发的和发给它的 */
  session: z.string().min(1).optional(),
  /** 和 session 一起用：只看这两条会话之间的 */
  with: z.string().min(1).optional(),
  group: z.string().min(1).optional(),
  project: z.string().min(1).optional(),
  /** 只看编号小于它的（往前翻页） */
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type ListMessagesQuery = z.output<typeof listMessagesQuerySchema>;
