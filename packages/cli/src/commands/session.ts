import {
  type AgentView,
  API_PATHS,
  type CreateSessionResponse,
  type RegisterSessionResponse,
  type SessionDetail,
  type SessionView,
} from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs } from "../args.js";
import { createFleetClient, type FleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { CliUsageError, EXIT_CODE } from "../errors.js";
import { renderSessionDetail, stateLabel } from "../format/sessions.js";
import { resolveHome } from "../home.js";
import { resolveProject } from "../project.js";
import { readPromptBody } from "../prompt.js";
import { collectAgentEnv, collectSenderHint, isTerminal } from "../sessions/identity.js";

const SESSION_HELP = `用法：fleet session <动作> [参数...]
管理名册里的会话。

动作：
  new       在某个 agent 里新建一条会话并登记进名册
  register  把你在工具里手动开的这条会话登记进名册（在那条会话里运行）
  show   看一条会话：属性、接着聊的办法、最近几轮、最近的消息
  set    改名字、改说明
  rm     移出名册（工具里的会话还在，人照样能打开）
  stop   叫停它正在跑的这一轮
  open   给出在它自己的工具里接着聊的办法

每个动作都支持 --help。查名册用 fleet sessions，发消息用 fleet send。`;

const NEW_OPTIONS = {
  agent: { type: "string" },
  name: { type: "string" },
  role: { type: "string" },
  group: { type: "string" },
  workflow: { type: "string" },
  desc: { type: "string" },
  model: { type: "string" },
  cwd: { type: "string" },
  project: { type: "string" },
  arg: { type: "string", multiple: true },
  from: { type: "string" },
  "prompt-file": { type: "string" },
} as const;

const NEW_HELP = `用法：fleet session new [选项] [第一句话]
在 agent 里新建一条会话：起好名字、登记进名册，把开场那段话（它叫什么、角色的职责、
组的工作流、同组有谁、查名册和发消息怎么写）和你给的第一句话一起送进去。
往已有的组里加人时沿用组的工作流。

agent：claude-code（Claude Code 命令行）、antigravity-desktop（反重力桌面端，要开着）

选项：
  --agent <agent>     不写就用角色文件里的默认，再没有就是 claude-code
  --name <名字>        默认「角色-组名」
  --role <角色>        例如 开发
  --group <组名>       例如 视频
  --workflow <工作流>   新组照哪份工作流（fleet group roles 列出可用的）；已有的组沿用自己的
  --desc <一句说明>
  --model <模型>       例如 haiku；反重力桌面端可以写 flash_lite、flash、pro
  --cwd <目录>         会话的工作目录，默认当前目录
  --project <目录>     归属的项目目录，默认工作目录所在的 git 仓库
  --arg <参数>         每一轮都额外加的启动参数，可以写多次（只对 Claude Code 有效）
  --from <名字或编号>   第一句话的发送者；人发的写 用户
  --prompt-file <文件>  第一句话从文件读；也可以写 - 从标准输入读
  --json              原样输出接口返回的 JSON
  --home <目录>        覆盖数据目录`;

const REF_HELP: Readonly<Record<string, string>> = {
  show: "用法：fleet session show <名字或编号> [--json]",
  rm: "用法：fleet session rm <名字或编号> [--json]\n移出名册。工具里的会话还在，人照样能打开；还排着发给它的消息记成没送到。",
  stop: "用法：fleet session stop <名字或编号> [--json]\n叫停它正在跑的这一轮。",
  open: "用法：fleet session open <名字或编号>\n给出在它自己的工具里接着聊的办法。",
};

const SET_OPTIONS = {
  name: { type: "string" },
  desc: { type: "string" },
} as const;

const SET_HELP = `用法：fleet session set <名字或编号> [--name <新名字>] [--desc <新说明>]
改名字、改说明。名字是发消息的地址，改了以后别的会话要用新名字找它。`;

export async function runSessionCommand(
  argv: readonly string[],
  deps: CommandDeps,
): Promise<number> {
  const [action, ...rest] = argv;
  switch (action) {
    case "new":
      return runNew(rest, deps);
    case "set":
      return runSet(rest, deps);
    case "register":
      return runRegister(rest, deps);
    case "show":
    case "rm":
    case "stop":
    case "open":
      return runRefAction(action, rest, deps);
    case undefined:
    case "--help":
    case "help":
      deps.io.stdout(SESSION_HELP);
      return action === undefined ? EXIT_CODE.usage : EXIT_CODE.ok;
    default:
      throw new CliUsageError(`不认识的动作：${action}。用 fleet session --help 查看用法`);
  }
}

async function connect(home: string | undefined, deps: CommandDeps): Promise<FleetClient> {
  const daemon = await ensureDaemon(resolveHome(home, deps.env), deps.env);
  return createFleetClient(daemon.baseUrl, daemon.token);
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
  const hasFirst = positionals.length > 0 || values["prompt-file"] !== undefined;
  const firstMessage = hasFirst
    ? await readPromptBody({ positionals, promptFile: values["prompt-file"] }, deps.stdin)
    : undefined;
  const { projectPath, cwd } = resolveProject({
    projectFlag: values.project,
    cwdFlag: values.cwd,
    env: deps.env,
    cwd: deps.cwd,
  });

  const client = await connect(values.home, deps);
  const agents = await client.getJson<AgentView[]>(API_PATHS.agents);
  const response = await client.postJson<CreateSessionResponse>(
    API_PATHS.sessions,
    {
      agent: values.agent,
      projectPath,
      cwd,
      name: values.name,
      role: values.role,
      groupName: values.group,
      workflow: values.workflow,
      description: values.desc,
      model: values.model,
      firstMessage,
      agentEnv: collectAgentEnv(values.agent, deps.env, agents),
      extraArgs: values.arg ?? [],
      from: collectSenderHint(deps.env, values.from, isTerminal(deps.stdin), agents),
    },
    // 反重力桌面端新建对话要等它返回编号，给足时间。
    { timeoutMs: 90_000 },
  );

  if (values.json === true) {
    deps.io.stdout(JSON.stringify(response, null, 2));
    return EXIT_CODE.ok;
  }
  const { session } = response;
  deps.io.stdout(
    `已建：${session.name}（${session.id}）· ${session.agentLabel} · 第一轮${session.state === "busy" ? "在跑" : "已结束"}`,
  );
  deps.io.stdout(`接着聊：${response.openHint}`);
  return EXIT_CODE.ok;
}

const REGISTER_OPTIONS = {
  name: { type: "string" },
  role: { type: "string" },
  group: { type: "string" },
  desc: { type: "string" },
  workflow: { type: "string" },
  agent: { type: "string" },
  ref: { type: "string" },
  cwd: { type: "string" },
  project: { type: "string" },
} as const;

const REGISTER_HELP = `用法：fleet session register [选项]
在你手动开的那条会话里运行：认出它是哪个工具的哪条会话，登记进名册，然后打印它在名册里叫什么、
职责、组的工作流、同组有谁、查名册和发消息怎么写，以及开着交互窗口时怎么挂着收消息。

选项：
  --name <名字>        默认「角色-组名」
  --role <角色>
  --group <组名>       加进已有的组时沿用组的工作流
  --workflow <工作流>   新组照哪份工作流
  --desc <一句说明>
  --agent <agent>      认不出、或几个工具分不清时写明
  --ref <会话编号>      不在那条会话里运行时，和 --agent 一起写明是哪条
  --cwd <目录>         会话的工作目录，默认当前目录
  --project <目录>     归属的项目目录，默认工作目录所在的 git 仓库
  --json              原样输出接口返回的 JSON
  --home <目录>        覆盖数据目录`;

async function runRegister(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...REGISTER_OPTIONS },
  });
  if (values.help) {
    deps.io.stdout(REGISTER_HELP);
    return EXIT_CODE.ok;
  }
  const { projectPath, cwd } = resolveProject({
    projectFlag: values.project,
    cwdFlag: values.cwd,
    env: deps.env,
    cwd: deps.cwd,
  });
  const client = await connect(values.home, deps);
  const agents = await client.getJson<AgentView[]>(API_PATHS.agents);
  const response = await client.postJson<RegisterSessionResponse>(API_PATHS.sessionRegister, {
    agent: values.agent,
    ref: values.ref,
    from: collectSenderHint(deps.env, undefined, isTerminal(deps.stdin), agents),
    projectPath,
    cwd,
    name: values.name,
    role: values.role,
    groupName: values.group,
    description: values.desc,
    workflow: values.workflow,
    agentEnv: collectAgentEnv(values.agent, deps.env, agents),
  });
  if (values.json === true) {
    deps.io.stdout(JSON.stringify(response, null, 2));
    return EXIT_CODE.ok;
  }
  deps.io.stdout(response.intro);
  return EXIT_CODE.ok;
}

