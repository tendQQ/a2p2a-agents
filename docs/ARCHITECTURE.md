# a2p2a-agents · 架构

> 一句话：**一个 Cordis 内核 + 一层插件宿主；核心只留"没它跑不起来"的东西，其余全是插件。**
> 判据、接口、纪律写在 [PLUGIN.md](PLUGIN.md)（那是合同，这份是地图）。

## 1 为什么是"重置"而不是"继续加"

早期自研版（零依赖 Node）和早期 DSH 内核版都长出了同一个毛病：
**能力全焊在核心上**。加一个浏览器工具要动工具注册表、上下文装配、斜杠命令、设置菜单四处；
想摘掉微信几乎不可能。衡量标准只有一条——**改动半径**：加一个功能动几处、重启几次、缓存废没废。

a2p2a-agents 的做法：拿 DSH 版当底子，把"非必需"整个搬进插件，并把插件接口**对外**（任何语言都能写）。

## 2 分层

```
bin/shen.mjs                 启动、CLI、斜杠命令、渲染（唯一的入口文件）
  │
  ├── src/core 内核层          没有它 agent 跑不起来
  │     config/models/credentials  配置与凭据（凭据只注入环境变量，绝不进提示词/脑库）
  │     runtime.mjs                Cordis 装配：模型路由、会话、循环、工具注册表、压缩
  │     mcp.mjs                    读取用户 MCP 配置，通过内核启动参数登记
  │     mcp-slim.mjs               工具 schema 投影（精简 MCP 工具 schema）
  │     knowledge.mjs              脑库：记忆/知识/技能 + 工作区 + 任务台账
  │     dispatch.mjs / backend.mjs 派单协议：前端 → 工作区后端（文件与进程边界）
  │     plugins/                   插件宿主（发现、校验、装配、热重载、状态机）
  │
  └── plugins/ 插件层          摘掉任何一个，a2p2a 都还能启动、还能对话、还能读写文件

        connector-wechat                    随包预装的微信通道（默认开启，须扫码登录）
        （其他插件按需安装，见 README）
        （内置**通用技能**在 `src/builtin-skills/`：六篇写插件手法 + 本体地图，装进脑库后只进索引）
        （示例插件 hello / demo-process / demo-python / connector-demo 已挪到 tools/fixtures/plugins/ 当测试夹具）

  ★ 网页打开、抓取、读图和模型管理仍由核心提供；搜索只由 `web-search` 插件提供。
    **交付工具整套删除**（没有任何专用交付工具，产物放哪儿由任务说了算，后端如实报路径）。
```

**核心的判据**：摘掉它，a2p2a 还能启动、还能跟模型对话、还能读写文件吗？
网页界面、浏览器和微信属于插件；用户 MCP 配置由内核读入，可选插件也可以声明额外服务。

## 3 数据流（一次对话）

```
用户 → bin/shen.mjs → 内核会话(前端) → 模型
                          │  工具调用
                          ├─ 核心工具（读写文件、命令、脑库、工作区、任务）
                          └─ 插件工具（宿主按 side 过滤后注入执行上下文 {side,cwd,config,signal}）
                          │
                     派单 → 后端会话（各自工作区）→ finish_task
                          └─ 完成后总线发事件 → 叫醒前端 → 前端自己转述给用户
```

两条不能破的纪律：

1. **静态在前、易变在后**：人格与工具表在最前（缓存前缀），项目必读、常驻任务、时间在后面。
   固定行为指令应短而稳定；用户可编辑的人格文档保留用户明确提供的内容。
2. **只有一条真相**：一个功能要么在核心、要么在插件；一个工具名只有一个实现；
   一个通道只有一条路径。发现两套实现 = 缺陷，不是"兼容"。

## 4 插件的能力种类

| kind | 给谁用 | 实现方 |
|---|---|---|
| `tools` | 模型 | `api.registerTool` / `registerToolFactory`（按 side+cwd 现算） |
| `commands` | 用户 | `api.registerCommand`（斜杠命令 + `a2p2a <命令>`） |
| `prompt` | 模型 | `api.registerPromptSection`（**有硬预算**，超了拒注册） |
| `ui` | 用户 | `api.registerUi`（terminal / web） |
| `channel` | 外部 IM | `api.registerChannel` + `setIncoming`/`onIncoming` |
| `service` | 后台 | `api.registerService` |
| `mcp` | 模型 | `api.registerMcpServer`（stdio 或 streamable-http） |

