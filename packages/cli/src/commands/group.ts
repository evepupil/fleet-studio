import { API_PATHS, type CreateGroupResponse, type SessionRolesResponse } from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs } from "../args.js";
import { createFleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { CliUsageError, EXIT_CODE } from "../errors.js";
import { resolveHome } from "../home.js";
import { resolveProject } from "../project.js";
import { fetchAgents } from "../sessions/agents.js";
import { collectAgentEnv } from "../sessions/identity.js";

const GROUP_HELP = `用法：fleet group <动作> [参数...]
按工作流管理一组会话。

动作：
  new    一句话建组：工作流里用到的每个角色一条会话，起好名字、装好角色
  roles  列出可用的角色和工作流

单独往组里加人用 fleet session new --group <组名> --role <角色>。`;

const NEW_OPTIONS = {
  workflow: { type: "string" },
  agent: { type: "string", multiple: true },
  model: { type: "string", multiple: true },
  cwd: { type: "string" },
  project: { type: "string" },
  arg: { type: "string", multiple: true },
} as const;

const NEW_HELP = `用法：fleet group new <组名> [选项]
按工作流建齐一个组：每个角色一条会话，名字「角色-组名」，在各自的 agent 里建好，
开场里带上它的职责、这份工作流、同组有谁、查名册和发消息怎么写。

选项：
  --workflow <工作流>      默认「标准」（设计、开发、门禁）
  --agent <角色>=<agent>   某个角色用哪个 agent，可以写多次；不写用角色文件里的默认
                          例如 --agent 门禁=antigravity-desktop
  --model <角色>=<模型>    某个角色用哪个模型，可以写多次；例如 --model 设计=haiku
  --cwd <目录>             会话的工作目录，默认当前目录
  --project <目录>         归属的项目目录，默认工作目录所在的 git 仓库
  --arg <参数>             Claude Code 每一轮都额外加的启动参数，可以写多次
  --json                  原样输出接口返回的 JSON
  --home <目录>            覆盖数据目录`;

export async function runGroupCommand(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const [action, ...rest] = argv;
  switch (action) {
    case "new":
      return runNew(rest, deps);
    case "roles":
      return runRoles(rest, deps);
    case undefined:
    case "--help":
    case "help":
      deps.io.stdout(GROUP_HELP);
      return action === undefined ? EXIT_CODE.usage : EXIT_CODE.ok;
    default:
      throw new CliUsageError(`不认识的动作：${action}。用 fleet group --help 查看用法`);
  }
}

async function runNew(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values, positionals } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...NEW_OPTIONS },
    allowPositionals: true,
  });
  if (values.help) {
    deps.io.stdout(NEW_HELP);
    return EXIT_CODE.ok;
  }
  const [groupName] = positionals;
  if (groupName === undefined) {
    throw new CliUsageError("请给出组名");
  }
  const { projectPath, cwd } = resolveProject({
    projectFlag: values.project,
    cwdFlag: values.cwd,
    env: deps.env,
    cwd: deps.cwd,
  });
  const daemon = await ensureDaemon(resolveHome(values.home, deps.env), deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const agents = await fetchAgents(client);
  const response = await client.postJson<CreateGroupResponse>(
    API_PATHS.groups,
    {
      projectPath,
      cwd,
      groupName,
      workflow: values.workflow,
      agents: parsePairs(values.agent ?? [], "--agent"),
      models: parsePairs(values.model ?? [], "--model"),
      agentEnv: collectAgentEnv(undefined, deps.env, agents),
      extraArgs: values.arg ?? [],
    },
    // 每条会话都要等工具建好（反重力桌面端要等它返回编号），给足时间。
    { timeoutMs: 180_000 },
  );

  if (values.json === true) {
    deps.io.stdout(JSON.stringify(response, null, 2));
  } else {
    for (const { session, openHint } of response.sessions) {
      deps.io.stdout(`已建：${session.name}（${session.id}）· ${session.agentLabel}`);
      deps.io.stdout(`  接着聊：${openHint}`);
    }
    for (const { role, error } of response.failed) {
      deps.io.stdout(`没建成：${role}：${error}`);
    }
  }
  return response.failed.length === 0 ? EXIT_CODE.ok : EXIT_CODE.failure;
}

async function runRoles(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values } = parseCommandArgs({ args: argv, options: COMMON_OPTIONS });
  if (values.help) {
    deps.io.stdout("用法：fleet group roles [--json]\n列出可用的角色和工作流。");
    return EXIT_CODE.ok;
  }
  const daemon = await ensureDaemon(resolveHome(values.home, deps.env), deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const response = await client.getJson<SessionRolesResponse>(API_PATHS.sessionRoles);
  if (values.json === true) {
    deps.io.stdout(JSON.stringify(response, null, 2));
    return EXIT_CODE.ok;
  }
  deps.io.stdout("角色：");
  for (const role of response.roles) {
    const defaults = [role.agent, role.model].filter((item) => item !== null).join("，");
    deps.io.stdout(
      `  ${role.name}${defaults === "" ? "" : `（${defaults}）`}：${oneLine(role.duty)}`,
    );
  }
  deps.io.stdout("工作流：");
  for (const workflow of response.workflows) {
    deps.io.stdout(`  ${workflow.name}：${workflow.roles.join("、")}`);
  }
  return EXIT_CODE.ok;
}

/** 「角色=值」写法拆成对象；同一个角色写了两次以后面的为准。 */
function parsePairs(items: readonly string[], flag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of items) {
    const index = item.indexOf("=");
    if (index <= 0 || index === item.length - 1) {
      throw new CliUsageError(`${flag} 要写成「角色=值」，收到：${item}`);
    }
    result[item.slice(0, index).trim()] = item.slice(index + 1).trim();
  }
  return result;
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 60)}…` : flat;
}
