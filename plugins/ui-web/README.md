# a2p2a-plugin-ui-web

## Use the chat

Open the full `http://127.0.0.1:<port>/?token=…` launch URL displayed by the host. The page shows live replies, expandable tool results, frontend and backend default model selectors, and a backend task panel. Press Enter to send and Shift+Enter for a new line. Send `/lang en` or `/lang zh-CN` to change the host and page language. Use `a2p2a --headless` to keep the host running without terminal chat.

页面上的后端任务可展开查看目标、备注和结果位置。等待回答的任务可以提交回答，排队中、运行中或等待回答的任务可以取消。后端默认模型用于后续任务，工作区指定的模型优先。

The page ships its own CSS and JavaScript and can load offline. Replies require access to the configured provider. The tab shows the events it receives after connecting. A reconnect fetches fresh state and keeps the tab’s visible messages. Events missed while disconnected are unavailable in the tab. Reloading starts a new view of the host’s existing session.

## Local HTTP API

The server binds to `127.0.0.1` and uses port `7788` by default. API clients can use a Bearer token or the `?token=` query parameter. The default token is generated at launch. The page sends the token in an authorization header on locally served endpoints.

| Method and path | Purpose |
| --- | --- |
| `GET /`, `GET /index.html` | Self-contained chat page |
| `GET /state` | Current language, models, tasks and capabilities |
| `GET /events` | SSE with `snapshot` and `bus` frames, plus `health` and session-scoped text `delta` where supported |
| `POST /say` | Submit `{"text":"message"}` or raw UTF-8 text. The host also accepts `/lang en` here. |
| `POST /cancel` | Interrupt the active chat turn |
| `POST /model` | Switch the model with `{"role":"frontend","id":"model-id"}` or role `backend` |
| `POST /task/cancel` | Cancel an active task with `{"id":42}` |
| `POST /task/answer` | Resume a waiting task with `{"id":42,"text":"answer"}` |

Model selection uses the host’s `model_use` action. Task buttons use the host’s cancel and answer entries. The page reflects the capabilities available in the running host. Task answers are queued through the original backend session.

## Host, installation and license

This official plugin uses a2p2a-agents plugin API v1; it is not a standalone program. The host supplies its runtime helpers and no separate npm dependency installation is needed. It is bundled and enabled by default with a2p2a-agents 0.2.0. Use `a2p2a plugins disable ui-web` to opt out. A separately installed copy belongs in the data directory (`<data-dir>/plugins/ui-web/`) and overrides the bundled copy without changing program files; only use trusted sources.

The plugin-owned code is BSD-3-Clause; see [LICENSE](LICENSE). Host code retains its own license, and third-party components retain their respective licenses (see the host's `THIRD-PARTY-LICENSES.md`).

依赖和宿主工具由 a2p2a-agents 主包提供；本插件不能脱离宿主运行，不单独安装 npm 依赖。自有插件代码为 BSD-3-Clause；主程序及第三方组件按各自许可分发。
