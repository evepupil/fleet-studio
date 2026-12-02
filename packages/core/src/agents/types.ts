import type { CliAgentFile, TranscriptLocation } from "./description.js";

/**
 * agent 接入描述（需求设计第十一节 W5）。agent 指一份互不相通的会话存档，
 * fleet 对每个 agent 要做到五件事：新建会话、送话并叫醒、知道一轮结束并读到记录、
 * 人能打开接着聊、能叫停。
 *
 * 命令行类的 agent（一轮一个进程）只靠一份描述文件接入（description.ts，仓库的 agents/*.json），
 * 服务层按描述拼参数、拉进程、读输出；只有像反重力桌面端这种不经命令行的，才需要专门的代码。
 */

/** 模板里能用的占位符，例如 "--session-id" "{sessionRef}"。 */
export const AGENT_TEMPLATE_KEYS = ["sessionRef", "name", "prompt", "model", "cwd"] as const;
export type AgentTemplateKey = (typeof AGENT_TEMPLATE_KEYS)[number];
export type AgentTemplateValues = Partial<Record<AgentTemplateKey, string>>;

/** 命令行类 agent：一份描述文件的内容。 */
export type CliAgentSpec = CliAgentFile;

/** 反重力桌面端：经它自带的内部命令和本机接口接入，细节在服务层的专门代码里。 */
export interface AntigravityDesktopSpec {
  id: string;
  /** 给人看的名字 */
  label: string;
  kind: "antigravity-desktop";
  /**
   * 工具自己能不能在会话干活中途接话（下一步就看到）。能的就实时送，不排队；
   * 不能的（一轮一个进程）等这一轮结束，把排着的几条合成一段再送。
   */
  midTurnDelivery: boolean;
  /** 工具在会话里跑命令时自带的、能认出是哪条会话的环境变量；没有为 null */
  identityEnv: string | null;
  /** 只要出现就说明命令是在这个工具的会话里跑的（不是人在终端里敲的）环境变量 */
  markerEnv: readonly string[];
  /**
   * 这个工具给自己的会话设的、绑定那一条会话的环境变量。fleet 服务可能是在某条会话里被拉起的，
   * 这些变量传给新拉起的会话进程，新会话就会被认成那条会话（甚至拿到它的消息通道或访问口令），
   * 所以拉会话进程前去掉。工具本身的设置（登录凭据、Git Bash 路径等）不在这里，照常传下去。
   */
  dropEnv: readonly string[];
  /** 同上，按前缀去掉（整族都绑会话时用） */
  dropEnvPrefixes: readonly string[];
  /** 人接着聊的办法，模板 */
  openHint: string;
  /** 新建对话时 --model 可以写的简称；也可以直接写模型编号 */
  modelAliases: readonly string[];
  /** 会话在工具里的记录在哪 */
  transcript: TranscriptLocation | null;
}

export type AgentSpec = CliAgentSpec | AntigravityDesktopSpec;
