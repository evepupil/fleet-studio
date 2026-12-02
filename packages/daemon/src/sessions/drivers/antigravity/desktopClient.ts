import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type AntigravityHub,
  type AntigravityProject,
  type ConversationState,
  FleetError,
  parseAntigravityHub,
  parseAntigravityProject,
  parseTrajectorySummaries,
  pickAntigravityProject,
} from "@fleet/core";
import { isProcessAlive } from "../../../process/index.js";
import { readEnvVar } from "../../sessionEnv.js";
import { runQuick } from "../runQuick.js";

/**
 * 和反重力桌面端打交道的全部 IO（调研 5，2026-12-02 补测）：
 * - 入口：~/.gemini/antigravity/daemon/hub_<端口>.json 里的端口和访问口令，取进程还活着的那个；
 * - 新建、送话：桌面端自带的内部命令 language_server.exe agentapi；
 * - 忙闲和叫停：语言服务的本机接口 GetAllCascadeTrajectories、CancelCascadeInvocation。
 * 访问口令每次现读，只放进子进程环境和请求头，不写日志、不进库、不出这个文件。
 * 这些都是内部入口，没有对外承诺，桌面端升级可能变。
 */

const AGENTAPI_TIMEOUT_MS = 60_000;
const RPC_TIMEOUT_MS = 10_000;
/** 找到的入口缓存多久；调用失败时立刻作废重找 */
const HUB_TTL_MS = 10_000;
const RPC_PREFIX = "/exa.language_server_pb.LanguageServerService/";

export interface DesktopClientOptions {
  homeDir: string;
  /** 桌面端的安装位置取自 LOCALAPPDATA */
  env: () => Promise<Record<string, string>>;
  now: () => number;
}

export interface DesktopClient {
  /** 桌面端开着时返回全部对话的忙闲；没开返回 null */
  states(): Promise<Map<string, ConversationState> | null>;
  newConversation(input: {
    cwd: string;
    title: string;
    model: string | null;
    prompt: string;
  }): Promise<string>;
  sendMessage(conversationId: string, cwd: string, prompt: string): Promise<void>;
  /** 桌面端开着、并且有包含 cwd 的项目；不满足抛 FleetError */
  ensureReady(cwd: string): Promise<void>;
  cancel(conversationId: string): Promise<void>;
  /** 对话的逐行记录文件 */
  transcriptPath(conversationId: string): string;
}

