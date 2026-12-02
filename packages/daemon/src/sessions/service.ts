import {
  type AgentView,
  type CreateSessionResponse,
  FleetError,
  inboxWaitCommand,
  type ListMessagesQuery,
  type ListSessionsQuery,
  type MessageView,
  normalizeProjectPath,
  projectKeyOf,
  renderOpenHint,
  resolveSender,
  resolveSessionRef,
  type SessionDetail,
  type SessionRecord,
  type SessionView,
} from "@fleet/core";
import { activeTurnOf, type SessionsContext } from "./context.js";
import { createSession } from "./create.js";
import { deliverQueued } from "./delivery.js";
import { createDriver, createDriverRegistry, type DriverFactoryDeps } from "./drivers/registry.js";
import { createGroup } from "./group.js";
import { takeInbox } from "./inbox.js";
import { patchSession, removeSession, requireSession, stopSession } from "./manage.js";
import { registerSession } from "./register.js";
import { createRoleStore } from "./roleStore.js";
import { sendMessage } from "./send.js";
import { readSessionTranscript } from "./transcriptReader.js";
import { adoptRunningTurns, pollActiveTurns } from "./turns.js";
import type { ProbeState, SessionsDeps, SessionsService } from "./types.js";
import { toMessageView, toSessionView, toTurnView, type ViewLookups } from "./views.js";

const DEFAULT_POLL_MS = 1000;
const DETAIL_TURNS = 20;
const DETAIL_MESSAGES = 50;

/**
 * 会话名册与互发消息的服务（需求设计第十一节 W1、W2、W5；模块设计 服务层-会话与消息）。
 * 这个文件只管组装和查询，具体规则分在 create、send、manage、turns、delivery 几个文件里。
 */
