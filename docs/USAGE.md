# a2p2a-agents 用法（从零到日常）

> 这份文档只写"怎么用"。原理与分层见 [ARCHITECTURE.md](ARCHITECTURE.md)，插件合同见 [PLUGIN.md](PLUGIN.md)。

## 1. 启动

```powershell
# 在 a2p2a-agents 源码根目录执行下列命令
.\a2p2a.cmd                      # 等价于 node bin/shen.mjs
```

有已登录或连接成功的外接通道时，默认只从通道接收输入，不出现终端提示符。没有就绪通道时，进入命令行。`a2p2a --cli` 强制命令行；`a2p2a --headless` 强制通道模式，即使暂时没有通道也会常驻。两者同用时 `--cli` 优先。通道模式可从通道发 `/exit` 或按 Ctrl+C 退出；命令行中可在终端输入 `/exit` 或按 Ctrl+C。

运行 `/home` 查看数据目录。默认路径、旧目录兼容及手动迁移见[迁移指南](MIGRATION.md)。第一次交互启动会进入五步向导。

1. 填 OpenAI 兼容接口、模型名和 API Key，并测试连通。接口和模型名可回车采用默认值。已有密钥时可以保留，首次配置须提供密钥。
2. 按编号选前端模型，回车选择第 1 步配置的模型。输入 `add` 使用 `/model add` 的交互流程注册新模型。
3. 按编号选后端模型，回车与前端相同。重跑向导时输入 `s` 保留后端原来的选择。
4. 逐项选择插件。默认 `N` 不新增启用，已启用的插件会保留。选择货架插件会从随包 catalog 复制到包内 `plugins/`，新启用的插件在下次启动时装配。`desktop-win` 只在 Windows 可选。`code-search` 用随包 ripgrep。
5. 微信选 `y` 立即扫码，确认后当前会话即可收发。向导最多等待 120 秒，扫码期间也可输入 `s` 跳过。如果跳过，可先用 `/plugins enable connector-wechat` 启用，再用 `/wechat login` 扫码和 `/wechat on` 打开通道。

步骤 4 选择 `web-search` 时会检测环境变量或凭据里的 `SHEN_API_KEY`。缺少时可以补填 DeepSeek API key，也可以回车使用默认的 Bing 搜索或显式选 DDG。对应地，`vision-gemini` 使用 `SHEN_GEMINI_KEY`，可以跳过填写，Gemini 分析需要密钥才能使用。两个凭据提示都在 120 秒后继续。凭据保存在 `<数据目录>/credentials.json`。

用 `s` 跳过当前步骤，`q` 退出向导并保留已保存的配置。输入 `/setup` 或运行 `a2p2a setup` 可重跑同一向导。管道和 CI 缺少可用模型时会立即提示如何配置。

## 2. 界面

`ui-web` 随包分发，默认关闭。执行 `a2p2a plugins enable ui-web`，下次启动时终端会打印本机 API 地址：

```
http://127.0.0.1:<端口>/?token=<随机>
```

该地址只显示 API 说明页，不提供聊天或设置界面。仅绑定 `127.0.0.1`，所有请求需要 token。自建前端请见 [API.md](API.md)。

## 3. 日常命令（`/help` 里都有）

- `/lang` 查看语言，`/lang zh` 或 `/lang en` 立刻切换并保存。
- `/home` 查看数据目录、来源和大小；手动搬迁须先退出所有实例，见[迁移指南](MIGRATION.md)。