export function createDesktopClient(options: DesktopClientOptions): DesktopClient {
  let cachedHub: { hub: AntigravityHub; at: number } | null = null;

  async function liveHub(): Promise<AntigravityHub | null> {
    const nowMs = options.now();
    if (cachedHub !== null && nowMs - cachedHub.at < HUB_TTL_MS) {
      return cachedHub.hub;
    }
    cachedHub = null;
    const dir = join(options.homeDir, ".gemini", "antigravity", "daemon");
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return null;
    }
    // 新写的文件最可能是活着的那个，按修改时间从新到旧试。
    const candidates: Array<{ hub: AntigravityHub; mtime: number }> = [];
    for (const name of names) {
      if (!name.startsWith("hub_") || !name.endsWith(".json")) {
        continue;
      }
      try {
        const path = join(dir, name);
        const hub = parseAntigravityHub(JSON.parse(await readFile(path, "utf8")));
        if (hub !== null) {
          candidates.push({ hub, mtime: (await stat(path)).mtimeMs });
        }
      } catch {
        // 读不懂的文件跳过
      }
    }
    candidates.sort((a, b) => b.mtime - a.mtime);
    for (const { hub } of candidates) {
      if (await isProcessAlive(hub.pid, "language_server.exe")) {
        cachedHub = { hub, at: nowMs };
        return hub;
      }
    }
    return null;
  }

  async function requireHub(): Promise<AntigravityHub> {
    const hub = await liveHub();
    if (hub === null) {
      throw new FleetError("runtime_unavailable", "反重力桌面端没开");
    }
    return hub;
  }

  async function rpc(method: string, body: unknown): Promise<unknown> {
    const hub = await requireHub();
    let response: Response;
    try {
      response = await fetch(`http://127.0.0.1:${hub.httpPort}${RPC_PREFIX}${method}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "connect-protocol-version": "1",
          "x-codeium-csrf-token": hub.csrfToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
      });
    } catch (error) {
      cachedHub = null;
      throw new FleetError("runtime_unavailable", `连不上反重力桌面端：${messageOf(error)}`);
    }
    if (!response.ok) {
      cachedHub = null;
      throw new FleetError("runtime_unavailable", `反重力桌面端返回 ${response.status}`);
    }
    return response.json();
  }

  async function projectFor(cwd: string): Promise<AntigravityProject> {
    const dir = join(options.homeDir, ".gemini", "config", "projects");
    const projects: AntigravityProject[] = [];
    try {
      for (const name of await readdir(dir)) {
        if (!name.endsWith(".json")) {
          continue;
        }
        try {
          const project = parseAntigravityProject(
            JSON.parse(await readFile(join(dir, name), "utf8")),
          );
          if (project !== null) {
            projects.push(project);
          }
        } catch {
          // 读不懂的项目文件跳过
        }
      }
    } catch {
      // 没有项目目录：下面统一报找不到
    }
    const picked = pickAntigravityProject(projects, cwd);
    if (picked === null) {
      throw new FleetError(
        "invalid_request",
        `反重力桌面端里没有包含 ${cwd} 的项目：先在桌面端打开这个目录`,
      );
    }
    return picked;
  }

  async function agentapi(cwd: string, args: readonly string[]): Promise<unknown> {
    const hub = await requireHub();
    const project = await projectFor(cwd);
    const base = await options.env();
    const localAppData =
      readEnvVar(base, "LOCALAPPDATA") ?? join(options.homeDir, "AppData", "Local");
    const exe = join(
      localAppData,
      "Programs",
      "antigravity",
      "resources",
      "bin",
      "language_server.exe",
    );
    const env: Record<string, string> = {
      ...base,
      ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${hub.httpPort}`,
      ANTIGRAVITY_CSRF_TOKEN: hub.csrfToken,
      ANTIGRAVITY_PROJECT_ID: project.id,
    };
    const result = await runQuick(exe, ["agentapi", ...args], env, AGENTAPI_TIMEOUT_MS);
    if (result.spawnError !== null) {
      throw new FleetError(
        "runtime_unavailable",
        `调不起反重力桌面端的内部命令：${result.spawnError}`,
      );
    }
    const parsed = parseJsonObject(result.stdout);
    if (result.code !== 0 || parsed === null) {
      cachedHub = null;
      // 子进程环境里有访问口令；万一它把口令打进输出，绝不能顺着错误说明进库、进日志。
      const reason = (result.stderr.trim() || result.stdout.trim())
        .split(hub.csrfToken)
        .join("***")
        .slice(0, 300);
      throw new FleetError("runtime_unavailable", `反重力桌面端拒绝了：${reason || "没有输出"}`);
    }
    return parsed;
  }

  return {
    async states(): Promise<Map<string, ConversationState> | null> {
      if ((await liveHub()) === null) {
        return null;
      }
      try {
        return parseTrajectorySummaries(await rpc("GetAllCascadeTrajectories", {}));
      } catch {
        return null;
      }
    },

    async newConversation(input): Promise<string> {
      const args = ["new-conversation"];
      if (input.model !== null) {
        args.push(`--model=${input.model}`);
      }
      args.push(`--title=${input.title}`, input.prompt);
      const parsed = await agentapi(input.cwd, args);
      const id = readConversationId(parsed);
      if (id === null) {
        throw new FleetError("runtime_unavailable", "反重力桌面端没有返回对话编号");
      }
      return id;
    },

    async sendMessage(conversationId: string, cwd: string, prompt: string): Promise<void> {
      await agentapi(cwd, ["send-message", conversationId, prompt]);
    },

    async ensureReady(cwd: string): Promise<void> {
      await requireHub();
      await projectFor(cwd);
    },

    async cancel(conversationId: string): Promise<void> {
      await rpc("CancelCascadeInvocation", { cascadeId: conversationId });
    },

    transcriptPath(conversationId: string): string {
      return join(
        options.homeDir,
        ".gemini",
        "antigravity",
        "brain",
        conversationId,
        ".system_generated",
        "logs",
        "transcript.jsonl",
      );
    },
  };
}

function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) {
    return null;
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** `{ response: { newConversation: { conversationId } } }` */
function readConversationId(value: unknown): string | null {
  const response = field(value, "response");
  const created = field(response, "newConversation");
  const id = field(created, "conversationId");
  return typeof id === "string" && id !== "" ? id : null;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
