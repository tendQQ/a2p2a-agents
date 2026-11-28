export default {
  "zh-CN": {
    "send-tool.execute.send-message-requires-nonempty": "send_message 的 text 不能是空的：一句话都还没有，就别发",
    "send-tool.execute.no-channel-available-plugin": "没有可用的发送通道：插件宿主里一条通道都没登记",
    "send-tool.execute.send-message-requires-channel": "send_message 缺 channel；当前可用通道：{{available}}",
    "send-tool.execute.unknown-channel-requested-available": "不认识的通道：{{requested}}；当前可用通道：{{available}}",
    "send-tool.execute.message-rerouted-another-channel": "（通道名写错时不会替你改发别的通道——那会发错人）",
    "send-tool.execute.channel-requested-has-no": "通道 {{requested}} 没有 send()：这个插件只能收、不能主动发（换一条通道，或让插件实现 send）",
    "send-tool.execute.channel-requested-failed-send": "通道 {{requested}} 发送失败：{{arg2}}",
    "send-tool.execute.channel-requested-did-send": "通道 {{requested}} 没发出去：{{why}}",
    "send-tool.execute.urgent-message-was-sent": "urgent 消息没能立刻发出：{{arg1}}",
    "send-tool.execute.channel-off": "通道没开",
    "send-tool.execute.queued-outbox-will-sent": "（已排进 outbox，{{requested}} 通道开了会自动发；别当成\"已经送到用户手里\"）"
  },
  "en": {
    "send-tool.execute.send-message-requires-nonempty": "send_message requires nonempty text. Do not send an empty message.",
    "send-tool.execute.no-channel-available-plugin": "No channel is available: the plugin host has no registered channels.",
    "send-tool.execute.send-message-requires-channel": "send_message requires channel. Available: {{available}}",
    "send-tool.execute.unknown-channel-requested-available": "Unknown channel: {{requested}}; available: {{available}}",
    "send-tool.execute.message-rerouted-another-channel": "(The message is not rerouted to another channel when the name is wrong, to avoid sending to the wrong person.)",
    "send-tool.execute.channel-requested-has-no": "Channel {{requested}} has no send() method; this plugin can only receive messages, not initiate sends. Choose another channel or add send support to the plugin.",
    "send-tool.execute.channel-requested-failed-send": "Channel {{requested}} failed to send: {{arg2}}",
    "send-tool.execute.channel-requested-did-send": "Channel {{requested}} did not send the message: {{why}}",
    "send-tool.execute.urgent-message-was-sent": "Urgent message was not sent immediately: {{arg1}}",
    "send-tool.execute.channel-off": "The channel is off.",
    "send-tool.execute.queued-outbox-will-sent": "(Queued in the outbox and will be sent once the {{requested}} channel opens. It has not been delivered yet.)"
  }
};
