# a2p2a-agents 插件规范 v1

> 一句话：**核心只留"没有它 agent 跑不起来"的东西，其余全是插件。**
> 插件可以写在进程里（JS），也可以是**任何语言的独立进程**，走 JSONL 协议接入。

## 0. 核心 / 插件的分界线

判据：**摘掉它，a2p2a 还能不能启动、还能不能跟模型对话、还能不能读写文件？**

| 留在核心 | 为什么 |
|---|---|
| 配置与凭据（config.json / models.json / credentials.json） | 没有它连不上模型 |
| Cordis 内核装配（模型路由、会话、循环、提示词分段、工具注册表） | 就是"agent"本身 |
| 事件总线、会话、压缩 | 对话的骨架 |
| 脑库（记忆/知识/技能）、工作区与任务台账 | 前后端协作的唯一真相 |
| 派单协议（前端 → 后端任务） | 双端架构的合同 |
| 文件与命令工具（读/写/改/跑） | 不读写就干不了活 |
| 插件宿主 | 加载插件的机制 |

其余**一律是插件**（默认启用与否写在清单里）：例如网页 UI、浏览器、桌面 MCP 和微信。终端和用户 MCP 配置是核心；随包的官方插件见[发布清单](PLUGIN-INVENTORY.md)，v0.2.0 主包只自带默认启用的 `ui-web`。

## 1. 插件长什么样

一个插件 = 一个目录 + 一个清单 `shen-plugin.json`：

```
plugins/office/shen-plugin.json
plugins/office/index.mjs
```

```json
{
  "id": "office",
  "name": "办公文件",
  "version": "1.0.0",
  "apiVersion": "1",
  "runtime": "node",
  "kinds": ["tools"],
  "scope": "both",
  "defaultEnabled": true,
  "platforms": ["win32", "linux", "darwin"],
  "description": "Word/Excel/PPT/PDF 生成与校验",
  "requires": { "plugins": [], "commands": ["soffice"] },
  "config": {
    "engine": { "type": "string", "default": "auto" }
  }
}
```

`runtime` 三选一：

| runtime | 含义 | 入口 |
|---|---|---|
| `node` | 在本进程内 `import`（最快，与核心同权） | `index.mjs` |
| `process` | **独立进程，任意语言**，JSONL 协议（见 §4） | `command` + `args` |
| `mcp` | 只是声明一个 MCP 服务器，由核心连接 | `command` + `args` |

`kinds` 可多选：`tools` · `commands` · `prompt` · `ui` · `channel` · `service` · `mcp` · `events` · `driver`。外部后端的独立接口见 [DRIVER.md](DRIVER.md)。

### 插件放哪儿（按顺序扫描，同 id 先到先得）

1. `<数据目录>/plugins/<id>/` —— 用户插件，同 id 优先；独立插件应依赖 `a2p2a-agents/host`，而不是通过相对路径引用安装目录的 `src/`。
2. `<安装目录>/plugins/<id>/` —— 随包插件（v0.2.0 只有 `ui-web`）；不写这里。
3. `node_modules/shen-plugin-<id>/` —— npm 包（`package.json` 里带 `shen-plugin.json` 或 `"shen": {...}`；这些是保留的插件契约名称）

### 状态（**不许假装成功**）

`ready` · `disabled` · `not_configured` · `unsupported` · `missing_runtime` · `denied` · `broken`

缺运行时、平台不支持、配置没填、被权限拒绝——各自一个状态，`a2p2a plugins` 里如实显示，并给出"怎么办"。

## 2. 进程内插件（`runtime: "node"`）

```js
// plugins/office/index.mjs
export default {
  async setup(api) {
    api.registerTool({
      name: 'office_make',
      description: 'Create docx/xlsx/pptx from structured input.',
      parameters: { kind: { type: 'string' }, out: { type: 'string' } },
      required: ['kind', 'out'],
      scope: 'both',
      async execute(args) { return { ok: true, path: args.out }; },
    });

    api.registerCommand({
      name: 'office',
      description: 'Office engine status',
      async run({ args, write }) { write(`引擎：${api.config.engine}`); },
    });
  },
  async dispose() {},   // 可选：摘插件时收尾
}
```

`api` 全部能力：

