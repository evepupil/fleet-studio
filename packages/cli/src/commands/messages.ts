import { API_PATHS, type MessageView } from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs, parsePositiveInteger } from "../args.js";
import { createFleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { CliUsageError, EXIT_CODE } from "../errors.js";
import { renderMessages } from "../format/sessions.js";
import { resolveHome } from "../home.js";
import { resolveProject } from "../project.js";

const MESSAGES_OPTIONS = {
  session: { type: "string" },
  with: { type: "string" },
  group: { type: "string" },
  project: { type: "string" },
  all: { type: "boolean" },
  limit: { type: "string" },
  before: { type: "string" },
} as const;

const MESSAGES_HELP = `用法：fleet messages [选项]
看会话之间的消息记录：谁发给谁、什么时候、原话、送到没有。按时间先后排。

选项：
  --session <名字或编号>  只看它发的和发给它的
  --with <名字或编号>     和 --session 一起用：只看这两条会话之间的
  --group <组名>          只看这个组的
  --project <目录>        指定项目目录；默认当前项目
  --all                  全部项目
  --limit <条数>          最多看最近几条，默认 50
  --before <消息编号>      往前翻：只看编号比它小的
  --json                 原样输出接口返回的 JSON
  --home <目录>           覆盖数据目录`;

export async function runMessagesCommand(
  argv: readonly string[],
  deps: CommandDeps,
): Promise<number> {
  const { values } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...MESSAGES_OPTIONS },
  });
  if (values.help) {
    deps.io.stdout(MESSAGES_HELP);
    return EXIT_CODE.ok;
  }
  if (values.with !== undefined && values.session === undefined) {
    throw new CliUsageError("--with 要和 --session 一起用");
  }

  const home = resolveHome(values.home, deps.env);
  // 按会话看时不限项目；否则默认当前项目，--all 看全部。
  const project =
    values.session !== undefined || values.all === true
      ? undefined
      : resolveProject({
          projectFlag: values.project,
          cwdFlag: undefined,
          env: deps.env,
          cwd: deps.cwd,
        }).projectPath;
  const daemon = await ensureDaemon(home, deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const messages = await client.getJson<MessageView[]>(API_PATHS.messages, {
    session: values.session,
    with: values.with,
    group: values.group,
    project,
    limit: parsePositiveInteger(values.limit, "--limit"),
    before: parsePositiveInteger(values.before, "--before"),
  });

  if (values.json === true) {
    deps.io.stdout(JSON.stringify(messages, null, 2));
    return EXIT_CODE.ok;
  }
  // 接口给的是新的在前，显示时按时间先后。
  for (const line of renderMessages([...messages].reverse(), deps.now())) {
    deps.io.stdout(line);
  }
  return EXIT_CODE.ok;
}
