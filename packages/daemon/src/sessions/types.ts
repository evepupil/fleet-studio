import type {
  AgentSpec,
  AgentView,
  CreateGroupRequest,
  CreateGroupResponse,
  CreateSessionRequest,
  CreateSessionResponse,
  InboxRequest,
  InboxResponse,
  ListMessagesQuery,
  ListSessionsQuery,
  MessageView,
  PatchSessionRequest,
  RegisterSessionRequest,
  RegisterSessionResponse,
  SendMessageRequest,
  SendMessageResponse,
  SessionDetail,
  SessionRecord,
  SessionRolesResponse,
  SessionView,
  TranscriptResponse,
  TurnRecord,
  Usage,
} from "@fleet/core";
import type { ConfigStore, Logger } from "../app/types.js";
import type { ProcessHost } from "../process/types.js";
import type { Repos } from "../store/types.js";
import type { AgentStore } from "./agentStore.js";

/**
 * 第四版：会话名册与互发消息这一块的内部契约（docs/模块设计/服务层-会话与消息.md）。
 * 苦工的调度引擎不动，这一块自成一体，只借用进程托管、存储和配置三样零件。
 */

/** 工具这一刻怎么看这条会话：空闲、在跑（人开着、或它自己在忙）、查不到（例如桌面端没开）。 */
export type ProbeState = "idle" | "busy" | "unavailable";

/** 一轮结束时的结果。 */
export interface TurnOutcome {
  status: "completed" | "failed" | "cancelled";
  finalText: string | null;
  /** 工具报的用量；cumulative 为 true 时是整条会话的累计数，收尾时减去上一轮的累计数 */
  usage: Usage;
  cumulative?: boolean;
  errorMessage: string | null;
  exitCode: number | null;
  /** 这一轮里才知道的会话编号（工具在输出里报出来的）；没有为 null */
  agentRef: string | null;
}

/** 跟踪中的一轮。 */
export interface DriverTurn {
  /** 还在跑返回 null；结束了返回结果（之后不会再被调用） */
  poll(nowMs: number): Promise<TurnOutcome | null>;
  /** 叫停；结果仍由下一次 poll 报出来 */
  stop(): Promise<void>;
}

export interface StartTurnInput {
  session: SessionRecord;
  turn: TurnRecord;
  /** 第一轮（新建会话） */
  isFirst: boolean;
  prompt: string;
}

export interface StartedTurn {
  /** 开这一轮时才拿到的会话编号（例如反重力桌面端新建对话后返回的编号）；没有为 null */
  agentRef: string | null;
  pid: number | null;
  processImage: string | null;
  spawnedAt: string | null;
  baselineSteps: number | null;
  handle: DriverTurn;
}

/** 一个 agent 的接法。命令行类 agent 共用一份按描述工作的实现，反重力桌面端单独实现。 */
export interface AgentDriver {
  readonly spec: AgentSpec;
  /** 开一轮。工具不可用、启动失败时抛错，这一轮带的消息记为送达失败 */
  startTurn(input: StartTurnInput): Promise<StartedTurn>;
  /**
   * 工具能中途接话时（spec.midTurnDelivery），把话直接送进正在跑的会话，不另开一轮。
   * 中途接不了话的 agent 不实现
   */
  deliverMidTurn?(session: SessionRecord, prompt: string): Promise<void>;
  /** 服务重启后，重新跟上还在跑的一轮 */
  adopt(session: SessionRecord, turn: TurnRecord): DriverTurn;
  /**
   * 工具眼里这些会话现在的情况；查不了的会话不出现在结果里。
   * fresh 为 true 时不用缓存（送话前用，免得把话送进人刚打开的会话）；展示名册时可以用缓存。
   */
  probe(sessions: readonly SessionRecord[], fresh: boolean): Promise<Map<string, ProbeState>>;
  /** fleet 没在跟踪的时候也能叫停（例如人在桌面端里发起的一轮）；做不到的 agent 不实现 */
  stopSession?(session: SessionRecord): Promise<void>;
  /** 这个会话编号是不是这个工具的（几个工具共用一个身份变量时分辨用）；分辨不了的 agent 不实现 */
  owns?(agentRef: string): Promise<boolean>;
  /**
   * 建会话前先查这个工具在这个目录能不能用（可执行文件找得到、桌面端开着、目录在它的项目里），
   * 不能用就抛 FleetError 说明原因。一句话建组靠它做到「要么全建、要么一条不留」
   */
  preflight?(cwd: string): Promise<void>;
  /**
   * 这个错误是不是「工具暂时不可用」：是的话消息退回排队等下次送，不记成失败。
   * 只有能报告「查不到」（probe 返回 unavailable）的 agent 才该实现，不然送达泵会每秒重试一次。
   */
  isTransient?(error: unknown): boolean;
}

export interface SessionsDeps {
  repos: Repos;
  /** 能接的 agent（代码里的反重力桌面端 + 描述文件） */
  agents: AgentStore;
  host: ProcessHost;
  config: ConfigStore;
  logger: Logger;
  /** 数据目录 */
  home: string;
  platform: "win32" | "posix";
  /** 用户主目录（反重力桌面端的入口文件、项目清单都在这下面） */
  homeDir: string;
  /** fleet-studio 仓库根目录：仓库自带的角色和工作流在 roles/sessions、roles/workflows 下 */
  builtinRoot: string;
  /** 告诉会话「怎么调用 fleet」的写法（每次现取，配置热更新立刻生效） */
  cliCommand: () => string;
  /** 默认 Date.now，测试可注入 */
  now?: () => number;
  /** 测试注入：替换某个 agent 的驱动 */
  drivers?: ReadonlyMap<string, AgentDriver>;
  /** 测试专用：轮询间隔（毫秒），默认 1000 */
  pollIntervalMs?: number;
}

/** 对接口层暴露的服务。出错一律抛 FleetError。 */
export interface SessionsService {
  agents(): AgentView[];
  list(query: ListSessionsQuery): Promise<SessionView[]>;
  /** ref 是名字或编号；找不到返回 null */
  get(ref: string): Promise<SessionDetail | null>;
  create(request: CreateSessionRequest): Promise<CreateSessionResponse>;
  /** 给长期会话用的角色和工作流 */
  sessionRoles(): Promise<SessionRolesResponse>;
  /** 按工作流一次建齐一个组 */
  createGroup(request: CreateGroupRequest): Promise<CreateGroupResponse>;
  /** 把手动开的会话登记进名册 */
  register(request: RegisterSessionRequest): Promise<RegisterSessionResponse>;
  /** 它在工具里的完整记录；找不到会话返回 null */
  transcript(ref: string, limit: number): Promise<TranscriptResponse | null>;
  /** 名册、消息、轮次有变化时回调；返回取消订阅 */
  onChange(listener: () => void): () => void;
  /** 取发给自己的消息，可以挂着等；signal 是请求断开时的中止信号 */
  inbox(request: InboxRequest, signal: AbortSignal): Promise<InboxResponse>;
  patch(ref: string, patch: PatchSessionRequest): Promise<SessionView>;
  remove(ref: string): Promise<SessionView>;
  /** 叫停它正在跑的这一轮 */
  stopTurn(ref: string): Promise<SessionView>;
  send(request: SendMessageRequest): Promise<SendMessageResponse>;
  messages(query: ListMessagesQuery): MessageView[];
  /** 接管上次没跑完的轮次、启动轮询、把排着的消息送一遍 */
  start(): Promise<void>;
  /** 停轮询；会话进程继续跑，等下次启动接管 */
  shutdown(): Promise<void>;
}