| 命令 | 干什么 |
|---|---|
| `/settings` | 设置界面（上下选择、空格进入）：接口与密钥 / 前端模型 / 思考预设 / 微信 |
| `/setup` | 重走配置引导 |
| `/model` | `list｜add｜update｜remove｜use｜test`；前端/后端各自的模型 |
| `/think` | `off｜minimal｜low｜medium｜high`（改当前前端模型，立刻生效） |
| `/compact` | 压缩上下文：`/compact` 现在就压（中段换一条摘要）；`/compact status` 只看压力。**只有你敲它才会压** |
| `/stop` | 停止：打断当前回合，并取消所有在跑的后端任务 |
| `/new` | 开新会话（旧日志、记忆、脑库都留着） |
| `/status` | 模型、会话、工作区、内核 |
| `/memory` | 看用户记忆、知识索引、技能 |
| `/tasks` | 后端任务台账；`/tasks <编号>` 看某一条全文 |
| `/answer` | 回答后端"等你拍板"的任务：`/answer <编号> <回答>`（同一会话继续，不用重新派活） |
| `/wipe` | 清空全部配置与数据（从零测试用）：`/wipe 确认清空`；命令行：`a2p2a wipe --yes`（不可逆，会删掉整个数据目录） |
| `/backend` | `on｜off`：后端活动轨道（它在调哪个工具，一眼看得见） |
| `/workspaces` | 工作区清单与各自可用模型 |
| `/plugins` | `show｜enable｜disable｜config｜reload｜doctor`；**开关插件也能在 `/settings → 插件` 里点** |
| `/config` | 产品配置：`list｜set <键> <值>｜unset <键>`（点号写嵌套，例 `mcpSlim.enabled`） |
| `/persona` | 人格配置：身份与用户资料、行为规则（两份用户可改文档）；代码固定提示词由程序维护 |
| `/mcp` | 外部 MCP：`list｜add <名字> --stdio <命令>｜add <名字> --url <地址>｜remove <名字>` |
| `/wechat` | `login｜on｜off｜status｜logout｜interrupt｜send <话>`（login 直接扫码，不经模型） |
| `/exit` | 退出 |

**一切都能在命令行里做，不用手改文件**；同一套也在 `a2p2a` 子命令里：`a2p2a config … / mcp … / persona … / plugins … / model … / wechat …`。

## 4. 派活（前端 → 后端）

- 跟它说人话就行："**把这活派给 demo 工作区**"；它会调用 `task_dispatch` 立刻回你，**不等不轮询**。
- 后端干完会主动唤醒前端（一次，不重播），前端用自己的话把结果告诉你。
- 要长期跟的活，派活时说"**标成常驻**"（或 `task_resident`）：常驻任务一直留在上下文里；一小时内改到第 3 次会**自动升常驻**。
- `/tasks` 看台账；`/backend on` 看后端正在干什么。

### 后端异步派子任务

内置 DSH 后端（非访客）可以调用 `spawn_task({goal, workspace?, model?})`。它只登记并排入现有队列，立即返回 `{taskId, queued:true}`；父任务继续自己的工作或正常 `finish_task`，不要等待或轮询。默认使用本工作区，指定其他工作区时必须传已登记的精确 ID，不能传路径或会话名。子任务使用内置 DSH 工作区执行环境和模型白名单；前端 `task_dispatch` 及其驱动选择不变。

额度在 [`CONFIG.md`](CONFIG.md) 的 `spawn.maxDepth`、`spawn.maxChildren`、`spawn.maxTree` 调节；对应的 `SHEN_SPAWN_*` 环境变量仍然可用且优先。改后重启。

非法配置只禁用 `spawn_task`，不影响普通派活。默认同工作区仍串行；子任务在父任务收尾后才开跑。不同工作区可同时工作：如果子任务结束时父任务仍在运行，`task/child-done` 送进父会话，不中断、不唤醒；父任务已结束则只记台账。前端 `task_list` 显示子任务的 `parentId`，`task_get` 返回 `children` 和 `childEvents`；后端可用 `child_task_list` 一次性查询自己的直接子任务。

## 5. 写插件：内置技能（前端自己干）

做插件这种事**只有前端能做**——因为它能自己写、自己测、自己改（用户口径 2026-10-17：不再有"专门做插件的后端"）。

第一次启动时，`src/builtin-skills/` 里的六篇写插件手法会作为**通用技能**装进脑库（幂等，不动你改过的内容）：

| 技能 | 讲什么 |
|---|---|
| 写插件：通用骨架 | 清单字段、`setup/dispose`、装配纪律、预算 |
| 写插件：前端 UI 插件 | `registerUi`、token 鉴权、SSE、如实降级、能停干净 |
| 写插件：外接进程插件（任意语言） | JSONL 协议 v1、握手、编码纪律、崩溃隔离 |
| 写插件：通道插件（微信这类外接 IM） | `registerChannel`、单出口、状态上报 |
| 写插件：工具、工具工厂与 MCP | `registerTool`/`registerToolFactory`、scope、执行上下文、schema 预算 |
| 改插件与排错 | 七态、热重载、编码守卫、常见坑 |

