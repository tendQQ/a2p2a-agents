export default {
  "zh-CN": {
    "wipe.wipe-target-problem.absolute-path-target": "不是绝对路径：{{target}}",
    "wipe.wipe-target-problem.path-too-shallow-least": "路径太浅（至少三层）：{{target}}",
    "wipe.wipe-target-problem.directory-contains-no-shen": "这个目录非空，但不含 a2p2a 数据文件，拒绝删除：{{target}}",
    "wipe.wipe-target-problem.directory-also-contains-non": "该目录还包含不属于 a2p2a 的数据（{{arg1}}），拒绝删除：{{target}}",
    "wipe.wipe-home.confirmation-required-wiping-cannot": "没有确认：清空是不可逆操作，必须显式确认（a2p2a wipe --yes，或在交互里输「确认清空」）",
    "wipe.wipe-summary.cannot-wipe-arg1": "✖ 清不了：{{arg1}}\n",
    "wipe.wipe-summary.target-arg1-does-exist": "目标 {{arg1}} 还不存在（没什么可清的）。\n",
    "wipe.wipe-summary.target-arg1-will-delete": "目标：{{arg1}}\n会删掉 {{arg2}} 项：{{arg3}}\n",
    "wipe.wipe-summary.empty": "（空）"
  },
  "en": {
    "wipe.wipe-target-problem.absolute-path-target": "Not an absolute path: {{target}}",
    "wipe.wipe-target-problem.path-too-shallow-least": "Path is too shallow (at least three levels are required): {{target}}",
    "wipe.wipe-target-problem.directory-contains-no-shen": "This directory contains no a2p2a data. Deletion refused: {{target}}",
    "wipe.wipe-target-problem.directory-also-contains-non": "This directory also contains non-a2p2a data ({{arg1}}). Deletion refused: {{target}}",
    "wipe.wipe-home.confirmation-required-wiping-cannot": "Confirmation required. Wiping cannot be undone. Run a2p2a wipe --yes, or type \"确认清空\" at the interactive prompt.",
    "wipe.wipe-summary.cannot-wipe-arg1": "✖ Cannot wipe: {{arg1}}\n",
    "wipe.wipe-summary.target-arg1-does-exist": "Target: {{arg1}} does not exist. Nothing to wipe.\n",
    "wipe.wipe-summary.target-arg1-will-delete": "Target: {{arg1}}\nWill delete {{arg2}} entries: {{arg3}}\n",
    "wipe.wipe-summary.empty": "(empty)"
  }
};
