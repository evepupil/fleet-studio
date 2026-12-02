import { API_PATHS, isWorkerId, type SendMessageResponse, type SubmitResponse } from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs, parsePositiveMinutes } from "../args.js";
import { createFleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { CliUsageError, EXIT_CODE } from "../errors.js";
import { describeSent } from "../format/sessions.js";
import { formatStatusLine } from "../format/statusLine.js";
import { resolveHome } from "../home.js";
import { readPromptBody } from "../prompt.js";
import { fetchAgents } from "../sessions/agents.js";
import { collectSenderHint, isTerminal } from "../sessions/identity.js";
import { DEFAULT_WAIT_TOTAL_TIMEOUT_SEC, waitAndReport } from "./wait.js";

const SEND_OPTIONS = {
  "prompt-file": { type: "string" },
  timeout: { type: "string" },
  wait: { type: "boolean" },
  brief: { type: "boolean" },
  from: { type: "string" },
} as const;

const SEND_HELP = `用法：fleet send <收件> [内容] [选项]
收件是名册里的会话（名字或编号）时：给它发一条消息。对方空闲就送进去叫醒它；
正在干活就排着，这一轮结束再送（能中途接话的工具直接送）。收到的会话看到的是
「[你的名字 · 编号] 原话」。
收件是苦工编号（w 开头）时：给已结束的苦工续接，和以前一样。

内容三选一：位置参数、--prompt-file <文件>、- （从标准输入读到结束）。

选项：
  --from <名字或编号>  发送者。在 fleet 建的会话、Claude Code 或反重力桌面端的会话里
                     一般认得出来；认不出时要写。人发的写 --from 用户
  --timeout <分钟>    只对苦工：这次运行的超时
  --wait             只对苦工：发完接着等，等同 fleet wait 这一个编号
  --brief            只对苦工、只在带 --wait 时生效：不打印回报原文
  --json             原样输出接口返回的 JSON
  --home <目录>       覆盖数据目录`;

export async function runSendCommand(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values, positionals } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...SEND_OPTIONS },
    allowPositionals: true,
  });

  if (values.help) {
    deps.io.stdout(SEND_HELP);
    return EXIT_CODE.ok;
  }

  const [target, ...rest] = positionals;
  if (target === undefined) {
    throw new CliUsageError("请给出收件：会话的名字或编号，或苦工编号");
  }

  const home = resolveHome(values.home, deps.env);
  const prompt = await readPromptBody(
    { positionals: rest, promptFile: values["prompt-file"] },
    deps.stdin,
  );

  if (!isWorkerId(target)) {
    if (values.wait === true || values.timeout !== undefined) {
      throw new CliUsageError("--wait 和 --timeout 只对苦工有效");
    }
    return sendToSession(target, prompt, values.from, values.json === true, home, deps);
  }
  if (values.from !== undefined) {
    throw new CliUsageError("--from 只对会话有效，续接苦工不用写");
  }
  const workerId = target;
  const timeoutMin = parsePositiveMinutes(values.timeout, "--timeout");

  const daemon = await ensureDaemon(home, deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const { worker } = await client.postJson<SubmitResponse>(API_PATHS.workerMessages(workerId), {
    prompt,
    timeoutMin,
  });

  const wantsJson = values.json === true;
  if (!wantsJson) {
    deps.io.stdout(formatStatusLine(worker, deps.now()));
  }

  if (values.wait !== true) {
    if (wantsJson) {
      deps.io.stdout(JSON.stringify({ worker }, null, 2));
    }
    return EXIT_CODE.ok;
  }
  return waitAndReport(
    [worker.id],
    {
      mode: "all",
      totalTimeoutSec: DEFAULT_WAIT_TOTAL_TIMEOUT_SEC,
      brief: values.brief === true,
      json: wantsJson,
    },
    client,
    deps.io,
    deps.now,
  );
}

/** 给名册里的会话发消息（需求 W2）。没送到（例如对方的工具没装）按失败退出。 */
async function sendToSession(
  to: string,
  content: string,
  from: string | undefined,
  json: boolean,
  home: string,
  deps: CommandDeps,
): Promise<number> {
  const daemon = await ensureDaemon(home, deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const agents = await fetchAgents(client);
  const response = await client.postJson<SendMessageResponse>(
    API_PATHS.messages,
    { to, content, from: collectSenderHint(deps.env, from, isTerminal(deps.stdin), agents) },
    // 对方空闲时服务要把消息真正送进去才返回（反重力桌面端要等它的内部命令），给足时间。
    { timeoutMs: 90_000 },
  );
  if (json) {
    deps.io.stdout(JSON.stringify(response, null, 2));
  } else {
    deps.io.stdout(describeSent(response.message));
  }
  return response.message.status === "failed" ? EXIT_CODE.failure : EXIT_CODE.ok;
}
