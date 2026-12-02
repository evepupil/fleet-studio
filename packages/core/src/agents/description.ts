import { z } from "zod";
import { TRANSCRIPT_FORMATS } from "./transcripts.js";
import { AGENT_TEMPLATE_KEYS } from "./types.js";

/**
 * 命令行类 agent 的描述文件（需求 W5.4、功能 13.24）：一个 JSON 文件写清这家的五件事，
 * 新接一家不用写代码。仓库自带的在 agents/*.json，用户自己的放数据目录的 agents/，同编号时盖过仓库的。
 *
 * 输出怎么读也写成数据：把工具这一轮吐出来的东西看成一串「事件」（一个 JSON 对象就是一个事件；
 * 逐行 JSON 就是每行一个），每一项要读的东西写成「在哪种事件里、取哪个字段」。
 */

const ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/** 事件要满足的条件：键是带点的字段路径，值相等才算。 */
const matchSchema = z.record(z.string().min(1), z.union([z.string(), z.number(), z.boolean()]));

/** 从事件里取一个值：在满足 match 的事件里，取 path 处的值；有多个事件满足时取第一个或最后一个。 */
export const outputPickSchema = z.object({
  match: matchSchema.default({}),
  path: z.string().min(1),
  which: z.enum(["first", "last"]).default("last"),
});
export type OutputPick = z.output<typeof outputPickSchema>;

export const cliOutputSchema = z.object({
  /** json-object：整段输出是一个 JSON 对象（混着别的行时取最后一个）；json-lines：每行一个 JSON 事件 */
  format: z.enum(["json-object", "json-lines"]),
  /** 工具报出来的会话编号 */
  sessionRef: outputPickSchema.optional(),
  /** 这一轮最后一段话 */
  finalText: outputPickSchema.optional(),
  /** 有事件满足它才算正常收尾；不写就只要读得出事件就算正常 */
  okWhen: z.object({ match: matchSchema }).optional(),
  /** 没正常收尾时，按顺序找第一个取得到的说明 */
  errorText: z.array(outputPickSchema).default([]),
  usage: z
    .object({
      inputTokens: outputPickSchema.optional(),
      outputTokens: outputPickSchema.optional(),
      cacheReadTokens: outputPickSchema.optional(),
      cacheWriteTokens: outputPickSchema.optional(),
      costUsd: outputPickSchema.optional(),
      /**
       * 报的是整条会话到现在的累计数（Codex、反重力命令行都是）：这一轮的用量要减去上一轮报的累计数。
       * 不写就当作这一轮自己的（Claude Code）
       */
      cumulative: z.boolean().default(false),
      /** 报的输入数里已经含了缓存读取（Codex）：要减掉，不然合计时缓存读取算两遍 */
      inputIncludesCache: z.boolean().default(false),
    })
    .default({ cumulative: false, inputIncludesCache: false }),
});
export type CliOutputSpec = z.output<typeof cliOutputSchema>;

/**
 * 会话在工具里的完整记录在哪（看板的会话详情用）：在 dir 下往下找 maxDepth 层，文件名是 file。
 * dir、file 里可以写 {sessionRef}；dir 开头可以写 ~（用户目录）和 {env:变量名|默认值}
 * （取这条会话记下的存档变量，没有就用默认值）；file 开头一个 * 表示「以后面的结尾」。
 */
export const transcriptLocationSchema = z.object({
  format: z.enum(TRANSCRIPT_FORMATS),
  dir: z.string().min(1),
  file: z.string().min(1),
  maxDepth: z.number().int().min(0).max(6).default(0),
});
export type TranscriptLocation = z.output<typeof transcriptLocationSchema>;

/** 查「哪些会话正被人开着」：跑这几个参数，输出是 JSON 数组，每项在 refPath 处是会话编号。 */
export const openCheckSchema = z.object({
  args: z.array(z.string().min(1)).min(1),
  refPath: z.string().min(1),
});

