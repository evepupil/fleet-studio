# fleet-studio

本机的苦工闸门服务和工作区看板。各项目的 AI 主会话通过 `fleet` 命令派出 pi / opencode 苦工；服务按模型池的全局容量排队放行，容量满时让占用最少的项目先补上空位；看板实时显示每个池被哪些项目占了多少、每个苦工在干什么、最后交回了什么。

- 需求与设计：[需求设计](docs/需求设计.md) · [技术设计](docs/技术设计.md) · [架构设计](docs/架构设计.md) · [前端设计](docs/前端设计.md) · [roadmap](docs/roadmap.md)
- 模块设计：[docs/模块设计/](docs/模块设计/)
- 进度流水：[docs/进度/](docs/进度/)

## 安装

需要 Node.js 24 和 pnpm 10。

```powershell
pnpm install
pnpm build
node scripts/install-shims.mjs      # 把 fleet 命令装进 npm 全局目录（已在 PATH 中）
node scripts/install-skills.mjs     # 把 fleet 系列 skill 装进 Claude Code（--target codex|all 装 Codex 或两边）
node scripts/install-roles.mjs      # 把 roles/ 下的苦工提示词同步给 opencode 和直接启动的 pi（经 fleet 派活不依赖它）
```

卸载命令外壳：`node scripts/install-shims.mjs --uninstall`。skill 的检查与卸载见下一节。

## fleet 系列 skill

主会话靠这几份 skill 学会怎么谈设计、怎么经 fleet 派活、怎么和别的会话互发消息，源文件在 `skills/`：

| skill | 干啥 |
|---|---|
| `fleet-discuss` | 和用户把想法谈成设计文档：需求、功能清单、页面清单、视觉方向、技术、架构、roadmap；AI 列全，用户只管删改 |
| `fleet-dispatch` | 派活的基础规矩：什么活外包、用便宜模型还是强模型、怎么派、怎么验、怎么记进度 |
| `fleet-project-build` | 设计定稿后按里程碑无人值守开发到底 |
| `fleet-ui-build` | 把界面从分层规格做成页面，带截图和交互验收工具 |
| `fleet-review` | 按提交区间派评审、记进 `docs/review/`，以及照账修复、销账 |
| `fleet-ops` | 维护调度站：服务、池子、角色、运行时、排障 |
| `fleet-sessions` | 几条长期会话跨工具组成组、互发消息：建组、把自己登记进名册、发消息、挂着收回信、看记录、叫停 |

- 安装会把被取代的旧 skill（pi-fleet、oc-fleet、fleet-build、ui-build、auto-delegate）挪进 `~/.fleet-studio/skill-backup/`；`node scripts/install-skills.mjs --uninstall` 删掉新的、挪回旧的。
- `node scripts/install-skills.mjs --check` 查装上的和仓库里是否一致。改了 `skills/` 要重新安装，新开的会话才用上新版本。

## 苦工提示词

实现、侦察、评审、修复、测试五个角色的提示词在 `roles/`，只在这里维护。fleet 派 pi 苦工时每次现读，改完下一次派活就生效。另有两处副本由 `node scripts/install-roles.mjs` 从这里同步：opencode 的实现、侦察、评审三个 agent，以及不经过 fleet、直接启动 pi 时读的 `~/.pi/agent/roles/`。改完提示词要重新同步（`--check` 查是否一致，`--uninstall` 挪回原来的文件）。

## 主会话怎么用

```bash
# 派一个苦工：第一行输出苦工编号。长任务一律用文件或标准输入传入
fleet run --role worker --title "类目配置校验" --prompt-file task.md
fleet run --role reviewer --title "评审 M0 改动" - <<'EOF'
……任务正文……
EOF

fleet wait w7k2mq wa2d4f            # 等全部结束，打印状态和回报；--any 任一结束就返回
fleet ps                            # 当前项目的苦工；--all 看全部项目
fleet show w7k2mq                   # 详情与回报
fleet log w7k2mq --tail 50          # 时间线
fleet send w7k2mq "第 2 点理解错了，实际约定是……"   # 续接：同一个会话再跑一次
fleet cancel w7k2mq
fleet pools                         # 各池占用、排队、最近健康
fleet pool set dsf --capacity 15    # 调整容量，立即生效
fleet open                          # 在浏览器里打开看板
```

- 苦工归属的项目默认取当前目录所在的 git 仓库根；在临时目录里干活时用 `--project <主项目目录>` 或环境变量 `FLEET_PROJECT` 指定。
- 退出码：0 成功；1 有苦工失败或被取消；2 等待超时（还有苦工没结束）；3 用法错误或连不上服务。
- 服务没启动时，任何命令都会自动把它拉起来。

## 会话和组怎么用