export function createSessionsService(deps: SessionsDeps): SessionsService {
  const now = deps.now ?? Date.now;
  const factoryDeps: DriverFactoryDeps = {
    host: deps.host,
    config: deps.config,
    logger: deps.logger,
    agents: deps.agents,
    home: deps.home,
    homeDir: deps.homeDir,
    platform: deps.platform,
    now,
  };
  const drivers = new Map(deps.drivers ?? createDriverRegistry(factoryDeps));

  const changeListeners = new Set<() => void>();
  let pending: Promise<void> | null = null;
  let tail: Promise<void> = Promise.resolve();
  const ctx: SessionsContext = {
    deps,
    now,
    drivers,
    agents: deps.agents,
    async driverFor(agentId: string) {
      const existing = drivers.get(agentId);
      if (existing !== undefined) {
        return existing;
      }
      // 不认识的编号：可能是刚放进去的描述文件，重读一次。
      for (const id of await deps.agents.reload()) {
        const spec = deps.agents.catalog().find(id);
        if (spec !== null && !drivers.has(id)) {
          drivers.set(id, createDriver(spec, factoryDeps));
        }
      }
      return drivers.get(agentId);
    },
    roles: createRoleStore(deps.home, deps.builtinRoot),
    active: new Map(),
    starting: new Set(),
    inboxWaiters: new Map(),
    // 送达泵一遍一遍串着跑；已经排上还没开始的那一遍可以合并，正在跑的那一遍之后再排一遍。
    pump(): Promise<void> {
      if (pending !== null) {
        return pending;
      }
      const pass = tail.then(async () => {
        pending = null;
        try {
          await deliverQueued(ctx);
        } catch (error) {
          deps.logger.error("送达消息出错", error);
        }
      });
      pending = pass;
      tail = pass;
      return pass;
    },
    changed(): void {
      for (const listener of changeListeners) {
        try {
          listener();
        } catch (error) {
          deps.logger.error("会话推送出错", error);
        }
      }
    },
    exclusive<T>(fn: () => Promise<T>): Promise<T> {
      const run = tail.then(fn);
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  let polling: Promise<void> | null = null;

  function lookups(): ViewLookups {
    return {
      projects: new Map(deps.repos.projects.list().map((project) => [project.key, project])),
      sessions: new Map(deps.repos.sessions.listAll().map((session) => [session.id, session])),
    };
  }

  async function probeAll(sessions: readonly SessionRecord[]): Promise<Map<string, ProbeState>> {
    const result = new Map<string, ProbeState>();
    const byAgent = new Map<string, SessionRecord[]>();
    for (const session of sessions) {
      if (session.removedAt !== null || activeTurnOf(ctx, session.id) !== null) {
        continue;
      }
      const list = byAgent.get(session.agent) ?? [];
      list.push(session);
      byAgent.set(session.agent, list);
    }
    for (const [agentId, list] of byAgent) {
      try {
        const states =
          (await drivers.get(agentId)?.probe(list, false)) ?? new Map<string, ProbeState>();
        for (const [id, state] of states) {
          result.set(id, state);
        }
      } catch (error) {
        deps.logger.warn(
          `查会话忙闲失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }

  async function views(sessions: readonly SessionRecord[]): Promise<SessionView[]> {
    const { projects } = lookups();
    const probes = await probeAll(sessions);
    const queued = deps.repos.messages.queuedCounts();
    return sessions.map((session) =>
      toSessionView({
        session,
        project: projects.get(session.projectKey),
        fleetBusy: activeTurnOf(ctx, session.id) !== null || ctx.starting.has(session.id),
        probe: probes.get(session.id),
        queuedCount: queued.get(session.id) ?? 0,
        lastTurn: deps.repos.turns.listBySession(session.id, 1)[0] ?? null,
        agentLabel: deps.agents.catalog().find(session.agent)?.label ?? session.agent,
      }),
    );
  }

  async function viewOf(session: SessionRecord): Promise<SessionView> {
    const [view] = await views([session]);
    if (view === undefined) {
      throw new FleetError("internal", "拼会话视图失败");
    }
    return view;
  }

  function openHintOf(session: SessionRecord): string {
    const spec = deps.agents.catalog().find(session.agent);
    return spec === null ? "" : renderOpenHint(spec, session);
  }

  function projectKeyFor(path: string): string {
    return projectKeyOf(normalizeProjectPath(path, deps.platform), deps.platform);
  }

  return {
    agents(): AgentView[] {
      return deps.agents
        .catalog()
        .list()
        .map((agent) => ({
          id: agent.id,
          label: agent.label,
          kind: agent.kind,
          midTurnDelivery: agent.midTurnDelivery,
          identityEnv: agent.identityEnv,
          markerEnv: [...agent.markerEnv],
          archiveEnv: agent.kind === "cli" ? [...agent.archiveEnv] : [],
        }));
    },

    async list(query: ListSessionsQuery): Promise<SessionView[]> {
      const sessions = deps.repos.sessions.list({
        includeRemoved: query.removed === "1",
        ...(query.project !== undefined ? { projectKey: projectKeyFor(query.project) } : {}),
        ...(query.group !== undefined ? { groupName: query.group } : {}),
      });
      return views(sessions);
    },

    async get(ref: string): Promise<SessionDetail | null> {
      const session = resolveSessionRef(ref, deps.repos.sessions.listAll());
      if (session === null) {
        return null;
      }
      const all = lookups();
      return {
        session: await viewOf(session),
        openHint: openHintOf(session),
        turns: deps.repos.turns.listBySession(session.id, DETAIL_TURNS).map(toTurnView),
        messages: deps.repos.messages
          .query({ involving: [session.id], limit: DETAIL_MESSAGES })
          .map((message) => toMessageView(message, all)),
      };
    },

    async create(request): Promise<CreateSessionResponse> {
      const session = await createSession(ctx, request);
      ctx.changed();
      return { session: await viewOf(session), openHint: openHintOf(session) };
    },

    async sessionRoles() {
      const [roles, workflows] = await Promise.all([ctx.roles.roles(), ctx.roles.workflows()]);
      return {
        roles: roles.map((role) => ({ ...role })),
        workflows: workflows.map((workflow) => ({ ...workflow })),
      };
    },

    async createGroup(request) {
      const result = await createGroup(ctx, request);
      ctx.changed();
      const sessions = [];
      for (const session of result.sessions) {
        sessions.push({ session: await viewOf(session), openHint: openHintOf(session) });
      }
      return { sessions, failed: result.failed };
    },

    async transcript(ref, limit) {
      const session = resolveSessionRef(ref, deps.repos.sessions.listAll());
      if (session === null) {
        return null;
      }
      const spec = deps.agents.catalog().find(session.agent);
      if (spec === null) {
        return { found: false, truncated: false, entries: [] };
      }
      return readSessionTranscript(spec, session, deps.homeDir, limit);
    },

    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },

    async register(request) {
      const result = await registerSession(ctx, request);
      ctx.changed();
      return { session: await viewOf(result.session), intro: result.intro };
    },

    async inbox(request, signal) {
      const sender = resolveSender(request.me, deps.repos.sessions.listAll());
      if (sender.kind !== "session") {
        throw new FleetError(
          "invalid_request",
          sender.kind === "error" ? sender.message : "收件箱只给名册里的会话用，用户没有收件箱",
        );
      }
      const result = await takeInbox(ctx, sender.session, request.waitSec * 1000, signal);
      return {
        session: { id: sender.session.id, name: sender.session.name },
        messages: result.items,
        superseded: result.superseded,
        again: inboxWaitCommand(deps.cliCommand(), sender.session.id),
      };
    },

    async patch(ref, patch): Promise<SessionView> {
      const session = patchSession(ctx, ref, patch);
      ctx.changed();
      return viewOf(session);
    },

    async remove(ref): Promise<SessionView> {
      const session = removeSession(ctx, ref);
      ctx.changed();
      return viewOf(session);
    },

    async stopTurn(ref): Promise<SessionView> {
      return viewOf(await stopSession(ctx, ref));
    },

    async send(request) {
      const message = await sendMessage(ctx, request);
      return { message: toMessageView(message, lookups()) };
    },

    messages(query: ListMessagesQuery): MessageView[] {
      const all = lookups();
      const list = [...all.sessions.values()];
      const base = {
        limit: query.limit,
        ...(query.before !== undefined ? { before: query.before } : {}),
      };
      let records: ReturnType<typeof deps.repos.messages.query>;
      if (query.session !== undefined) {
        const session = requireSession(ctx, query.session, true);
        if (query.with !== undefined) {
          const other = requireSession(ctx, query.with, true);
          records = deps.repos.messages.query({ ...base, between: [session.id, other.id] });
        } else {
          records = deps.repos.messages.query({ ...base, involving: [session.id] });
        }
      } else if (query.group !== undefined || query.project !== undefined) {
        const projectKey = query.project === undefined ? undefined : projectKeyFor(query.project);
        const ids = list
          .filter(
            (session) =>
              (projectKey === undefined || session.projectKey === projectKey) &&
              (query.group === undefined || session.groupName === query.group),
          )
          .map((session) => session.id);
        records = deps.repos.messages.query({ ...base, involving: ids });
      } else {
        records = deps.repos.messages.query(base);
      }
      return records.map((message) => toMessageView(message, all));
    },

    async start(): Promise<void> {
      adoptRunningTurns(ctx);
      timer = setInterval(() => {
        if (polling !== null) {
          return;
        }
        polling = pollActiveTurns(ctx)
          .then(() => ctx.pump())
          .catch((error: unknown) => deps.logger.error("会话轮询出错", error))
          .finally(() => {
            polling = null;
          });
      }, deps.pollIntervalMs ?? DEFAULT_POLL_MS);
      void ctx.pump();
    },

    async shutdown(): Promise<void> {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      await polling;
      await tail;
      // 不结束任何会话进程：下次启动时接管。
      ctx.active.clear();
    },
  };
}
