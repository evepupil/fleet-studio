import { join } from "node:path";
import type { AgentSpec } from "@fleet/core";
import type { ConfigStore, Logger } from "../../app/types.js";
import type { ProcessHost } from "../../process/types.js";
import type { AgentStore } from "../agentStore.js";
import { stripAgentEnv } from "../sessionEnv.js";
import type { AgentDriver } from "../types.js";
import { createAntigravityDriver } from "./antigravity/antigravityDriver.js";
import { createDesktopClient } from "./antigravity/desktopClient.js";
import { createCliDriver } from "./cliDriver.js";

export interface DriverFactoryDeps {
  host: ProcessHost;
  config: ConfigStore;
  logger: Logger;
  agents: AgentStore;
  home: string;
  homeDir: string;
  platform: "win32" | "posix";
  now: () => number;
}

/** 会话每一轮的输出放在数据目录的 sessions/<轮次编号>/ 下。 */
export function sessionTurnDir(home: string, turnId: string): string {
  return join(home, "sessions", turnId);
}

/** 按 agent 描述的种类装驱动：命令行类共用一份按描述工作的实现，反重力桌面端单独一份。 */
export function createDriver(spec: AgentSpec, deps: DriverFactoryDeps): AgentDriver {
  switch (spec.kind) {
    case "cli":
      return createCliDriver({
        spec,
        host: deps.host,
        settings: () => deps.config.current().sessions.agents[spec.id],
        catalog: () => deps.agents.catalog(),
        turnDir: (turnId) => sessionTurnDir(deps.home, turnId),
        home: deps.home,
        platform: deps.platform,
        logger: deps.logger,
        now: deps.now,
      });
    case "antigravity-desktop":
      return createAntigravityDriver({
        spec,
        now: deps.now,
        client: createDesktopClient({
          homeDir: deps.homeDir,
          now: deps.now,
          env: async () => stripAgentEnv(await deps.host.workerEnv(), deps.agents.catalog()),
        }),
      });
  }
}

/** 给目录里现有的每个 agent 装好驱动。 */
export function createDriverRegistry(deps: DriverFactoryDeps): Map<string, AgentDriver> {
  const drivers = new Map<string, AgentDriver>();
  for (const spec of deps.agents.catalog().list()) {
    drivers.set(spec.id, createDriver(spec, deps));
  }
  return drivers;
}
