# 命令行层 · fleet 命令

> 模块定位：主会话派活、等结果、续接、取消、看容量的命令行入口；服务没起来时自动拉起 · 对应代码：`packages/cli/` · 所属里程碑：[M1 闸门服务与 fleet 命令](../roadmap.md#m1)、[M5 第二版底座](../roadmap.md#m5)、[M7 第三版界面](../roadmap.md#m7)（只改 `fleet open` 的落地页）、[M8 第四版底座](../roadmap.md#m8)（会话与消息的命令）（派活规范切换在 [M3](../roadmap.md#m3)，教主会话用它的 skill 见 [M4 skill 与苦工提示词](接入层-skill与苦工提示词.md)）· 状态：已完成（第二版已实现）· 最近更新：2026-12-02

## 1. 职责与边界

- **管：** 解析命令行、找到或拉起服务、调接口、把结果排成人和模型都好读的文字、按约定给出退出码。
- **不管：** 任何业务规则。只通过 HTTP 和服务对话，请求和响应类型取自 `@fleet/core`。

## 2. 结构

| 文件 | 内容 |
|---|---|
| `src/main.ts` | 入口：分发子命令，统一处理错误和退出码 |
| `src/args.ts` | 基于 `node:util` 的 `parseArgs` 的小封装 |
| `src/home.ts` | 数据目录：`--home` > 环境变量 `FLEET_HOME` > `~/.fleet-studio` |
| `src/daemon/discover.ts` | 读 `daemon.json`、探活、按需拉起服务 |
| `src/client.ts` | HTTP 客户端：自动带令牌、解析 `ApiErrorBody` |
| `src/project.ts` | 推断苦工归属的项目目录 |
| `src/prompt.ts` | 读任务正文：参数 / `--prompt-file` / 标准输入 |
| `src/format/*.ts` | 时长、时间、状态行、表格、回报、时间线的文字排版 |
| `src/commands/*.ts` | 每个子命令一个文件 |

## 3. 规格

### 3.1 通用约定

- 全部输出中文。每个子命令支持 `--json`（原样输出接口返回的 JSON，便于程序处理）和 `--help`。
- **退出码：** 0 成功；1 业务失败（有苦工失败或被取消、接口返回错误）；2 等待超时（还有苦工没结束）；3 用法错误或连不上服务。
- 连不上服务时的提示要给出下一步，例如「服务启动失败，日志在 <路径>」。

### 3.2 找到服务 `ensureDaemon(home)`

1. 读 `<home>/daemon.json`（字段：`pid`、`port`、`token`、`startedAt`、`version`），有就请求 `/api/health`（1 秒超时），通了直接用。
2. 否则拉起服务：`spawn(process.execPath, [<daemon 入口>, "--home", home], { detached: true, windowsHide: true, stdio: "ignore" })` 后 `unref()`。daemon 入口 = 本文件所在 `packages/cli/dist` 往上找到仓库里的 `packages/daemon/dist/main.js`。
3. 每 200 毫秒重试一次读文件加探活，最多 8 秒；超时退出码 3，提示看 `<home>/daemon.log`。
4. `fleet daemon stop` 和 `status` 不触发自动拉起。

### 3.3 推断项目目录

`--project` > 环境变量 `FLEET_PROJECT` > 从工作目录往上找第一个含 `.git` 的目录 > 工作目录本身。工作目录默认 `process.cwd()`，可用 `--cwd` 改。两者都转成绝对路径后发给服务（服务负责归一化）。

### 3.4 子命令

**`fleet run [任务] [选项]`** —— 派一个苦工。

- 任务正文三选一：位置参数（多个位置参数用空格连起来）、`--prompt-file <文件>`、`-`（从标准输入读到结束）。都没有就报用法错误。
- 选项：`--project`、`--cwd`、`--pool`、`--runtime pi|opencode`、`--role`、`--title`、`--thinking <档位>`、`--timeout <分钟>`、`--queue-timeout <分钟|none>`、`--wait`（派完接着等，行为同 `fleet wait` 单个编号）、`--json`。
- 输出：第一行只有苦工编号（方便脚本取用），第二行是状态行（见 3.5）。

**`fleet wait <编号...> [--any] [--timeout <秒>] [--brief] [--json]`**

- 循环请求 `/api/wait`（每次最多挂 60 秒）直到条件满足或到达总超时。总超时默认 540 秒，0 表示一直等。
- 每个结束的苦工输出：状态行；失败时一行失败原因和说明；不带 `--brief` 时再输出最新一次运行的回报原文。
- 退出码：都已完成 0；有失败或已取消 1；超时 2。

**`fleet ps [--all] [--project <目录>] [--json]`** —— 默认只列当前项目的苦工，`--all` 列全部。表格列：编号、状态（排队中带「第 N 位」，重试中带「重试 N/M」，回报不通过带「自评不通过」）、角色、池、时长、标题、最近活动。进行中的在前，最近结束的在后。

**`fleet show <编号> [--json]`** —— 标题、状态、项目目录、工作目录、角色、运行时与模型、每次运行的状态与时长、用量与费用、最新回报（按段落排版）。

**`fleet log <编号> [--tail <条数>] [--json]`** —— 时间线逐条一行：`时:分:秒  图标  内容`。工具调用写「工具 · 摘要」，工具结果只写成功与否和前 120 个字，文字和思考压成一行截到 200 字，重试写「重试 N/M：原因」。每次运行开头打一行分隔。

**`fleet send <编号> [追加指令] [--prompt-file <文件>] [-] [--timeout <分钟>] [--wait]`** —— 续接。正文读取规则同 `run`。

**`fleet cancel <编号...>`** —— 逐个取消，逐行输出结果。

**`fleet pools [--json]`** —— 每个池一行：编号、显示名、已用/容量、排队数、单项目上限、最近 10 分钟完成 / 失败 / 重试中。

**`fleet pool set <编号> [--capacity <数>] [--per-project <数|none>]`** —— 调整容量，写回配置文件。

**`fleet roles [--json]`** —— 角色编号、中文名、说明。

**`fleet daemon start|stop|status|restart`** —— `stop` 调 `/api/shutdown` 并等到端口不再响应；`status` 输出进程号、端口、启动时间、数据目录、版本。

**`fleet open`** —— 用系统默认浏览器打开看板（Windows 用 `rundll32 url.dll,FileProtocolHandler <地址>`，不经过 shell 拼命令）。

### 3.5 排版

- 状态行：`<编号>  <状态>  <池>/<角色>  <时长>  <标题>`，例如 `w7k2mq  工作中  dsf/实现  3分12秒  类目配置校验`。
- 时长：不足 1 分钟「45秒」，不足 1 小时「3分12秒」，否则「1时05分」。
- 时间：本地时区 `HH:mm:ss`；不是今天的加日期 `MM-DD HH:mm`。
- 表格按显示宽度对齐（中文算 2 个宽度），标题超长截断加省略号。

## 4. 验证方式

`packages/cli/test/` 下：

- 纯函数：参数解析、项目推断（用临时目录造 `.git`）、正文读取的三种来源、各种排版（中文宽度对齐、时长边界、回报排版）。
- 命令：起一个桩 HTTP 服务（模拟接口响应），加一个写好 `daemon.json` 的临时数据目录，逐个子命令检查请求内容（路径、令牌、请求体）、输出和退出码；`wait` 的多轮等待与超时；服务不可达且拉起失败时的退出码 3。

## 第二版（M5）：不点名按优先级、显示所在池、优先级和启停

> 所属里程碑：[M5](../roadmap.md#m5) · 依据：[技术设计 8.7](../技术设计.md#87-命令行)、[功能清单](../功能清单.md) 7.11、7.12、11.1、11.2、11.5 · 响应形状见 `packages/core/src/api/dto.ts`（主控已改）

### 1. `fleet run`

- 不带 `--pool` 时请求里不发 `pool`（现在也不发，确认即可）；`--pool` 的帮助文字改成「点名模型池；不写就按池的优先级自动挑」。
- 文字输出第二行（状态行）的池：`poolId` 有值写池编号；为 null 写「公共排队」。例：`w7k2mq  排队中  公共排队/实现  -  类目配置校验`。
- 紧跟状态行再打一行说明所在池（只在不带 `--wait` 时打）：
  - 工作中：`池：dsf（mcgrox/deepseek-v4.1-flash）`
  - 点名排队：`排队中：dsf 第 3 位`
  - 公共排队：`排队中，等任一池空位（公共排队第 2 位）`
- `--json` 输出形状不变（多出来的新字段自然带上）。

### 2. 状态行（`format/statusLine.ts`）

`poolId` 为 null 时池那一段写「公共排队」。`fleet ps`、`fleet wait`、`fleet show` 都用它，自然跟着变。`fleet show` 的详情里「池与模型」一行：没分到池时写「公共排队（还没分到池）」。

### 3. `fleet pools`

- 按接口返回顺序（即优先级）列出，表头改为：`优先级  编号  显示名  状态  已用/容量  排队数  单项目上限  最近10分钟完成/失败/重试中`。状态列写「启用」或「停用」。
- 表格下面，公共排队数大于 0 时加一行：`公共排队 3 个（没点名，等任一池空位）`。公共排队数取自 `GET /api/snapshot` 的 `sharedQueued`（多发一个请求即可）；`--json` 时输出不变（仍是池数组）。
- 帮助第一行改成「按派活优先级列出每个模型池的状态、容量与最近健康状况」。

### 4. `fleet open`

打开的地址改成 `<baseUrl>/#/overview`，输出 `已打开 <那个地址>`。第三版（M7）起首页是任务看板，地址改成 `<baseUrl>/#/tasks`。

### 5. 验证

更新 `packages/cli/test/` 下对应的测试：状态行的公共排队写法；`run` 三种第三行；`pools` 新表头、优先级顺序、停用、公共排队那一行（为 0 时不出现）；`open` 的地址。`skills.test.ts` 必须照旧通过（没有新增或删除子命令和选项）。

## 第四版（M8）：查名册、管理会话、发消息、看消息记录

> 所属里程碑：[M8](../roadmap.md#m8) · 依据：[技术设计 9.5](../技术设计.md#95-命令行)、[功能清单](../功能清单.md) 13.1～13.13 · 规则和服务见 [核心层 · 会话与消息规则](核心层-会话与消息规则.md)、[服务层 · 会话与消息](服务层-会话与消息.md)

### 1. 新子命令

| 命令 | 做什么 | 默认范围 |
|---|---|---|
| `fleet sessions [--all] [--project] [--group] [--removed]` | 名册表格：名字、编号、角色、组、项目、agent、状态（空闲 / 在忙 / 查不到 / 已移出）、排着几条 | 当前项目 |
| `fleet session new --agent <agent> [--name] [--role] [--group] [--desc] [--model] [--cwd] [--project] [--arg ...] [--from] [第一句话]` | 建会话；输出名字、编号和接着聊的办法。存档变量（例如 `CLAUDE_CONFIG_DIR`）从当前环境带上 | — |
| `fleet session show <名字或编号>` | 属性、接着聊的办法、最近 5 轮、最近 10 条消息 | — |
| `fleet session set <名字或编号> [--name] [--desc]` | 改名字、改说明 | — |
| `fleet session rm <名字或编号>` | 移出名册，工具里的会话还在 | — |
| `fleet session stop <名字或编号>` | 叫停正在跑的这一轮 | — |
| `fleet session open <名字或编号>` | 只打印接着聊的办法 | — |
| `fleet messages [--session] [--with] [--group] [--project] [--all] [--limit] [--before]` | 消息记录，按时间先后：时间、发件 → 收件、状态，下面缩进原话 | 按会话看时不限项目，否则当前项目 |

### 2. `fleet send` 扩展

- 收件是苦工编号（`w` + 5 位）时照旧续接；其余按会话的名字或编号发消息。
- `--from <名字或编号>` 指定发送者，`--from 用户` 表示人发的。不写时命令行收集线索交给服务认（`FLEET_SESSION_ID`、`CLAUDE_CODE_SESSION_ID`、`ANTIGRAVITY_CONVERSATION_ID`、各工具的标记变量、标准输入是不是终端），认不出就报错，不记成用户（`sessions/identity.ts`）。
- 输出一行：已送达 / 排队中 / 没送到（带原因，退出码 1）。`--wait`、`--timeout` 只对苦工有效。

### 3. 全局 `--home`

`fleet --home <目录> <子命令> ...`：写在子命令前面的 `--home` 转成 `FLEET_HOME` 对整条命令生效。会话开场那段话里给出的命令就是这样写的，单独起的测试服务靠它让会话连到测试服务。

### 4. 一句话建组（M9）

| 命令 | 做什么 |
|---|---|
| `fleet group new <组名> [--workflow] [--agent 角色=agent ...] [--model 角色=模型 ...] [--cwd] [--project] [--arg ...]` | 按工作流建齐一个组，输出每条的名字、编号、接着聊的办法；有没建成的列出原因，退出码 1 |
| `fleet group roles` | 列出角色（带默认 agent、模型和职责第一句）和工作流（用到的角色） |

`fleet session new` 的 `--agent` 改为可选（不写用角色文件里的默认），新增 `--workflow`；存档变量在没指定 agent 时把各家的都带上，由服务按选定的 agent 只留它自己的。

### 5. 手动登记与收件箱（M11）

| 命令 | 做什么 |
|---|---|
| `fleet session register [--name] [--role] [--group] [--workflow] [--desc] [--agent] [--ref] [--cwd] [--project]` | 在人手动开的会话里运行，登记进名册，打印开场和挂收件箱的办法 |
| `fleet inbox [--wait] [--from <自己>]` | 取发给自己的消息；`--wait` 没有就一直等，一次请求最多 50 秒、没等到接着挂；打印「[发送者 · 编号] 原话」和再挂一次的完整命令后退出 |

认发送者、取存档变量时，各家用哪个环境变量改为先问服务（`GET /api/agents`，由描述文件定），命令行不再写死；`send`、`session new`、`session register`、`group new`、`inbox` 都多一次这个请求。

### 6. 验证

命令行层只做参数转发和排版，按测试守则不新写单测；原有测试照常通过。行为由 [服务层集成测试](服务层-会话与消息.md#5-验证方式) 和真实验证覆盖。

## 5. 改动历史

| 日期 | 改动 |
|---|---|
| 2026-09-23 | 规格定稿 |
| 2026-09-23 | 实现完成（140 个测试，每个子命令起桩服务核对请求、输出和退出码）。`FLEET_DAEMON_ENTRY` 可覆盖自动拉起的服务入口（测试用）；`--wait --json` 只输出最终一份 JSON；状态输出永不打印本机令牌；响应数据只校验错误体和运行信息文件，其余信任本机服务 |
| 2026-09-24 | 端到端验收修 9 条（160 个测试）：进程改为自然退出，不再在 Windows 上触发底层断言；等待接口单独设超时（挂住时长 + 15 秒），苦工跑得再久也能等到；派活和续接带 `--wait` 时也认 `--brief`；参数报错全中文；等待超时列出没结束的苦工；`show` 显示失败原因；已结束苦工按结束时间倒序；费用为 0 不显示；分钟格式秒数补零 |
| 2026-09-24 | `fleet daemon --help`（帮助写在子命令前面）原先报「未知的 daemon 子命令」，改为打印用法 |
| 2026-09-24 | 新增 fleet 系列 skill 一致性测试 `test/skills.test.ts`：逐个子命令读 `--help`，核对 skill 里写到的子命令、选项和动作都存在 |
| 2026-09-25 | 第二版（M5）规格定稿，待实现 |
| 2026-09-25 | 第二版实现完成：状态行和派活输出显示公共排队与排队位置，fleet pools 按优先级列出并显示启停，fleet show 拆出「池与模型」一行，fleet open 打开总览页 |
| 2026-09-29 | 第三版界面（M7）：`fleet open` 改为打开任务看板 `/#/tasks` |
| 2026-12-02 | 第四版（M8）：新增 `fleet sessions`、`fleet session`、`fleet messages`，`fleet send` 能给会话发消息，`--home` 可以写在子命令前面 |
| 2026-12-02 | M9：新增 `fleet group new`、`fleet group roles`；`fleet session new` 的 `--agent` 可选、加 `--workflow` |
| 2026-12-02 | M11：新增 `fleet session register`、`fleet inbox`；身份变量改从服务取 |
| 2026-12-02 | README 加「会话和组怎么用」；本机常驻服务换新版的步骤和演练结果写在 [常驻服务换新版](../运维/常驻服务换新版.md) |
