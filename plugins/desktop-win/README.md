# a2p2a-plugin-desktop-win

## Host, installation and license

This official plugin runs inside **a2p2a-agents 0.2.0** (plugin API v1), not as a standalone program. Its runtime dependencies and host helpers are supplied by a2p2a-agents; this package does not declare or install npm dependencies. Unpack the npm tarball and place its `package/` contents under `<a2p2a-agents>/plugins/desktop-win/`, not under `node_modules` or `_catalog`. If the host already ships the plugin, do not install a duplicate or overwrite the built-in copy; use a test host copy for upgrades. Host-relative imports require that directory layout. The primary release's catalog plugins can also be installed with `a2p2a plugin install <id>`.

The plugin-owned code is BSD-3-Clause; see [LICENSE](LICENSE). Host code retains its own license, and third-party components retain their respective licenses (see the host's `THIRD-PARTY-LICENSES.md`).

依赖和宿主工具由 a2p2a-agents 主包提供；本插件不能脱离宿主运行，不单独安装 npm 依赖。自有插件代码为 BSD-3-Clause；主程序及第三方组件按各自许可分发。

## Desktop capture and drag

`desktop_screenshot` saves a PNG without overwriting. With no `region` or window selector it captures the **primary display**, not the whole virtual desktop. Existing `hwnd` or exact `title` still selects a visible foreground window.

- Region example: `{"path":"C:/temp/part.png","region":{"x":100,"y":100,"w":400,"h":300}}`.
- `region` uses integer physical screen pixels, with `w` and `h` greater than zero. Secondary displays may have negative `x`/`y`. A region is clipped to the virtual desktop's bounding rectangle, or to the visible window bounds if `hwnd`/`title` is supplied. A region spanning displays produces a single rectangular PNG; gaps are not separate images. No visible intersection returns an error.
- `region` in the result is the captured `{x,y,w,h}`. `clipped:true` means the requested rectangle was reduced. `path`, `width`, `height`, `bytes` and `method:"dotnet"` are retained.

`desktop_drag` moves the mouse with the left button held. Use exactly one coordinate form:

- `{"fromX":100,"fromY":100,"toX":500,"toY":100}`
- `{"from":{"x":100,"y":100},"to":{"x":500,"y":100},"hwnd":"12345"}`

Coordinates are integer physical screen pixels. `durationMs`: 1–10000 ms (default 300). `steps`: 1–200 moves (default 20). Optional `hwnd` is a decimal handle from `desktop_window`; sampled points must hit that top-level window, including its child controls. No foreground window or an off-screen point returns an error. If a guard fails mid-drag, the button is released; movement already sent is not undone. Success returns `ok`, `method:"coords"`, `from`, `to`, `steps` and `durationMs`; it does not verify the application's response to the drag.

## 让模型看见屏幕

- `desktop_screenshot` 总是先把原始 PNG 保存到 `path`（没传 `path` 则在插件数据目录生成文件），不会覆盖已有文件。当前模型必须在宿主登记为支持图片输入（模型设置 `vision:true`）。纯文本模型或未声明视觉能力的模型只收到路径和提示，不会收到图片数据；要按图定位请切换视觉模型，或用 `desktop_click_text`（OCR 文字点击）。
- 默认嵌入等比例缩到长边不超过 **1600 px** 的 PNG，不放大；单张最多 **4 MiB**，必要时进一步缩小。`full:true` 请求原始 PNG，不做插件侧缩图；回传上限为 **4 MiB、4,194,304 像素、长边 8192 px**。超限或附件存储失败时明确说明未回传，并保留已保存的原图路径。模型适配器仍可按模型预算另做预览。截图区域本身最多 6400 万像素。
- 回传图像的尺寸在 `imageWidth` / `imageHeight`，原图尺寸仍是 `width` / `height`。在回传预览上读到点位后，按 `x = region.x + floor(预览x × region.w / imageWidth)`、`y = region.y + floor(预览y × region.h / imageHeight)` 换算屏幕物理像素，再调用 `desktop_click`；建议带目标 `hwnd`。不要把缩图的局部坐标直接当作屏幕坐标。
- Electron/Chromium 若只提供空的 UIA 容器，`desktop_uia_tree` 会给出提示。可以在重启目标程序时传 `--force-renderer-accessibility`，再读 UIA；也可以在目标程序支持调试时，启用仅本机可达的 CDP 端点并通过 CDP 检查 DOM，而不是依赖屏幕坐标。

注意：截图可能包含敏感信息。嵌入图片会发送给当前视觉模型，并由宿主按会话附件规则保存；优先用 `region` 只截所需部分。
