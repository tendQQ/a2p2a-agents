# a2p2a-agents

[中文](#中文)

## What it is

**a2p2a-agents v0.2.0 is an early prototype of a general-purpose super-agent.** It is designed to handle complex work, run multiple tasks in parallel, and take on new kinds of tasks it hasn't seen before. The plugin architecture gives you room to extend it as far as your work requires.

## Why use it?

1. **Simple installation.** Kernel dependencies come in the package; no extra download of hundreds of megabytes. See [Install](#install).
2. **Your data stays local.** Memories, skills, sessions and tasks are stored in the [local data directory](#data-directory). Copy that directory to move them. The project does not upload or host this store. Model calls and online plugins still send the data needed to perform the requests you make.
3. **Room to extend.** The plugin architecture lets you write your own plugins beyond the official ones.
4. **Separate frontend and backends.** The terminal is the frontend; each workspace has an independent backend.
5. **Multiple tasks without blocking.** The parent task dispatches asynchronously and keeps going immediately rather than waiting for the child task.
6. **Efficient skill management.** Unused skills sink out of the way so the active set doesn't get more cluttered over time.
7. **Multiple workspaces.** One process can host several workspaces, each with its own model, memory and task queue.
8. **Different kinds of work without blocking.** A workspace can queue work of different kinds at the same time.
9. **And, most importantly, we believe it has a better future.** v0.2.0 is only the prototype.

## Install

Install **Node.js 22.5 or later (24 LTS recommended)** and **npm** first. This tarball was tested on Windows x64 with Node.js 24. The manifest declares ≥22.5, but that minimum and other platforms have not been verified; Node.js 22.5 needs `--experimental-sqlite`. Then:

```sh
npm i -g a2p2a-agents
a2p2a
```

Or try it without a global install: `npx a2p2a-agents`.

**Self-contained:** the kernel and all npm runtime dependencies are bundled. Installing the release does not fetch any separate `@deepseek-ai` packages or other runtime npm packages. With a local copy, install offline using `npm i -g --offline ./a2p2a-agents-0.2.0.tgz`. Model calls and online plugins still require the appropriate network access.

On the first interactive run, choose channel plugins, then optional feature plugins, then configure the model endpoint and the frontend/backend models. Press Enter for defaults or `s` to skip. With no model key, local CLI commands still work. Use `/help` for commands, `/setup` to revisit configuration and `/exit` to quit. If PowerShell blocks the `.ps1` launchers, use `npm.cmd` or `a2p2a.cmd`.

## Plugins

The main package bundles only **`ui-web`**, enabled by default. Other official and third-party plugins are installed separately from trusted Git or npm sources; see the [plugin development guide](docs/PLUGIN.md).

| Official plugin | Availability | Default | What it does |
| --- | --- | --- | --- |
| `connector-wechat` | Separate | Not bundled | WeChat messaging and media |
| `web-search` | Separate | Not bundled | Web search |
| `ui-web` | Built in | On | Local HTTP/SSE API, not a browser chat UI ([API reference](docs/API.md)) |
| `desktop-win` | Separate | Not bundled | Desktop tools ([platform limits](#known-behavior-and-design-decisions)) |
| `driver-echo` | Separate | Not bundled | Offline example for [external agent drivers](docs/DRIVER.md); not a Codex adapter |
| `browser-cdp` | Separate | Not bundled | Browser control via Chrome DevTools Protocol |
| `code-search` | Separate | Not bundled | Local code search with ripgrep |
| `pdf-edit` | Separate | Not bundled | PDF inspection and editing |
| `vision-gemini` | Separate | Not bundled | Image and media analysis with Gemini |

## Quick start with plugins

Install using `a2p2a plugin install <source>`. The examples show the accepted syntax; replace the names with actual plugin sources:

```text
a2p2a plugin install github:owner/plugin-my-tool#v1.0.0
a2p2a plugin install git+https://example.org/owner/plugin-my-tool.git
a2p2a plugin install @owner/plugin-my-tool
```

A plain `https://...git` URL and an explicit `npm:` prefix also work. Git uses the remote default branch unless you supply `#tag` or `#commit`. The repository or unscoped npm package name, with `.git` and a leading `a2p2a-plugin-`, `shen-plugin-` or `plugin-` stripped, must match `shen-plugin.json`'s `id`. Choose trusted sources: plugin code can run after restart. No lifecycle scripts are run during installation and dependencies are not installed for the plugin. A bare catalog name still works in a checkout containing `plugins/_catalog/`.

Installs go into `<data-dir>/plugins/<id>/`, not the npm program directory, so replacing the program on upgrade does not erase them. `/home` shows the data directory; `/plugins list` shows `[user]` and `[bundled]`, and a user plugin shadows a bundled plugin with the same ID. To back up plugins, stop a2p2a and copy the data directory (or `plugins/`, `plugins.json`, and `plugin-data/`). To remove one, stop the app and move/delete the specific `<data-dir>/plugins/<id>/` directory, or use `a2p2a plugin remove <id>` to move it into `<data-dir>/plugins/_disabled/`. This does not erase configuration or plugin data. Restart to apply.

Enable an installed plugin with `a2p2a plugins enable <id>`; use `a2p2a plugins doctor` for diagnostics.

- **Startup modes.** If an external connector is ready, it takes over input: the terminal has no prompt and ignores stdin. Use Ctrl+C or send `/exit` from the connector. Otherwise the interactive CLI starts. `a2p2a --cli` forces the CLI (connectors can still receive messages); `a2p2a --headless` keeps the process running without a prompt, even without a connector. `--cli` wins if both are set.
- **WeChat.** If the connector is disabled, run `/plugins enable connector-wechat` in the interactive CLI. Run `/wechat login` and scan and confirm with the WeChat app. Use `/wechat status` to check and `/wechat on` if receiving needs to be started. From your shell, use `a2p2a wechat login` and `a2p2a wechat status`. A real WeChat account and network access are required.
- **Web search.** Run `/plugins enable web-search`. Set `SHEN_API_KEY` to your DeepSeek key to use DeepSeek Search; without it, Bing is the default and `engine: ddg` selects DuckDuckGo. Public fallback engines can give lower-quality results. All engines need network access.
- **Local API.** Startup prints a token-protected `127.0.0.1` URL. Run `a2p2a plugins disable ui-web` to opt out.
- **MCP.** Use the built-in `/mcp` command to configure your MCP servers without a separate bridge plugin.

See the [usage guide](docs/USAGE.md), [configuration reference](docs/CONFIG.md), [architecture](docs/ARCHITECTURE.md) and [migration guide](docs/MIGRATION.md).

[Why it is designed this way (Chinese)](docs/WHY.md)

## Data directory

`/home` shows the active path, its source (`env`, `legacy` or `new`) and its size. Nonempty `A2P2A_HOME` takes precedence over `SHEN_HOME`. Without an override, a [verified migration](#migrate-data) takes precedence; otherwise existing `~/.a2p2a` and then `~/.shen2` are used unchanged. If neither exists, the app creates its data at the standard location as needed: `%LOCALAPPDATA%\a2p2a` on Windows (fallback: `%USERPROFILE%\AppData\Local\a2p2a`); on Linux/macOS, `$XDG_CONFIG_HOME/a2p2a` if set to an absolute path, otherwise `~/.config/a2p2a`. Startup, installation and upgrades never migrate old data. Set `A2P2A_HOME` to isolate a test run.

<a id="migrate-data"></a>

**Migrate manually:** Use `/exit` to close all instances, unset any directory overrides, then run `a2p2a /home migrate` from your shell, not a running session. It will refuse an in-use source or nonempty destination. It copies and verifies the data, and the next launch selects the verified copy. The old directory is kept. To roll back, exit all instances and remove only the new directory (back up any newer work first); the next launch will use the legacy directory again. See the [migration guide](docs/MIGRATION.md).

## Why is the package so large?

| | Release download | Additional dependency downloads |
| --- | --- | --- |
| Old-style release | 535 KB | 484 packages / 224.5 MB |
| This release | One tarball; [see release notes for size](#release-download-size) | None; the bundled runtime is ready to use after install |

The package contains our own code and the bundled UI plugin ([see release notes for size](#release-download-size)). The rest is the `@deepseek-ai` kernel, model SDKs (OpenAI, Anthropic and Gemini), MCP, Zod, Domino, Undici, Koffi and Sharp.

**535 KB isn't a smaller install; it shifts 224 MB of downloads onto the user.**

## v0.2.0 release notes

- **Plugin packaging:** Only `plugins/ui-web` ships in the main package and is enabled by default. Install other plugins with `a2p2a plugin install` using `github:`, `git+https://` (or a plain HTTPS Git URL), or an npm package name. Plugins live in the data directory and survive upgrades. Plugins installed into the old program directory must be reinstalled or moved into the data directory **before** replacing the old program.
- **First-run setup:** Channel plugins → feature plugins → model endpoint → frontend model → backend model.
- **Retained from v0.1.1:** `/lang` switches language without restart. `/home` shows the active data directory; `a2p2a /home migrate` migrates existing data to the standard location after the app exits.
- **License:** The host remains PolyForm Shield 1.0.0; official plugins remain BSD-3-Clause.

## v0.1.1 release notes

See the [changelog](docs/CHANGELOG.md) for the fixes and new features.

### Known behavior and design decisions

- **Process plugin readiness:** the default timeout is **30 seconds**, not 10. PowerShell and other process plugins can be slow on a cold start; the longer wait intentionally avoids marking healthy plugins as `Broken`.
- **Model retry:** `maxRetryAfterMs` only applies when the upstream adapter explicitly passes a retry-after delay to the higher-level retry logic (as `providerRetryAfterMs`). On the ordinary HTTP 429 path no such delay is passed through: retries follow the rate-limit backoff schedule and are not capped by this setting. It is **not** an HTTP `Retry-After` cap.
- **Video tools:** Neither ffmpeg nor `media-studio` ships in v0.1.1. Some `vision-gemini` media operations use `ffprobe` or `ffmpeg` from `PATH`; see the [plugin guide](docs/PLUGIN.md#安装官方插件).
- **Windows desktop:** `desktop-win` supports only `win32`. It uses Windows PowerShell 5.1 and requires an interactive desktop.

<a id="release-download-size"></a>

### Release sizes

See the release asset’s `npm pack --json` record for compressed bytes, unpacked bytes, and entry count.

## License

The a2p2a-agents host’s own code and documentation (`src/`, `bin/`, `docs/`) are under the [PolyForm Shield License 1.0.0](LICENSE). The nine official plugins under `plugins/` (including `_catalog`) use [BSD-3-Clause](plugins/ui-web/LICENSE). You may freely use and redistribute the plugins under their own license terms. Bundled third-party components retain their own licenses. See [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

### What you can and cannot do

**You can**

- Use a2p2a-agents for personal work, inside a company, or to deliver work to clients. You can sell products, run a SaaS offering, and modify or extend the software for any permitted purpose.
- Redistribute copies, including modified versions for permitted purposes, under the Distribution License. Give each recipient the license terms or the license URL, plus the `Required Notice:` line supplied with the software.
- Keep and use the outputs you create with it, such as documents, code, videos, designs, and reports. Shield imposes no restriction on your own output. If an output incorporates this software or third-party material, the incorporated material keeps its applicable license.

**You cannot**

- Use a2p2a-agents or a modified version to provide a competing product, including rebranding it for sale as your own competing product or offering it as a competing agent service. The rule covers competition with this software or any product the licensor or its affiliates provide using it. Free competing products and services count too, including across interfaces and platforms. See the full terms for the New Products and Discontinued Products provisions.
- Distribute copies without providing the license terms (or their URL) and the required notice.

**In short:** The test changes from “can I use it commercially?” to “can I use it to compete with you?”

See [NOTICE.md — project license and third-party distribution obligations](NOTICE.md#license-and-distribution).

---

## 中文

### 这是什么

**a2p2a-agents v0.2.0 是一个通用超级智能体雏形。** 它面向复杂任务，能并行处理多项工作，也能接手此前从未遇到过的新任务。插件化让你能按自己的需要尽可能扩展它。

### 为什么用它

1. **安装简单。** 内核依赖全部打进包里，不用额外拉几百兆。见[安装](#安装)。
2. **数据在本地。** 记忆、技能、会话、任务都放在[本地数据目录](#数据目录)，复制目录就能搬家。本项目不上传、不托管这份数据；模型调用和联网插件仍会发送请求所需的数据。
3. **可扩展空间大。** 插件化，官方插件之外可以自己写。
4. **前后双端。** 终端是前端，每个工作区是独立后端。
5. **多项任务不卡壳。** 异步派活，父任务派完立刻往下走，不干等。
6. **高效的技能管理。** 自净化，不用的沉下去，不越用越臃肿。
7. **多种工作区。** 一个进程挂多个工作区，各带模型、记忆、任务队列。
8. **多类任务不卡壳。** 一个工作区可同时排不同类别的活。
9. **以及最后最重要的，相信他有更好的未来。** v0.2.0 只是雏形。

### 安装

先安装 **Node.js ≥ 22.5（推荐 24 LTS）**和 **npm**。本发行包实测为 Windows x64 / Node.js 24；清单下限为 22.5，但未验证该最低版本或其他平台。Node.js 22.5 需要 `--experimental-sqlite`。再运行：

```sh
npm i -g a2p2a-agents
a2p2a
```

也可用 `npx a2p2a-agents` 直接运行，无须全局安装。

**自包含：** 内核和 npm 运行依赖全部打进包里。安装发行包时不额外下载任何 `@deepseek-ai` 包或其他 npm 运行依赖。拿到本地发行包后，可执行 `npm i -g --offline ./a2p2a-agents-0.2.0.tgz` 离线安装；模型调用和联网插件仍需要相应的网络访问。

首次交互运行依次选择通道插件、可选功能插件、模型接口、前端模型和后端模型。回车用默认，`s` 可跳过；没有模型密钥时仍可使用终端本地命令。用 `/help` 查看命令、`/setup` 回到配置、`/exit` 退出。如果 PowerShell 拦截 `.ps1` 启动器，改用 `npm.cmd` 或 `a2p2a.cmd`。

### 插件

主包只自带 **`ui-web`**（默认启用）。其余官方与第三方插件通过可信 Git 或 npm 源单独安装；开发者参见[插件开发指南](docs/PLUGIN.md)。

| 官方插件 | 获取方式 | 默认 | 用途 |
| --- | --- | --- | --- |
| `connector-wechat` | 单独安装 | 不随包 | 微信消息与媒体收发 |
| `web-search` | 单独安装 | 不随包 | 网页搜索 |
| `ui-web` | 随包 | 开 | 本机 HTTP/SSE API，不是浏览器聊天界面（[API 文档](docs/API.md)） |
| `desktop-win` | 单独安装 | 不随包 | 桌面工具（[平台限制](#已知行为与设计决定)） |
| `driver-echo` | 单独安装 | 不随包 | [外部智能体驱动](docs/DRIVER.md)的离线示例，不是 Codex 适配器 |
| `browser-cdp` | 单独安装 | 不随包 | 通过 Chrome DevTools Protocol 控制浏览器 |
| `code-search` | 单独安装 | 不随包 | 使用 ripgrep 搜索本地代码 |
| `pdf-edit` | 单独安装 | 不随包 | 检查和编辑 PDF |
| `vision-gemini` | 单独安装 | 不随包 | 使用 Gemini 分析图像和媒体 |

### 插件快速开始

用 `a2p2a plugin install <源>` 安装。以下是格式示例，请替换成实际插件源：

```text
a2p2a plugin install github:owner/plugin-my-tool#v1.0.0
a2p2a plugin install git+https://example.org/owner/plugin-my-tool.git
a2p2a plugin install @owner/plugin-my-tool
```

也可使用普通的 `https://...git` 或显式的 `npm:` 前缀。Git 默认使用远程默认分支，可附 `#tag` 或 `#commit`。仓库名或不带作用域的 npm 包名，去掉 `.git` 和 `a2p2a-plugin-`、`shen-plugin-` 或 `plugin-` 前缀后，须与 `shen-plugin.json` 的 `id` 一致。安装不执行生命周期脚本，也不替插件装依赖；插件重启后可执行代码，请仅安装可信来源。源码树仍有 `plugins/_catalog/` 时，也可继续用货架短名离线安装。

插件装在 `<数据目录>/plugins/<id>/`，不写 npm 程序目录，所以升级替换程序不会丢。用 `/home` 看数据路径；`/plugins list` 显示 `[user]` 与 `[bundled]`，用户插件覆盖同名随包插件。备份时先退出 a2p2a，复制整个数据目录，或单独备份其中的 `plugins/`、`plugins.json` 和 `plugin-data/`。手动卸载时，退出后只移动或删除对应的 `<数据目录>/plugins/<id>/`；也可用 `a2p2a plugin remove <id>` 移入数据目录的 `plugins/_disabled/`。配置和插件数据不会自动删除，重启后生效。

执行 `a2p2a plugins enable <id>` 启用已安装插件；用 `a2p2a plugins doctor` 诊断。

- **启动模式。** 外接通道就绪后接管输入：终端不显示提示符，也不读取 stdin；按 Ctrl+C 或从通道发 `/exit` 退出。没有就绪通道则进入交互 CLI。`a2p2a --cli` 强制命令行（通道仍可收消息）；`a2p2a --headless` 在没有通道时也无提示符常驻。两者同用时 `--cli` 优先。
- **接微信。** 如果微信插件尚未启用，先在交互 CLI 执行 `/plugins enable connector-wechat`。运行 `/wechat login` 后用手机微信扫码并确认。用 `/wechat status` 查状态，需要启动收消息时用 `/wechat on`。在 shell 中用 `a2p2a wechat login` 和 `a2p2a wechat status`。需要真实微信账号和网络。
- **联网搜索。** 执行 `/plugins enable web-search`。将 `SHEN_API_KEY` 设为你的 DeepSeek 密钥即可使用 DeepSeek 搜索；未设置时默认 Bing，也可指定 `engine: ddg` 使用 DuckDuckGo。公共备用搜索引擎的结果质量可能较差。所有搜索引擎都需要联网。
- **本机 API。** 启动时显示带 token 保护的 `127.0.0.1` 地址；可用 `a2p2a plugins disable ui-web` 关闭。
- **MCP。** 用内置 `/mcp` 命令配置 MCP 服务器，无须另外安装桥接插件。

另见[使用指南](docs/USAGE.md)、[配置参考](docs/CONFIG.md)、[架构](docs/ARCHITECTURE.md)和[迁移指南](docs/MIGRATION.md)。

[为什么这么设计](docs/WHY.md)

### 数据目录

`/home` 显示当前路径、来源（`env`、`legacy` 或 `new`）及大小。非空的 `A2P2A_HOME` 优先于 `SHEN_HOME`。未指定覆盖时，优先使用[已校验的迁移副本](#迁移数据)；否则沿用已存在的 `~/.a2p2a`，其次是 `~/.shen2`。两者都不存在时，按需在规范位置创建数据目录：Windows 为 `%LOCALAPPDATA%\a2p2a`（回退为 `%USERPROFILE%\AppData\Local\a2p2a`）；Linux/macOS 为 `$XDG_CONFIG_HOME/a2p2a`（仅接受绝对路径），否则为 `~/.config/a2p2a`。启动、安装和升级均不自动搬迁旧数据。可设置 `A2P2A_HOME` 来隔离测试。

<a id="迁移数据"></a>

**手动迁移：** 先用 `/exit` 退出所有实例，取消目录环境变量覆盖，再从终端（不是正在运行的会话）执行 `a2p2a /home migrate`。源目录仍被占用或目标非空时会拒绝。命令复制并校验数据；下一次启动才使用已校验的副本。旧目录会保留。要回退，请退出所有实例，先备份新产生的数据，再只删除新目录；下次启动将回到旧目录。见[迁移指南](docs/MIGRATION.md)。

### 为什么包这么大

| | 发行包下载 | 额外依赖下载 |
| --- | --- | --- |
| 老式发布版 | 535 KB | 484 个包 / 224.5 MB |
| 本版 | 一个发行包，[体积见发布说明](#release-download-size) | 安装不额外下载依赖，随包运行依赖装完即用 |

包里有我们自己的代码和随包 UI 插件（[体积见发布说明](#release-download-size)）；其余是 `@deepseek-ai` 内核、模型 SDK（OpenAI、Anthropic、Gemini）、MCP、Zod、Domino、Undici、Koffi 和 Sharp。

**535 KB 不是更小，而是把 224 MB 的下载推给用户。**

### v0.2.0 发布说明

- **插件外置：** 主包只自带默认启用的 `plugins/ui-web`。其余插件用 `a2p2a plugin install` 从 `github:`、`git+https://`（也可用普通 HTTPS Git URL）或 npm 包名安装；插件进数据目录，升级不丢。此前装进程序目录的插件应在升级替换程序**之前**移到数据目录或重新安装。
- **首启向导：** 通道插件 → 功能插件 → 模型接口 → 前端模型 → 后端模型。
- **延续 v0.1.1：** `/lang` 热切换语言；`/home` 查看当前数据目录；退出后可用 `a2p2a /home migrate` 迁移到规范位置。
- **许可不变：** 本体 PolyForm Shield 1.0.0；官方插件 BSD-3-Clause。

### v0.1.1 发布说明

修复与新增功能见[更新日志](docs/CHANGELOG.md)，体积见[发布体积表](#release-download-size)。

#### 已知行为与设计决定

- **进程插件就绪：** `ready` 超时默认 **30 秒**，不是 10 秒。PowerShell 等进程插件冷启动较慢，有意延长等待，避免把正常插件误判成 `Broken`。
- **模型重试：** `maxRetryAfterMs` 只在上游适配器明确把 retry-after 等待时间（`providerRetryAfterMs`）传给上层重试逻辑时生效。普通 HTTP 429 路径不传递这个等待时间，只按限流退避表重试，不受此项封顶。它**不是** HTTP `Retry-After` 上限。
- **视频工具：** v0.1.1 不附带 ffmpeg 或 `media-studio`。`vision-gemini` 的部分媒体操作从 `PATH` 查找 `ffprobe` 或 `ffmpeg`，见[插件规范](docs/PLUGIN.md#安装官方插件)。
- **Windows 桌面：** `desktop-win` 只支持 `win32`，使用 Windows PowerShell 5.1，需要交互桌面。

#### 发布体积

压缩、解包字节及文件数以发行资产的 `npm pack --json` 记录为准。

### 许可证

a2p2a-agents 本体的自有代码和文档（`src/`、`bin/`、`docs/`）采用 [PolyForm Shield License 1.0.0](LICENSE)。`plugins/` 下的九个官方插件（含 `_catalog`）采用 [BSD-3-Clause](plugins/ui-web/LICENSE)，可以按各目录的许可条款自由使用和再分发。随包第三方组件保留各自原许可，见 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)。

#### 你能做什么 / 不能做什么

**能做的**

- 个人用、公司内部用、对外交付、做产品卖钱、做成 SaaS、二次开发改造，全都行，前提是用于许可允许的用途。
- 改完再分发也行。按 Distribution License，向每位接收者附带许可条款或其网址，以及软件所附的 `Required Notice:` 声明行。
- 你用它产出的成果（文档、代码、视频、设计、报告）归你，你自己的成果不受 Shield 许可限制。成果若纳入本软件或第三方材料，纳入的部分仍适用各自的许可。

**不能做的**

- 拿它（或改过的版本）做一个**与我们竞争的同类产品**对外提供，包括换个名字当成自己的竞争产品卖、包装成同类智能体对外服务。竞品范围包括与本软件竞争，或与许可方及其关联方使用本软件提供的任何产品竞争。免费提供、换界面或换平台也可能构成竞争。关于新产品和已停供产品的例外，见许可全文。
- 分发时不带许可条款（或其网址）和 Required Notice。

**一句话总结**：把限制从“能不能商用”改成“能不能拿去跟我竞争”。

见 [NOTICE.md — 项目许可证与第三方分发义务](NOTICE.md#许可证与分发)。