async function runSet(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values, positionals } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...SET_OPTIONS },
    allowPositionals: true,
  });
  if (values.help) {
    deps.io.stdout(SET_HELP);
    return EXIT_CODE.ok;
  }
  const ref = requireRef(positionals);
  if (values.name === undefined && values.desc === undefined) {
    throw new CliUsageError("至少给出 --name 或 --desc 中的一项");
  }
  const client = await connect(values.home, deps);
  const { session } = await client.patchJson<{ session: SessionView }>(API_PATHS.session(ref), {
    name: values.name,
    description: values.desc,
  });
  if (values.json === true) {
    deps.io.stdout(JSON.stringify({ session }, null, 2));
    return EXIT_CODE.ok;
  }
  deps.io.stdout(
    `已改：${session.name}（${session.id}）${session.description ? `：${session.description}` : ""}`,
  );
  return EXIT_CODE.ok;
}

async function runRefAction(
  action: "show" | "rm" | "stop" | "open",
  argv: readonly string[],
  deps: CommandDeps,
): Promise<number> {
  const { values, positionals } = parseCommandArgs({
    args: argv,
    options: COMMON_OPTIONS,
    allowPositionals: true,
  });
  if (values.help) {
    deps.io.stdout(REF_HELP[action] ?? SESSION_HELP);
    return EXIT_CODE.ok;
  }
  const ref = requireRef(positionals);
  const client = await connect(values.home, deps);

  if (action === "show" || action === "open") {
    const detail = await client.getJson<SessionDetail>(API_PATHS.session(ref));
    if (values.json === true) {
      deps.io.stdout(JSON.stringify(detail, null, 2));
      return EXIT_CODE.ok;
    }
    const lines = action === "open" ? [detail.openHint] : renderSessionDetail(detail, deps.now());
    for (const line of lines) {
      deps.io.stdout(line);
    }
    return EXIT_CODE.ok;
  }

  const { session } =
    action === "rm"
      ? await client.deleteJson<{ session: SessionView }>(API_PATHS.session(ref))
      : await client.postEmpty<{ session: SessionView }>(API_PATHS.sessionStop(ref));
  if (values.json === true) {
    deps.io.stdout(JSON.stringify({ session }, null, 2));
    return EXIT_CODE.ok;
  }
  deps.io.stdout(
    action === "rm"
      ? `已移出名册：${session.name}（${session.id}），工具里的会话还在`
      : `已叫停：${session.name}（${session.id}）· ${stateLabel(session)}`,
  );
  return EXIT_CODE.ok;
}

function requireRef(positionals: readonly string[]): string {
  const [ref] = positionals;
  if (ref === undefined) {
    throw new CliUsageError("请给出会话的名字或编号");
  }
  return ref;
}
