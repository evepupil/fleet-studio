import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AgentCatalog,
  type AgentSettings,
  buildCliTurnArgs,
  type CliAgentSpec,
  type CliTurnResult,
  FleetError,
  parseCliOutput,
  parseOpenCheckOutput,
  type SessionRecord,
  type TurnRecord,
} from "@fleet/core";
import type { Logger } from "../../app/types.js";
import type { ProcessExitInfo, ProcessHost, ProcessIdentity } from "../../process/types.js";
import { buildSessionEnv, stripAgentEnv } from "../sessionEnv.js";
import type {
  AgentDriver,
  DriverTurn,
  ProbeState,
  StartedTurn,
  StartTurnInput,
  TurnOutcome,
} from "../types.js";
import { readPathVar, resolveAgentExecutable } from "./exeResolver.js";
import { runQuick } from "./runQuick.js";

/** 接管的进程没有退出回调，隔这么久探一次活。 */
const ADOPTED_ALIVE_CHECK_MS = 2000;
/** 「哪些会话正被人开着」的结果缓存多久；送达泵每秒跑一次，不必每次都起进程查。 */
const OPEN_CHECK_TTL_MS = 3000;
/**
 * 送话前查「谁开着」时，结果最多信多久。消息等着送时送达泵每秒跑一遍，每次都起进程查太费；
 * 代价是人刚打开会话的这一小段时间里可能漏判。
 */
const OPEN_CHECK_FRESH_MS = 1500;
const OPEN_CHECK_TIMEOUT_MS = 5000;

export interface CliDriverDeps {
  spec: CliAgentSpec;
  host: ProcessHost;
  /** 配置里这个 agent 的启动设置（每次现取，配置热更新立刻生效） */
  settings: () => AgentSettings | undefined;
  /** 全部 agent（拉进程前要去掉各家绑会话的环境变量） */
  catalog: () => AgentCatalog;
  /** 这一轮的输出文件放在哪个目录 */
  turnDir: (turnId: string) => string;
  home: string;
  platform: "win32" | "posix";
  logger: Logger;
  now: () => number;
}

/**
 * 命令行类 agent 的通用接法：一轮一个进程，按描述拼参数，输出写文件，进程退出后读结果。
 * 新接一个命令行类的 agent 只要写一份描述（core/agents），不用改这里。
 */
