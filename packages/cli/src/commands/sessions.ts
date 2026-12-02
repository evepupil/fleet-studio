import { API_PATHS, type SessionView } from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs } from "../args.js";
import { createFleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { EXIT_CODE } from "../errors.js";
import { renderSessionTable } from "../format/sessions.js";
import { resolveHome } from "../home.js";
import { resolveProject } from "../project.js";

const SESSIONS_OPTIONS = {
  all: { type: "boolean" },
  project: { type: "string" },
  group: { type: "string" },
  removed: { type: "boolean" },
} as const;

const SESSIONS_HELP = `用法：fleet sessions [选项]
看名册里有谁：名字、编号、角色、组、agent、忙不忙。

选项：
  --all            列出全部项目的会话，默认只列当前项目
  --project <目录>  指定项目目录
  --group <组名>    只看这个组
  --removed        连移出名册的也列出来
  --json           原样输出接口返回的 JSON
  --home <目录>     覆盖数据目录`;

export async function runSessionsCommand(
  argv: readonly string[],
  deps: CommandDeps,
): Promise<number> {
  const { values } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...SESSIONS_OPTIONS },
  });
  if (values.help) {
    deps.io.stdout(SESSIONS_HELP);
    return EXIT_CODE.ok;
  }

  const home = resolveHome(values.home, deps.env);
  const project =
    values.all === true
      ? undefined
      : resolveProject({
          projectFlag: values.project,
          cwdFlag: undefined,
          env: deps.env,
          cwd: deps.cwd,
        }).projectPath;
  const daemon = await ensureDaemon(home, deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const sessions = await client.getJson<SessionView[]>(API_PATHS.sessions, {
    project,
    group: values.group,
    removed: values.removed === true ? "1" : undefined,
  });

  if (values.json === true) {
    deps.io.stdout(JSON.stringify(sessions, null, 2));
    return EXIT_CODE.ok;
  }
  for (const line of renderSessionTable(sessions)) {
    deps.io.stdout(line);
  }
  return EXIT_CODE.ok;
}
