# 外发版插件清单

v0.2.0 主包仅包含默认启用的 `ui-web`；以下其余插件留在源码树中，须单独安装。用户 MCP 由 `/mcp` 管理。

| 插件 | 默认 | 能力 / 前提 |
|---|---|---|
| `connector-wechat` | 关 | 微信入口；需要账号本人扫码，未登录不接收消息 |
| `web-search` | 关 | 联网搜索；DeepSeek 搜索使用 `SHEN_API_KEY` |
| `ui-web` | 开（随包） | 本机 HTTP/SSE API 空壳，无聊天界面 |
| `desktop-win` | 关 | Windows 桌面工具，需要 Windows PowerShell 和交互桌面 |
| `driver-echo` | 关 | 第三方驱动适配的离线示例 |

用 `a2p2a plugins list` 查看发现结果，`a2p2a plugins enable <id>` 启用，`a2p2a plugins doctor` 诊断。

源码保留离线安装目录（不进 v0.2.0 主包）：`browser-cdp`、`code-search`、`pdf-edit`、`vision-gemini`。安装方法及外部运行条件见[插件规范](PLUGIN.md#安装官方插件)。
