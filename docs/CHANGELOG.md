# 更新日志 / Changelog

## 0.1.1

### 修复 / Fixes

1. 更新 14 项历史断言或夹具，使 CLI、MCP、schema、翻译与当前行为一致。 / Aligned 14 legacy assertions and fixtures with current behavior.
2. 为 Windows PowerShell 5.1 保留桌面 worker 的 UTF-8 BOM，避免 CP936 误读。 / Preserved the desktop worker’s UTF-8 BOM for Windows PowerShell 5.1.
3. 校验 `maxSteerCodePoints` 的中英文占位符与插值一致。 / Checked bilingual placeholder and interpolation parity for `maxSteerCodePoints`.
4. 清理或核对死导入，通过重复导出与未使用导入检查。 / Audited unused imports and duplicate exports.
5. `memory_list` 描述明确真实返回字段，不改变返回结构。 / Documented the actual `memory_list` response fields without changing the payload.
6. `workspace_list` 按工作区精确统计任务数，不再把分页记录数当总数。 / `workspace_list` counts all tasks instead of just the current page.
7. 归档的 `mcp-desktop` 兼容插件按完整探测结果登记；不随 npm 包分发。 / The archived `mcp-desktop` compatibility plugin now registers the full probe result; it is not shipped.
8. 显式声明 `events` 的进程插件可接收最小任务状态事件；不透传会话和出站消息。 / Opted-in process plugins receive minimal task-status events, not session data or outgoing messages.
9. 收录设计原稿 [WHY.md](WHY.md)，README 中英可达。 / Added the original design rationale and linked it from both README languages.

### 新功能 / New features

- **A：离线插件安装。** `a2p2a plugin list|install|remove` 从随包目录管理 `browser-cdp`、`code-search`、`pdf-edit`、`vision-gemini`。 / Manage the four optional official plugins from the local catalog without downloading npm dependencies.
- **C：桌面文字点击。** `desktop_click_text` 在 UIA 未找到目标时可用 OCR 坐标兜底，成功结果标记 `method:"coords"`。 / `desktop_click_text` falls back to OCR coordinates when UI Automation cannot locate the target, reporting `method:"coords"` on success.
