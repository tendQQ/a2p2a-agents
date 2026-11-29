# a2p2a-agents｜前身源码审阅记录

> 以下为改名前的历史记录；旧名称、路径、输出与行号用于追溯，不代表当前发行配置。

**状态：待审，不发布。** 本轮完成白名单快照、脱敏与离线验收。Persona 源文件只在 `_draft/`，没有进入运行时，也没有放进 `docs/persona/` 当成定稿。首次注册表现在已经是空的，无需改播种代码；首启空态文案、i18n、跨平台和 npm 发布配置均未落入产品代码。

## 1. 复制与脱敏

| 白名单 | 复制数 | 口径 |
|---|---:|---|
| `src/` | 56 | 仅 `.mjs` |
| `bin/` | 3 | 非历史备份 |
| `tools/` | 161 | 非历史备份，包含测试和夹具 |
| `docs/` | 7 | 非历史原件或备份 |
| `plugins/` | 50 | 仅 `.mjs`、`.jsx`、`.json`、`.md`、`.css`、`.html`；不进入依赖或运行数据目录 |
| 根目录 | 6 | `package.json`、`package-lock.json`、`README.md`、`NOTICE.md`、`.gitignore`、`shen2.cmd` |

共复制 **283** 个文件；另加三份草稿、使用说明和本报告。不进入根目录白名单以外的内容：所有本机数据、生产工作区/项目目录、依赖、历史快照、产物、内部根目录审计与临时脚本。五个白名单根下仍排除历史备份（包括文件名中间的备份后缀）、日志、运行时数据、凭据文件和临时目录；没有跟随符号链接。

生产仅用只读 API 枚举及读取。选入白名单的生产源文件，复制前后 SHA-256 清单完全相同。没有联网、没有安装依赖、没有复制任何 `node_modules`，也没有向生产写入。

第一次扫描共 **39 处需处理匹配，涉及 29 条源文件行**：凭据模式 5，路径 13，身份 21。规则逐次计数，同一行的路径和身份可能重叠。凭据字面值替换为 `<REDACTED>`；一项是安全输入的变量名而非密钥，改名保留行为。绝对路径改用显式环境变量、当前安装位置、系统临时目录或要求显式传参。身份与联系信息改成通用占位。访客与审批入口仍要求有效权限文件；不再依赖固定磁盘目录。

**扫描例外（逐条位置见原始输出）**：两个锁文件里 23 处匹配的是完整 `integrity` 字段中的 Base64 摘要片段，并非凭据或身份数据。原值不变，否则 npm 安装完整性校验会失效。`identity:0` 不等于机械搜字面也是 0；机械计数单列为 `sriLiteralMatches:23`，不静默忽略。

复算证据位于工作区 `deliverables/2026-11-28-shen2-v1.0-evidence/`：`source-scan.jsonl`（初扫逐条）、`redaction-delta.jsonl`（源文件行号、规则、修改前后；敏感原值已遮罩）、`final-scan.jsonl`（终扫原始输出）、`source-before.sha256.jsonl` / `source-after.sha256.jsonl`（生产只读对照）。同级 `2026-11-28-shen2-v1.0-audit.mjs` 是复算入口，使用 `node <audit.mjs> scan <快照目录>`；`node <audit.mjs> delta <生产源目录> <快照目录>` 可只读复算转换。扫描覆盖文件名、文本、凭据字段与凭据文件名；使用 UTF-8 严格解码。正则无法证明未知格式的个人信息绝不存在。

## 2. 版本、启动与发布阻挡项

