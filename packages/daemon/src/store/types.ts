import type {
  MessageRecord,
  ProjectRecord,
  RunFact,
  RunRecord,
  SessionRecord,
  TaskSortKey,
  TaskStatusFilter,
  TurnRecord,
  WorkerFact,
  WorkerRecord,
} from "@fleet/core";

/**
 * 存储层接口契约。调度引擎只依赖这里的接口，测试时可以换成内存实现。
 * 所有时间参数都是 ISO 8601 UTC 字符串；数据库里的时间也按这个格式存，字符串比较即时间比较。
 */

export interface ProjectRepo {
  get(key: string): ProjectRecord | null;
  insert(project: ProjectRecord): void;
  list(): ProjectRecord[];
  /** 自 since 以来有苦工创建的项目所占用的配色位置，用于给新项目挑不撞色的颜色 */
  colorIndicesInUse(since: string): number[];
  /** 删除没有任何苦工、也没有任何会话、且创建时间早于 before 的项目，返回删除的个数 */
  deleteOrphansCreatedBefore(before: string): number;
}

/** 苦工可以修改的字段 */
export type WorkerPatch = Partial<
  Pick<WorkerRecord, "sessionRef" | "latestRunSeq" | "poolId" | "model" | "channel" | "modelName">
>;

export interface WorkerRepo {
  get(id: string): WorkerRecord | null;
  exists(id: string): boolean;
  insert(worker: WorkerRecord): void;
  update(id: string, patch: WorkerPatch): void;
  /** 按给定编号批量取，顺序不保证；不存在的编号忽略 */
  listByIds(ids: readonly string[]): WorkerRecord[];
  /** 按创建时间倒序取最近的苦工，可按项目过滤 */
  listRecent(limit: number, projectKey?: string): WorkerRecord[];
  /** 删除苦工及其全部运行（级联） */
  deleteMany(ids: readonly string[]): void;
}

/** 运行可以修改的字段（编号、所属苦工、序号、任务正文、排队时间创建后不再变） */
export type RunPatch = Partial<Omit<RunRecord, "id" | "workerId" | "seq" | "prompt" | "queuedAt">>;

export interface RunRepo {
  get(id: string): RunRecord | null;
  insert(run: RunRecord): void;
  update(id: string, patch: RunPatch): void;
  /** 某苦工的全部运行，按序号升序 */
  listByWorker(workerId: string): RunRecord[];
  /** 多个苦工的全部运行，按苦工编号、序号升序 */
  listByWorkers(workerIds: readonly string[]): RunRecord[];
  /** 状态为排队中或工作中的运行，按排队时间升序 */
  listActive(): RunRecord[];
  /** 结束时间不早于 since 的运行 */
  listEndedSince(since: string): RunRecord[];
  /** 开跑时间不早于 since 的运行 */
  listStartedSince(since: string): RunRecord[];
  /** 开跑时间不为空、且不晚于 to 的运行，from 为 null 时不设下限 */
  listStartedBetween(fromIso: string | null, toIso: string): RunRecord[];
  /** 可清理原始输出的运行，按结束时间升序 */
  listRawPurgeCandidates(endedBefore: string, limit: number): Array<{ id: string }>;
  /** 标记原始输出已清理 */
  markRawPurged(ids: readonly string[]): void;
  /** 最新一次运行已是终态、且结束时间早于 before 的苦工编号（过期清理用） */
  listExpiredWorkerIds(before: string): string[];
}

export interface TaskQueryInput {
  status: TaskStatusFilter;
  projectKey?: string;
  poolId?: string;
  role?: string;
  channel?: string;
  modelName?: string;
  createdFrom: string | null;
  createdTo: string;
  titleContains?: string;
  sort: TaskSortKey;
  order: "asc" | "desc";
  cursor?: string;
  limit: number;
}

export interface TaskRepo {
  query(input: TaskQueryInput): {
    workers: WorkerRecord[];
    total: number;
    nextCursor: string | null;
  };
}

