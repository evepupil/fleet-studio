/** 服务接口路径。命令行、看板、服务三方共用，避免各写各的字符串。 */
export const API_PATHS = {
  health: "/api/health",
  snapshot: "/api/snapshot",
  /** SSE：全局快照 */
  stream: "/api/stream",
  workers: "/api/workers",
  wait: "/api/wait",
  pools: "/api/pools",
  roles: "/api/roles",
  /** 让服务优雅退出（带令牌） */
  shutdown: "/api/shutdown",
  worker: (id: string) => `/api/workers/${encodeURIComponent(id)}`,
  workerTimeline: (id: string) => `/api/workers/${encodeURIComponent(id)}/timeline`,
  /** SSE：单个苦工的时间线增量与详情变化 */
  workerStream: (id: string) => `/api/workers/${encodeURIComponent(id)}/stream`,
  workerMessages: (id: string) => `/api/workers/${encodeURIComponent(id)}/messages`,
  workerCancel: (id: string) => `/api/workers/${encodeURIComponent(id)}/cancel`,
  pool: (id: string) => `/api/pools/${encodeURIComponent(id)}`,
  /** PUT：启用或停用一个池 */
  poolEnabled: (id: string) => `/api/pools/${encodeURIComponent(id)}/enabled`,
  /** PUT：重排全部池的先后（派活优先级） */
  poolOrder: "/api/pools/order",
  /** GET：总览统计 */
  stats: "/api/stats",
  /** GET：任务列表（分页） */
  tasks: "/api/tasks",
  /** GET：全部项目（任务页的项目筛选用） */
  projects: "/api/projects",
  /** 第四版：GET 查名册，POST 新建会话 */
  sessions: "/api/sessions",
  /** GET 详情，PATCH 改名字或说明，DELETE 移出名册；ref 是名字或编号 */
  session: (ref: string) => `/api/sessions/${encodeURIComponent(ref)}`,
  /** POST：叫停它正在跑的这一轮 */
  sessionStop: (ref: string) => `/api/sessions/${encodeURIComponent(ref)}/stop`,
  /** GET 消息记录，POST 发消息 */
  messages: "/api/messages",
  /** GET：能接的 agent */
  agents: "/api/agents",
  /** GET：给长期会话用的角色文件和工作流文件 */
  sessionRoles: "/api/session-roles",
  /** POST：按工作流一次建齐一个组 */
  groups: "/api/groups",
  /** POST：把手动开的会话登记进名册 */
  sessionRegister: "/api/sessions/register",
  /** POST：取发给自己的消息，可以挂着等 */
  inbox: "/api/inbox",
  /** SSE：名册、消息、轮次有变化就推一下（看板据此重新拉） */
  sessionsStream: "/api/sessions-stream",
  /** GET：会话在工具里的完整记录 */
  sessionTranscript: (ref: string) => `/api/sessions/${encodeURIComponent(ref)}/transcript`,
} as const;

/**
 * 会改变状态的请求必须带这个请求头，值是 daemon.json 里的令牌（命令行），
 * 或看板首页里写入的看板令牌（只能调启停池、调顺序两个接口）。
 */
export const TOKEN_HEADER = "x-fleet-token";

/** 服务托管看板首页时，把看板令牌写进这个名字的 <meta> 标签的 content 里 */
export const DASHBOARD_TOKEN_META = "fleet-dashboard-token";

/** SSE 事件名 */
export const SSE_EVENTS = {
  /** 全局流：数据是 Snapshot */
  snapshot: "snapshot",
  /** 单苦工流：数据是 TimelineStreamPayload */
  timeline: "timeline",
  /** 单苦工流：数据是 WorkerDetail */
  worker: "worker",
  /** 会话流：数据是 SessionsChange */
  sessions: "sessions",
} as const;

/** 服务默认端口 */
export const DEFAULT_PORT = 4870;