三态运行时：`node`（进程内 import）· `process`（**任意语言的独立进程**，JSONL 协议）· `mcp`。

插件状态有七个，缺什么报什么：`ready` · `disabled` · `not_configured` · `unsupported` ·
`missing_runtime` · `denied` · `broken`。**任何情况下不许假装成功。**

## 5. 提示词与人格

人格分为两份用户文档和一份代码固定指令：

- `<数据目录>/persona/identity.md`：助手身份与用户明确提供的资料/偏好，用户可编辑；系统不臆造用户偏好。
- `<数据目录>/persona/discipline.md`：用户可编辑的协作纪律与习惯。
- `FRONTEND_FIXED` / `BACKEND_FIXED`：代码维护的官方固定指令，不由用户人格文件替代。

前端固定指令要求使用工具并叙述进展、不可逆操作先确认、重活派给后端后立即回复且不轮询、信任后端报告并避免过度检查、按任务选择思考预设；并将用户明确提供的身份与偏好整理进身份文件，不臆造信息。后端固定指令保留边界与交付要求，并把通用经验沉淀为技能、把本项目经验写入工作区项目必读。

人格文件与代码固定指令职责不同；固定指令是应用的官方行为要求。

**压缩策略**：`dsh-compaction-basic` 以 `auto:false` 挂载，只有用户 `/compact` 才压缩；压力只用于提示（`/compact status`、`/status`），不自动触发。模型也没有压缩工具。

## 6. 命令行显示什么（用户口径：不能只显示前端）

| 时机 | 显示 |
|---|---|
| 启动 | 前端模型 / 后端模型 / 插件数（就绪·关闭）/ 插件声明的 MCP / MCP 瘦身的省下量 |
| 前端这一轮 | 正文流、工具名+参数、工具结果大小、用量与缓存命中率 |
| 后端任务 | 台账行 `后端任务 #id status（模型 · 强度）`，完成后**只叫醒一次**前端由它转述（没有延迟二次提醒、没有系统状态串进微信） |
| **后端活动轨道** | `⟡ 后端 #任务·工作区 工具名 参数` + 结果大小（`/backend off` 可关） |
| 通道/界面 | 通道状态（登录过期、发送失败如实报）、网页 UI 地址 |

后端**正文**不进终端：太长，而且结论该由前端转述；要看全文用 `/tasks <编号>`。

## 7 还没做的（留了接口，没写实现）

> 用户口径：这两样**等重构完再加**，现在只留槽位。

- **主动化**：`service` 插件 + 总线的形状已经够用（定时/事件/静默触发 → `core.submit`）。
  缺的是策略与打扰边界，不是机制。**默认必须关**，由用户逐项打开。
- **后端多智能体**：`dispatch.mjs` 已经按"一个工作区一个后端会话"工作，
  多智能体 = 一个任务里开多个会话（`kernel.createAgent` 可并发）+ 汇总/复核。
  接口在 `api.core.tasks`，不需要改插件规范。

## 8 怎么验

```powershell
npm run test:plugins      # 插件侧九套：编码 / 宿主 / 插件组 / 界面通道 / MCP 瘦身 / 作用域 / 提示词预算 / 描述 lint / 集成
npm test                  # 原有全套
npm run test:accept       # 抓真实请求体 + 端到端网页 UI
node tools/verify-request-shape.mjs   # 工具数、schema 总量、重名、提示词、前后端模型是否都显示
node tools/verify-web-ui.mjs          # 真起 CLI 验网页 UI：token、401、SSE、端口释放
node tools/probe-real-mcp-size.mjs    # 真实 MCP 瘦身前后对比
```

**写文件纪律**：中文源码一律用 `edit`/`write` 工具，或 PowerShell 的 `-Encoding utf8NoBOM`。
用 `Set-Content` 的默认编码写中文会把文件变成乱码（本项目真踩过：`bin/shen.mjs` 整份被
UTF-8→GBK→UTF-8 转坏，引号被吃掉、`node --check` 直接语法错）。`tools/encoding-test.mjs`
就是为这件事立的岗，扫全仓库的非法 UTF-8 / BOM / U+FFFD / 乱码特征字。