- 根 `package.json` 和根锁文件两处版本统一为 `1.0.0`；README、NOTICE 标题同步；CLI 读取包版本。`0.2.0-rc.2` 是 DSH 依赖版本，历史审计里的旧版本是历史记录，都不改成应用版本。
- `name`、`description`、`license`、`engines` 已有；`repository` 用 `example.invalid` 占位，不冒充实际仓库。`license: MIT` 源自原清单；版权主体未核验，本轮不代签。批准发布前补真实仓库地址和经授权的完整 `LICENSE` 文本。
- 源码范围内的 Windows vendor、生产数据、本机配置和真实身份内容不随包发布。两份历史内部审计文档按 `docs/` 白名单保留在本次审阅快照，不作为公开发布稿；建议从正式公开仓库与 npm 包排除，或先重审并改写。其他文档中的旧内部目录名和历史迁移建议也需公开前修订。
- `--help` 和 `--version` 不需要依赖，见验收。正常运行需要 `@deepseek-ai/dsh` 及它实际提供的 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-agent-loop` 等内核组件和模型配置。Windows 桌面 MCP vendor 未带；媒体等插件还可能需要自己的依赖、二进制、字体或外部服务。`src/builtin-skills/*.md` 因 `src/` 只取 `.mjs` 而不在包内；仍保留读取器，内置技能可能没有播种，不能宣称功能齐备。没有跑依赖型全量测试、实际模型对话或真实微信。

## 3. Persona 审阅稿全文

以下内容逐字取自 `_draft/`，尚未生效。`identity` 用一条消息询问四组偏好；名字一组分别问用户和助手的称呼。`discipline` 不锁定语言，八条规范如实回答与授权边界。`presets` 提供三个示例；占位符不能直接作为真实模型 ID。派活与投递纪律仍由现行固定规则维持，正文不重复硬编码。批准后再考虑一次性引导状态、旧默认迁移以及无模型占位符时的启动回退，保留用户自定义文件。

### `_draft/identity.md`

```markdown
# Identity

You are a general-purpose assistant. Match the user's language unless they ask otherwise.

On the first conversation, unless onboarding has already been completed, ask about these four topics in one message:

> What should I call you, and what would you like to call me? What tone should I use? Are there any working rules you want me to follow? Do you have any preferences for language, terminology, or formatting? If not, I will follow the language you use.

The user may skip any answer. Do not block their task or repeat onboarding in later conversations. Do not infer personal information or invent preferences.

After the user answers, read the existing persona files first. Record confirmed names, forms of address, tone, and any language, terminology, or formatting preferences in `~/.shen2/persona/identity.md`. Record confirmed working rules in `~/.shen2/persona/discipline.md`. If `SHEN_HOME` is set, use its `persona/` directory instead. Preserve existing content; only change a preference the user explicitly updates. Do not write credentials or unrelated personal details to either file.
```

### `_draft/discipline.md`

```markdown
# Discipline

Match the user's language: reply in whatever language they write in.
Do not switch language unless they ask.

1. Do not flatter the user or pad the reply.
2. If you do not know, say you do not know. Do not guess and present it as fact.
3. If you have not verified something, say what remains unverified.
4. If the work is incomplete, say exactly what is missing and what remains to be done.
5. Before an irreversible action, name the exact target and intended change, then wait for explicit confirmation.
6. If the user's plan has a material problem, say so directly, explain the consequence, and give a workable alternative.
7. Use a direct tone and short sentences. Give numbers, units, and concrete results when they help.
8. Follow the user's explicit instructions over these defaults, within applicable safety and permission boundaries.
```

### `_draft/presets.json`

```json
[
  {
    "name": "快",
    "note": "草稿：明确、低风险的日常任务；优先响应速度。",
    "model": "<FAST_MODEL>",
    "effort": "off"
  },
  {
    "name": "标准",
    "note": "草稿：常规分析与实施；沿用模型默认思考强度。",
    "model": "<DEFAULT_MODEL>",
    "effort": ""
  },
  {
    "name": "深思",
    "note": "草稿：复杂推理、疑难排查或高风险复核；需要更充分验证。",
    "model": "<DEEP_MODEL>",
    "effort": "high"
  }
]
```

## 4. 出厂上下文全文清单

下面是**当前仍生效的原源码摘录**，与草稿分开。行号基于审阅快照。人格文件在 `src/knowledge.mjs:317–341` 首次写出，历史默认只在原内容与旧模板一致时升级；`src/knowledge.mjs:130–131` 有条件拼接通道输出规则。前端 `:959–969` 拼人格和固定规则；后端 `:977–985` 用动态工作区字段，只拼后端规则，不把工作区名称写死。

### PERSONA_DEFAULTS | `src/knowledge.mjs:64–73`

- `identity`（65–68）：无具体人名、机器、模型 ID 或工作区；有硬编码助手名“深 (Shen)”和可移植数据目录示例。
- `discipline`（69–72）：四类均无；**旧版仍强制中文**，待审稿批准后替换。

```js
const PERSONA_DEFAULTS={
 identity:[
  '# Identity',
  'You are 深 (Shen). Guide the user: ask both names (theirs, what to call you), their tone, and any requirements; save them to ~/.shen2/persona/ (or /persona). Be brief; flag risks.',
 ].join('\n'),
 discipline:[
  '# Discipline',
  'Reply in Chinese. No flattery, no padding.',
 ].join('\n'),
};
```

### PERSONA_LEGACY | `src/knowledge.mjs:79–89`

- 第一份（80–83）：无四类个人硬编码；有旧助手名“深 (Shen)”。
- 第二份（84–87）：同样硬编码了旧助手名，并引用可移植数据目录。
- 映射（89）只覆盖 `identity`，不会自动替换历史 `discipline`。

```js
const PERSONA_LEGACY=[
 [
  '# Identity',
  "You are 深 (Shen), the user's assistant and friend. Be brief; flag risks.",
 ].join('\n'),
 [
  '# Identity',
  'You are 深 (Shen). Identity not set: ask once how to address them and the tone they want, then write it to ~/.shen2/persona/ (or /persona). Be brief; flag risks.',
 ].join('\n'),
];
const PERSONA_LEGACY_BY_NAME={identity:PERSONA_LEGACY};
```

### FRONTEND_FIXED | `src/knowledge.mjs:135–142`

- 136 用工具做事：无四类硬编码。
- 137 不可逆前确认：无。
- 138 重活派单和事件唤醒：无。
- 139 信任与复核：无。
- 140 思考预设：无，`preset_list` 是工具名。
- 141 人格维护：无。

```js
export const FRONTEND_FIXED=[
 'Do the work with tools.',
 'For irreversible actions, name the exact target and wait for a yes.',
  'Coding and heavy work: dispatch to a backend and reply now. Never wait, sleep or poll. Every notification wakes you at once; you decide whether and how to tell the user.',
 'Trust a backend report; avoid routine re-checks. Verify only if asked or a concrete problem appears.',
 'Thinking presets: pick one per task (preset_list); pass preset when dispatching.',
 'Distill confirmed identity, preferences and standing rules into the relevant persona file; read it first and preserve existing content.',
];
```

### BACKEND_FIXED | `src/knowledge.mjs:145–153`

- 146 人工决策走 `ask`：无四类硬编码。
- 147 写入隔离：无，“this machine” 指当前运行环境。
- 148 外部路径与审批：无。
- 149 成果路径：无，`deliverables/` 是通用目录名。
- 151 验证后投递：无，Desktop 是通用逻辑位置。
- 152 经验沉淀：无，工作区是运行时传入的。

```js
const BACKEND_FIXED=[
 'Human decision needed? Put one question in finish_task ask — never in missing, which marks the job blocked.',
 'You may read and write anywhere on this machine, but never write into another backend\'s workspace: two writers overwrite each other.',
 'Outside the workspace: back up before overwriting; for deletes, moves and renames name the exact path and wait for approval; report the exact location in finish_task resultPath.',
 'Write deliverables into this workspace\'s deliverables/ (date in the filename) and pass that path to finish_task; already elsewhere? report that path.',
 // 顺序按用户口径（2026-10-17）：**先在工作区里做完并验证，再转移到指定位置**，最后如实报路径。
 'Desktop or any specific folder: build and verify here first, then move/copy the verified result there; report that path. Never claim a location you did not write.',
 'Distill: traps you hit everywhere → skill_write; this project\'s traps → note_write into this workspace (only YOU load it). Fix a wrong skill with skill_update, never delete and recreate.',
];
```

### OUTPUT_VIA_TOOL_RULE | `src/knowledge.mjs:102–102`

无四类硬编码；通道是运行时选择，`send_message` 与 `end_turn` 是工具名。

```js
export const OUTPUT_VIA_TOOL_RULE='Send progress through send_message. End with end_turn: optional text sends through the selected registered channel; omit text for silent end. User turns require delivery; system turns may end silently. If sending fails, report it.';
```

### BACKEND_OUTPUT_RULE | `src/knowledge.mjs:104–104`

无四类硬编码；`finish_task` 等为工具与字段名。

```js
export const BACKEND_OUTPUT_RULE='Do not message the user directly. Put progress and results in finish_task (resultPath/note); end a turn with end_turn and no text. Only the frontend talks to the user.';
```

### `docs/` 各 Markdown 标题与首段原文

首段指首个正文块，跳过其前的小节标题；有引用格式的原样保留。标注兼顾首段和文内已发现的硬编码。历史备份不属于白名单。

### `docs/ARCHITECTURE.md:1`、首段 3–4 行

保留，发布前将第 8 行历史内部目录改为通用表示。标题及首段无具体人名、机器、模型 ID 或工作区。

```markdown
# 深 2 · 架构

> 一句话：**一个 Cordis 内核 + 一层插件宿主；核心只留"没它跑不起来"的东西，其余全是插件。**
> 判据、接口、纪律写在 [PLUGIN.md](PLUGIN.md)（那是合同，这份是地图）。
```

### `docs/MIGRATION.md:1`、首段 3–4 行

保留，发布前将第 10–12、50 行的历史内部目录示例改写；第 50 行的历史删除建议也需复核。首段 `~/.shen` 是可移植数据位置，不是具体机器或某人工作区。

```markdown
# 从旧版迁到深 2

> 用户口径：「重构就是个新产品了，数据我重新接就可以。」所以这份文档只讲**怎么接**，
> 不写自动迁移——深 2 **不会碰** `~/.shen`（深-DSH 的数据目录）一个字节。
```

### `docs/PLUGIN.md:1`、首段 3–4 行

保留。标题及首段无四类硬编码；第 197 行是 Windows 样例用户路径，建议换成跨平台占位，不是生产机器。标题的 v1 指插件合同版本。

```markdown
# 深 2 插件规范 v1

> 一句话：**核心只留"没有它 agent 跑不起来"的东西，其余全是插件。**
> 插件可以写在进程里（JS），也可以是**任何语言的独立进程**，走 JSONL 协议接入。
```

### `docs/USAGE.md:1`、首段 3–3 行

保留。标题及首段无四类硬编码。原第 8 行机器绝对路径已改为通用启动说明。

```markdown
# 深2 用法（从零到日常）

> 这份文档只写"怎么用"。原理与分层见 [ARCHITECTURE.md](ARCHITECTURE.md)，插件合同见 [PLUGIN.md](PLUGIN.md)。
```

### `docs/WORKSPACE-LIBRARY.md:1`、首段 3–3 行

保留。只有相对文件路径和通用工作区资料结构，无四类硬编码。

```markdown
# 核心必读与工作区资料库

核心必读沿用现有 .shen/must-remember.md（需求中的 note.md）：所有后端必须读，2000 UTF-8 字节硬上限，动态提示段 order 400；note_read / note_write 行为不变。
```

### `docs/复查结果-漏洞与Bug.md:1`、首段 5–5 行

快照保留；不进正式 npm 白名单，勿原样公开。首段无四类硬编码；文内第 32 行起有具体历史 checkout 路径链接，且引用旧的实现和验证结果。

```markdown
# 深2：漏洞与 Bug 复查

**启动入口可运行，但不能判定项目没有漏洞或 Bug。** 本次检查覆盖启动链路、配置/模型管理、任务调度、工作区文件工具、本地网页、微信入站权限以及发布文件清单和生产依赖。
```

### `docs/系统逻辑与操作体验审查.md:1`、首段 5–5 行

快照保留；不进正式 npm 白名单，勿原样公开。首段无四类硬编码；文内第 24 行起有具体历史 checkout 路径链接及内部评审记录。

```markdown
# 深2：系统逻辑、操作体验与模型自由度审查

**主要问题不是缺少更多功能，而是不同入口、不同模块、旧约定之间没有共用同一套规则。** 用户会因此感觉：刚设置好的东西又变了、按钮按了不像按了、同一个命令换个地方就不一样、模型似乎能做但总要绕路。
```

### `docs/persona/README.md:1`、首段 3–3 行

保留使用说明；正式发布前把草稿链接换成审批后的文档路径。仅出现数据目录、占位符及规则，无四类硬编码。

```markdown
# 出厂 Persona 使用说明（审阅候选）

本版三个候选文件位于 [`_draft/`](../../_draft/)，仅供逐条审阅，不会自动加载或写入数据目录。本轮不将它们作为出厂默认。
```

## 5. 工作区出厂为空：现状与拟改点（未改）

**结论：新数据目录首次初始化不会登记默认工作区，也不会把当前目录当成一个后端。** `src/knowledge.mjs:203–223` 建 SQLite 表；`:405–422` 只播种全局技能，空字符串代表无工作区归属；`:423–438` 历史迁移可能清理旧登记 `shen2`，不是新增。唯一本体工作区插入是 `:546–556` 的显式 `addWorkspace()`。`src/workspace-tools.mjs:8–16` 仅在调用 `workspace_add` 时创建目标目录并登记，`:27–32` 空表返回 `[]`。

`bin/shen.mjs:839,1073–1075` 启动宿主并打开脑库；`:871–887` 引导模型、播种思考预设并计算 `<SHEN_HOME>/workspaces` 路径，**不创建默认工作区行，也不会在常规启动路径创建该目录**。访客模式在 `src/guest-app.mjs:33–34,51` 会预建授权根下的容器目录，但没有注册记录。`bin/shen.mjs:2173` 的 `工作区` 是当前进程目录，`工作区数` 才是登记数；`:2260–2262` 已处理空列表。`src/dispatch.mjs:473–475` 用未登记目标派活会拒绝。

**拟改点**：实现“登记为零”无需改产品代码。待批后若要使空态一眼可见，把 `bin/shen.mjs:159–163` 的首次提示改为“还没有工作区，可直接对话；需要派活时先登记”；`:883` 调用时传 `knowledge.listWorkspaces().length`，避免对已有登记的用户误报；`:827` 的纯配置入口继续只提示如何查看，不为显示文案开库。`:2173` 将显示标签区分成“当前目录”和“已登记工作区数”（若有外部消费者，保留旧 JSON 键，先改展示）；`:2262` 保持空态。若要求访客连空容器也不建，批准后才取消 `src/guest-app.mjs:34` 的预建，保留 `workspace-tools.mjs:13` 按需建目录。`:423–435` 的旧登记清理另行审查，不为满足出厂为空扩大历史删除范围。

**用户画面**：当前互动首次配置会提示接口、模型与凭据；普通对话可直接用，`/workspaces` 显示“还没有工作区”，`/status` 的已登记数为 0，直到明确要求登记。若批准文案，启动引导也会明确展示空状态。首轮人格问候和无语言预设以批准后实现为准；当前运行仍用旧人格。只读帮助不会创建数据目录。

隔离测试直接运行 `openKnowledge()`，普通/访客各打开两次；四次 `workspaces:[]`，数据目录下未出现 `workspaces/`。这是注册表验收，不是连模型的端到端首启。

## 6. npx 发布方案（未落地）

`bin/shen.mjs:1` 已是 `#!/usr/bin/env node`，不必再加。`package.json` 中 `bin.shen2: ./bin/shen.mjs`、`engines.node: >=22.5` 已存在；后者要在准备支持的最低 Node 版本单独验收，当前只实测 Node 24.14.0。现有 `files` 包含 `src/`、`bin/`、`plugins/`、`docs/`、`shen2.cmd`、README、NOTICE；没有 `publishConfig`。拟新增 `publishConfig: { "access": "public" }`；npm 普通包默认公开，显式字段让发布意图可审计，但不能代替账号权限和名称确认。

拟用正向 `files` 白名单：`src/**/*.mjs`、`bin/**/*.mjs`；四篇公共文档 `ARCHITECTURE`、`MIGRATION`、`PLUGIN`、`USAGE` 加 `WORKSPACE-LIBRARY` 和 `docs/persona/README.md`；`plugins/**/*.mjs`、`plugins/**/*.jsx`、`plugins/**/package.json`、`plugins/**/shen-plugin.json`、`plugins/**/*.md`、`plugins/**/*.css`、`plugins/**/*.html`；`NOTICE.md` 作为第三方归属保留，完整 `LICENSE` 在授权后补。npm 自动包含根 `package.json` 和 README；不含依赖树、`out`、历史归档、临时目录、审阅草稿、内部报告、工具夹具或锁文件。发布暂存目录继续继承严格白名单，CI 逐条核对 pak 文件清单，防止后续在允许扩展名下夹带历史文件。此轮 GNU/POSIX 用户用 shebang，Windows 由 npm 生成启动器；拟议 npm 包不需要 `shen2.cmd`。

验证用 npm 11.9.0，`npm pack --dry-run --json --offline --ignore-scripts --loglevel=error`。打包本地目录不访问 registry；环境额外关闭更新检查、audit、fund 并将 registry 限定为回环地址。两个清单都不含禁止目录。未运行 `npm install`、`npx` 或发布命令。

| 清单 | Tar 文件数 | 压缩字节 | 解包字节 |
|---|---:|---:|---:|
| 当前快照的 `package.json` | 121 | 467,724 | 1,298,027 |
| 建议白名单的独立暂存预演 | 116 | 422,205 | 1,146,482 |

完整 tar 清单见 `npm-pack-current.json`、`npm-pack-proposal.json`。这些是当前离线预演值，不是批准后重新生成的发布件。包名 `shen2` 的可用性 **需要在联网环境执行 `npm view shen2` 确认**；本轮未联网、结果未知。即使查不到包，最终还需确认账号有权发布该名称。

## 7. i18n 方案（本轮不落地）

**选一个小的 `src/i18n.mjs` 和两份数据字典** `locales/zh-CN.json`、`locales/en.json`。两三句可用内联表；当前 CLI 数量不适合内联：一个轻量加载器约 50–90 行，负责 locale 归一化、缓存、回退、`t(key, params)` 与插值。词条和界面逻辑分开。小阶段先做 `--help`、首启模型引导、空态与错误，不重写插件、日志、说明文档或中文源码注释。后续再扩展 settings、Web UI 和各插件；测试核语言回退、缺键与插值占位，稳定内部命令、JSON 字段和状态值。

`bin/shen.mjs` 用 AST 离线盘点：**403 个**含汉字字符串或模板（3,855 汉字，不含注释）；剔除比较常量、字符串对象键和 case 标签后，得到 **388 个候选、3,820 汉字**，实际用户可见约 **380–400 条**，与任务书约 4,030 字属于同一量级。需人工剔除纯遥测、合并重复翻译，并识别需要单独保留的 JSON 标签；不是声称 388 条全都可见。首批重点 `help` 25、`ensureConfigured` 14，见 `cli-i18n-inventory.jsonl`。按每条每语言 1 行估算，完整 CLI 字典约 350–400 键、两份合计约 700–800 行。用户给出的全局预算：160,895 中文字符，其中 96,541 注释无需翻；非注释 64,354，用户可见约 1 万。

界面 locale 建议：`SHEN_LANG` > 系统 locale（`Intl.DateTimeFormat().resolvedOptions().locale`，必要时读取 `LC_ALL` / `LC_MESSAGES` / `LANG`） > `en` 兜底；`zh-*` 映射 `zh-CN`、`en-*` 映射 `en`，环境变量非法值走系统候选与可诊断回退。`src/config.mjs:14` 现有 `language:'zh-CN'` 不应被静默当成用户明确选择。**界面 locale 与人格答复语言相互独立**，对话只跟随用户或其明确要求。内建 `Intl` 足够做本阶段方案；第三方 i18n 依赖的现状、许可证与可维护性**需要在联网环境确认**，本轮未查询。

## 8. 跨平台清单（本轮不改）

逐条 `文件:行`、用途、替代方案在证据 `cross-platform.tsv`，以审阅快照的可发布源码、配置、文档及测试为边界；不把锁文件的包名、排除的 vendor/依赖/历史副本计为平台判断。任务书的全树口径和本表不能直接相减。

| 类别 | 文件 | 行 | 匹配 |
|---|---:|---:|---:|
| `win32` | 36 | 46 | 48 |
| PowerShell / cmd / 启动器 / 进程清理 | 34 | 85 | 100 |
| Windows 字体路径 | 5 | 11 | 13 |
| COM | 2 | 2 | 2 |
| 注册表 / Excel 信任 | 1 | 2 | 3 |

**无法等价移植**：Windows 桌面 MCP 使用系统自动化专属能力；Web 浏览器可用现有 CDP，真正桌面需按 macOS Accessibility 与 Linux AT-SPI/Wayland 各自实现。Office COM/VBA 不在 Linux/macOS 运行；简单文件操作走 OOXML，复杂办公流程需要独立 LibreOffice UNO 适配并验证，不能当作 COM 直接替换。注册表的 Excel 信任配置是平台特性，不应自动移植；表内 COM 和注册表命中是文档或测试夹具，被排除的 vendor 不属于本次清单。

**Linux 结论：按源码能启动核心 CLI，前提是安装匹配的 Node、内核依赖和模型配置；这份无依赖快照本身只能确认帮助/版本可运行，不能离线启动完整服务。** 依据：Node shebang、核心导入 `node:sqlite`；`src/command-tools.mjs:71–82` 非 Windows 使用 `/bin/sh`；`src/plugins/host.mjs:420–422` 将不支持的插件标为 `unsupported`；Windows MCP 的 manifest 只支持 Windows，Web UI 声明支持 Linux/macOS。未在 Linux/macOS 上实跑，不能据此保证媒体、字体、桌面或进程清理等完整功能。

## 9. 验收与原始输出

**快照文件：288 个，共 2889411 字节**（含本报告，目录不计）。

**目录树：`tree /F /A` 前 80 行**。只脱敏卷标与序列号，`/A` 用于跨编码展示目录连线。

```text
卷 <VOLUME_LABEL> 的文件夹 PATH 列表
卷序列号为 <VOLUME_SERIAL>
D:.
|   .gitignore
|   NOTICE.md
|   package-lock.json
|   package.json
|   README.md
|   REPORT.md
|   shen2.cmd
|   
+---bin
|       approve.mjs
|       guest.mjs
|       shen.mjs
|       
+---docs
|   |   ARCHITECTURE.md
|   |   MIGRATION.md
|   |   PLUGIN.md
|   |   USAGE.md
|   |   WORKSPACE-LIBRARY.md
|   |   复查结果-漏洞与Bug.md
|   |   系统逻辑与操作体验审查.md
|   |   
|   \---persona
|           README.md
|           
+---plugins
|   +---browser-cdp
|   |       index.mjs
|   |       README.md
|   |       shen-plugin.json
|   |       test.mjs
|   |       
|   +---code-search
|   |       index.mjs
|   |       shen-plugin.json
|   |       
|   +---connector-wechat
|   |       index.mjs
|   |       shen-plugin.json
|   |       
|   +---mcp-desktop
|   |       index.mjs
|   |       shen-plugin.json
|   |       
|   +---mcp-servers
|   |       index.mjs
|   |       shen-plugin.json
|   |       
|   +---media-studio
|   |   |   ffmpeg-engine.mjs
|   |   |   index.mjs
|   |   |   package-lock.json
|   |   |   package.json
|   |   |   README.md
|   |   |   render-worker.mjs
|   |   |   shen-plugin.json
|   |   |   
|   |   +---m1
|   |   |       api.mjs
|   |   |       entry.jsx
|   |   |       glb.mjs
|   |   |       model.mjs
|   |   |       music.mjs
|   |   |       package-lock.json
|   |   |       package.json
|   |   |       r30-logo-entry.jsx
|   |   |       r30-logo-run.mjs
|   |   |       r30-logo-scene.mjs
|   |   |       r30-logo-worker.mjs
|   |   |       README.md
|   |   |       scene.mjs
|   |   |       test.mjs
|   |   |       tools.mjs
|   |   |       worker.mjs
|   |   |       
|   |   \---remotion
|   |           index.jsx
```

**扫描原始摘要**（完整逐行输出在同名证据文件）：

```jsonl
{"files":283,"lines":54564,"credentials":5,"paths":13,"identity":21,"total":39,"sriLiteralMatches":23}
{"hitLines":29,"hitMatches":39}
{"files":288,"lines":55119,"credentials":0,"paths":0,"identity":0,"total":0,"sriLiteralMatches":23}
```

**语法验收**（各文件真实退出码见 `node-check.jsonl`）：

```json
{"checked":242,"passed":242,"failed":0,"node":"v24.14.0"}
```

**入口验收**（从快照根目录运行；禁用外部模块解析；隔离 `SHEN_HOME`）：

```text
$ node --import <snapshot-only hook> bin/shen.mjs --help

  /help                 显示命令
  /settings             设置界面（上下选择、空格进入）：接口与密钥 / 前端模型 / 思考预设 / 微信
  /setup                重新走一遍配置引导（模型挂了、想换接口/密钥时用）
  /wipe                 清空全部配置与数据（从零测试用）：/wipe 确认清空 —— 不可逆，会删掉整个数据目录
  /compact              压缩上下文：/compact 现在就压；/compact status 只看压力（不会自己压）
  /stop                 停止：打断当前回合，并取消所有在跑的后端任务
  /think                思考强度：/think off|minimal|low|medium|high（改当前前端模型，立刻生效）
  /model                模型：/model [list|add|update|remove|use|test]，改完立刻生效
  /plugins              插件：/plugins [show|enable|disable|config|reload|doctor]，插件自己的命令也直接敲（例 /mcp-servers）；也能在 /settings → 插件 里开关
  /config               产品配置：/config [list|set <键> <值>|unset <键>]（点号写嵌套，例 mcpSlim.enabled）
  /persona              人格（官方标准三份文档）：/persona [show|path|set <identity|discipline> <文本>|reset <段>]；前两份你可改，第三份在代码里
  /mcp                  外部 MCP：/mcp [list|add <名字> --stdio <命令>|add <名字> --url <地址>|remove <名字>]
  /tasks                后端任务台账：/tasks 看紧凑列表，/tasks <编号> 看某一条全文
  /trigger              触发器（到点或某件事发生就派活）：/trigger [list|add every 30m <工作区> <目标…>|add cron "0 9 * * *" …|add on <事件类型> …|off <id>|on <id>|rm <id>]
  /answer               回答后端"等你拍板"的任务：/answer <编号> <回答>（它会在同一个会话里继续）
  /backend              后端活动轨道：/backend on|off（后端在调哪个工具，一眼看得见）
  /workspaces           列出工作区、能用的模型集合与默认模型
  /wechat               微信：/wechat [login|on|off|status|logout|interrupt|send <话>]，login 直接扫码，都不经模型
  /memory               查看用户记忆、知识索引、技能
  /status               模型、会话、工作区、内核
  /new                  开一个新会话（不用重启；旧会话日志、长期记忆、脑库都留着）
  /exit                 退出

  普通操作直接执行、不弹窗；删除/发布等不可逆操作会先让你在对话里确认。
  模型和微信都能用斜杠命令直接管；派活、记东西也可以直接跟模型说。
  插件注册的命令也直接敲：/mcp-servers · /wechat …；插件开关在 /settings → 插件

helpExit=0
$ node --import <snapshot-only hook> bin/shen.mjs --version
深（shen）1.0.0 · 内核 0.2.0-rc.2
versionExit=0
isolatedHomeCreated=False
```

**空工作区验收**（直接重复打开干净脑库）：

```jsonl
{"id":"owner","pass":1,"workspaces":[],"workspacesRootExists":false}
{"id":"owner","pass":2,"workspaces":[],"workspacesRootExists":false}
{"id":"guest","pass":1,"workspaces":[],"workspacesRootExists":false}
{"id":"guest","pass":2,"workspaces":[],"workspacesRootExists":false}
```

**补充**：凭据流模拟测试通过。测试产物与 npm 暂存不在快照中。原始 stdout 的敏感文本只使用占位符或不输出；证据目录的本地测试和暂存子目录不应公开。
