export default {
  "zh-CN": {
    "basic-tools.scoped.path-required": "需要一个路径",
    "basic-tools.scoped.path-outside-allowed-roots": "路径不在允许范围内：{{candidate}}\n允许的根：\n{{arg2}}",
    "basic-tools.scoped.link-may-lead-outside": "不允许通过链接访问范围外路径",
    "basic-tools.scoped-writable.frontend-cannot-write-into": "不能写进工作区（那是后端的地盘，前端只读）：{{file}}\n要改里面的东西就派活给那个工作区。{{hint}}",
    "basic-tools.basic-tools.blind-write-rejected-file": "拒绝盲写：{{file}} 已经存在，但你这个会话还没读过它。\n",
    "basic-tools.basic-tools.current-file-hash-arg1": "现在磁盘上的 hash {{arg1}}（{{arg2}} 字节）。\n",
    "basic-tools.basic-tools.use-read-inspect-file": "先用 read 工具读一遍，看清现在是什么内容再改——直接整文件覆盖会静默盖掉别人的改动。"
  },
  "en": {
    "basic-tools.scoped.path-required": "A path is required.",
    "basic-tools.scoped.path-outside-allowed-roots": "Path is outside the allowed roots: {{candidate}}\nAllowed roots:\n{{arg2}}",
    "basic-tools.scoped.link-may-lead-outside": "A link may not lead outside the allowed roots.",
    "basic-tools.scoped-writable.frontend-cannot-write-into": "The frontend cannot write into a backend workspace (read-only): {{file}}\nDispatch a task to that workspace to make changes there.{{hint}}",
    "basic-tools.basic-tools.blind-write-rejected-file": "Blind write rejected: {{file}} already exists but has not been read in this session.\n",
    "basic-tools.basic-tools.current-file-hash-arg1": "Current file hash: {{arg1}} ({{arg2}} bytes).\n",
    "basic-tools.basic-tools.use-read-inspect-file": "Use read to inspect the file before changing it. Replacing the entire file without reading it can silently overwrite someone else's changes."
  }
};
