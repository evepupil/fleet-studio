import type { AgentSpec, AntigravityDesktopSpec, CliAgentSpec } from "./types.js";

/**
 * 内置的 agent 描述。命令行和参数的出处见 docs/调研/2026-12-01-跨agent接入实测.md。
 */

/**
 * Claude Code 命令行：一轮一个 `claude -p` 进程（调研 2.1）。
 * 建会话时 fleet 自己生成会话编号交给 --session-id，-n 起名让它出现在 claude --resume 的列表里；
 * 权限全开（需求 W5.5）；输出是一个 JSON 对象。
 * 送进去的话永远以「（fleet）」或「[」开头，不会被当成选项。
 */
export const CLAUDE_CODE_AGENT: CliAgentSpec = {
  id: "claude-code",
  label: "Claude Code",
  kind: "cli",
  midTurnDelivery: false,
  command: "claude",
  createArgs: [
    "-p",
    "--session-id",
    "{sessionRef}",
    "-n",
    "{name}",
    "--dangerously-skip-permissions",
    "--output-format",
    "json",
    "{prompt}",
  ],
  resumeArgs: [
    "-p",
    "--resume",
    "{sessionRef}",
    "--dangerously-skip-permissions",
    "--output-format",
    "json",
    "{prompt}",
  ],
  modelArgs: ["--model", "{model}"],
  sessionRef: "generated",
  output: "claude-json",
  archiveEnv: ["CLAUDE_CONFIG_DIR"],
  // 人正交互式开着的会话会出现在 claude agents --json 里，约半秒（2026-12-02 实测）。
  openCheck: { args: ["agents", "--json"], format: "claude-agents-json" },
  identityEnv: "CLAUDE_CODE_SESSION_ID",
  markerEnv: ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID"],
  // 2026-12-02 在 Claude Code 2.1.333 会话里跑命令时看到的、绑定那一条会话的变量。
  // CLAUDE_EFFORT 是那条会话的思考档位，传下去会让新会话也用同一档。
  dropEnv: [
    "CLAUDECODE",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_CHILD_NOTES_DIR",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_PID",
    "CLAUDE_EFFORT",
  ],
  dropEnvPrefixes: [],
  openHint: "在 {cwd} 运行：claude --resume {sessionRef}",
};

/**
 * 反重力桌面端（调研 5）：桌面端开着才能用；对话出现在桌面端侧栏，标题就是会话名字。
 * 对方正忙时送进去的话，桌面端自己插到下一步，所以不排队、实时送。
 * 权限跟桌面端自己的设置走，fleet 改不了。
 */
export const ANTIGRAVITY_DESKTOP_AGENT: AntigravityDesktopSpec = {
  id: "antigravity-desktop",
  label: "反重力桌面端",
  kind: "antigravity-desktop",
  // 对方正忙时送进去的话，桌面端自己插到下一步（2026-12-02 实测），所以不用排队。
  midTurnDelivery: true,
  // 桌面端里的会话跑命令时，环境里带着自己的对话编号（2026-12-02 实测）。
  identityEnv: "ANTIGRAVITY_CONVERSATION_ID",
  markerEnv: ["ANTIGRAVITY_AGENT", "ANTIGRAVITY_CONVERSATION_ID"],
  // 桌面端给对话里的命令设的一整族变量都绑那一条对话，其中 ANTIGRAVITY_CSRF_TOKEN 是访问口令。
  dropEnv: [],
  dropEnvPrefixes: ["ANTIGRAVITY_"],
  openHint: "在反重力桌面端的侧栏里打开对话「{name}」",
  modelAliases: ["flash_lite", "flash", "pro"],
};

export const BUILTIN_AGENTS: readonly AgentSpec[] = [CLAUDE_CODE_AGENT, ANTIGRAVITY_DESKTOP_AGENT];
