# 外发版插件清单

随包恰好五个官方插件。启用插件不需要另装 npm 依赖；用户 MCP 由内核的 `/mcp` 命令管理。

| 插件 | 默认 | 能力 / 前提 |
|---|---|---|
| `connector-wechat` | 开 | 微信入口；需要账号本人扫码，未登录不接收消息 |
| `web-search` | 关 | 联网搜索；DeepSeek 搜索使用 `SHEN_API_KEY` |
| `ui-web` | 关 | 本机 HTTP/SSE API 空壳，无聊天界面 |
| `desktop-win` | 关 | Windows 桌面工具，需要 Windows PowerShell 和交互桌面 |
| `driver-echo` | 关 | 第三方驱动适配的离线示例 |

用 `a2p2a plugins list` 查看发现结果，`a2p2a plugins enable <id>` 启用，`a2p2a plugins doctor` 诊断。
