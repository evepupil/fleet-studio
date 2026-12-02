import type { AgentSpec, AntigravityDesktopSpec } from "./types.js";

/**
 * 写在代码里的 agent：只有不经命令行接入、需要专门代码的才放这里。
 * 命令行类的（Claude Code、Codex、反重力命令行）都在仓库的 agents/*.json 描述文件里。
 * 出处见 docs/调研/2026-12-01-跨agent接入实测.md。
 */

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
  transcript: {
    format: "antigravity-jsonl",
    dir: "~/.gemini/antigravity/brain/{sessionRef}/.system_generated/logs",
    file: "transcript.jsonl",
    maxDepth: 0,
  },
};

export const BUILTIN_AGENTS: readonly AgentSpec[] = [ANTIGRAVITY_DESKTOP_AGENT];
