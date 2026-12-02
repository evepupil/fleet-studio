import type {
  MessageParty,
  MessageStatus,
  MessageView,
  ProjectRecord,
  SessionState,
  SessionView,
  TranscriptEntry,
  TranscriptResponse,
  TurnView,
} from "@fleet/core";
import { FLEET, UISTUDIO, WIKI } from "./records";

/**
 * 演示数据里的会话（第四版 M10）：两个项目三个组加一条未分组的手动登记会话，
 * 忙闲三种都有；「检索改版」组跨两天，含长任务书、不换行的长路径、排队中和送达失败的消息。
 * 时间都按「几分钟前」相对演示时刻算。
 */
export interface DemoSessions {
  sessions: SessionView[];
  /** 按编号从小到大 */
  messages: MessageView[];
  openHints: ReadonlyMap<string, string>;
  transcripts: ReadonlyMap<string, TranscriptResponse>;
}

interface SessionSpec {
  id: string;
  name: string;
  role: string;
  groupName: string;
  project: ProjectRecord;
  agent: "claude-code" | "codex" | "agy" | "antigravity-desktop";
  model: string | null;
  state: SessionState;
  queuedCount?: number;
  origin?: "created" | "registered";
  description?: string;
  createdMin: number;
  lastTurn: null | {
    seq: number;
    status: TurnView["status"];
    startedMin: number;
    endedMin: number | null;
    finalText?: string;
    errorMessage?: string;
    tokens?: number;
  };
}

const AGENT_LABELS: Readonly<Record<SessionSpec["agent"], string>> = {
  "claude-code": "Claude Code",
  codex: "Codex 命令行",
  agy: "反重力命令行",
  "antigravity-desktop": "反重力桌面端",
};

const SPECS: readonly SessionSpec[] = [
  {
    id: "sd7k2",
    name: "设计-检索改版",
    role: "设计",
    groupName: "检索改版",
    project: WIKI,
    agent: "antigravity-desktop",
    model: null,
    state: "unknown",
    createdMin: 1570,
    lastTurn: {
      seq: 6,
      status: "completed",
      startedMin: 7,
      endedMin: 6,
      finalText: "门禁已通过，我让开发顺手统一分组标题的字号，等它改完再请门禁看一次。",
      tokens: 41_200,
    },
  },
  {
    id: "sk4m9",
    name: "开发-检索改版",
    role: "开发",
    groupName: "检索改版",
    project: WIKI,
    agent: "claude-code",
    model: "sonnet",
    state: "busy",
    queuedCount: 1,
    createdMin: 1570,
    lastTurn: { seq: 7, status: "running", startedMin: 4, endedMin: null },
  },
  {
    id: "sq2w5",
    name: "门禁-检索改版",
    role: "门禁",
    groupName: "检索改版",
    project: WIKI,
    agent: "codex",
    model: "gpt-6-luna",
    state: "idle",
    createdMin: 1570,
    lastTurn: {
      seq: 4,
      status: "completed",
      startedMin: 12,
      endedMin: 9,
      finalText: "第三轮检查通过：翻页保留开关、390 宽度无溢出、pnpm check 全绿。",
      tokens: 18_640,
    },
  },
  {
    id: "sa8h3",
    name: "设计-官网",
    role: "设计",
    groupName: "官网",
    project: UISTUDIO,
    agent: "agy",
    model: "gemini-4-hydrogen-low",
    state: "idle",
    createdMin: 3100,
    lastTurn: {
      seq: 3,
      status: "completed",
      startedMin: 2900,
      endedMin: 2898,
      finalText: "首页首屏的三段文案已定，交给开发。",
      tokens: 9_870,
    },
  },
  {
    id: "sb6n1",
    name: "开发-官网",
    role: "开发",
    groupName: "官网",
    project: UISTUDIO,
    agent: "claude-code",
    model: "haiku",
    state: "idle",
    createdMin: 3100,
    lastTurn: {
      seq: 2,
      status: "failed",
      startedMin: 1450,
      endedMin: 1449,
      errorMessage: "进程意外退出（退出码 1）",
    },
  },
  {
    id: "sr3t8",
    name: "评审-第四版接口与看板的整体回归检查（手动登记的交互窗口）",
    role: "",
    groupName: "",
    project: FLEET,
    agent: "claude-code",
    model: null,
    state: "idle",
    origin: "registered",
    description: "人在 Claude Code 里手动开的评审窗口，登记进名册后用来收评审结论。",
    createdMin: 300,
    lastTurn: null,
  },
];

