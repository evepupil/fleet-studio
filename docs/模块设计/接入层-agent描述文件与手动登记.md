# 接入层 · agent 描述文件与手动登记

> 模块定位：命令行类 agent 靠一份描述文件接入（Claude Code、Codex 命令行、反重力命令行）；人在工具里手动开的会话登记进名册、开着窗口时靠收件箱收消息 · 对应代码：`agents/*.json`，`packages/core/src/agents/description.ts`、`parsers/cliOutput.ts`、`template.ts`、`registry.ts`，`packages/daemon/src/sessions/agentStore.ts`、`register.ts`、`inbox.ts`、`drivers/exeResolver.ts`，`packages/cli/src/commands/inbox.ts`、`session.ts`（register）· 所属里程碑：[M11 更多 agent 与手动开的会话登记](../roadmap.md#m11) · 状态：进行中（代码、测试、真实验证已完成，等用户确认）· 最近更新：2026-12-02
>
> 依据：[需求设计 第十一节](../需求设计.md#十一第四版角色组与会话互发消息) W1.2、W5，[功能清单](../功能清单.md) 13.22～13.25，[跨 agent 接入实测](../调研/2026-12-01-跨agent接入实测.md)。名册、送达、轮次见 [服务层 · 会话与消息](服务层-会话与消息.md)，规则见 [核心层 · 会话与消息规则](核心层-会话与消息规则.md)。

## 1. 职责与边界

- **管：** 命令行类 agent 的描述文件长什么样、放在哪、怎么读；按描述读一轮的输出；找可执行文件（含 npm 包入口）；手动开的会话怎么登记；开着交互窗口的会话怎么收消息。
- **不管：** 反重力桌面端（不经命令行，仍是专门代码，见服务层文档）；会话收到消息后怎么处理。

## 2. 结构

| 位置 | 内容 |
|---|---|
| `agents/claude-code.json`、`codex.json`、`agy.json` | 仓库自带的三份描述 |
| `<数据目录>/agents/*.json` | 用户自己新接的；同编号时盖过仓库的（和角色文件同一个做法） |
| `core/agents/description.ts` | 描述文件的格式和校验 `parseCliAgentFile` |
| `core/agents/parsers/cliOutput.ts` | 按描述读一轮的输出 `parseCliOutput`、读「谁开着」`parseOpenCheckOutput` |
| `core/agents/template.ts` | 拼参数（含 `{modelArgs}`、`{extraArgs}` 位置） |
| `core/agents/registry.ts` | `createAgentCatalog`：代码里的反重力桌面端 + 描述文件 |
| `daemon/sessions/agentStore.ts` | 启动时读描述文件；遇到不认识的编号再读一次 |
| `daemon/sessions/drivers/exeResolver.ts` | 找可执行文件：配置写死的 > PATH 里的 `.exe` > npm 包的入口 |
| `daemon/sessions/register.ts`、`inbox.ts` | 手动登记；收件箱 |
| `cli/commands/session.ts`（register）、`inbox.ts` | `fleet session register`、`fleet inbox` |

## 3. 规格

### 3.1 描述文件

一个 JSON 文件写清这家的五件事（字段的意思写在 `description.ts` 里）：

| 字段 | 例子（Codex） | 意思 |
|---|---|---|
| `id`、`label`、`kind: "cli"` | `codex`、`Codex 命令行` | 编号、给人看的名字 |
| `command`、`npmPackage` | `codex`；`{"name":"@openai/codex","bin":"codex"}` | 可执行文件名；PATH 里只有 `.cmd` 外壳时从这个 npm 包的 `bin` 找真正的入口，用 node 跑 |
| `createArgs`、`resumeArgs`、`modelArgs` | `exec {modelArgs} {extraArgs} ... --json {prompt}` | 参数模板；`{modelArgs}`、`{extraArgs}` 单独一项时展开成那一组参数，不写就放在最前面 |
| `sessionRef` | `output` | `generated`：fleet 生成 UUID 交给工具；`output`：从输出里取 |
| `output` | 见 3.2 | 输出怎么读 |
| `archiveEnv` | `CODEX_HOME` | 决定存档位置的变量 |
| `openCheck` | Codex 没有；Claude Code 是 `agents --json` + `sessionId` | 查谁正被人开着 |
| `identityEnv`、`markerEnv` | `CODEX_THREAD_ID` | 认发送者 |
| `dropEnv`、`dropEnvPrefixes` | `CODEX_THREAD_ID` 等 | 拉会话进程前去掉的、绑别的会话的变量 |
| `openHint` | `在 {cwd} 运行：codex resume {sessionRef}` | 人接着聊的办法 |

校验在读文件时做：每处模板只能用那里拿得到值的占位符（`{model}` 只在 `modelArgs` 里；第一轮还没有会话编号的工具，`createArgs` 里不能有 `{sessionRef}`；接着聊的办法只有 `{sessionRef}` `{name}` `{cwd}`；`modelArgs` 里不能再写位置标记）、续的模板要有 `{sessionRef}`、自己生成编号时要交给工具、从输出取编号时要写明从哪取、命令行类不能声称能中途接话。写坏的文件跳过并记日志，不影响别的；重读时已经认得的 agent 保留上一份（写坏或删掉也不从目录里消失），改内容要重启才生效。

拉会话进程前去掉绑别的会话的环境变量以描述文件为准；另有一份固定的最低清单（`CLAUDECODE`、`CLAUDE_CODE_SESSION_ID`、Claude Code 的消息通道两项、`CODEX_THREAD_ID`、`AI_AGENT`、整族 `ANTIGRAVITY_*`），描述文件读不到时这几个也不会传下去。

### 3.2 输出怎么读

只做到这三家够用（设计会话定的：不长成表达式语言，第四家真读不了再加）：把输出看成一串事件——`json-object` 是整段一个 JSON 对象（混着别的行时取最后一个），`json-lines` 是每行一个。每一项都是「在满足 `match` 的事件里取 `path` 处的值，多个取第一个或最后一个」：

| 要读的 | Claude Code | Codex 命令行 | 反重力命令行 |
|---|---|---|---|
| 会话编号 | `session_id` | `thread.started` 事件的 `thread_id` | `conversation_id` |
| 最后一段话 | `result` | 最后一个 `item.type = agent_message` 的 `item.text` | `response` |
| 正常收尾 | `is_error = false` | 有 `turn.completed` 事件 | `status = SUCCESS` |
| 出错说明 | `result`、`subtype` | `turn.failed` 的 `error.message`、`error` 的 `message` | `response` |
| 用量 | `usage.*`、`total_cost_usd` | `turn.completed` 的 `usage.*` | `usage.*` |

一个事件都读不出来时按失败处理，原因取标准错误的最后一行。Codex 开头那几条 `item.completed` 里的 `error` 是配置警告，不代表失败。

用量有两个开关（设计会话 2026-12-02 核出来的）：`usage.cumulative`——报的是整条会话到现在的累计数（Codex、反重力命令行都是，第二轮起照抄就虚高），这一轮的 = 这次报的 − 上一轮报的，原始累计数存在轮次的 `reported_usage_json` 里备查（数据库版本 6）；`usage.inputIncludesCache`——报的输入已经含缓存读取（Codex），先减掉再合计，不然缓存读取算两遍。Claude Code 两个都不开。单测用的是测试服务里 Codex 五轮的真实累计数。

### 3.2.1 工具里的完整记录在哪（M10）

描述文件的 `transcript` 一项写会话在工具里的记录文件：`format`（`claude-jsonl`、`codex-jsonl`、`antigravity-jsonl` 三种之一）、`dir`（目录模板，可用 `~`、`{sessionRef}`、`{env:变量名|默认值}`，变量取这条会话记下的存档变量）、`file`（文件名，`*` 开头表示只对结尾）、`maxDepth`（往下找几层）。不写就是看板上读不到记录。三家现在的写法：Claude Code 在 `{env:CLAUDE_CONFIG_DIR|~/.claude}/projects` 下一层的 `<编号>.jsonl`；Codex 在 `{env:CODEX_HOME|~/.codex}/sessions` 下按日期分的三层里、名字以 `<编号>.jsonl` 结尾；反重力命令行在 `~/.gemini/antigravity-cli/brain/<编号>/.system_generated/logs/transcript.jsonl`（桌面端写在代码里，路径同理换成 `antigravity`）。

整理规则在 `packages/core/src/agents/transcripts.ts`：只取文字，每段最多 4000 字；Claude Code 取 user / assistant 行和工具调用、结果；Codex 取 `response_item` 里的对话和工具调用、结果，跳过 developer 和它自己塞在开头的 AGENTS.md、环境信息；反重力取用户请求、模型回复和工具调用、送进来的消息（系统消息里 `content=` 后面的原话），钩子插的提示不要。2026-12-02 用测试服务里四家的真实会话核过（Claude Code 14 段、Codex 34 段、反重力命令行 24 段、桌面端 37 段）。

### 3.3 三家的接法（2026-12-02 实测）

| | Claude Code | Codex 命令行 0.170.0 | 反重力命令行 agy 1.5.14 |
|---|---|---|---|
| 可执行文件 | PATH 里的 `claude.exe` | PATH 里只有 `codex.cmd`，用 npm 包 `@openai/codex` 的 `bin/codex.js` | PATH 里的 `agy.exe` |
| 新建 / 续 | `-p --session-id` / `-p --resume` | `exec` / `exec resume <线程号>` | 不带 / 带 `--conversation <对话号>`，话用 `--print=<话>` |
| 权限全开 | `--dangerously-skip-permissions` | `--dangerously-bypass-approvals-and-sandbox` | `--dangerously-skip-permissions` |
| 其他 | | `-c notify=[]` 关掉用户配的每轮通知（调研 3.3 的弹窗循环）；测试实例配置里固定加 `-c model_reasoning_effort=low` | |
| 会话里的身份变量 | `CLAUDE_CODE_SESSION_ID` | `CODEX_THREAD_ID` | `ANTIGRAVITY_CONVERSATION_ID`（和桌面端同名） |
| 存档 | `CLAUDE_CONFIG_DIR` | `CODEX_HOME` | 固定 `~/.gemini/antigravity-cli` |

### 3.4 手动登记（`fleet session register`）

在人手动开的那条会话里运行：

1. 命令行把身份线索带上来（各家身份变量的名字从 `GET /api/agents` 取，不写死）。
2. 服务认出是哪个工具的哪条会话：只有一种可能就是它；几个工具用同一个身份变量时（反重力桌面端和命令行），问能分辨的驱动「这条是不是你的」（桌面端查自己的对话列表）：说是就选它，说不是就排除它，分辨不了的留着；还剩不止一个就请人用 `--agent` 写明。命令行取各家身份变量失败时按「认不出」处理，绝不当成用户，也不挡发消息本身。不在会话里运行时可以用 `--agent` + `--ref` 写明。
3. 同一条会话已经登记过报冲突；名字、角色、组、工作流的规矩同建会话。
4. 登记不开新的一轮，不动那条会话；开场那段话（职责、工作流、同组有谁、两条命令）加上「开着交互窗口时怎么挂收件箱」一段，由命令直接打印给这条会话看。

### 3.5 收件箱（`fleet inbox`，`POST /api/inbox`）

人开着交互窗口时 fleet 没法把话送进去。会话可以在后台挂一条 `fleet inbox --wait --from <自己的编号>`：

- 有排着的消息，立刻交给它；没有就挂着，一次请求最多 50 秒，命令行没等到就接着再挂。
- 挂着的时候，送达泵把发给这条会话的消息全交给它（记为已送达，不属于哪一轮），不去拉起工具。
- 命令打印「[发送者 · 编号] 原话」和「处理完再挂一次」的完整命令，然后退出。Claude Code 的后台命令一退出，harness 就叫醒会话处理输出，空闲的交互窗口也一样。
- 同一条会话又挂了一次，先挂的那条被告知「被顶替了」，命令安静退出（不然两条会来回顶替成死循环）。用户没有收件箱。
- 「先看有没有现成的」这一步和送达泵串着跑，不会出现送达泵正在开一轮送某条、收件箱同时把它取走的重复送达；请求已经断开的收件箱不再往它手里交消息。

没挂收件箱时照旧：Claude Code 窗口开着就排着（`claude agents --json` 查得到），关了用 `claude -p --resume` 送；反重力桌面端直接送进对话，窗口里实时看得到。

## 4. 关键决策

| 决策 | 为什么 |
|---|---|
| Claude Code 也挪到描述文件 | 证明新接一家命令行类 agent 只写描述、不写代码（退出标准） |
| 输出只按「取哪个字段」读 | 设计会话定的；够三家用，第四家读不了再加 |
| 命令行从服务取各家的身份变量 | 描述文件是唯一出处，用户新接一家命令行也认得出 |
| 收件箱靠会话自己挂后台命令 | 不改用户的工具配置、不碰工具的内部接口；Claude Code 后台命令退出会叫醒会话 |
| 交给收件箱的消息不属于哪一轮 | 那不是 fleet 开的一轮；记录里照样有送达时间 |

## 5. 验证方式

- 单测：`packages/core/test/agents/description.test.ts`（仓库三份合格、各种写错的情况）、`parsers/cliOutput.test.ts`（Claude Code 真实抓包、Codex 和反重力命令行照真实结构造的样本、出错情况、「谁开着」）、`template.test.ts`（参数位置）。
- 集成：`packages/daemon/test/integration/register.test.ts`（在会话里登记、打印开场和收件箱用法、重复登记冲突、认不出报错、登记后发消息靠身份变量认出、挂着收件箱时直接交给它且不拉起工具、窗口开着时排着之后取得到、用户没有收件箱）；原有 sessions、groups 的集成测试照常通过（Claude Code 已改由描述文件驱动）。
- 真实验证（2026-12-02，单独的测试服务）：
  - Codex 命令行：`gpt-6-luna`、思考档 low（核对过会话文件里的模型和档位，会话落在默认的 `~/.codex`）。建会话、续一轮给暗号、让它用 fleet 问反重力命令行那条的暗号；对方被叫醒用 fleet 答「银杏」；反过来对方问它，它被叫醒答「红枫」。两条都靠开场教的 `--from` 认出发送者。叫停：90 秒的命令跑到一半叫停，这一轮记为已叫停，进程树清干净。
  - 反重力命令行：`gemini-4-hydrogen-low`，同上全通，叫停同样干净。
  - Claude Code 交互窗口（开发会话自己）：`fleet session register` 认出是 Claude Code 的这条会话；后台挂 `fleet inbox --wait`；不写 `--from` 给测试会话发消息，靠 `CLAUDE_CODE_SESSION_ID` 认出发送者；测试会话用 fleet 回信，收件箱命令退出、开发会话被叫起来看到「[验证甲-可删 · stnjy] 我的暗号是「白杨」」。
  - 反重力桌面端里手动开的对话：像人打字一样让它自己运行登记命令，认成反重力桌面端（不是命令行）；给它发消息它收到并用 fleet 回「手动乙收到」，再次叫醒开发会话的收件箱。
  - 测试服务目录里没有访问口令，记忆库没有新写入。

## 6. 待扩展项与已知情况

- Codex、反重力命令行的交互窗口：没有「谁开着」的查法，人开着它们的交互窗口时 fleet 仍会用 `exec resume` / `--conversation` 在同一条会话上另跑一个进程；它们的后台命令能不能像 Claude Code 那样退出时叫醒会话，没查。
- 收件箱把消息记成已送达、交给请求之后，命令行进程如果恰好在打印前被杀掉、而服务还没察觉连接断开，这几条就看不到了（记录里仍是已送达）。交出去之前会先看请求还连没连着，窗口已经很小。
- Codex 这类从输出里取会话编号的工具，第一轮没成功时拿不到编号，之后的消息会报「续不上」，要移出名册重建。
- 描述文件改了内容要重启服务才生效（新加的文件不用）。
- 累计用量按差值算：人在工具里自己聊过几轮、再被 fleet 叫醒时，人那几轮的用量也会算进这一轮。

## 7. 改动历史

| 日期 | 改动 |
|---|---|
| 2026-12-02 | 建立：描述文件和按描述读输出；Claude Code 挪进描述文件，新接 Codex 命令行、反重力命令行；手动登记和收件箱 |
| 2026-12-02 | M10：描述文件加 `transcript`（工具里的完整记录在哪、哪种格式），三家都写上；Codex 的记录跳过它自己插的 AGENTS.md 和环境信息 |
| 2026-12-02 | 用量修正：Codex、反重力命令行报的是累计数，改为按轮折算；Codex 输入去掉已含的缓存读取 |
| 2026-12-02 | 评审后修正（10 条全改）：收件箱被顶替的安静退出、取消息和送达泵串行、断开的不再交；反重力命令行里登记能自动认出；描述文件按位置校验占位符；重读保留上一份；环境变量清理留最低清单；取 agent 信息失败不挡发送；npm 入口不许跑出包目录、全局目录只探测一次；续不上时报清楚 |
