# 写插件：外接进程插件（任意语言）
SUMMARY: 用 Python/Rust/Go 给深加能力：一行一个 JSON 的协议、握手与编码纪律。
---
## 什么时候用
宿主进程不方便做的事（别的语言生态、要隔离崩溃、要自带依赖）——**不改深一行代码**。
清单：`runtime:"process"`、`command`、`args`（cwd 默认插件目录）。`kinds` 里声明 `tools`/`commands`。

## 协议 v1（`docs/PLUGIN.md` §4 是完整表）
宿主 → 插件：`init`（给 config/home/dir）· `tool`（带 `id`）· `command` · `shutdown`
插件 → 宿主：`ready`（声明工具）· `result`（原 id，`ok:false` 要带 `error`）· `emit` · `log` · `incoming`（通道用）

声明 `kinds` 含 `events` 的进程插件就绪后会收到 `event`：只含任务编号与状态，不用回复，无历史回放。`outgoing` 未接线。

## 硬纪律
- 收到 `init` 之后**必须**回 `ready`，超时（默认 30 秒）判 `broken`——不许装死也不许假装成功。
- `tool` / `command` 请求要用**同一个 `id`** 回 `result`，不许静默丢弃。
- 崩溃只影响自己：宿主不会跟着倒，但状态会变 `broken`，工具调用会回明确错误。
- **编码**：协议是 UTF-8。宿主已给子进程钉死 `PYTHONIOENCODING=utf-8`/`PYTHONUTF8=1`；
  Python 自己读 stdin 也要用 UTF-8（Windows 默认代码页会把"中国ab"数成 5 个字，真踩过）。
- 宿主只把**清单里声明过的**环境变量给它（`permissions.env`），其它密钥一律不传——别假设能读到 API Key。
- 长任务要能被叫停：`shutdown` 收到就干净退出。

## 自检
`tools/fixtures/plugins/demo-process/`（Node）与 `tools/fixtures/plugins/demo-python/`（Python）是能跑的最小样例（测试夹具，不在产品里）；
`node tools/plugin-host-test.mjs` 里有"不回 ready 判 broken""外部进程调用"这些回归。
