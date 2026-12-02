import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AgentCatalog,
  type AgentSpec,
  BUILTIN_AGENTS,
  createAgentCatalog,
  parseCliAgentFile,
} from "@fleet/core";
import type { Logger } from "../app/types.js";

/**
 * 能接的 agent（需求 W5.4、功能 13.24）：写在代码里的反重力桌面端，加上命令行类的描述文件。
 * 描述文件两处来源，同编号时用户的盖过仓库自带的（和角色文件同一个做法）：
 * - 仓库自带的 `agents/*.json`（Claude Code、Codex 命令行、反重力命令行）；
 * - 数据目录下的 `agents/*.json`（用户自己新接的）。
 * 服务启动时读一次；遇到不认识的 agent 编号时再读一次，新放进去的描述文件不用重启就能用
 * （已经认得的编号保留启动时那一份，改内容要重启）。
 * 改坏的文件跳过并记日志，不影响别的。
 */
export interface AgentStore {
  catalog(): AgentCatalog;
  /** 重新读描述文件；返回新读到的（之前没有的）agent 编号 */
  reload(): Promise<string[]>;
}

export async function createAgentStore(
  home: string,
  builtinRoot: string,
  logger: Logger,
): Promise<AgentStore> {
  const dirs = [join(builtinRoot, "agents"), join(home, "agents")];
  let current = createAgentCatalog(await loadSpecs(dirs, logger));
  return {
    catalog(): AgentCatalog {
      return current;
    },
    async reload(): Promise<string[]> {
      const before = new Set(current.list().map((spec) => spec.id));
      // 已经认得的 agent 照旧（驱动按启动时的描述建好了，改了内容要重启才生效）；
      // 写坏或删掉的文件也不让它从目录里消失，不然拉会话进程时就不再清它那几个绑会话的变量。
      current = createAgentCatalog([...(await loadSpecs(dirs, logger)), ...current.list()]);
      return current
        .list()
        .map((spec) => spec.id)
        .filter((id) => !before.has(id));
    },
  };
}

async function loadSpecs(dirs: readonly string[], logger: Logger): Promise<AgentSpec[]> {
  const specs: AgentSpec[] = [...BUILTIN_AGENTS];
  for (const dir of dirs) {
    let names: string[];
    try {
      names = (await readdir(dir)).filter((name) => name.toLowerCase().endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(dir, name);
      let value: unknown;
      try {
        value = JSON.parse(await readFile(path, "utf8"));
      } catch (error) {
        logger.warn(`agent 描述文件读不了，跳过：${path}：${messageOf(error)}`);
        continue;
      }
      const parsed = parseCliAgentFile(value);
      if (!parsed.ok) {
        logger.warn(`agent 描述文件写得不对，跳过：${path}：${parsed.error}`);
        continue;
      }
      specs.push(parsed.spec);
    }
  }
  return specs;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