const OPEN_HINTS: Readonly<Record<SessionSpec["agent"], (spec: SessionSpec) => string>> = {
  "claude-code": (spec) =>
    `在 ${spec.project.path} 运行：claude --resume 6b1e2c4a-0d7f-4c55-9a3e-${spec.id}00000000`,
  codex: (spec) =>
    `在 ${spec.project.path} 运行：codex resume 01a23512-7c1d-7e70-b5a4-${spec.id}0000`,
  agy: (spec) =>
    `在 ${spec.project.path} 运行：agy --resume e31653c1-55aa-4f0e-8d21-${spec.id}0000`,
  "antigravity-desktop": (spec) => `在反重力桌面端的侧栏里打开对话「${spec.name}」`,
};

/** 25 行的任务书 */
const TASK_BOOK = [
  "【任务书】检索页按项目分组，加「只看标题」开关",
  "",
  "背景：用户搜东西时结果混在一起，分不清是哪个项目的。",
  "",
  "要做的：",
  "1. 检索结果按项目分组，每组上面一行项目名和条数。",
  "2. 组的顺序：命中条数多的在前，一样多按项目名。",
  "3. 每组最多先显示 5 条，多的折叠成「还有 N 条」。",
  "4. 加一个「只看标题」开关，打开后只匹配标题，不匹配正文。",
  "5. 开关状态写进地址栏，刷新和翻页都保留。",
  "6. 没有结果时沿用现在的空态写法。",
  "",
  "不做的：",
  "- 不改检索接口，分组在前端做。",
  "- 不加新的颜色，项目色沿用现有的项目色点。",
  "",
  "验收：",
  "- pnpm check 全绿。",
  "- 1440、1024、390 三档宽度截图，没有横向溢出。",
  "- 交互：切开关、翻页、刷新，开关状态都对。",
  "",
  "改动范围：apps/web/src/features/search/ 下面，别的目录不要动。",
  "有拿不准的直接问我，不要猜。",
  "做完直接发给门禁-检索改版检查。",
].join("\n");

const LONG_PATH = `C:/code/wiki-forge/apps/web/src/features/search/${"grouped-results-panel/".repeat(60)}ProjectGroupHeader.tsx`;

interface MessageSpec {
  from: string | null;
  to: string;
  min: number;
  content: string;
  status?: MessageStatus;
  error?: string;
}