技能**不进提示词**（索引也不进）；正文按需读：`skill_list` 看清单、`skill_get <id>` 取正文。
详细地图（哪里是什么）在 `src/builtin-skills/map.md`；项目必读在 `<项目>/.shen/must-remember.md`。

想让它写插件，直接说人话："**给 a2p2a 加一个插件：每天 9 点提醒我喝水**"——它会照着技能里的接口与纪律做
（提示词与描述保持简洁、描述 ≤120 字符、scope 只给需要的侧、状态七态如实报、必须能摘掉），写完后**自己跑测试**验证。

## 6. 人格与行为指令

| 内容 | 位置 | 用途与维护方式 |
|---|---|---|
| 身份与用户资料 | `<数据目录>/persona/identity.md` | 描述助手身份及用户明确提供的资料与偏好；用户可编辑，不推测或编造偏好 |
| 行为规则 | `<数据目录>/persona/discipline.md` | 用户可编辑的通用协作习惯与规则 |
| 官方固定指令 | `FRONTEND_FIXED` / `BACKEND_FIXED`（代码） | 官方固定行为指令，由应用代码维护 |

前端使用工具并叙述进展；不可逆操作先确认；重活派后端后立即回复，不轮询；避免例行复查，仅在用户要求或出现具体问题时核查；按任务选择思考预设；将已确认的身份、偏好与长期规则整理进相应人格文件，先读后改并保留已有内容。后端把通用经验沉淀为技能，把本项目经验写入工作区项目必读。

可用 `/persona show` 和 `/persona path` 查看人格内容及路径；用 `/persona set identity …`、`/persona set discipline …` 修改，或直接编辑文件。

## 7. 常见操作

```powershell
# 产品配置（任意键：list 看全部、set/unset 改）
/config list
/config set language zh-CN
/config set mcpSlim.enabled false

# 外部 MCP（stdio / http），下次启动生效
/mcp add fs --stdio node server.mjs
/mcp add web --url http://127.0.0.1:3000/mcp

# 仅在已装可选桌面 MCP 插件时：暂时关闭桌面工具
/plugins disable mcp-desktop

# 微信
/plugins enable connector-wechat      # 默认已开启；若曾禁用，用此命令恢复
/wechat login                          # 扫码（不经模型）
# 或者全程在界面里做：/settings → 微信 → "启用微信插件" → "扫码登录"

# 插件排查
/plugins doctor
/plugins show connector-wechat

# 用户 MCP 是内置能力；查看本次启动登记的服务器
/mcp-servers
```

## 8. 出问题怎么办

| 现象 | 先看 |
|---|---|
| 模型不通 | `/model test <id>`、`/setup` |
| 不记得有哪些插件/工具 | `/plugins`、`/plugins doctor`（每条都带"怎么办"） |
| 上下文太长 | `a2p2a` 不自动压缩（那会多花一次模型请求、还会打掉缓存）：需要时自己 `/compact`；`/compact status` 看压力，`/status` 也带 |
| 界面打不开 | 启动时打印的 URL（含 token）；端口被占就 `/plugins config ui-web port=7789` |
| 后端没动静 | `/backend on`、`/tasks` |
| 改了提示词没生效 | 人格文件是每轮现读；插件提示词段要 `/plugins reload` 或 `/new` |

## 9. 给开发者

```powershell
node bin/shen.mjs plugins      # 插件清单与七态
npm run test:plugins           # 插件侧 16 套
npm test                       # 全量 76 套
npm run test:accept            # 真实请求体 + 网页 UI + 通道入站
node tools/verify-request-shape.mjs   # 抓真实请求体（工具数/schema 总量/重名/超门槛）
node tools/inspect-request.mjs        # 一次请求逐块算账（--rich 带脑库数据）
node tools/dump-prompts.mjs           # 把真正进模型的两段提示词原样打出来
node tools/audit-dupes.mjs            # 死导入 / 同名重复实现
```
