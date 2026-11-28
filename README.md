# a2p2a-agents

[中文](#中文)

## What it is

**a2p2a-agents v0.1 is an early prototype of a general-purpose super-agent.** It is designed to handle complex work, run multiple tasks in parallel, and take on new kinds of tasks it hasn't seen before. The plugin architecture gives you room to extend it as far as your work requires.

This release bundles **only these five official plugins**. The release enables WeChat by default, but it is not ready until you sign in; the other four are off by default. Other plugins will roll out in future versions. For your own third-party plugins, see the [plugin development guide](docs/PLUGIN.md).

| Official plugin | What it does |
| --- | --- |
| `connector-wechat` | WeChat messaging and media |
| `web-search` | Web search |
| `ui-web` | Local HTTP/SSE API, not a browser chat UI ([API reference](docs/API.md)) |
| `desktop-win` | Desktop tools ([platform limits](#known-behavior-and-design-decisions)) |
| `driver-echo` | Offline example for [external agent drivers](docs/DRIVER.md); not a Codex adapter |

## Install

Install **Node.js 22.5 or later (24 LTS recommended)** and **npm** first. The current Windows x64 release candidate still declares Node.js 24 or later; use 24 LTS until its release manifest and Node.js 22.5 compatibility are verified. Then:

```sh
npm i -g a2p2a-agents
a2p2a
```

Or try it without a global install: `npx a2p2a-agents`.

**Self-contained:** the kernel and all npm runtime dependencies are bundled. Installing the release does not fetch any separate `@deepseek-ai` packages or other runtime npm packages. With a local copy, install offline using `npm i -g --offline ./a2p2a-agents-0.1.0.tgz`. Model calls and online plugins still require the appropriate network access.

On the first interactive run, the CLI helps configure an OpenAI-compatible Chat Completions endpoint, model name and API key, and tests the connection. Use `/help` for commands, `/setup` to revisit configuration and `/exit` to quit. If PowerShell blocks the `.ps1` launchers, use `npm.cmd`, `npx.cmd` or `a2p2a.cmd`.

## Why is the package so large?

| | Release download | Additional dependency downloads |
| --- | --- | --- |
| Old-style release | 535 KB | 484 packages / 224.5 MB |
| This release | One tarball; [see release notes for size](#release-download-size) | None; the bundled runtime is ready to use after install |

The package contains our own code plus the five official plugins ([see release notes for size](#release-download-size)). The rest is the `@deepseek-ai` kernel, model SDKs (OpenAI, Anthropic and Gemini), MCP, Zod, Domino, Undici, Koffi and Sharp.

**535 KB isn't a smaller install; it shifts 224 MB of downloads onto the user.**

## Why use it?

1. **Simple installation.** Kernel dependencies come in the package; no extra download of hundreds of megabytes. See [Install](#install).
2. **Your data stays local.** Memories, skills, sessions and tasks are stored in the [local data directory](#data-directory). Copy that directory to move them. The project does not upload or host this store. Model calls and online plugins still send the data needed to perform the requests you make.
3. **Room to extend.** The plugin architecture lets you write your own plugins beyond the official ones.
4. **Separate frontend and backends.** The terminal is the frontend; each workspace has an independent backend.
5. **Multiple tasks without blocking.** The parent task dispatches asynchronously and keeps going immediately rather than waiting for the child task.
6. **Efficient skill management.** Unused skills sink out of the way so the active set doesn't get more cluttered over time.
7. **Multiple workspaces.** One process can host several workspaces, each with its own model, memory and task queue.
8. **Different kinds of work without blocking.** A workspace can queue work of different kinds at the same time.
9. **And, most importantly, we believe it has a better future.** v0.1 is only the prototype.

## Quick start with plugins

Enable a plugin with `a2p2a plugins enable <id>`; use `a2p2a plugins doctor` for diagnostics.

- **Startup modes.** If an external connector is ready, it takes over input: the terminal has no prompt and ignores stdin. Use Ctrl+C or send `/exit` from the connector. Otherwise the interactive CLI starts. `a2p2a --cli` forces the CLI (connectors can still receive messages); `a2p2a --headless` keeps the process running without a prompt, even without a connector. `--cli` wins if both are set.
- **WeChat.** If the connector is disabled, run `/plugins enable connector-wechat` in the interactive CLI. Run `/wechat login` and scan and confirm with the WeChat app. Use `/wechat status` to check and `/wechat on` if receiving needs to be started. From your shell, use `a2p2a wechat login` and `a2p2a wechat status`. A real WeChat account and network access are required.
- **Web search.** Run `/plugins enable web-search`. Set `SHEN_API_KEY` to your DeepSeek key to use DeepSeek Search; without it, Bing is the default and `engine: ddg` selects DuckDuckGo. Public fallback engines can give lower-quality results. All engines need network access.
- **Local API.** Run `a2p2a plugins enable ui-web` and start a new instance to get a token-protected `127.0.0.1` URL.
- **MCP.** Use the built-in `/mcp` command to configure your MCP servers without a separate bridge plugin.

See the [usage guide](docs/USAGE.md), [configuration reference](docs/CONFIG.md), [architecture](docs/ARCHITECTURE.md) and [migration guide](docs/MIGRATION.md).

[Why it is designed this way (Chinese)](docs/WHY.md)

## Data directory

Use `A2P2A_HOME` to select the data directory explicitly. A nonempty `A2P2A_HOME` takes precedence over the legacy `SHEN_HOME`. With neither set, the CLI uses `~/.a2p2a`; if it does not exist, it falls back to an existing `~/.shen2` directory. If neither exists, it uses `~/.a2p2a`. It does not move, copy or delete legacy data automatically. To isolate a test run from existing local data, set `A2P2A_HOME` before starting the CLI.

## v0.1 release notes

### Known behavior and design decisions

- **Process plugin readiness:** the default timeout is **30 seconds**, not 10. PowerShell and other process plugins can be slow on a cold start; the longer wait intentionally avoids marking healthy plugins as `Broken`.
- **Model retry:** `maxRetryAfterMs` only applies when the upstream adapter explicitly passes a retry-after delay to the higher-level retry logic (as `providerRetryAfterMs`). On the ordinary HTTP 429 path no such delay is passed through: retries follow the rate-limit backoff schedule and are not capped by this setting. It is **not** an HTTP `Retry-After` cap.
- **Video tools:** ffmpeg and the video plugins that require it are not bundled with v0.1. If you add those video tools, they look for ffmpeg on `PATH` at runtime. If it is absent, they return `ffmpeg not found; install it to enable video features`.
- **Windows desktop:** `desktop-win` supports only `win32`. It uses Windows PowerShell 5.1 and requires an interactive desktop.

<a id="release-download-size"></a>

### Release sizes / 发布体积

| Measure / 指标 | v0.1 |
| --- | --- |
| Compressed tarball (`.tgz`) / 压缩包 | Pending measurement / 待实测 <!-- SIZE --> |
| Unpacked release / 解包后 | Pending measurement / 待实测 <!-- SIZE --> |
| Project code and the five official plugins / 自有代码与 5 个官方插件 | Pending measurement / 待实测 <!-- SIZE --> |

## License

See [NOTICE.md — project license and third-party distribution obligations](NOTICE.md#license-and-distribution).

---

## 中文

### 这是什么

**a2p2a-agents v0.1 是一个通用超级智能体雏形。** 它面向复杂任务，能并行处理多项工作，也能接手此前从未遇到过的新任务。插件化让你能按自己的需要尽可能扩展它。

本版**只随包提供下列 5 个官方插件**。发行包默认启用微信，登录后才能就绪；其余 4 个默认关闭。官方插件以外的其他插件将在后续版本陆续提供。第三方可按[插件开发指南](docs/PLUGIN.md)自己写插件。

| 官方插件 | 用途 |
| --- | --- |
| `connector-wechat` | 微信消息与媒体收发 |
| `web-search` | 网页搜索 |
| `ui-web` | 本机 HTTP/SSE API，不是浏览器聊天界面（[API 文档](docs/API.md)） |
| `desktop-win` | 桌面工具（[平台限制](#已知行为与设计决定)） |
| `driver-echo` | [外部智能体驱动](docs/DRIVER.md)的离线示例，不是 Codex 适配器 |

### 安装

先安装 **Node.js ≥ 22.5（推荐 24 LTS）**和 **npm**。当前 Windows x64 候选包的清单仍要求 Node.js ≥ 24；在发行清单和 Node.js 22.5 兼容性验证完成前，请使用 24 LTS。再运行：

```sh
npm i -g a2p2a-agents
a2p2a
```

也可用 `npx a2p2a-agents` 直接运行，无须全局安装。

**自包含：** 内核和 npm 运行依赖全部打进包里。安装发行包时不额外下载任何 `@deepseek-ai` 包或其他 npm 运行依赖。拿到本地发行包后，可执行 `npm i -g --offline ./a2p2a-agents-0.1.0.tgz` 离线安装；模型调用和联网插件仍需要相应的网络访问。

首次交互运行时，CLI 会引导配置 OpenAI 兼容的 Chat Completions 接口地址、模型名、API 密钥，并测试连接。用 `/help` 查看命令，`/setup` 回到配置，`/exit` 退出。如果 PowerShell 拦截 `.ps1` 启动器，改用 `npm.cmd`、`npx.cmd` 或 `a2p2a.cmd`。

### 为什么包这么大

| | 发行包下载 | 额外依赖下载 |
| --- | --- | --- |
| 老式发布版 | 535 KB | 484 个包 / 224.5 MB |
| 本版 | 一个发行包，[体积见发布说明](#release-download-size) | 安装不额外下载依赖，随包运行依赖装完即用 |

包里有我们自己的代码和 5 个官方插件（[体积见发布说明](#release-download-size)）；其余是 `@deepseek-ai` 内核、模型 SDK（OpenAI、Anthropic、Gemini）、MCP、Zod、Domino、Undici、Koffi 和 Sharp。

**535 KB 不是更小，而是把 224 MB 的下载推给用户。**

### 为什么用它

1. **安装简单。** 内核依赖全部打进包里，不用额外拉几百兆。见[安装](#安装)。
2. **数据在本地。** 记忆、技能、会话、任务都放在[本地数据目录](#数据目录)，复制目录就能搬家。本项目不上传、不托管这份数据；模型调用和联网插件仍会发送请求所需的数据。
3. **可扩展空间大。** 插件化，官方插件之外可以自己写。
4. **前后双端。** 终端是前端，每个工作区是独立后端。
5. **多项任务不卡壳。** 异步派活，父任务派完立刻往下走，不干等。
6. **高效的技能管理。** 自净化，不用的沉下去，不越用越臃肿。
7. **多种工作区。** 一个进程挂多个工作区，各带模型、记忆、任务队列。
8. **多类任务不卡壳。** 一个工作区可同时排不同类别的活。
9. **以及最后最重要的，相信他有更好的未来。** v0.1 只是雏形。

### 插件快速开始

执行 `a2p2a plugins enable <id>` 启用插件；用 `a2p2a plugins doctor` 诊断。

- **启动模式。** 外接通道就绪后接管输入：终端不显示提示符，也不读取 stdin；按 Ctrl+C 或从通道发 `/exit` 退出。没有就绪通道则进入交互 CLI。`a2p2a --cli` 强制命令行（通道仍可收消息）；`a2p2a --headless` 在没有通道时也无提示符常驻。两者同用时 `--cli` 优先。
- **接微信。** 如果微信插件尚未启用，先在交互 CLI 执行 `/plugins enable connector-wechat`。运行 `/wechat login` 后用手机微信扫码并确认。用 `/wechat status` 查状态，需要启动收消息时用 `/wechat on`。在 shell 中用 `a2p2a wechat login` 和 `a2p2a wechat status`。需要真实微信账号和网络。
- **联网搜索。** 执行 `/plugins enable web-search`。将 `SHEN_API_KEY` 设为你的 DeepSeek 密钥即可使用 DeepSeek 搜索；未设置时默认 Bing，也可指定 `engine: ddg` 使用 DuckDuckGo。公共备用搜索引擎的结果质量可能较差。所有搜索引擎都需要联网。
- **本机 API。** 执行 `a2p2a plugins enable ui-web` 并启动新实例，可获得带 token 保护的 `127.0.0.1` 地址。
- **MCP。** 用内置 `/mcp` 命令配置 MCP 服务器，无须另外安装桥接插件。

另见[使用指南](docs/USAGE.md)、[配置参考](docs/CONFIG.md)、[架构](docs/ARCHITECTURE.md)和[迁移指南](docs/MIGRATION.md)。

[为什么这么设计](docs/WHY.md)

### 数据目录

可用 `A2P2A_HOME` 显式指定数据目录。非空的 `A2P2A_HOME` 优先于旧变量 `SHEN_HOME`。两者均未设置时，优先使用 `~/.a2p2a`；它不存在才回退到现存的 `~/.shen2` 目录；两者都不存在时使用 `~/.a2p2a`。不会自动搬移、复制或删除旧数据。需要隔离测试与现存数据时，请在启动 CLI 前设置 `A2P2A_HOME`。

### v0.1 发布说明

体积见[发布体积表](#release-download-size)。

#### 已知行为与设计决定

- **进程插件就绪：** `ready` 超时默认 **30 秒**，不是 10 秒。PowerShell 等进程插件冷启动较慢，有意延长等待，避免把正常插件误判成 `Broken`。
- **模型重试：** `maxRetryAfterMs` 只在上游适配器明确把 retry-after 等待时间（`providerRetryAfterMs`）传给上层重试逻辑时生效。普通 HTTP 429 路径不传递这个等待时间，只按限流退避表重试，不受此项封顶。它**不是** HTTP `Retry-After` 上限。
- **视频工具：** v0.1 不附带 ffmpeg 或依赖它的视频插件。另行添加相关视频工具后，运行时从 `PATH` 检测 ffmpeg；没有时工具返回 `ffmpeg not found; install it to enable video features`。
- **Windows 桌面：** `desktop-win` 只支持 `win32`，使用 Windows PowerShell 5.1，需要交互桌面。

### 许可证

见 [NOTICE.md — 项目许可证与第三方分发义务](NOTICE.md#许可证与分发)。