const MESSAGE_SPECS: readonly MessageSpec[] = [
  {
    from: null,
    to: "sa8h3",
    min: 2930,
    content: "官网首页的首屏文案太长了，帮我收成三段，每段不超过两行。",
  },
  {
    from: "sa8h3",
    to: "sb6n1",
    min: 2898,
    content:
      "首屏三段文案定了，写在 docs/首页文案.md，照着改 Hero 组件，改完自己截一张 390 宽的图。",
  },
  {
    from: "sb6n1",
    to: "sa8h3",
    min: 1449,
    content: "改到一半进程退出了，我重新跑一遍。",
  },
  {
    from: null,
    to: "sd7k2",
    min: 1560,
    content: "检索页想改成按项目分组显示结果，再加一个只看标题的开关。你和我把规格定一下。",
  },
  { from: "sd7k2", to: "sk4m9", min: 1500, content: TASK_BOOK },
  {
    from: "sk4m9",
    to: "sd7k2",
    min: 1495,
    content: "收到。分组直接用结果里的 projectKey，开关的参数名叫 titleOnly，可以吗？",
  },
  { from: "sd7k2", to: "sk4m9", min: 1493, content: "可以，按你说的来。" },
  {
    from: "sk4m9",
    to: "sq2w5",
    min: 1380,
    content:
      "实现完了，改动在 apps/web/src/features/search/，自己跑过 pnpm check，三档宽度截图在 .fleet/shots/search/。请检查。",
  },
  {
    from: "sq2w5",
    to: "sk4m9",
    min: 1360,
    content: [
      "不通过，两条：",
      "1. 只看标题打开后翻到第 2 页，开关状态丢了，地址栏里也没有 titleOnly。",
      "2. 分组标题没处理超长项目名，390 宽度下整页横向溢出。",
      "复现：打开 #/search?q=index，开开关，点下一页。",
    ].join("\n"),
  },
  {
    from: "sq2w5",
    to: "sk4m9",
    min: 1358,
    content: "补充：溢出那条的截图在 .fleet/shots/search/390-light.png。",
  },
  { from: "sk4m9", to: "sq2w5", min: 1300, content: "两条都改了，请再检查。" },
  {
    from: "sq2w5",
    to: "sk4m9",
    min: 600,
    content: `第二次检查还是不通过：超长路径没有断行，组标题里这一串把卡片撑出去了：${LONG_PATH}`,
  },
  {
    from: "sk4m9",
    to: "sq2w5",
    min: 540,
    content: "路径改成中间省略，悬停看全文，请再看。",
  },
  {
    from: "sq2w5",
    to: "sd7k2",
    min: 9,
    content: "检索改版第三轮检查通过：翻页保留开关、390 宽度无溢出、pnpm check 全绿。",
  },
  {
    from: "sd7k2",
    to: "sk4m9",
    min: 6,
    content: "门禁通过了。顺手把分组标题的字号改成 12，和列表其他地方一致。",
  },
  { from: null, to: "sk4m9", min: 5, content: "先别提交，等我看一眼。" },
  {
    from: "sd7k2",
    to: "sk4m9",
    min: 2,
    content: "另外记得把模块文档里的检索一节也改了。",
    status: "queued",
  },
  {
    from: "sd7k2",
    to: "sq2w5",
    min: 1,
    content: "等开发改完字号再看一次。",
    status: "failed",
    error: "拉起 Codex 时出错：找不到 codex 命令",
  },
];

function transcriptOf(entries: TranscriptEntry[], truncated = false): TranscriptResponse {
  return { found: true, truncated, entries };
}

function buildTranscripts(at: (min: number) => string): Map<string, TranscriptResponse> {
  const toolOutput = Array.from(
    { length: 24 },
    (_, index) =>
      `apps/web/src/features/search/ProjectGroupHeader.tsx:${index + 12}:  className="text-13 font-medium"`,
  ).join("\n");
  return new Map<string, TranscriptResponse>([
    [
      "sk4m9",
      transcriptOf(
        [
          {
            who: "user",
            at: at(6),
            text: "[设计-检索改版 · sd7k2] 门禁通过了。顺手把分组标题的字号改成 12，和列表其他地方一致。",
          },
          { who: "assistant", at: at(6), text: "好的，我先看一下分组标题现在用的字号。" },
          {
            who: "tool",
            at: at(5),
            text: '调用 Grep：{"pattern":"text-13","path":"apps/web/src/features/search"}',
          },
          { who: "tool", at: at(5), text: toolOutput },
          { who: "user", at: at(5), text: "[用户] 先别提交，等我看一眼。" },
          {
            who: "assistant",
            at: at(4),
            text: "收到，改完不提交。分组标题在 ProjectGroupHeader.tsx 第 12 行，改成 text-12。",
          },
          {
            who: "system",
            at: at(2),
            text: "[设计-检索改版 · sd7k2] 另外记得把模块文档里的检索一节也改了。",
          },
        ],
        true,
      ),
    ],
    ["sq2w5", { found: false, truncated: false, entries: [] }],
    [
      "sd7k2",
      transcriptOf([
        {
          who: "user",
          at: at(1560),
          text: "检索页想改成按项目分组显示结果，再加一个只看标题的开关。你和我把规格定一下。",
        },
        {
          who: "assistant",
          at: at(1550),
          text: "好的。我先确认两件事：分组的顺序按命中条数还是项目名？开关要不要记住？",
        },
        {
          who: "system",
          at: at(9),
          text: "[门禁-检索改版 · sq2w5] 检索改版第三轮检查通过：翻页保留开关、390 宽度无溢出、pnpm check 全绿。",
        },
        { who: "assistant", at: at(7), text: "门禁已通过，我让开发顺手统一分组标题的字号。" },
      ]),
    ],
  ]);
}

