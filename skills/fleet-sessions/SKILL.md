---
name: fleet-sessions
description: 用 fleet 让几条长期开着的 AI 会话（Claude Code、Codex、反重力桌面端、反重力命令行，可以混着用）组成一个组、互相发消息把活干完：一句话建组、把自己这个窗口登记进名册、在别的工具里新建会话、发消息、挂着收回信、看谁和谁说过什么、叫停。当用户说「建个组」「开一组会话」「叫反重力 / Codex / 另一个会话干活」「给某某会话发消息」「把我登记进去」「看看他们聊了什么」「被打回了几次」时使用；派一次性的苦工用 fleet-dispatch，不是这份。Roster, groups and messaging between long-lived agent sessions across tools through fleet-studio's `fleet` CLI.
---

# fleet-sessions

fleet 有一本名册：项目 → 组 → 会话。名册里的会话可以开在不同的工具里，互相用 `fleet send` 发消息；每条消息都留档。收到的消息长这样：`[发送者名字 · 编号] 原话`，用户发的是 `[用户] 原话`。

消息没有格式要求，想说什么说什么。找谁、怎么说、做到什么程度，你自己定。

## 一、先看现状

```bash
fleet sessions            # 当前项目的名册：名字、编号、角色、组、在哪个工具里、忙不忙、排着几条
fleet sessions --all      # 全部项目
fleet group roles         # 有哪些角色和工作流
```

可用的工具（agent）：`claude-code`、`codex`、`antigravity-desktop`（反重力桌面端，要开着）、`agy`（反重力命令行）。桌面端和命令行的会话互不相通，算两个工具。

## 二、三种开局

**一句话建组。** 按工作流给每个角色建一条会话，名字是「角色-组名」。自带的「标准」工作流是设计、开发、门禁三个角色，默认设计在反重力桌面端，开发、门禁在 Claude Code：

```bash
fleet group new 检索改版
fleet group new 检索改版 --agent 设计=agy --agent 开发=codex --model 门禁=haiku
fleet send --from 用户 设计-检索改版 "检索页要按项目分组显示，你和我把规格定一下"
```

**把自己登记进去，再建对方。** 用户想让你（眼下这个窗口）当负责的那条、让别的工具里的会话干活时这样做：

```bash
fleet session register --group ios质感 --role 设计
fleet session new --group ios质感 --role 开发 --agent antigravity-desktop
fleet send 开发-ios质感 "要它干的活；做完用 fleet 回我"
```

- 第一条在你自己这条会话里运行，它会打印你在名册里的名字和编号，以及怎么挂收件箱（见第三节）。
- 想让组带工作流（例如后面要加门禁），第一条就写上 `--workflow 标准`；组建好以后不能中途补。
- 往已有的组里加人都用 `fleet session new --group <组名> --role <角色>`，不写 `--agent` 就用角色文件里的默认。

**只建一条。** 不要组、不要角色也行：

```bash
fleet session new --agent codex --name 查资料 "第一句话"
```

第一句话长就用 `--prompt-file <文件>`。fleet 建出来的会话，开场里已经写了它叫什么、职责、同组有谁、怎么查名册和发消息，不用你再教。

## 三、发消息和收回信

```bash
fleet send 开发-ios质感 "内容"                       # 收件写名字或编号都行
fleet send 开发-ios质感 --prompt-file .fleet/规格.md   # 长内容从文件读
fleet inbox --wait --from <你的编号>                 # 挂着等发给你的消息
```

- 对方空闲就被叫醒，正在干活就排着，这一轮结束再送。
- 一般认得出你是谁；报错说认不出发送者时加 `--from <你的名字或编号>`。替用户发的写 `--from 用户`。
- **你开着交互窗口时，fleet 没法把消息直接送进来。** 把 `fleet inbox --wait` 那条放后台运行（Claude Code 的后台命令）：有消息它就打印出来并退出，你会被叫起来。**处理完再挂一次**，不然后面的回信只会排着。
- 一条消息最长两万字左右。规格、长清单写进文件，消息里给路径。

## 四、看记录

```bash
fleet messages --group ios质感                                 # 这个组的全部消息，按时间
fleet messages --session 开发-ios质感 --with 门禁-ios质感         # 只看这两条之间的：打回几次、各因为什么
fleet session show 开发-ios质感                                 # 属性、最近几轮、最近的消息
fleet open                                                    # 看板侧栏「会话」：名册、群聊、每条会话在工具里的完整记录
```

用户问「某个活被打回过几次、为什么」，读两条会话之间的消息记录来答，别凭印象。

## 五、管理

```bash
fleet session stop 开发-ios质感      # 叫停它正在跑的这一轮
fleet session open 开发-ios质感      # 告诉人怎么在它自己的工具里打开接着聊
fleet session set 开发-ios质感 --desc "只管首页"
fleet session rm 开发-ios质感        # 移出名册；工具里的会话还在
```

## 六、会碰到的事

- **反重力桌面端**：要开着，并且会话的工作目录是它里面的某个项目，否则建会话直接报错、名册里不留东西。模型只能写 `flash_lite`、`flash`、`pro`，不写就用它的默认。人在桌面端里亲手接话，会把这条对话的模型换成界面当时选的，之后 fleet 送的话也跟着用它。
- **工作目录**：建会话默认用当前目录，归到所在的 git 仓库这个项目；要换写 `--cwd`、`--project`。
- **模型**：`--model` 写各家自己的叫法（Claude Code 的 `haiku`、`sonnet` 等）；建组时按角色写，`--model 开发=haiku`。
- **叫停的差别**：命令行类的会话叫停是结束整棵进程树；反重力桌面端只停模型这一轮，它已经放到后台的命令照跑。
- **回信一直没来**：`fleet sessions` 看对方是不是还在忙、你这边「排队」列有没有数字（有就是你没挂收件箱）；`fleet session show` 看它最近一轮说了什么。
- 角色和工作流都是文件，用户想加、想改：仓库 `roles/sessions/`、`roles/workflows/`，或数据目录下的 `session-roles/`、`workflows/`（同名的盖过仓库的），下次建会话、建组时生效。
