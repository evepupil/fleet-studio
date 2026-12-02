#!/usr/bin/env node
/**
 * 假 Claude Code：模仿 `claude -p ... --output-format json` 和 `claude agents --json`，
 * 给第四版「会话名册与互发消息」的集成测试用，不依赖真实模型。
 *
 * 状态放在环境变量 FAKE_CLAUDE_STATE 指向的目录里：
 * - sessions/<会话编号>.jsonl：这条会话收到过的每一段话（有这个文件就算会话存在）；
 * - calls.jsonl：每次被调用记一行 {at, pid, sessionRef, resume, prompt, fleetSessionId, archive}；
 * - open.txt：「正被人开着」的会话编号，一行一个，`agents --json` 照它输出。
 * 话里出现 [[sleep:毫秒]] 就先等这么久再答，用来模拟「这一轮还在跑」。
 * 输出字段照调研 2.1 的真实样本：session_id、result、is_error、usage、total_cost_usd。
 *
 * 纯 JavaScript、只用 Node 内置模块，Node 24 直接跑。
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const stateDir = process.env.FAKE_CLAUDE_STATE ?? join(process.cwd(), ".fake-claude");
mkdirSync(join(stateDir, "sessions"), { recursive: true });

const args = process.argv.slice(2);

if (args[0] === "agents") {
  const openFile = join(stateDir, "open.txt");
  const open = existsSync(openFile)
    ? readFileSync(openFile, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "")
    : [];
  process.stdout.write(
    JSON.stringify(
      open.map((sessionId) => ({ kind: "interactive", sessionId, status: "idle", pid: 1 })),
    ),
  );
  process.exit(0);
}

function flagValue(flag) {
  const index = args.indexOf(flag);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : null;
}

const created = flagValue("--session-id");
const resumed = flagValue("--resume");
const sessionRef = created ?? resumed;
const prompt = args[args.length - 1] ?? "";

appendFileSync(
  join(stateDir, "calls.jsonl"),
  `${JSON.stringify({
    at: Date.now(),
    pid: process.pid,
    sessionRef,
    resume: resumed !== null,
    name: flagValue("-n"),
    model: flagValue("--model"),
    prompt,
    fleetSessionId: process.env.FLEET_SESSION_ID ?? null,
    archive: process.env.CLAUDE_CONFIG_DIR ?? null,
  })}\n`,
);

if (sessionRef === null) {
  process.stderr.write("Error: --session-id or --resume is required in this fake\n");
  process.exit(1);
}

const sessionFile = join(stateDir, "sessions", `${sessionRef}.jsonl`);
if (resumed !== null && !existsSync(sessionFile)) {
  process.stderr.write(`No conversation found with session ID: ${sessionRef}\n`);
  process.exit(1);
}
appendFileSync(sessionFile, `${JSON.stringify({ at: Date.now(), prompt })}\n`);

const sleepMatch = /\[\[sleep:(\d+)\]\]/.exec(prompt);
const delayMs = sleepMatch === null ? 30 : Number(sleepMatch[1]);

setTimeout(() => {
  const turns = readFileSync(sessionFile, "utf8")
    .split(/\r?\n/)
    .filter((line) => line !== "").length;
  process.stdout.write(
    JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      session_id: sessionRef,
      result: `第 ${turns} 段收到`,
      num_turns: 1,
      total_cost_usd: 0.001,
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_read_input_tokens: 100,
        cache_creation_input_tokens: 0,
      },
    }),
  );
  process.exit(0);
}, delayMs);