export function buildDemoSessions(nowMs: number, empty: boolean): DemoSessions {
  if (empty) {
    return { sessions: [], messages: [], openHints: new Map(), transcripts: new Map() };
  }
  const at = (min: number): string => new Date(nowMs - min * 60_000).toISOString();
  const sessions = SPECS.map((spec) => toSessionView(spec, at));
  const byId = new Map(sessions.map((session) => [session.id, session] as const));
  const ordered = [...MESSAGE_SPECS].sort((a, b) => b.min - a.min);
  const messages = ordered.map((spec, index) => {
    const to = byId.get(spec.to);
    const from = spec.from === null ? null : byId.get(spec.from);
    if (to === undefined || from === undefined) {
      throw new Error(`演示消息引用了不存在的会话：${spec.from ?? "用户"} → ${spec.to}`);
    }
    return makeMessage(index + 1, from === null ? null : partyOf(from), partyOf(to), spec, at);
  });
  return {
    sessions,
    messages,
    openHints: new Map(SPECS.map((spec) => [spec.id, OPEN_HINTS[spec.agent](spec)] as const)),
    transcripts: buildTranscripts(at),
  };
}

/** 演示推送用：一条门禁发给开发的新消息。 */
export function demoNewMessage(
  sessions: readonly SessionView[],
  id: number,
  nowMs: number,
): MessageView | null {
  const from = sessions.find((session) => session.id === "sq2w5");
  const to = sessions.find((session) => session.id === "sk4m9");
  if (from === undefined || to === undefined) {
    return null;
  }
  const at = (min: number): string => new Date(nowMs - min * 60_000).toISOString();
  return makeMessage(
    id,
    partyOf(from),
    partyOf(to),
    {
      from: from.id,
      to: to.id,
      min: 0,
      content: `第 ${id} 条：字号改完了吗？改完说一声，我再跑一遍检查。`,
    },
    at,
  );
}

export function partyOf(session: SessionView): MessageParty {
  return {
    id: session.id,
    name: session.name,
    role: session.role,
    groupName: session.groupName,
    projectName: session.projectName,
    agent: session.agent,
    removed: session.removedAt !== null,
  };
}

function makeMessage(
  id: number,
  from: MessageParty | null,
  to: MessageParty,
  spec: MessageSpec,
  at: (min: number) => string,
): MessageView {
  const status = spec.status ?? "delivered";
  return {
    id,
    createdAt: at(spec.min),
    status,
    deliveredAt: status === "delivered" ? at(spec.min) : null,
    error: spec.error ?? null,
    from,
    to,
    content: spec.content,
    turnId: null,
  };
}

function toSessionView(spec: SessionSpec, at: (min: number) => string): SessionView {
  const turn = spec.lastTurn;
  const tokens = turn?.tokens ?? 0;
  return {
    id: spec.id,
    name: spec.name,
    role: spec.role,
    description: spec.description ?? "",
    groupName: spec.groupName,
    workflow: spec.groupName === "" ? "" : "标准",
    projectKey: spec.project.key,
    projectName: spec.project.name,
    projectPath: spec.project.path,
    agent: spec.agent,
    agentLabel: AGENT_LABELS[spec.agent],
    agentRef: `${spec.id}-ref`,
    cwd: spec.project.path,
    model: spec.model,
    origin: spec.origin ?? "created",
    createdAt: at(spec.createdMin),
    removedAt: null,
    state: spec.state,
    queuedCount: spec.queuedCount ?? 0,
    lastTurn:
      turn === null
        ? null
        : {
            id: `${spec.id}.${turn.seq}`,
            seq: turn.seq,
            status: turn.status,
            startedAt: at(turn.startedMin),
            endedAt: turn.endedMin === null ? null : at(turn.endedMin),
            finalText: turn.finalText ?? null,
            errorMessage: turn.errorMessage ?? null,
            usage: {
              inputTokens: Math.round(tokens * 0.2),
              outputTokens: Math.round(tokens * 0.05),
              cacheReadTokens: tokens - Math.round(tokens * 0.2) - Math.round(tokens * 0.05),
              cacheWriteTokens: 0,
              totalTokens: tokens,
              costUsd: null,
            },
          },
  };
}