| 方法 | 作用 | 生效面 |
|---|---|---|
| `api.registerTool(spec)` | 注册工具：`{name, description, parameters, required, scope, execute}`；`propagateErrors: true` 保留原异常，否则转为 `{ok:false,error}` | 模型 |
| `api.registerToolFactory(fn)` | **按 (side, cwd) 现算工具**：`fn({side,cwd,config,core}) → [spec,…]`，宿主按 key 缓存 | 模型 |
| `api.registerCommand(spec)` | 斜杠命令 + `a2p2a <name>` 子命令 | 用户 |
| `api.registerPromptSection({scope, order, text})` | 往系统提示词加一段（**要短**，见 §6） | 模型 |
| `api.registerUi({id, kind, start, stop})` | 界面：`terminal` / `web` | 用户 |
| `api.registerChannel({id, start, stop, status, onMessage, send, login, sendFile})` | **外接接口**：微信这类收发通道 | 用户 |
| `api.registerService({id, start, stop})` | 常驻后台件（定时、监听） | 后台 |
| `api.registerMcpServer({serverName, transport, command, args, url, env, cwd, toolCallTimeoutMs, failOnStartupError})` | 挂一个 MCP 服务器（stdio 或 streamable-http） | 模型 |
| `api.on(type, fn)` / `api.emit(event)` | 订阅/发出总线事件 | 全局 |
| `api.core` | 活口（**取值时才求值**）：`{home, bus, knowledge, models, kernel, config, submit(), cancel(), tasks, plugins, version}` | 全局 |
| `api.config` / `api.dir` / `api.dataDir` / `api.log` | 本插件的配置、目录、数据目录、日志 | 本插件 |

### 2.1 工具的第二个参数是"执行上下文"

```js
api.registerTool({
  name:'where_am_i', description:'Report the working directory.', parameters:{}, required:[],
  async execute(args, ctx){ return ctx.cwd; },   // ctx = {side, cwd, config, home, core, signal}
});
```

`ctx.side` 是 `'frontend'` 或 `'backend'`；`ctx.cwd` 是**这一侧当前的工作目录**
（后端是它自己的工作区，甚至每个任务都不一样）。插件是宿主级单例，
**所以工作目录绝不能在 `setup()` 里定死**——那样后端会把产物写到启动目录（踩过的坑）。
一个插件要同时服务两侧时就该用 `api.registerToolFactory`。

`ctx.signal` 来自内核，可用于取消长任务（OCR、下载）。

`api.config` 是"清单默认值 + 用户在 `plugins.json` 里的覆盖"合并结果；`api.dir` 是插件自己的目录；`api.dataDir` 是它的可写数据目录（`<数据目录>/plugin-data/<id>/`）；`api.log` 打日志。

## 3. `api.core`（插件能看到的核心里子）

```js
api.core = {
  home,                       // 当前数据目录
  config,                     // config.json 的内容（mcpSlim、language 这类在这）
  bus,                        // { on, emit }
  models: { list, resolve, frontend, backend },
  kernel,                     // 内核句柄（reloadModels / hasWebSearch / mcpSlim …）
  submit(text),               // 往前端会话投一句话，跑一轮
  cancel(),                   // 打断当前一轮（前端会话）
  // ★ C8：插件层**拿不到整个 knowledge**（那里面有删条目/写人格/改技能的口子）。
  //   只给三个窄入口，每个入口只暴露那一个动作真正需要的方法：
  dispatchEntry: { dispatch, list, get, workspaces },     // 派单（list/get/workspaces 是只读）
  cancelEntry: { task, live, cancelTask, cancelSession, stopAll }, // 取消
  answerEntry: { answer, waiting, task },                 // 回答在等人回答的任务
  tasks: { list, get, dispatch },   // 后端任务（= dispatchEntry 的老名字）
  plugins: host,              // 宿主自己（查状态、启停别的插件）
  version,
};
// 丙档：想要全部能力就取 api.full（见 §3.1），它与上面的窄接口**并存**，不是替换。
```

**它是活口**：宿主先建、内核后建，所以 `api.core.kernel` 在 `setup()` 里读不到，
要在**工具被调用时**读。读不到就如实说（例如"重启后才生效"），**不许假装成功**。

**三个窄入口是故意的**：一个网页界面只需要"看看任务、看看工作区"，就不该顺手拿到能改库的把手。
真需要别的能力时，**加一个窄入口**，别把整个库交给插件层。

## 3.1 丙档：`api.full`（最高权限）

用户口径（2026-11-13）：「插件接口留着，别人自己写崩是他们的责任」。
所以窄接口之外另开一档**最高的**，谁要多就给全，不再由核心替插件作者做减法。

