import { readFile } from "node:fs/promises";
import {
  type AntigravityDesktopSpec,
  type ConversationState,
  FleetError,
  type SessionRecord,
  summarizeTranscript,
  type TurnRecord,
  USER_CANCELED_REASON,
} from "@fleet/core";
import type {
  AgentDriver,
  DriverTurn,
  ProbeState,
  StartedTurn,
  StartTurnInput,
  TurnOutcome,
} from "../../types.js";
import type { DesktopClient } from "./desktopClient.js";

/** 忙闲最多这么久查一次；送达泵和轮询每秒都会问，共用一份结果。 */
const STATES_TTL_MS = 1500;
/** 送进去之后这么久对话还没动静（步数没涨、也没跑起来），算送丢了。 */
const NO_REACTION_MS = 90_000;
/** 桌面端关掉超过这么久，正在跟的一轮算失败。 */
const DESKTOP_GONE_MS = 60_000;

export interface AntigravityDriverDeps {
  spec: AntigravityDesktopSpec;
  client: DesktopClient;
  now: () => number;
}

/**
 * 反重力桌面端的接法（需求 W5，调研 5）。
 * 一轮怎么算结束：桌面端报告这条对话空闲，并且这一轮确实动过（步数比送话前多了、或中途见过它在跑），
 * 连续两次都是这样才算，避开「话刚插进去、模型还没开始」那一瞬间的空闲。
 * 对方正忙时送话，桌面端自己插到下一步，所以这个 agent 中途也能送（spec.midTurnDelivery）。
 */
export function createAntigravityDriver(deps: AntigravityDriverDeps): AgentDriver {
  const { client, spec } = deps;
  let statesCache: { at: number; value: Map<string, ConversationState> | null } | null = null;

  async function states(): Promise<Map<string, ConversationState> | null> {
    const nowMs = deps.now();
    if (statesCache !== null && nowMs - statesCache.at < STATES_TTL_MS) {
      return statesCache.value;
    }
    const value = await client.states();
    statesCache = { at: nowMs, value };
    return value;
  }

  async function finalize(
    conversationId: string,
    baseline: number,
    status: TurnOutcome["status"],
    errorMessage: string | null,
  ): Promise<TurnOutcome> {
    const lines = await readLines(client.transcriptPath(conversationId));
    const summary = summarizeTranscript(lines, baseline);
    return {
      status,
      finalText: summary.finalText,
      usage: summary.usage,
      errorMessage,
      exitCode: null,
      agentRef: conversationId,
    };
  }

  function track(conversationId: string, baseline: number, sentAtMs: number): DriverTurn {
    let sawRunning = false;
    let idleStreak = 0;
    let stopped = false;
    let lastSeenDesktopMs = sentAtMs;
    return {
      async poll(nowMs: number): Promise<TurnOutcome | null> {
        const all = await states();
        if (all === null) {
          if (nowMs - lastSeenDesktopMs > DESKTOP_GONE_MS) {
            return finalize(
              conversationId,
              baseline,
              "failed",
              "反重力桌面端关了，这一轮的结果不明",
            );
          }
          return null;
        }
        lastSeenDesktopMs = nowMs;
        const state = all.get(conversationId);
        if (state === undefined || state.status === "running") {
          sawRunning ||= state !== undefined;
          idleStreak = 0;
          if (state === undefined && nowMs - sentAtMs > NO_REACTION_MS) {
            return finalize(conversationId, baseline, "failed", "桌面端里找不到这条对话");
          }
          return null;
        }
        const moved = sawRunning || state.stepCount > baseline;
        if (!moved) {
          if (nowMs - sentAtMs > NO_REACTION_MS) {
            return finalize(conversationId, baseline, "failed", "送进去之后对方一直没有动静");
          }
          return null;
        }
        idleStreak += 1;
        if (idleStreak < 2) {
          return null;
        }
        if (stopped || state.terminationReason === USER_CANCELED_REASON) {
          return finalize(conversationId, baseline, "cancelled", "已叫停");
        }
        return finalize(conversationId, baseline, "completed", null);
      },
      async stop(): Promise<void> {
        stopped = true;
        await client.cancel(conversationId);
      },
    };
  }

  return {
    spec,

    async startTurn(input: StartTurnInput): Promise<StartedTurn> {
      const { session } = input;
      if (input.isFirst || session.agentRef === null) {
        const conversationId = await client.newConversation({
          cwd: session.cwd,
          title: session.name,
          model: session.model,
          prompt: input.prompt,
        });
        statesCache = null;
        return started(conversationId, 0, deps.now());
      }
      // 送话前现查步数当基准；用缓存的旧数，这期间涨的步数会被误当成这一轮动过。
      statesCache = null;
      const before = (await states())?.get(session.agentRef);
      const baseline = before?.stepCount ?? 0;
      await client.sendMessage(session.agentRef, session.cwd, input.prompt);
      statesCache = null;
      return started(session.agentRef, baseline, deps.now());
    },

    async owns(agentRef: string): Promise<boolean> {
      return (await states())?.has(agentRef) ?? false;
    },

    async preflight(cwd: string): Promise<void> {
      await client.ensureReady(cwd);
    },

    async deliverMidTurn(session: SessionRecord, prompt: string): Promise<void> {
      if (session.agentRef === null) {
        throw new FleetError("conflict", "对话还没建好");
      }
      await client.sendMessage(session.agentRef, session.cwd, prompt);
      statesCache = null;
    },

    adopt(session: SessionRecord, turn: TurnRecord): DriverTurn {
      const conversationId = session.agentRef;
      if (conversationId === null) {
        return {
          async poll(): Promise<TurnOutcome> {
            return {
              status: "failed",
              finalText: null,
              usage: turn.usage,
              errorMessage: "服务重启时对话还没建好，结果不明",
              exitCode: null,
              agentRef: null,
            };
          },
          async stop(): Promise<void> {},
        };
      }
      return track(conversationId, turn.baselineSteps ?? 0, Date.parse(turn.startedAt));
    },

    async probe(
      sessions: readonly SessionRecord[],
      fresh: boolean,
    ): Promise<Map<string, ProbeState>> {
      const result = new Map<string, ProbeState>();
      if (fresh) {
        statesCache = null;
      }
      const all = await states();
      for (const session of sessions) {
        if (all === null) {
          result.set(session.id, "unavailable");
          continue;
        }
        if (session.agentRef === null) {
          continue;
        }
        const state = all.get(session.agentRef);
        result.set(session.id, state?.status === "running" ? "busy" : "idle");
      }
      return result;
    },

    isTransient(error: unknown): boolean {
      return error instanceof FleetError && error.code === "runtime_unavailable";
    },

    async stopSession(session: SessionRecord): Promise<void> {
      if (session.agentRef === null) {
        throw new FleetError("conflict", "对话还没建好");
      }
      await client.cancel(session.agentRef);
      statesCache = null;
    },
  };

  function started(conversationId: string, baseline: number, sentAtMs: number): StartedTurn {
    return {
      agentRef: conversationId,
      pid: null,
      processImage: null,
      spawnedAt: null,
      baselineSteps: baseline,
      handle: track(conversationId, baseline, sentAtMs),
    };
  }
}

async function readLines(path: string): Promise<string[]> {
  try {
    return (await readFile(path, "utf8")).split(/\r?\n/).filter((line) => line.trim() !== "");
  } catch {
    return [];
  }
}
