export default {
  "zh-CN": {
    "watchdog.reconciliation-lines.task-check-arg1-running": "对账：{{arg1}} 个 running 任务，其中 {{arg2}} 个疑似孤儿（>{{STALL_MINUTES}}分钟无事件）",
    "watchdog.reconciliation-lines.arg1-arg2-last-event": "#{{arg1}} / {{arg2}} / 最后事件时间 {{arg3}} / 静默 {{arg4}} 分钟 / 会话{{arg5}}",
    "watchdog.reconciliation-lines.process": "不在当前进程",
    "watchdog.reconciliation-lines.status-unknown": "未知",
    "watchdog.reconciliation-lines.no-tasks-appear-have": "疑似孤儿明细：（无）"
  },
  "en": {
    "watchdog.reconciliation-lines.task-check-arg1-running": "Task check: {{arg1}} running; {{arg2}} may have lost their session (no events for >{{STALL_MINUTES}} minutes)",
    "watchdog.reconciliation-lines.arg1-arg2-last-event": "#{{arg1}} / {{arg2}} / last event: {{arg3}} / idle: {{arg4}} minutes / session {{arg5}}",
    "watchdog.reconciliation-lines.process": "is not in this process",
    "watchdog.reconciliation-lines.status-unknown": "status unknown",
    "watchdog.reconciliation-lines.no-tasks-appear-have": "No tasks appear to have lost their session."
  }
};