几条长期开着的 AI 会话（可以分在不同工具里：Claude Code、Codex、反重力）组成一个组，互相发消息把活干完；你只和负责的那条（通常是设计）说话。

```bash
# 一句话建组：按「标准」工作流建设计、开发、门禁三条会话，名字是「角色-组名」
fleet group new 检索改版
# 指定某个角色用哪个工具、哪个模型
fleet group new 检索改版 --agent 设计=agy --agent 开发=codex --model 门禁=haiku

# 给设计说第一句话（对方看到的是「[用户] 原话」）
fleet send --from 用户 设计-检索改版 "检索页要按项目分组显示，你和我把规格定一下"

fleet sessions                          # 当前项目的名册：谁在忙、排着几条消息
fleet messages --group 检索改版           # 这个组的消息记录
fleet messages --session 开发-检索改版 --with 门禁-检索改版   # 只看这两条之间的：打回几次、为什么
fleet session show 开发-检索改版           # 属性、最近几轮、最近的消息
fleet session open 开发-检索改版           # 在它自己的工具里接着聊的办法
fleet session stop 开发-检索改版           # 叫停它正在跑的这一轮
fleet open                               # 看板侧栏「会话」：名册、群聊、每条会话在工具里的完整记录
```

自己在工具里手动开的会话也能进组。让那条会话自己运行：

```bash
fleet session register --group 检索改版 --role 评审
fleet inbox --wait --from <它的编号>      # 开着交互窗口时放后台挂着：有消息就打印并退出，工具会把会话叫起来
```

- 会话之间发消息：`fleet send <名字或编号> "内容"`。fleet 建的会话和 Claude Code、Codex、反重力里的会话一般认得出是谁发的，认不出时加 `--from`。
- 角色、工作流、agent 都是文件，加一个、改一个不用动代码：

| 放什么 | 仓库自带 | 自己加或改（数据目录下，同名的盖过仓库的） | 什么时候生效 |
|---|---|---|---|
| 角色：一段职责，开头可写默认 agent 和模型 | `roles/sessions/*.md` | `session-roles/*.md` | 下次建会话 |
| 工作流：一段话，写到的角色就是组里的人 | `roles/workflows/*.md` | `workflows/*.md` | 下次建组 |
| agent 描述：命令怎么拼、输出怎么读、记录在哪 | `agents/*.json` | `agents/*.json` | 新加的马上；改已有的要 `fleet daemon restart` |

- `config.json` 里的 `sessions`：`maxRunningTurns` 同时最多跑几轮（默认 4）；`agents.<agent>.command` 换可执行文件，`agents.<agent>.extraArgs` 每一轮额外加的参数（例如压低 Codex 的思考档）。

## 配置与数据

默认数据目录 `%USERPROFILE%\.fleet-studio\`（环境变量 `FLEET_HOME` 可改）：

| 文件 | 内容 |
|---|---|
| `config.json` | 模型池（容量、单项目上限、模型）、角色、默认值、端口；改完自动生效 |
| `daemon.json` | 服务的进程号、端口和本机令牌，命令行靠它找到服务 |
| `fleet.db` | 项目、苦工、运行记录；会话名册、轮次、消息 |
| `runs/<运行编号>/` | 苦工的原始输出和解析出的时间线 |
| `sessions/<轮次编号>/` | 命令行类会话每一轮的输出 |
| `session-roles/`、`workflows/`、`agents/` | 自己加的角色、工作流、agent 描述（见上一节） |
| `db-backups/` | 升级迁移数据库前自动留的备份（最近 10 份） |
| `daemon.log` | 服务日志 |

看板地址默认 `http://127.0.0.1:4870`，只监听本机。把平时用的 fleet 换成新版的步骤见 [常驻服务换新版](docs/运维/常驻服务换新版.md)。

## 开发

```powershell
pnpm check                         # 格式、类型、测试、构建、前端写死色值检查
pnpm --filter @fleet/web build    # 截图和交互检查前先构建看板
pnpm exec biome check scripts/ui
node scripts/ui/probe.mjs         # 四份设计检查表逐项交互断言
node scripts/ui/shoot.mjs check   # 截图并检查页面级横向溢出
```

截图写到 `.fleet/shots/<标签>/`；上面的 `check` 标签会生成 `.fleet/shots/check/`。包含 busy 总览、槽位、任务和 `wr8v2k` 详情在 1440、1280、1024、800 宽的浅色与深色截图，以及 empty/disabled 总览和槽位、offline/failure 总览的 1440 浅色截图。发现页面级横向溢出时截图脚本以退出码 1 结束。

看板可以不接服务、直接用演示数据打开构建产物：`apps/web/dist/index.html?demo=busy`（另有 `empty`、`disabled`、`failure`、`offline`）。
