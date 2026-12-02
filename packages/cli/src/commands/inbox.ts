import { API_PATHS, INBOX_WAIT_MAX_SECONDS, type InboxResponse } from "@fleet/core";
import { COMMON_OPTIONS, parseCommandArgs } from "../args.js";
import { createFleetClient } from "../client.js";
import type { CommandDeps } from "../context.js";
import { ensureDaemon } from "../daemon/discover.js";
import { EXIT_CODE } from "../errors.js";
import { resolveHome } from "../home.js";
import { fetchAgents } from "../sessions/agents.js";
import { collectSenderHint, isTerminal } from "../sessions/identity.js";

const INBOX_OPTIONS = {
  wait: { type: "boolean" },
  from: { type: "string" },
} as const;

const INBOX_HELP = `用法：fleet inbox [--wait] [--from <你的名字或编号>]
取发给你（名册里的这条会话）、还排着的消息，按顺序打印「[发送者名字 · 编号] 原话」。

人开着交互窗口时 fleet 没法把消息直接送进去，可以在后台挂着：
  fleet inbox --wait --from <你的编号>
有消息时它打印出来就退出，工具会因此把你叫起来；处理完要继续等，就再挂一次。

选项：
  --wait            没有消息就一直等，直到有为止
  --from <名字或编号>  你是谁；在 fleet 建的会话、Claude Code、反重力、Codex 的会话里一般认得出来
  --json            原样输出接口返回的 JSON
  --home <目录>      覆盖数据目录`;

export async function runInboxCommand(argv: readonly string[], deps: CommandDeps): Promise<number> {
  const { values } = parseCommandArgs({
    args: argv,
    options: { ...COMMON_OPTIONS, ...INBOX_OPTIONS },
  });
  if (values.help) {
    deps.io.stdout(INBOX_HELP);
    return EXIT_CODE.ok;
  }
  const daemon = await ensureDaemon(resolveHome(values.home, deps.env), deps.env);
  const client = createFleetClient(daemon.baseUrl, daemon.token);
  const agents = await fetchAgents(client);
  const me = collectSenderHint(deps.env, values.from, isTerminal(deps.stdin), agents);
  const waitSec = values.wait === true ? INBOX_WAIT_MAX_SECONDS : 0;

  // 一次请求最多挂 50 秒；带 --wait 时没等到就接着再挂，直到有消息。
  for (;;) {
    const response = await client.postJson<InboxResponse>(
      API_PATHS.inbox,
      { me, waitSec },
      { timeoutMs: (waitSec + 15) * 1000 },
    );
    // 这条会话后来又挂了一条收件箱，由那条接着等，这一条安静退出。
    if (response.superseded) {
      deps.io.stdout("另一条收件箱命令接着在等，这一条退出");
      return EXIT_CODE.ok;
    }
    if (values.json === true) {
      if (response.messages.length > 0 || values.wait !== true) {
        deps.io.stdout(JSON.stringify(response, null, 2));
        return EXIT_CODE.ok;
      }
      continue;
    }
    if (response.messages.length > 0) {
      for (const item of response.messages) {
        deps.io.stdout(item.envelope);
        deps.io.stdout("");
      }
      deps.io.stdout(
        `（以上是 fleet 送给 ${response.session.name} 的消息。处理完要继续等，就再在后台运行：${response.again}）`,
      );
      return EXIT_CODE.ok;
    }
    if (values.wait !== true) {
      deps.io.stdout("没有新消息");
      return EXIT_CODE.ok;
    }
  }
}
