# 写插件：工具、工具工厂与 MCP
SUMMARY: 加工具/加 MCP 时的注册形状、scope 划分、执行上下文与 schema 预算。
---
## 注册一个工具
```js
api.registerTool({
  name: 'my_tool',                        // ^[a-z][a-z0-9_]{2,40}$，一侧只能出现一次
  description: 'One English line, <=120 chars.',   // 给模型看的，别写教程
  parameters: { text: { type: 'string' } },        // 参数表（可写成 properties 映射）
  required: ['text'],
  scope: 'both',                          // 只给需要的那一侧
  async execute(args, ctx) {              // ctx = {side, cwd, config, home, core, signal}
    return { ok: true, cwd: ctx.cwd };    // 返回字符串/对象都行，宿主会渲染成文本
  },
});
```
`execute` 里抛的错会被宿主包成 `{ok:false,error}`——但**不要**靠抛错表达业务失败（返回结构更清楚）。

## 工作目录必须现算
插件是**宿主级单例**，而前端 cwd、后端每个任务的 cwd 都不同，写死在 `setup()` 里会让后端把
产物落到启动目录（踩过）。要跟 cwd 走就用工厂：
```js
api.registerToolFactory(({ side, cwd, config, core }) => [ /* 每次现算的工具数组 */ ]);
```
宿主按 `(side,cwd)` 缓存，不会每轮重算。

## scope 怎么分
- `frontend`：跟用户直接交互的（模型管理、微信状态）。
- `backend`：重活/批量/交付（批量搜索、办公文件、写工作区）。
- `both`：两边都合理的（读图、单次搜索）。
判据：**给错那一侧会出事吗**——后端工具给前端 = 前端乱写文件；前端工具给后端 = 白占上下文。

## MCP 服务器
```js
api.registerMcpServer({ serverName:'fs', transport:'stdio', command:'node', args:['s.js'], cwd, env,
                        toolCallTimeoutMs:60000, failOnStartupError:false });
// streamable-http 用 { transport:'streamable-http', url:'http://127.0.0.1:3000/mcp', headers }
```
MCP 工具的 schema 会被**核心的瘦身器**投影（`src/mcp-slim.mjs`）：描述取第一句、参数只留语义关键字。
★ 手写的操作提示用 `[SHEN PATCH]` 标记——瘦身会**整句保留**（那些是避坑知识，不是废话）。

## 预算与自检
描述 ≤120 字符、单工具 schema ≤900；例外的做法是写进 `tools/description-lint.mjs` 的 `ALLOW`。
`node tools/verify-request-shape.mjs` 抓真实请求体，看工具总数、schema 总量、重名与超门槛。
