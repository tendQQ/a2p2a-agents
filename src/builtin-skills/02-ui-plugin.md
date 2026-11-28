# 写插件：前端 UI 插件
SUMMARY: 给深做界面（网页/终端）时的接口与边界——token 鉴权、SSE、状态如实、能停干净。
---
## 接口
```js
api.registerUi({
  id: 'my-ui', kind: 'web',            // 'web' | 'terminal'
  description: '一句话',
  async start({ core, write }) {       // core = api.core 活口；write = 往终端打一行
    return { url: 'http://127.0.0.1:PORT/?token=…' };   // CLI 会把这行打给用户
  },
  async stop() { /* 关服务、结束 SSE 连接、放开端口 */ },
});
```
`kind:'terminal'` 的界面拿的是同一份 `core`，用来往终端补自己的渲染。

## 网页 UI 的既有做法（可照抄 `plugins/ui-web/`）
- **零依赖**：`node:http`，单页自足（inline CSS/JS，**不许外链 CDN**——本机可能没网）。
- **只绑 `127.0.0.1`**，URL 带**随机 token**；无 token 的请求回 401（本机也不能裸奔）。
- 实时用 **SSE**：`GET /events?token=…`；连上先推一条全量快照，之后每条总线事件推一行。
  ★ 记得 `response.flushHeaders()`，否则首帧会被缓冲，客户端"连上了但一片安静"（踩过）。
- 常见端点：`GET /`（页面）、`GET /events`（SSE）、`GET /state`（JSON 状态）、`POST /say`（投一句话）、`POST /cancel`（打断）。
- **如实降级**：`api.core.submit` 不可用时，`/state` 里写 `capabilities.submit:false`，`/say` 回 503 并说明原因——不许假装收到。

## 页面该显示什么（用户口径：命令行不能只显示前端）
聊天流（正文 + 工具调用/结果）、**后端任务泳道**（任务号/工作区/模型/状态/最后活动）、
前端与后端各自的模型、插件清单与状态。数据都从 `/state` 与总线事件来。

## 边界
- 界面是**可摘的**：`stop()` 必须让端口立刻可复用（起停两次同一个端口要能过）。
- 界面不许自己造第二套会话/任务真相：要用 `api.core`。
- 不要在 `start()` 里把 token 写进日志（只打印一次 URL 给用户）。