export interface StatsRepo {
  runFacts(sinceIso: string | null): RunFact[];
  workerFacts(sinceIso: string | null, alsoIds: readonly string[]): WorkerFact[];
  seriesColor(kind: "model" | "channel" | "role", name: string, nowIso: string): number;
}

/** 会话可以修改的字段 */
export type SessionPatch = Partial<
  Pick<SessionRecord, "name" | "description" | "agentRef" | "removedAt" | "latestTurnSeq">
>;

export interface SessionListFilter {
  projectKey?: string;
  groupName?: string;
  /** 连移出名册的也列 */
  includeRemoved: boolean;
}

export interface SessionRepo {
  get(id: string): SessionRecord | null;
  insert(session: SessionRecord): void;
  update(id: string, patch: SessionPatch): void;
  /** 按项目、组、创建时间排序 */
  list(filter: SessionListFilter): SessionRecord[];
  /** 全部会话，含移出名册的（找人、认发送者、拼消息里的名字都要用） */
  listAll(): SessionRecord[];
}

/** 轮次可以修改的字段 */
export type TurnPatch = Partial<
  Pick<
    TurnRecord,
    | "status"
    | "endedAt"
    | "pid"
    | "processImage"
    | "spawnedAt"
    | "exitCode"
    | "killedBy"
    | "finalText"
    | "usage"
    | "errorMessage"
    | "baselineSteps"
    | "reportedUsage"
  >
>;

export interface TurnRepo {
  get(id: string): TurnRecord | null;
  insert(turn: TurnRecord): void;
  update(id: string, patch: TurnPatch): void;
  /** 状态为 running 的轮次，按开始时间升序 */
  listRunning(): TurnRecord[];
  /** 某会话最近的轮次，新的在前 */
  listBySession(sessionId: string, limit: number): TurnRecord[];
}

/** 新消息：编号由库生成 */
export type NewMessage = Omit<MessageRecord, "id">;

export interface MessageQuery {
  /** 只看发件或收件在这些会话里的；不给就不筛 */
  involving?: readonly string[];
  /** 只看这两条会话之间的（两个方向都算） */
  between?: readonly [string, string];
  /** 只看编号小于它的 */
  before?: number;
  limit: number;
}

export interface MessageRepo {
  /** 插入并返回带编号的记录 */
  insert(message: NewMessage): MessageRecord;
  get(id: number): MessageRecord | null;
  /** 排队中的消息，按编号升序 */
  listQueued(): MessageRecord[];
  /** 每个会话排着几条 */
  queuedCounts(): Map<string, number>;
  /** 只改还排着的；已经记成失败（例如收件会话刚被移出名册）的不会被改回已送达 */
  markDelivered(ids: readonly number[], turnId: string, at: string): void;
  markFailed(ids: readonly number[], error: string): void;
  /** 交给会话自己挂着的收件箱（fleet inbox）：记为已送达，不属于哪一轮；只改还排着的 */
  markDeliveredDirect(ids: readonly number[], at: string): void;
  /** 这一轮没送进去、工具只是暂时不可用：把它带的消息退回排队 */
  requeue(turnId: string): void;
  /** 某一轮出错时，把这一轮带进去的消息记成送达失败 */
  markTurnFailed(turnId: string, error: string): void;
  /** 发给某会话、还排着的消息全部记成失败（会话移出名册时用） */
  failQueuedTo(sessionId: string, error: string): void;
  /** 新的在前 */
  query(query: MessageQuery): MessageRecord[];
}

export interface Repos {
  projects: ProjectRepo;
  workers: WorkerRepo;
  runs: RunRepo;
  stats: StatsRepo;
  tasks: TaskRepo;
  sessions: SessionRepo;
  turns: TurnRepo;
  messages: MessageRepo;
  /** 在一个事务里执行，出错整体回滚 */
  transaction<T>(fn: () => T): T;
  close(): void;
}