```js
api.full = {
  level: 'full', pluginId, home,
  knowledge,        // ① 整份脑库：items/workspaces/tasks/triggers 全表（`knowledge.db` 是 sqlite 句柄）
  dbPath(),         // 脑库文件绝对路径（诊断用）
  persona: { dir, list, files, read, write, reset, revision },   // ③ <数据目录>/persona/
  config:  { path, get, all, set, unset, write },                // ② <数据目录>/config.json
  shell(command, { cwd, timeoutMs, shell:'cmd' }),               // ⑤ PowerShell（exec 是别名）
  exec,             // = shell
  fs: { home, resolve, exists, stat, read, readJson, write, writeJson, append, list, mkdir, remove, copy, move },
  plugins: { list, state, enable, disable, reload, me },         // ④ 装/卸别的插件（走的还是宿主那条路）
  core,             // api.core 的同一份活口
};
```

三条纪律（不因为开了丙档就取消）：

1. **窄的仍然窄**：`api.core` 里依旧没有 `knowledge`（`tools/narrow-entries-test.mjs` ③ 断言的就是它）。
   要宽必须**显式**写 `api.full.knowledge`，看代码的人一眼能看出这插件在越权。
2. **失败要如实说**：`shell` 返回 `{ok,code,stdout,stderr}`；读不到脑库就抛"脑库还没打开"，
   没注入配置就抛"配置读写没接上"——不许返回空对象假装能用。
3. **没有沙箱**：`fs` / `shell` 能碰整台机器（这是丙档的定义，不是漏洞）。
   插件作者自己负责；装第三方插件前先读它的 `index.mjs`。

## 4. 外接进程插件（`runtime: "process"`，**任意语言**）

宿主 `spawn` 你的命令，两边用**一行一个 JSON**（UTF-8、`\n` 结尾）通信。版本号 `v:1`。

**宿主 → 插件**

```json
{"v":1,"type":"init","plugin":"my-plugin","config":{...},"home":"C:\\Users\\x\\.a2p2a","dir":"..."}
{"v":1,"type":"tool","id":7,"tool":"my_tool","args":{...}}
{"v":1,"type":"command","id":8,"command":"my_cmd","args":["a","b"]}
{"v":1,"type":"shutdown"}
```

`event` 只发给在 `kinds` 声明 `events` 且已经就绪的进程插件：`{"v":1,"type":"event","event":{"type":"task","taskId":3,"status":"done"}}`。

- v1 只推送任务状态（`pending`、`running`、`waiting`、`done`、`blocked`、`failed`、`cancelled`），不透传目标、结果路径、会话、工具参数或插件自己 `emit` 的事件。没有历史回放；进程忙到写入积压时可能丢弃新通知。
- `event` 不带 `id`，不用回 `result`。禁用、重载、停止或进程故障时摘掉旧订阅。
- `outgoing` 没有宿主接线，不属于 v1 可用消息。下文的 `emit` 是反向消息。

**插件 → 宿主**

```json
{"v":1,"type":"ready","tools":[{"name":"my_tool","description":"Do X.","parameters":{"a":{"type":"string"}},"required":["a"],"scope":"both"}]}
{"v":1,"type":"result","id":7,"ok":true,"result":"文本或任意 JSON"}
{"v":1,"type":"result","id":7,"ok":false,"error":"为什么失败"}
{"v":1,"type":"incoming","channel":"wechat","sender":"owner","text":"你好"}
{"v":1,"type":"emit","event":{"type":"my-event","data":{}}}
{"v":1,"type":"log","level":"info","message":"..."}
```

纪律：