export const cliAgentFileSchema = z
  .object({
    id: z.string().regex(ID_PATTERN, "编号要小写字母开头，只用小写字母、数字和短横线"),
    label: z.string().min(1),
    kind: z.literal("cli"),
    /** 在 PATH 里找的可执行文件名（不带扩展名）；配置 sessions.agents.<编号>.command 可以写死 */
    command: z.string().min(1),
    /**
     * PATH 里只有 .cmd 外壳（会在第一个换行处截断多行的话）时，从 npm 全局包里找真正的入口：
     * 读这个包 package.json 的 bin 字段，用 node 跑它
     */
    npmPackage: z.object({ name: z.string().min(1), bin: z.string().min(1) }).optional(),
    /**
     * 第一轮、之后每一轮的参数模板。每个元素原样作为一个参数，可以含 {sessionRef} {name} {prompt}
     * {model} {cwd}；单独一个 "{modelArgs}" 或 "{extraArgs}" 展开成那一组参数（不写就放在最前面）
     */
    createArgs: z.array(z.string()).min(1),
    resumeArgs: z.array(z.string()).min(1),
    /** 指定了模型时插进去的参数，例如 ["--model", "{model}"] */
    modelArgs: z.array(z.string()).default([]),
    /** generated：fleet 自己生成 UUID 交给工具；output：工具在输出里报出来 */
    sessionRef: z.enum(["generated", "output"]),
    output: cliOutputSchema,
    /** 决定会话落在哪份存档的环境变量，建会话时从发起者环境里取，之后每一轮都用它 */
    archiveEnv: z.array(z.string().min(1)).default([]),
    openCheck: openCheckSchema.nullable().default(null),
    /** 会话在工具里的记录在哪；没写看板就不显示这一块 */
    transcript: transcriptLocationSchema.nullable().default(null),
    /** 一轮一个进程的工具接不了中途送话 */
    midTurnDelivery: z.literal(false).default(false),
    /** 工具在会话里跑命令时自带的、能认出是哪条会话的环境变量 */
    identityEnv: z.string().min(1).nullable().default(null),
    /** 出现就说明命令是在这个工具的会话里跑的 */
    markerEnv: z.array(z.string().min(1)).default([]),
    /** 绑定某一条会话的环境变量，拉会话进程前去掉 */
    dropEnv: z.array(z.string().min(1)).default([]),
    dropEnvPrefixes: z.array(z.string().min(1)).default([]),
    /** 人接着聊的办法，可以含 {sessionRef} {name} {cwd} */
    openHint: z.string().min(1),
  })
  .superRefine((spec, ctx) => {
    // 每一处模板只能用那里拿得到值的占位符，写错了读文件时就报，不等到运行时才炸。
    // {model} 只在 modelArgs 里有值（没指定模型时整组不加）；第一轮还没有会话编号的工具，
    // createArgs 里不能用 {sessionRef}；接着聊的办法只有 {sessionRef} {name} {cwd}。
    const turnKeys =
      spec.sessionRef === "generated"
        ? ["sessionRef", "name", "prompt", "cwd"]
        : ["name", "prompt", "cwd"];
    const templates: Array<[string, readonly string[], readonly string[], boolean]> = [
      ["createArgs", spec.createArgs, turnKeys, true],
      ["resumeArgs", spec.resumeArgs, ["sessionRef", "name", "prompt", "cwd"], true],
      ["modelArgs", spec.modelArgs, ["model", "name", "cwd"], false],
      ["openHint", [spec.openHint], ["sessionRef", "name", "cwd"], false],
    ];
    for (const [field, tokens, allowed, slotsAllowed] of templates) {
      for (const token of tokens) {
        if (token === "{modelArgs}" || token === "{extraArgs}") {
          if (!slotsAllowed) {
            ctx.addIssue({ code: "custom", message: `${field} 里不能再写 ${token}` });
          }
          continue;
        }
        for (const match of token.matchAll(/\{([a-zA-Z]+)\}/g)) {
          const key = match[1] ?? "";
          if (!isTemplateKey(key)) {
            ctx.addIssue({ code: "custom", message: `${field} 里有不认识的占位符 {${key}}` });
          } else if (!allowed.includes(key)) {
            ctx.addIssue({ code: "custom", message: `${field} 里用不了 {${key}}` });
          }
        }
      }
    }
    if (
      spec.sessionRef === "generated" &&
      !spec.createArgs.some((t) => t.includes("{sessionRef}"))
    ) {
      ctx.addIssue({
        code: "custom",
        message: "sessionRef 是 generated 时，createArgs 里要有 {sessionRef} 把编号交给工具",
      });
    }
    if (spec.sessionRef === "output" && spec.output.sessionRef === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "sessionRef 是 output 时，output.sessionRef 要写明从输出的哪里取",
      });
    }
    if (!spec.resumeArgs.some((t) => t.includes("{sessionRef}"))) {
      ctx.addIssue({
        code: "custom",
        message: "resumeArgs 里要有 {sessionRef}，不然续不上同一条会话",
      });
    }
  });

export type CliAgentFile = z.output<typeof cliAgentFileSchema>;

function isTemplateKey(value: string): boolean {
  const keys: readonly string[] = AGENT_TEMPLATE_KEYS;
  return keys.includes(value);
}

/** 校验一份描述文件的内容；不合格返回给人看的原因。 */
export function parseCliAgentFile(
  value: unknown,
): { ok: true; spec: CliAgentFile } | { ok: false; error: string } {
  const result = cliAgentFileSchema.safeParse(value);
  if (result.success) {
    return { ok: true, spec: result.data };
  }
  const detail = result.error.issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "描述"}：${issue.message}`)
    .join("；");
  return { ok: false, error: detail };
}
