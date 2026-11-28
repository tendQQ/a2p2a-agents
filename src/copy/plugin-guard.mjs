export default {
  "zh-CN": {
    "plugin-guard.resolve-inside.path": "路径",
    "plugin-guard.resolve-inside.label-empty-provide-path": "{{label}}是空的：要给一个工作区内的路径（相对或绝对，例如 out/a.png）",
    "plugin-guard.resolve-inside.label-contains-null-character": "{{label}}里有空字符：{{arg2}}",
    "plugin-guard.resolve-inside.label-points-workspace-root": "{{label}}指向工作区根目录本身：{{absolute}}（要给文件，不是目录）",
    "plugin-guard.resolve-inside.label-outside-workspace-access": "{{label}}跑出工作区了，拒绝：{{text}} → {{absolute}}（工作区是 {{root}}）",
    "plugin-guard.resolve-inside.directory-found-absolute": "找不到目录：{{absolute}}",
    "plugin-guard.resolve-inside.file-found-absolute": "找不到文件：{{absolute}}",
    "plugin-guard.resolve-inside.cannot-read-path-absolute": "读不了这个路径：{{absolute}}（{{arg2}}）",
    "plugin-guard.resolve-inside.file-absolute": "这不是文件：{{absolute}}",
    "plugin-guard.resolve-inside.file-empty-bytes-absolute": "这个文件是空的（0 字节）：{{absolute}}",
    "plugin-guard.refuse-overwrite.output-already-exists-was": "输出已存在，不覆盖：{{file}}。换个名字，或显式传 overwrite=true。",
    "plugin-guard.run-child.could-start-program-exe": "起不来这个程序：{{exe}}（{{arg2}}）"
  },
  "en": {
    "plugin-guard.resolve-inside.path": "Path",
    "plugin-guard.resolve-inside.label-empty-provide-path": "{{label}} is empty. Provide a path inside the workspace, such as out/a.png (relative or absolute).",
    "plugin-guard.resolve-inside.label-contains-null-character": "{{label}} contains a null character: {{arg2}}",
    "plugin-guard.resolve-inside.label-points-workspace-root": "{{label}} points to the workspace root: {{absolute}} (provide a file, not a directory).",
    "plugin-guard.resolve-inside.label-outside-workspace-access": "{{label}} is outside the workspace; access denied: {{text}} → {{absolute}} (workspace: {{root}})",
    "plugin-guard.resolve-inside.directory-found-absolute": "Directory not found: {{absolute}}",
    "plugin-guard.resolve-inside.file-found-absolute": "File not found: {{absolute}}",
    "plugin-guard.resolve-inside.cannot-read-path-absolute": "Cannot read path: {{absolute}} ({{arg2}})",
    "plugin-guard.resolve-inside.file-absolute": "Not a file: {{absolute}}",
    "plugin-guard.resolve-inside.file-empty-bytes-absolute": "File is empty (0 bytes): {{absolute}}",
    "plugin-guard.refuse-overwrite.output-already-exists-was": "Output already exists and was not overwritten: {{file}}. Choose a different name or pass overwrite=true explicitly.",
    "plugin-guard.run-child.could-start-program-exe": "Could not start program: {{exe}} ({{arg2}})"
  }
};
