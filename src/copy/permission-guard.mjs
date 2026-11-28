export default {
  "zh-CN": {
    "permission-guard.read-policy.permissions-json-unreadable-valid": "permissions.json 无法读取或不是合法 JSON",
    "permission-guard.load-permission-guard.guest-permissions-missing-invalid": "访客权限配置缺失或无效，拒绝启动",
    "permission-guard.roots.allowed-roots-must-contain-absolute": "allowedRoots 必须是绝对路径",
    "permission-guard.roots.guest-workspace-root-cannot": "访客工作根不能包含或落在访客数据目录内，也不能是盘根",
    "permission-guard.roots.guest-workspace-root-directory": "访客工作根不是目录",
    "permission-guard.deny-path.access-denied-only-these": "越权，只允许访问 {{arg1}}",
    "permission-guard.workspace-path.no-workspace-named-id": "没有工作区 {{id}}",
    "permission-guard.restricted-command.cwd-directory": "cwd 不是目录",
    "permission-guard.restricted-command.access-denied-command-matches": "越权，命令命中禁用规则",
    "permission-guard.restricted-command.directory": "不是目录",
    "permission-guard.restricted-command.guests-cannot-run-arbitrary": "越权，访客不运行任意脚本；仅允许 pwd、cd 和 node -e \"console.log(数字算式)\"。文件请使用专用工具。",
    "permission-guard.execute.workspace-ids-can-use": "工作区 ID 只能用字母、数字、汉字、下划线或连字符",
    "permission-guard.execute.sending-requires-channel-message": "外发需要通道和正文",
    "permission-guard.execute.access-denied-we-chat-sending": "越权，微信发送已禁用",
    "permission-guard.execute.guests-cannot-use-custom": "越权，访客搜索不接受自定义端点"
  },
  "en": {
    "permission-guard.read-policy.permissions-json-unreadable-valid": "permissions.json is unreadable or is not valid JSON.",
    "permission-guard.load-permission-guard.guest-permissions-missing-invalid": "Guest permissions are missing or invalid. Startup refused.",
    "permission-guard.roots.allowed-roots-must-contain-absolute": "allowedRoots must contain absolute paths.",
    "permission-guard.roots.guest-workspace-root-cannot": "A guest workspace root cannot contain or be inside the guest data directory, or be a drive root.",
    "permission-guard.roots.guest-workspace-root-directory": "The guest workspace root is not a directory.",
    "permission-guard.deny-path.access-denied-only-these": "Access denied. Only these paths are allowed: {{arg1}}",
    "permission-guard.workspace-path.no-workspace-named-id": "No workspace named {{id}}",
    "permission-guard.restricted-command.cwd-directory": "cwd is not a directory.",
    "permission-guard.restricted-command.access-denied-command-matches": "Access denied: the command matches a blocked pattern.",
    "permission-guard.restricted-command.directory": "Not a directory.",
    "permission-guard.restricted-command.guests-cannot-run-arbitrary": "Guests cannot run arbitrary scripts. Only pwd, cd, and node -e \"console.log(numeric_expression)\" are allowed. Use file tools for files.",
    "permission-guard.execute.workspace-ids-can-use": "Workspace IDs can use letters, digits, Han characters, underscores, and hyphens only.",
    "permission-guard.execute.sending-requires-channel-message": "Sending requires a channel and message text.",
    "permission-guard.execute.access-denied-we-chat-sending": "Access denied: WeChat sending is disabled.",
    "permission-guard.execute.guests-cannot-use-custom": "Guests cannot use custom search endpoints."
  }
};
