# 写插件：通道插件（微信这类外接 IM）
SUMMARY: 接一个新的收发渠道（IM/短信/邮件网关）要实现的接口、单出口纪律与状态上报。
---
## 接口
```js
const handle = {
  id: 'my-im', name: '我的 IM', description: '一句话',
  async start() { /* 连上；**收到消息**就调 onIncoming */ return handle; },
  async stop() {},
  async send({ to, text }) { /* 必须回真实结果：{ok:false,error} 比吞掉强 */ },
  status() { return { state, detail }; },
  onMessage(fn) { incoming = fn; },
};
api.registerChannel(handle);
// 或者：api.registerChannel({ id, …, onIncoming(message){…} })（消息由 host.deliverIncoming 投进来）
```
- 宿主用 `src/channel.mjs` 绑定入站回调，兼容 `setIncoming(fn)`；通道传入 `{sender,text,attachments,source?}`，宿主补上登记的 `channel` ID。
- 通道可额外提供 `login`、`sendFile` 和 `deliveryStatus`；异步发送返回 `queued:true` 与回执 ID，确认送达后再报告 `sent`。
- 收到消息 → 前端跑一轮 → **回复只经通道自己的 `send` 出去**（核心不另开发货口；两个出口=两个真相）。

## 纪律
- **状态要报全**：`ready` / `offline` / `not_configured` / `expired` / `send_failed`，
  用 `api.emit({type:'channel-status',channel:id,state,detail})`；没登录就说没登录，别装成 ready。
- 发送失败**不许**只写日志：回 `{ok:false,error}`，宿主会如实打出来并拦住"假装发出去了"。
- 登录/凭据不进提示词、不进脑库：放 `~/.shen2/` 下自己那份文件，并把**环境变量名或路径**告诉用户。
- 默认关闭（`defaultEnabled:false`）：外接 IM 要用户显式开启才动。
- `stop()` 要停长轮询/心跳、放开端口；通道关掉**不清订阅者**（关一次再开还要收得到）。

## 自检
`tools/fixtures/plugins/connector-demo/` 是同一接口的纯内存实现（零外部服务）——先用它验证核心接线，
再换真 IM。`node tools/verify-channel-inbound.mjs` 端到端验"外部消息进得来、回复发得出去"。
