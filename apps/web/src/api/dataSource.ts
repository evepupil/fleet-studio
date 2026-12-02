import type {
  MessageView,
  PoolView,
  ProjectInfo,
  SessionDetail,
  SessionView,
  Snapshot,
  StatsQuery,
  StatsResponse,
  TaskPage,
  TasksQuery,
  TimelineEvent,
  TranscriptResponse,
  WorkerDetail,
} from "@fleet/core";

export type ConnectionState = "connecting" | "open" | "lost";

export interface WorkerHandlers {
  onDetail(detail: WorkerDetail): void;
  onEvents(events: TimelineEvent[]): void;
  onNotFound(): void;
  onError(message: string): void;
}

/** 查消息：session 给了只看和它有关的，再给 with 只看两条之间的；否则按项目目录和组筛。新的在前。 */
export interface SessionMessagesQuery {
  session?: string;
  with?: string;
  project?: string;
  group?: string;
  /** 只要编号小于它的（往前翻） */
  before?: number;
  limit?: number;
}

export interface DataSource {
  subscribeSnapshot(
    onSnapshot: (snapshot: Snapshot) => void,
    onConnection: (connection: ConnectionState) => void,
  ): () => void;
  subscribeWorker(id: string, after: number, handlers: WorkerHandlers): () => void;
  fixedNow(): number | null;
  getStats(query: StatsQuery): Promise<StatsResponse>;
  getTasks(query: TasksQuery): Promise<TaskPage>;
  getProjects(): Promise<ProjectInfo[]>;
  setPoolEnabled(poolId: string, enabled: boolean): Promise<PoolView>;
  reorderPools(poolIds: readonly string[]): Promise<PoolView[]>;
  /** 第四版：名册、消息、轮次有变化就回调一次（断线重连后也回调，页面据此重新拉） */
  subscribeSessions(onChange: () => void): () => void;
  getSessions(): Promise<SessionView[]>;
  /** 名册里没有为 null */
  getSession(ref: string): Promise<SessionDetail | null>;
  getMessages(query: SessionMessagesQuery): Promise<MessageView[]>;
  getTranscript(ref: string): Promise<TranscriptResponse>;
}
