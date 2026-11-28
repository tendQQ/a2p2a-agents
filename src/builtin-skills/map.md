# 深2 本体 · 完整地图（源码：`src/builtin-skills/map.md`）

## 代码
| 位置 | 是什么 |
|---|---|
| `bin/shen.mjs` | **唯一入口**：CLI、斜杠命令、渲染、插件宿主接线、后端任务/通道/界面的起停 |
| `src/runtime.mjs` | 内核装配：模型路由、会话、循环、提示词分段、工具注册表、压缩 |
| `src/knowledge.mjs` | 脑库（记忆/知识/技能）+ 工作区 + 任务台账 + 提示词装配 |
| `src/dispatch.mjs` | 派单协议（前端→后端）+ 后端工具集组装（核心 + 插件） |
| `src/mcp-slim.mjs` | MCP 工具 schema 瘦身（描述取第一句、参数只留语义关键字、`[SHEN PATCH]` 整句保留） |
| `src/plugins/` | 插件宿主：`host.mjs` 装配与生命周期、`manifest.mjs` 清单校验、`store.mjs` 开关落盘、`external.mjs` 外接进程协议 |
| `src/basic-tools.mjs` `command-tools.mjs` `workspace-tools.mjs` `learning-tools.mjs` | 核心工具（读写/命令/工作区/技能与必读） |
| `plugins/<id>/` | 插件：`shen-plugin.json` + `index.mjs`（外接进程插件是任意可执行文件） |
| `src/builtin-skills/` | 内置**通用技能**（六篇写插件手法 + 这张地图）；技能只进索引，正文 `skill_get <id>` 读 |
| `docs/PLUGIN.md` | 插件合同（含**任意语言**的外接进程 JSONL 协议、channel 接口、预算纪律） |
| `docs/ARCHITECTURE.md` | 分层与数据流、实测数字、命令行显示什么 |
| `docs/MIGRATION.md` | 从旧版接数据（模型/脑库/工作区）与故意不兼容项 |
| `tools/` | 测试与量具：`verify-request-shape.mjs` 真实请求体 · `probe-real-mcp-size.mjs` 瘦身前后 · `inventory.mjs` 生成 `功能清单.md` · `encoding-test.mjs` 编码守卫 · `audit-dupes.mjs` 死代码 · `description-lint.mjs` 描述纪律 |

## 数据（`~/.shen2`）
| 路径 | 内容 |
|---|---|
| `config.json` | 产品配置（接口/模型/sessionId/`mcpSlim`/`language` 等） |
| `models.json` | 模型登记表（前端/后端各自的选择） |
| `credentials.json` | 密钥（只注入进程环境变量，**不进提示词、不进脑库**） |
| `plugins.json` | 插件开关与每个插件的配置 |
| `mcp.json` | 用户自己的 MCP 服务器（stdio / streamable-http） |
| `sessions/` | 会话日志（前端与每个后端一条） |
| `brain/brain.db` | 脑库：记忆（kind=user）/ 知识 / 技能 + 工作区 + 任务 |
| `plugin-data/<id>/` | 插件自己的可写目录（本助手在这里放播种标记） |
| `persona/` | **可改的人格**：`identity.md`（身份）+ `discipline.md`（纪律）—— 改完下一轮生效（`/persona`） |
| `workspaces/` | 工作区目录（后端干活的地方；标了常驻的项目其 id/名字/现状/路径会进前端稳定前缀） |
| `~/.shen` | **旧版（深-DSH）的数据，深2 不读不写** |

## 一切都能在 CLI 里做（不用手改文件）
| 想改什么 | 怎么做 |
|---|---|
| 接口 / 密钥 / 测试连通 | `/setup`、`/model add\|update\|test` |
| 前端/后端用哪个模型 | `/model use <id> [--role frontend\|backend]` |
| 思考强度 | `/think off\|minimal\|low\|medium\|high` |
| 插件开关与配置 | `/plugins enable\|disable\|config <id> k=v`、`/plugins show <id>` |
| 插件排错与热重载 | `/plugins doctor`、`/plugins reload [id]` |
| MCP 服务器 | `/mcp`（list/add/remove，写 `mcp.json`） |
| 产品配置 | `/config`（列出/`set <键> <值>`/`unset <键>`） |
| 工作区 | `/workspaces` 看；跟模型说"建一个叫 xxx 的工作区"（`workspace_add`） |
| **常驻任务** | `/tasks` 看（常驻的那几条会一直在上下文里）；`task_resident` 把一条标记为常驻，一小时内改 3 次会自动升常驻。官方资产「插件编写助手」就是本体工作区上的一条常驻任务 |
| 人格（可改的那半） | `/persona`（show/path/set/reset）；文件在 `~/.shen2/persona/{identity,discipline}.md`，改完下一轮生效 |
| 微信 | `/plugins enable connector-wechat` → `/wechat login\|on\|status` |
| 本机 API | 启用 `ui-web` 后启动打印 API 地址（127.0.0.1 + token）；根路径只提供说明页 |

## 纪律（改这个项目之前先读）
- **提示词分两半**：会变的（身份/纪律）在 `~/.shen2/persona/*.md`；不变的**行为铁律**在代码里
  （`src/knowledge.mjs` 的 `FRONTEND_FIXED` / `BACKEND_FIXED`）。铁律不许挪进文件——文件会被误删。
- **技能只进索引**（id + 标题 + 一句话），正文按需 `skill_get <id>` 读；知识同理（`memory_get`）。
  实测：6 篇专属技能正文 7,154 字符，塞进前缀会把后端人格从 2,013 顶到 9,595。
- **常驻**只有一套：**常驻任务**（`tasks.resident`，含自动常驻：一小时内改到第 3 次自动升）。
  长期要跟的活/资产就标它，`volatileDigest()` 会作为动态段放进上下文——**不要另造"常驻项目"之类的概念**。
- **一处真相**：核心与插件不许有两份实现；一侧一个工具名只能出现一次（重名当场抛错）。
- **提示词与描述英文**、描述 ≤120 字符；例外必须写进 `tools/description-lint.mjs` 的 `ALLOW` 并注明理由。
- **状态如实**：七态缺什么报什么；模型调用失败不会让 `submit()` 抛错 → 判成败要看结果。
- **写文件用工具**：中文源码用 `edit`/`write` 或 `utf8NoBOM`（默认代码页写中文会把文件变乱码）。
- **插件必须能摘掉**：收尾放开端口/定时器/子进程，否则吊住 CLI。