- 收到 `init` 之前别发别的；`ready` 必须回；超过 [`processPlugins.readyTimeoutMs`](CONFIG.md#进程插件模型重试转述与探测)（或插件专属覆盖）→ 状态 `broken`。
- `tool` / `command` 请求带 `id`，必须用同一个 `id` 回 `result`；**不许静默丢弃**。
- 插件进程崩溃 → 只影响它自己，工具调用返回明确错误，状态转 `broken`，可 `a2p2a plugins reload`。
- 插件不许继承宿主环境里的密钥：只注入 `config` 里声明的项（要环境变量得在清单里列 `permissions.env`）。

最小 Node 例子（`plugins/echo/index.mjs` 之外的可执行文件也行）：

```js
let send = o => process.stdout.write(JSON.stringify(o) + '\n');
process.stdin.on('data', buf => {
  for (const line of buf.toString('utf8').split('\n').filter(Boolean)) {
    const m = JSON.parse(line);
    if (m.type === 'init') send({ v: 1, type: 'ready', tools: [{
      name: 'echo_say', description: 'Echo text back.', parameters: { text: { type: 'string' } }, required: ['text'],
    }] });
    if (m.type === 'tool') send({ v: 1, type: 'result', id: m.id, ok: true, result: m.args.text });
  }
});
```

Python、Rust、Go 同理——这就是"外接接口"：**不改 a2p2a 一行代码，任何语言都能给 a2p2a 加能力。**

## 5. `channel` 外接接口（微信那类）

`kind: "channel"` 的插件（进程内或进程外都行）负责某个收发渠道：

- 收到消息 → 交给核心：`onMessage(fn)` 绑定前端处理函数；兼容如下旧写法
  - `api.registerChannel({id, …, onIncoming(message){}})`（消息由 `host.deliverIncoming(id, msg)` 投进来）
  - 或登记对象 / `start()` 返回对象提供 `setIncoming(fn)`。
  - 回调消息格式：`{sender, text, attachments, source?}`，宿主写入登记的 `channel` ID。
- a2p2a 要说话 → 核心调 `spec.send({to, text})`，**必须回报真实结果**（`{ok:false,error}` 而不是吞掉）
- `status()` 返回本地 `{state, detail?, label?, configured?}`；显式 `configured:false` 不自动启动。通道状态变化→ `api.emit({type:'channel-status', channel, state, detail})`

插件的 `setup(api)` 可返回实例专属的清理函数；未返回时兼容模块的 `dispose()`。

`login(options)`、`sendFile({to,path,kind})`、`deliveryStatus(id)` 是可选能力。需要异步确认时，`send` 返回 `queued:true` 和关联 ID，`deliveryStatus` 返回 `queued`、`sent`、`failed` 或空值；只有 `sent` 计入成功回执。

核心侧：`host.startChannels({onIncoming, write})` 起所有已启用的通道并接好回传；
`host.stopChannels()` 收尾；`host.channel(id)` 取句柄。**没接上 onIncoming 的通道会记警告**，
不许当作"通道可用"。

微信插件只是这个接口的一个实现：**换一个 IM，写个 channel 插件即可，核心不动**
（`tools/fixtures/plugins/connector-demo` 就是证明：一个纯内存通道，走完全同一条接口）。

## 6. 提示词与工具的预算纪律（硬要求）

1. 系统提示词与工具描述保持简洁，不添加与执行无关的内容。
2. 每个工具描述 ≤ 1 行（约 100 字符），参数字段描述 ≤ 40 字符，**不写用法教程**（用法进技能库）。
3. 工具默认**只给需要的那一侧**（`scope`），不两边都挂。
4. 插件注册的提示词段有硬预算，超了就拒绝注册并报错。
5. schema 和描述限制以当前对应测试及 lint 为准；描述默认 ≤ 120 字符，例外必须在 `tools/description-lint.mjs` 与 `tools/verify-request-shape.mjs` 的 `ALLOW` 里注明理由。

## 7. 命令

```powershell
a2p2a plugins                  # 清单：状态、能力、启用情况
a2p2a plugins show <id>        # 详情：配置、工具、报错
a2p2a plugins enable|disable <id>
a2p2a plugins config <id> k=v
a2p2a plugins reload [id]      # 热重载（进程内重新 import / 进程插件重启）
a2p2a plugins doctor           # 状态诊断与修复建议
```

插件状态存在 `<数据目录>/plugins.json`：`{version, plugins:{<id>:{enabled, config, source}}}`。

### 安装官方插件

```powershell
a2p2a plugins available          # 列出官方商店，含版本、平台、依赖和更新提示
a2p2a plugins install driver-echo # 按商店 ID 安装到数据目录
a2p2a plugin list                  # 查看已安装和本地目录中的插件
a2p2a plugin install browser-cdp  # 从本地仓库复制；不会覆盖已安装版本
a2p2a plugin remove browser-cdp   # 移到 plugins/_disabled/browser-cdp，不删除
```

启动时从内置索引或本机缓存显示商店，后台从 `raw.githubusercontent.com` 刷新。远程索引和 GitHub 搜索共用 5 秒截止时间。远程索引验证成功后以 ETag 和 24 小时有效期存到 `<数据目录>/plugin-index-cache.json`。远程暂不可用时优先用缓存，随后回退到内置索引。索引的 `requires` 可列出外部命令、配置及可选的 `packages` 字段。GitHub 搜索结果仅供发现。设置 → 插件 → 下载插件可查看来源、版本和依赖后确认安装。也可用 `/plugins market` 查看。`A2P2A_PLUGIN_INDEX_OFFLINE=1` 可关闭商店刷新。

`plugin`（单数）管理 `<数据目录>/plugins/`，目录由 `/home` 显示。程序目录可能在 npm 更新时重建，数据目录中的插件不受影响。`plugins`（复数）管理运行时开关与配置；`/plugins list` 标记 `user` 或 `bundled`。安装或移除后须重启；默认关闭的插件可用 `a2p2a plugins enable <id>` 显式启用。

`a2p2a plugin install <源>` 支持 `github:owner/repo[#tag或commit]`、`git+https://...`、`https://...git` 和 npm 包名（`npm:` 前缀可选），也可在保留 `_catalog` 的源码树中使用原有短名。仓库或包的根目录须有 `shen-plugin.json`，`id` 须匹配从源名推导的目标目录名（去掉 `.git` 和 `a2p2a-plugin-`、`shen-plugin-` 或 `plugin-` 前缀）。默认信任 `tendQQ/` GitHub 仓库，通过 `api.github.com` 下载并校验仓库快照。其他 Git 或 npm 来源需要显式 `--trust`。下载过程不会执行安装脚本或安装额外依赖。商店会标记可更新的已装插件，原有安装命令不会覆盖现有安装。

备份时退出程序，复制数据目录中的 `plugins/`、`plugins.json` 和 `plugin-data/`（也可备份整个数据目录）。手动卸载前先退出程序，再移动或删除 `<数据目录>/plugins/<id>/`；`plugin remove <id>` 则移到同一数据目录的 `plugins/_disabled/<id>`，不覆盖已有同名备份，也不清除配置和插件数据。要恢复，可把备份移回 `plugins/<id>` 后重启。旧版程序目录里的自装插件请在升级前移出并备份。

### Windows 桌面：UIA 与 OCR 坐标兜底

优先使用 `desktop_uia_*` 查找或操作真实的 UI Automation 控件。没有可用控件时，`desktop_click_text` 用 Windows 自带 OCR 在截图里定位**可见文字**；不能识别纯图标，也不执行 UIA Invoke。返回 `method: "coords"`、OCR 的 `matchText`、`bbox` 和中心点 `x/y`；Windows OCR 不提供置信度，`confidence` 为 `null`，不要视为高置信度。

先把目标窗口置前，用 `{ "text": "测试识图兜底 2026", "dryRun": true }` 预览，不移动指针也不点击。匹配限于同一 OCR 行，忽略空白与大小写；框覆盖命中的 OCR 单词。多处命中须提供从 0 开始、按 OCR 读取顺序的 `index`。确认后去掉 `dryRun`，工具会重新截图并校验目标窗口及命中字块后发送一次左键点击；`injected: true` 表示已发送，并不证明应用执行了某个动作。

不传 `screenshotPath` 时，截图和坐标均针对当前前台窗口，返回的是屏幕物理像素。传入本地绝对 PNG 路径时，`dryRun: true` 返回相对于 PNG 的像素坐标；要直接点击，应使用 `desktop_screenshot` 指定前台窗口 `hwnd` 得到的未裁剪 PNG，且该窗口须仍在前台、尺寸和命中字块须与截图一致。任意历史截图、全屏图或裁剪图只应用来预览。缺 OCR 语言包时会明确报错，需在 Windows 语言设置中添加；插件不会下载语言包。 小字或低对比度文字可能被误识别；可先放大应用显示，再重新预览定位。

## 8. 可复现验证

检查提示词、工具描述和 schema 时，请以当前源码及相应测试/lint 的结果为准；不同插件组合和模型请求可能有不同的工具表。不要把某次机器测量当成每次请求的固定大小或保证值。

人格由 `identity.md`（身份与用户资料）和 `discipline.md`（用户可编辑行为规则）两份用户文件，以及代码中的 `FRONTEND_FIXED` / `BACKEND_FIXED` 官方固定指令组成。前端固定指令覆盖使用工具并叙述进展、不可逆操作先确认、重活派单后立即回复且不轮询、避免过度检查、按任务选择思考预设；后端继续沉淀通用技能和工作区项目必读。不要为用户臆造身份或偏好。
