# 写插件：通用骨架
SUMMARY: 一个新插件的骨架、清单字段与装配纪律——从零起手时先看这篇。
---
## 目录与清单
```
plugins/<id>/
  shen-plugin.json     # 清单（必须）
  index.mjs            # 进程内插件入口（runtime:"node"）
```
清单必填：`id`（`^[a-z][a-z0-9-]{1,40}$`）、`apiVersion:"1"`、`runtime`、`kinds`。
常用可选：`name` `version` `scope`（默认 `both`）`defaultEnabled` `platforms` `description`
`requires.{plugins,commands}` `config`（键→`{type,default}`）`permissions.env`。

## 入口形状
```js
export default {
  async setup(api) { /* 注册能力；这里**不要**做重活 */ },
  async dispose() { /* 放开定时器/连接/子进程 */ },
};
```
`setup` 里能用的（完整表见 `docs/PLUGIN.md` §2）：
`api.registerTool` / `registerToolFactory` / `registerCommand` / `registerLocale` /
`registerPromptSection` / `registerUi` / `registerChannel` / `registerService` /
`registerMcpServer` / `on` / `emit`；另有 `api.config` `api.dir` `api.dataDir` `api.log` `api.core`。

## 纪律
- `api.core` 是**活口**：宿主先建、内核后建，`setup()` 里读不到 `kernel`/`plugins` 是正常的，**在工具被调用时读**。
- 别在 `setup()` 里定工作目录（插件是单例，前后端 cwd 不同）→ 用 `registerToolFactory`。
- `dispose()` 是合同的一部分：不放开端口/子进程会把整个 CLI 吊住不退。
- 别 import 内核的私有东西：能用的是 `api.*` 和 `src/` 里的导出模块。
- 预算：提示词段 ≤1200 字符（合计 ≤4000）、工具描述 ≤120 字符（英文一行）。

## 自检
`node bin/shen.mjs plugins` 看状态；`/plugins show <id>` 看配置与工具；`/plugins reload <id>` 热重载；
状态不是 `ready` 时先看 `/plugins doctor` 的"怎么办"。
