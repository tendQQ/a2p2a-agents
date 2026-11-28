export default {
  "zh-CN": {
    "model-retry.key.unknown-session": "(未知会话)",
    "model-retry.line.all-arg1-automatic-retries": "· 自动重试 {{arg1}} 次都失败（原因：{{arg2}}），不再自动重试",
    "model-retry.recover.retry-arg1-reason-arg2": "· 第 {{arg1}} 次重试（原因：{{arg2}}，{{arg3}} 秒后重发；{{arg4}}/{{arg5}}）",
    "model-retry.recover.interrupted-retry-attempt-was": "· 打断：第 {{attempt}} 次重试没有发出（这次不消耗自动重试次数）"
  },
  "en": {
    "model-retry.key.unknown-session": "(unknown session)",
    "model-retry.line.all-arg1-automatic-retries": "· All {{arg1}} automatic retries failed (reason: {{arg2}}); no further automatic retries",
    "model-retry.recover.retry-arg1-reason-arg2": "· Retry #{{arg1}} (reason: {{arg2}}, {{arg3}} seconds before retrying; {{arg4}}/{{arg5}})",
    "model-retry.recover.interrupted-retry-attempt-was": "· Interrupted: retry #{{attempt}} was not sent and does not count against the retry limit."
  }
};
