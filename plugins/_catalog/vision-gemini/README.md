# vision-gemini · Gemini 原生视频与音频理解

## 获取 Key 并启用

1. 打开 [Google AI Studio API Keys](https://aistudio.google.com/apikey)，登录并选择项目，创建 Gemini API Key。只在启动 a2p2a-agents 的终端中输入，不要写入 `.env`、`plugins.json`、启动脚本或聊天记录。
2. 结束旧进程后，从 a2p2a-agents 根目录打开 PowerShell。运行下列命令；提示输入时再粘贴 Key（不回显，不会把值放进命令历史）。环境变量只对子进程有效，退出终端后，下次启动需重新输入。

   ```powershell
   $secureKey = Read-Host 'Gemini API Key' -AsSecureString
   $env:SHEN_GEMINI_KEY = [System.Net.NetworkCredential]::new('', $secureKey).Password
   Remove-Variable secureKey
   # 可选，留空即用 gemini-2.5-flash：
   # $env:SHEN_GEMINI_MODEL = 'gemini-2.5-pro'
   node bin/shen.mjs plugins enable vision-gemini
   node bin/shen.mjs plugins show vision-gemini
   ```

3. 仍从同一 PowerShell 用原启动命令重启 a2p2a-agents。**重启 + enable 才生效**：重启让新进程继承 Key，enable 让宿主注册工具。发现插件不需要手工编辑 `<数据目录>/plugins.json`；启用命令会写入开关。缺 Key 时工具返回 `未配置 SHEN_GEMINI_KEY`，不发请求。若误分享 Key，请到 AI Studio 撤销并重新生成。

## 调用方式与上传范围

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `video_understand` | `path, question?, detail?` | 原生发送视频，包含音轨。`low` 默认 1 fps，`high` 5 fps、更贵；超过 30 分钟拒绝，除非显式传 `detail:"low"`。 |
| `audio_understand` | `path, question?` | 发送 MP3/WAV/M4A，或直接发送含音轨的视频并要求模型只分析音轨；视频超过 30 分钟请用 `video_segment`，并把问题写成只问音轨。 |
| `video_segment` | `path, startSec, endSec, question` | 视频与音轨一同理解，最多 600 秒。REST `videoMetadata` 用秒数字符串（例如 `"12s"` / `"90s"`，可带小数，不能发 `"1m30s"`）。**会上传整个文件**，偏移限制的是模型处理范围，不是上传字节范围；若区间外的内容不能外发，请先在本地裁剪，再提供裁剪文件。 |

`path` 必须是本机文件绝对路径。视频支持 MP4/MOV/WebM；MKV 先用本机已有的 ffmpeg 复制视频和音频流到临时 MP4，不抽帧、不重编码，编码不兼容时拒绝上传。ffprobe 在上传前读时长/音视频流信息，优先复用当前 a2p2a-agents 的 `media-studio` 已带二进制，找不到时用 PATH；无法验真则不上传。无需安装 Node 依赖。不发送文件路径或原文件名作为服务器的显示名，但会发送媒体字节与问题。只处理你有权交给 Google 的媒体。

单次只发一个媒体。20 MB 是 **完整内联 HTTP 请求**的上限：只有原文件不超过 20 MB 且加上 Base64 与 JSON 后仍不超过 20 MB 才内联（通常约 15 MB 原文件以内）；其余使用 Files API 流式上传，超过 2 GB 拒绝。上传/等待媒体处理/推理共享 300 秒；拿到 Files API 文件 ID 后，无论推理成功、失败还是取消，都立即尝试删除，删除有独立的 10 秒超时。`cleanupWarning` 表示未确认删除，请按提示中的文件 ID 到 Gemini Files API 检查。若连接在返回文件 ID 前中断，插件无法确认是否创建了远端文件。删除 Files API 文件不等同于更改 Google 对 API 请求的数据处理政策。

成功返回 `{ok, text, usage:{promptTokens, completionTokens, videoSeconds}, model}`。`videoSeconds` 是整个视频或片段的秒数，纯音频为 `0`；Google 没返回的 token 数是 `null`，不是零。`completionTokens` 取 API 的 `candidatesTokenCount`，不含可能另计的思考 token，因此仅凭这两个数字不一定能复算完整账单。

## Flash / Pro 成本

下面是 Gemini 2.5 的美元计费参考，不含税、缓存和免费配额；离线交付未核实即时价格，使用前以 [Google Gemini API 定价](https://ai.google.dev/gemini-api/docs/pricing) 为准。视频采样见 [视频理解](https://ai.google.dev/gemini-api/docs/video-understanding)。

| 模型 | 输入 / 百万 token | 输出 / 百万 token（含计费思考） | 适用场景 |
| --- | --- | --- | --- |
| `gemini-2.5-flash` | 文本/图像/视频 $0.30；音频输入 $1.00 | $2.50 | 默认：片段描述、转写、字幕场景和常规问答。 |
| `gemini-2.5-pro` | 输入 ≤200k：$1.25；>200k：$2.50 | 输入 ≤200k：$10；>200k：$15 | 跨镜头推理、细节多且对质量要求高的片段。 |

**1 分钟 1 fps 含音轨**：约 15.5k–18k 输入 token；Flash 输入约 **$0.005–$0.007**，Pro 约 **$0.02–$0.023**（短上下文档）。若再产生约 500 个计费输出 token，合计 Flash 约 **$0.006–$0.008**、Pro 约 **$0.025–$0.028**。高帧率、更多输出、思考导致实际费用上升；长视频显式确认也不保证模型上下文能容纳。

## 离线自测

```powershell
node --check index.mjs
node --check selftest.mjs
node selftest.mjs
```

测试用 mock fetch，不读取真实 Key，不接触 Google。真机 API 联通和账号配额需拿到 Key 后另验。

## Host, installation and license

This official plugin runs inside **a2p2a-agents 0.1.1** (plugin API v1), not as a standalone program. Its runtime dependencies and host helpers are supplied by a2p2a-agents; this package does not declare or install npm dependencies. Unpack the npm tarball and place its `package/` contents under `<a2p2a-agents>/plugins/vision-gemini/`, not under `node_modules` or `_catalog`. If the host already ships the plugin, do not install a duplicate or overwrite the built-in copy; use a test host copy for upgrades. Host-relative imports require that directory layout. The primary release's catalog plugins can also be installed with `a2p2a plugin install <id>`.

The plugin-owned code is BSD-3-Clause; see [LICENSE](LICENSE). Host code retains its own license, and third-party components retain their respective licenses (see the host's `THIRD-PARTY-LICENSES.md`).

依赖和宿主工具由 a2p2a-agents 主包提供；本插件不能脱离宿主运行，不单独安装 npm 依赖。自有插件代码为 BSD-3-Clause；主程序及第三方组件按各自许可分发。
