import { join } from "node:path";
import { listAgents } from "@fleet/core";
import type { ConfigStore, Logger } from "../../app/types.js";
import type { ProcessHost } from "../../process/types.js";
import { stripAgentEnv } from "../sessionEnv.js";
import type { AgentDriver } from "../types.js";
import { createAntigravityDriver } from "./antigravity/antigravityDriver.js";
import { createDesktopClient } from "./antigravity/desktopClient.js";
import { createCliDriver } from "./cliDriver.js";

export interface DriverRegistryDeps {
  host: ProcessHost;
  config: ConfigStore;
  logger: Logger;
  home: string;
  homeDir: string;
  platform: "win32" | "posix";
  now: () => number;
}

/** 会话每一轮的输出放在数据目录的 sessions/<轮次编号>/ 下。 */
export function sessionTurnDir(home: string, turnId: string): string {
  return join(home, "sessions", turnId);
}

/** 按 agent 描述的种类装好驱动：命令行类共用一份实现，反重力桌面端单独一份。 */
export function createDriverRegistry(deps: DriverRegistryDeps): Map<string, AgentDriver> {
  const drivers = new Map<string, AgentDriver>();
  for (const spec of listAgents()) {
    switch (spec.kind) {
      case "cli":
        drivers.set(
          spec.id,
          createCliDriver({
            spec,
            host: deps.host,
            settings: () => deps.config.current().sessions.agents[spec.id],
            turnDir: (turnId) => sessionTurnDir(deps.home, turnId),
            home: deps.home,
            platform: deps.platform,
            logger: deps.logger,
            now: deps.now,
          }),
        );
        break;
      case "antigravity-desktop":
        drivers.set(
          spec.id,
          createAntigravityDriver({
            spec,
            now: deps.now,
            client: createDesktopClient({
              homeDir: deps.homeDir,
              now: deps.now,
              env: async () => stripAgentEnv(await deps.host.workerEnv()),
            }),
          }),
        );
        break;
    }
  }
  return drivers;
}
