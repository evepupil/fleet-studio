import {
  API_PATHS,
  type MessageView,
  type SessionDetail,
  type SessionView,
  SSE_EVENTS,
  type TranscriptResponse,
} from "@fleet/core";
import type { DataSource, SessionMessagesQuery } from "./dataSource";
import { appendQuery, isRecord, reconnectDelayMs, requestJson, requestJsonOrNull } from "./http";

type SessionMethods = Pick<
  DataSource,
  "subscribeSessions" | "getSessions" | "getSession" | "getMessages" | "getTranscript"
>;

function isSessionView(value: unknown): value is SessionView {
  if (!isRecord(value)) {
    return false;
  }
  const { id, name, state, queuedCount, projectKey } = value;
  return (
    typeof id === "string" &&
    typeof name === "string" &&
    typeof state === "string" &&
    typeof queuedCount === "number" &&
    typeof projectKey === "string"
  );
}

function isSessionViews(value: unknown): value is SessionView[] {
  return Array.isArray(value) && value.every(isSessionView);
}

function isMessageView(value: unknown): value is MessageView {
  if (!isRecord(value)) {
    return false;
  }
  const { id, createdAt, status, content, to } = value;
  return (
    typeof id === "number" &&
    typeof createdAt === "string" &&
    typeof status === "string" &&
    typeof content === "string" &&
    isRecord(to)
  );
}

function isMessageViews(value: unknown): value is MessageView[] {
  return Array.isArray(value) && value.every(isMessageView);
}

function isSessionDetail(value: unknown): value is SessionDetail {
  if (!isRecord(value)) {
    return false;
  }
  const { session, openHint, turns, messages } = value;
  return (
    isSessionView(session) &&
    typeof openHint === "string" &&
    Array.isArray(turns) &&
    isMessageViews(messages)
  );
}

function isTranscript(value: unknown): value is TranscriptResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { found, truncated, entries } = value;
  return typeof found === "boolean" && typeof truncated === "boolean" && Array.isArray(entries);
}

/**
 * 会话推送：服务每次变化发一个序号，连上时也先发一个，所以断线重连后页面也会重新拉。
 * 断开后按 1、2、4、8、10 秒重连；连接状态不单独上报，断线提示由任务快照那条连接负责。
 */
function subscribeSessions(onChange: () => void): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function connect(): void {
    if (closed) {
      return;
    }
    const nextSource = new EventSource(API_PATHS.sessionsStream);
    source = nextSource;
    nextSource.addEventListener(SSE_EVENTS.sessions, () => {
      if (closed || source !== nextSource) {
        return;
      }
      attempt = 0;
      onChange();
    });
    nextSource.onerror = () => {
      if (closed || source !== nextSource || retryTimer !== null) {
        return;
      }
      nextSource.close();
      source = null;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, reconnectDelayMs(attempt));
      attempt += 1;
    };
  }

  connect();
  return () => {
    closed = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
    }
    source?.close();
    source = null;
  };
}

export const liveSessionMethods: SessionMethods = {
  subscribeSessions,
  getSessions: () => requestJson(API_PATHS.sessions, isSessionViews),
  getSession: (ref: string) => requestJsonOrNull(API_PATHS.session(ref), isSessionDetail),
  getMessages: (query: SessionMessagesQuery) =>
    requestJson(appendQuery(API_PATHS.messages, query), isMessageViews),
  getTranscript: (ref: string) => requestJson(API_PATHS.sessionTranscript(ref), isTranscript),
};
