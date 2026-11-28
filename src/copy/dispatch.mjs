export default {
  "zh-CN": {
    "dispatch.backend-tools.backend-tools-require-valid": "后端工具缺少有效的工作区 ID",
    "dispatch.pick-model.workspace-arg1-allows-only": "工作区「{{arg1}}」只允许用这些模型：{{arg2}}；收到的是「{{wanted}}」",
    "dispatch.dispatch.no-workspace-named-workspace-id": "没有工作区 {{workspaceId}}",
    "dispatch.answer-task.no-task-task-id": "没有任务 #{{taskId}}",
    "dispatch.answer-task.not-waiting": "任务 #{{taskId}} 不在等待回答（当前状态：{{arg2}}）",
    "dispatch.answer-task.task-task-id-has-no": "任务 #{{taskId}} 没有关联后端会话，回答不了",
    "dispatch.answer-task.answer-cannot-empty": "回答不能为空",
    "dispatch.steer-task.task-task-id-has-ended": "任务 #{{taskId}} 已结束（当前状态：{{arg2}}），不能补充指令",
    "dispatch.steer-task.additional-instructions-cannot-empty": "补充指令不能为空",
    "dispatch.steer-task.additional-instructions-may-contain": "补充指令最多 {{maxSteerCodePoints}} 字",
    "dispatch.steer-task.interrupt-must-boolean": "interrupt 必须是布尔值",
    "dispatch.steer-task.task-can-receive-most": "每个任务最多补充 {{maxSteers}} 条指令",
    "dispatch.steer-task.running-task-has-no": "运行中的任务没有可用的插话会话"
  },
  "en": {
    "dispatch.backend-tools.backend-tools-require-valid": "Backend tools require a valid workspace ID.",
    "dispatch.pick-model.workspace-arg1-allows-only": "Workspace \"{{arg1}}\" allows only these models: {{arg2}}; received \"{{wanted}}\"",
    "dispatch.dispatch.no-workspace-named-workspace-id": "No workspace named {{workspaceId}}",
    "dispatch.answer-task.no-task-task-id": "No task #{{taskId}}",
    "dispatch.answer-task.not-waiting": "Task #{{taskId}} is not waiting for an answer (current status: {{arg2}})",
    "dispatch.answer-task.task-task-id-has-no": "Task #{{taskId}} has no linked backend session to answer.",
    "dispatch.answer-task.answer-cannot-empty": "The answer cannot be empty.",
    "dispatch.steer-task.task-task-id-has-ended": "Task #{{taskId}} has ended (current status: {{arg2}}); it cannot accept more instructions.",
    "dispatch.steer-task.additional-instructions-cannot-empty": "Additional instructions cannot be empty.",
    "dispatch.steer-task.additional-instructions-may-contain": "Additional instructions may contain at most {{maxSteerCodePoints}} characters.",
    "dispatch.steer-task.interrupt-must-boolean": "interrupt must be a Boolean.",
    "dispatch.steer-task.task-can-receive-most": "A task can receive at most {{maxSteers}} additional instructions.",
    "dispatch.steer-task.running-task-has-no": "The running task has no session that can accept more input."
  }
};