export function createCliDriver(deps: CliDriverDeps): AgentDriver {
  const { spec, host } = deps;
  const openCheckCache = new Map<string, { at: number; open: Set<string> | null }>();

  async function sessionEnv(session: SessionRecord): Promise<Record<string, string>> {
    return buildSessionEnv(await host.workerEnv(), session, deps.home, deps.catalog());
  }

  async function resolveCommand(env: Record<string, string>) {
    return resolveAgentExecutable(
      spec.command,
      deps.settings()?.command ?? null,
      readPathVar(env),
      deps.platform,
      spec.npmPackage ?? null,
    );
  }

  function outFiles(turnId: string): { out: string; err: string } {
    const dir = deps.turnDir(turnId);
    return { out: join(dir, "out.txt"), err: join(dir, "err.log") };
  }

  function trackProcess(
    turnId: string,
    pid: number,
    identity: ProcessIdentity,
    adopted: boolean,
    onExit: ((listener: (exit: ProcessExitInfo) => void) => void) | null,
  ): DriverTurn {
    let exit: ProcessExitInfo | null = null;
    let stopped = false;
    let lastAliveCheck = 0;
    onExit?.((info) => {
      exit = info;
    });
    return {
      async poll(nowMs: number): Promise<TurnOutcome | null> {
        if (exit === null) {
          if (!adopted || nowMs - lastAliveCheck < ADOPTED_ALIVE_CHECK_MS) {
            return null;
          }
          lastAliveCheck = nowMs;
          if (await host.isAlive(pid, identity)) {
            return null;
          }
          exit = { code: null, signal: null };
        }
        const result = await readResult(turnId);
        return {
          ...toOutcome(result, exit.code, stopped),
          cumulative: spec.output.usage.cumulative,
        };
      },
      async stop(): Promise<void> {
        stopped = true;
        await host.kill(pid, identity);
      },
    };
  }

  async function readResult(turnId: string): Promise<CliTurnResult> {
    const files = outFiles(turnId);
    const [stdout, stderr] = await Promise.all([readText(files.out), readText(files.err)]);
    return parseCliOutput(spec.output, stdout, stderr);
  }

  async function runOpenCheck(session: SessionRecord, fresh: boolean): Promise<Set<string> | null> {
    const check = spec.openCheck;
    if (check === null) {
      return null;
    }
    const key = JSON.stringify(session.agentEnv);
    const cached = openCheckCache.get(key);
    const nowMs = deps.now();
    const maxAge = fresh ? OPEN_CHECK_FRESH_MS : OPEN_CHECK_TTL_MS;
    if (cached !== undefined && nowMs - cached.at < maxAge) {
      return cached.open;
    }
    let open: Set<string> | null = null;
    try {
      const env = await sessionEnv(session);
      const command = await resolveCommand(env);
      const result = await runQuick(
        command.executable,
        [...command.prefixArgs, ...check.args],
        env,
        OPEN_CHECK_TIMEOUT_MS,
      );
      if (result.code === 0) {
        open = parseOpenCheckOutput(check.refPath, result.stdout);
      }
    } catch (error) {
      deps.logger.warn(`查 ${spec.label} 哪些会话被人开着失败：${messageOf(error)}`);
    }
    openCheckCache.set(key, { at: nowMs, open });
    return open;
  }

  return {
    spec,

    async preflight(): Promise<void> {
      await resolveCommand(stripAgentEnv(await host.workerEnv(), deps.catalog()));
    },

    async startTurn(input: StartTurnInput): Promise<StartedTurn> {
      const { session, turn } = input;
      if (spec.sessionRef === "generated" && session.agentRef === null) {
        throw new FleetError("internal", `会话 ${session.id} 缺少工具里的会话编号`);
      }
      if (!input.isFirst && session.agentRef === null) {
        throw new FleetError(
          "conflict",
          "这条会话在工具里的编号还没拿到（第一轮可能没成功），续不上；移出名册重建一条",
        );
      }
      const env = await sessionEnv(session);
      const command = await resolveCommand(env);
      const args = buildCliTurnArgs(spec, {
        isFirst: input.isFirst,
        sessionRef: session.agentRef,
        name: session.name,
        prompt: input.prompt,
        model: session.model,
        cwd: session.cwd,
        extraArgs: [...(deps.settings()?.extraArgs ?? []), ...session.extraArgs],
      });
      const files = outFiles(turn.id);
      const spawned = await host.spawn({
        command,
        args,
        cwd: session.cwd,
        env,
        stdoutPath: files.out,
        stderrPath: files.err,
        files: [],
      });
      const spawnedAtMs = deps.now();
      const identity: ProcessIdentity = { image: spawned.image, spawnedAtMs };
      return {
        agentRef: null,
        pid: spawned.pid,
        processImage: spawned.image,
        spawnedAt: new Date(spawnedAtMs).toISOString(),
        baselineSteps: null,
        handle: trackProcess(turn.id, spawned.pid, identity, false, (listener) =>
          spawned.onExit(listener),
        ),
      };
    },

    adopt(_session: SessionRecord, turn: TurnRecord): DriverTurn {
      if (turn.pid === null) {
        // 进程号还没写进库服务就停了：进程有没有起来都不知道，按「接管不了」收尾。
        return {
          async poll(): Promise<TurnOutcome> {
            return failed("服务重启时这一轮还没拿到进程号，结果不明");
          },
          async stop(): Promise<void> {},
        };
      }
      const identity: ProcessIdentity = {
        image: turn.processImage,
        spawnedAtMs: turn.spawnedAt === null ? null : Date.parse(turn.spawnedAt),
      };
      return trackProcess(turn.id, turn.pid, identity, true, null);
    },

    async probe(
      sessions: readonly SessionRecord[],
      fresh: boolean,
    ): Promise<Map<string, ProbeState>> {
      const states = new Map<string, ProbeState>();
      // 同一份存档只查一次：送达泵一遍里可能有好几条会话等着送。
      const checked = new Map<string, Set<string> | null>();
      for (const session of sessions) {
        if (session.agentRef === null) {
          continue;
        }
        const key = JSON.stringify(session.agentEnv);
        const open = checked.has(key)
          ? (checked.get(key) ?? null)
          : await runOpenCheck(session, fresh);
        checked.set(key, open);
        if (open !== null) {
          states.set(session.id, open.has(session.agentRef) ? "busy" : "idle");
        }
      }
      return states;
    },
  };
}

function toOutcome(result: CliTurnResult, exitCode: number | null, stopped: boolean): TurnOutcome {
  if (stopped) {
    return {
      status: "cancelled",
      finalText: result.finalText,
      usage: result.usage,
      errorMessage: "已叫停",
      exitCode,
      agentRef: result.sessionRef,
    };
  }
  return {
    status: result.ok ? "completed" : "failed",
    finalText: result.finalText,
    usage: result.usage,
    errorMessage: result.ok ? null : result.errorMessage,
    exitCode,
    agentRef: result.sessionRef,
  };
}

function failed(message: string): TurnOutcome {
  return {
    status: "failed",
    finalText: null,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      costUsd: null,
    },
    errorMessage: message,
    exitCode: null,
    agentRef: null,
  };
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
