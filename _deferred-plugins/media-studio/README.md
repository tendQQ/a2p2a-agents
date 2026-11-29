# media-studio · 媒体工坊

`code-video` + `code-image` 的合并版：**视频双引擎（静态活儿走 ffmpeg 快路径，动效/React 组件走 Remotion），
图片走 sharp，回读走随包的 ffmpeg**。工具统一 `media_` 前缀，共 11 个（其中 4 个 M1 工具只给后端）。

```
plugins/media-studio/
  shen-plugin.json      清单（11 工具，defaultEnabled:false）
  index.mjs             工具实现（引擎分流 / 图片 sharp / ffmpeg 回读 / Remotion 编排）
  ffmpeg-engine.mjs     ffmpeg 快路径（文字卡 drawtext；抄自老 code-video）
  render-worker.mjs     一次 Remotion 渲染一个子进程（独立 TEMP，见下）
  remotion/
    index.jsx           registerRoot 入口
    Root.jsx            内置 composition：TextCard（规格由 props 现算）
    TextCard.jsx        中文文字卡：淡入 + 上移 + 页尾淡出
  package.json          只为装插件自己的渲染依赖
  node_modules/         remotion 4.0.539 / @remotion/{bundler,renderer} / react 19（188.5MB · 12,180 文件）
```

## 引擎分流（`engine: 'auto' | 'ffmpeg' | 'remotion'`，默认 auto）

合并版第一版把**所有**视频都塞给了 Remotion，结果是纯静态活儿慢 27–29 倍（3 秒文字卡 12,999 ms vs 475 ms）。
现在按**输入类型**分流（`index.mjs` 的 `pickEngine()`，纯函数、有单测）：

| 输入 | auto 判到 | 原因 |
|---|---|---|
| 纯文字卡（`slides` + 规格，无 `rise`） | **ffmpeg** | 静态画面，一次 drawtext 滤镜就出片 |
| 文字卡带 `rise > 0` | remotion | 逐帧位移，ffmpeg 快路径不做 |
| `media_react_video`（用户 React 组件 / `entry`+`composition`） | remotion | 组件是 jsx，只能起浏览器渲 |
| 文字卡但**没有中文字体文件** | remotion | ffmpeg 的 drawtext 必须显式给 fontfile |
| 颜色写成 `rgb()/hsl()` | remotion | ffmpeg 滤镜不认这两种写法 |
| 显式 `engine:'remotion'` / `engine:'ffmpeg'` | 照办 | 显式优先 |

两条硬纪律：

- **判不准就退回 ffmpeg**（快、稳），返回体里带 `engine_hint`：
  `本次用 ffmpeg（快、稳）；要更强动效请显式传 engine:"remotion"`。
- **显式 `engine:'ffmpeg'` 撞上它做不了的动效时当场报错**（不静默丢动效）；
  `media_react_video` 传 `engine:'ffmpeg'` 也当场报错。静默降级才是真退化。

返回体一定带 `engine`（这次走的哪条）+ `engine_requested`（你传的）+ `engine_reason`（为什么），
remotion 那条还带 `bundleMs/bundleCached/renderMs/frames/perFrameMs`，ffmpeg 那条带 `ms/pipeline`。

## 通用工具表

| 旧插件工具 | 新工具 | 引擎 | 说明 |
|---|---|---|---|
| `video_from_text` | `media_text_video` | ffmpeg / Remotion | 中文文字卡：每页 `text/subtitle/seconds/background` |
| — | `media_react_video` | Remotion | **新增**：工作区里的 Remotion 入口（自己 `registerRoot`）→ mp4 |
| `video_probe` | `media_probe` | ffmpeg | 时长/分辨率/fps/编码，**新增**精确帧数与色域 |
| `image_convert` | `media_image_convert` | sharp | 参数完全不变 |
| `image_thumb` | `media_image_thumb` | sharp | 参数完全不变 |
| `image_grid` | `media_image_grid` | sharp | 参数完全不变 |
| `image_watermark` | `media_image_watermark` | sharp | 参数完全不变（中文水印走 SVG+Pango，本机实测可出中文） |

两条引擎的**观感差异**（不丢能力，但要知道）：

- ffmpeg 快路径 = 老 code-video 的原样行为：淡入淡出是**整帧 fade**（连背景一起渐黑），无位移。
- Remotion 那条：文字透明渐隐 + 24px 上移，**背景不渐黑**；要旧观感可把 `fadeSeconds` 调小，
  但"背景一起渐黑"这点无法用参数还原（要的话就 `engine:'ffmpeg'`）。
- 颜色入参两条都兼容 `0xRRGGBB`；认不出的颜色**当场报错**，不静默变色。
- 编码：ffmpeg 快路径 `-crf $ffmpegCrf(20) -preset $x264Preset`（老口径），
  Remotion 走自己的 `crf 23 / veryfast`。

## 依赖为什么装在插件目录（不是项目根）

`remotion` / `@remotion/bundler` / `@remotion/renderer` / `react` 是**版本必须严格对齐**的四件套，
还带平台二进制 `@remotion/compositor-win32-x64-msvc`。放项目根有三个坏处：

1. 宿主目录一次 `npm install` 的 reify 就可能把它们挪走/降级（本机踩过整棵树重装），
   插件随后 loaded-but-broken；
2. 插件被搬到 `<数据目录>/plugins/media-studio`（用户手写插件位）或当 npm 包发出去时，
   bare import 会解析到别处的另一份 Remotion —— 路径漂移；
3. `reload` 只需要重新 `import` 插件本文件，依赖位置不参与。

`ffmpeg` 必须单独安装并放在系统 PATH；视频与探测不打包 FFmpeg。图片工具不要求 FFmpeg。旧版 `ffmpegPath` 配置不再读取；请把对应目录加入 PATH。`sharp` 可从插件目录或项目根解析。

装法（本机必须先换 npmmirror；npmjs 实测 ~138KB/s，装不完）：

```powershell
cd plugins\media-studio
npm.cmd install --registry=https://registry.npmmirror.com --no-audit --no-fund
```

实测：**21–39 秒装完**，181 个包，`node_modules` **188.5 MB / 12,180 文件**。
`node_modules/` 不该进版本库；缺依赖时，需要 Remotion 的渲染会报错，ffmpeg 文字卡快路径、图片工具和媒体探测不依赖 Remotion。

## 渲染为什么要另起进程（只对 Remotion 那条）

Remotion 出片前会把自己的 ffmpeg 指向 `os.tmpdir()/react-motion-render-*/pre-encode.mp4`，
而本机 **ffmpeg 写 `%TEMP%` 是 Permission denied**（node 能写、ffmpeg 不能，老坑）。
`TEMP` 是进程级环境变量：在宿主进程里改，别的工具并发 spawn 的子进程也会继承、而那个目录渲完要删。
所以每次 Remotion 渲染起一个 `render-worker.mjs` 子进程，把它的 `TEMP/TMP/TMPDIR` 指到
`<dataDir>/tmp/<runId>/`，渲完删掉。代价是每次多一次 node 冷启动（~100ms）。

**ffmpeg 快路径没有这层开销**：它直接在插件进程里 spawn `ffmpeg.exe`，临时目录放在"输出文件旁边"
（`.media-ffmpeg-tmp-*`，用完即删）——因为它要写 textfile 给 drawtext 读，放数据目录也可以，
但放输出旁边最稳（老 code-video 就是这么干的）。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `fontFile` | `""` | 中文字体文件；空则自动找（NotoSerifSC-VF → NotoSansSC-VF → msyh → simhei）。ffmpeg 快路径必须真有这个文件 |
| `fontFamily` | `Microsoft YaHei` | 只用于 **sharp 文字水印**（SVG font-family）；视频文字卡用字体文件本体 |
| `fontSize` / `fps` / `width` / `height` | 72 / 30 / 1920 / 1080 | 视频默认规格（工具入参可逐个覆盖） |
| `timeoutMs` | 180000 | 单次渲染超时（工具级 `timeoutMs` 可覆盖，上限 900000） |
| `ffmpegCrf` | 20 | **ffmpeg 快路径**的 CRF（老 code-video 的口径，别和 Remotion 的 `crf` 混） |
| `browserExecutable` | `""` | 空则自动找 Edge/Chrome；Remotion 要 Chromium 系 |
| `compositionRoot` | `""` | 用户 Remotion 工程根（`media_react_video` 的相对 `entry` 从这里解析，`public/` 会作为静态目录） |
| `crf` / `x264Preset` | 23 / `veryfast` | Remotion 那条的 H.264 编码参数（`x264Preset` 两条共用） |
| `concurrency` | 0 | 0 = Remotion 默认（本机 20 逻辑核，实测默认已经吃满） |
| `maxCountSeconds` | 120 | `media_probe` 数精确帧的时长上限（超过只给 duration×fps 估算并说明） |
| `quality` / `maxPixels` | 82 / 40000000 | 图片工具默认值（沿用 code-image） |

## 实测数字（2026-10-31，本机，同一份输入、同一个进程里连着跑）

| 场景 | ffmpeg 快路径（auto） | Remotion | 倍数 |
|---|---|---|---|
| 中文文字卡 3 s 1080×1920@30 | **475 ms** · 61,421 B | **12,999 ms**（热 bundle，渲染 11,882 ms）· 40,028 B | **27.4×** |
| 同上，冷 bundle | — | 13,916 ms（渲染 11,735 ms + bundle） | 29.3× |

- 四个产物回读（`media_probe`，ffmpeg -i + 真解码数帧）全部对得上：**3.000 s / 1080×1920 / 30 fps / 90 帧**、
  **2.000 s / 1080×1920 / 30 fps / 60 帧**。
- Remotion 体积累小（文字卡 −35%）但慢 27 倍；**静态活儿默认就该走 ffmpeg**。
- 帧成本：Remotion 132 ms/帧 @1080×1920（`renderMedia` 实测）；ffmpeg 快路径约 5 ms/帧（90 帧 475 ms 含进程启动）。

## 调试与量具

- 渲染慢/挂了先看 `<数据目录>/plugin-data/media-studio/`（`build/` 是 bundle，`jobs/` 是任务，`tmp/` 是子进程 TEMP）。
- 改了 `remotion/*.jsx` → 内置 composition 的 stamp 变了，下次渲染自动重打；
  改了**用户工程**的子组件 → stamp 抓不到，传 `rebundle: true`。
- 回归：`node tools/media-studio-test.mjs`（历史回归，保留原有断言）。
- 量具：`backend-lab\out\remotion-media-studio\measure-engine-split.mjs`（本次引擎分流实测）、
  `measure-old-vs-new.mjs`（合并版那轮的新旧对比）、`run-artifacts.mjs`（交付产物）。

## 已知限制 / 未实现

- **没有音频**：文字卡和 React 视频工具都只出画面（`muted: true`）。原来的 code-video 也不出声，不算退化；
  要加音轨得扩 composition（Remotion 的 `<Audio>`）——**未做**。
- **文字卡不支持逐字逐句动效时间轴**：只有"每页一段文字 + 淡入/位移"这一档；ffmpeg 那条连位移都没有。
  复杂字幕动效走 `media_react_video` 自己写组件。
- `media_react_video` 的入口文件**必须自己调 `registerRoot`**（官方模板的 `src/index.tsx` 就是），
  包装文件只做副作用 import；入口里 `import 'remotion'` 由 bundler 按插件的 node_modules 解析。
- 用户工程的子组件改动不会被 stamp 发现（依赖图没解析），要显式 `rebundle: true`。

## 后端 M1 工具

保留 `media_layers_export`、`media_geometry_glb`、`media_midi_wav`、`media_beat_frame`。

## 踩过的坑（写在这免得下一个人重踩）

1. `staticFile('a.png')` 的真身是 `/public/a.png`：素材必须落在 **`<bundleDir>/public/<runId>/`**，拷到 bundle 根会 404。
2. 自定义浏览器（Edge）必须配 `chromeMode: 'chrome-for-testing'`，默认的 headless-shell 是另一种二进制。
3. **Remotion 的 ffmpeg 写 `%TEMP%` 会 Permission denied** → 渲染必须另起进程并把 TEMP 指到可写目录。
4. 字体要**拷字体文件本体**进 public + `FontFace` + `delayRender` 卡住前几帧；Noto Serif SC 是可变字体，`font-weight` 必须写 400（默认实例是 ExtraLight）。
5. 规格（宽/高/fps/时长）靠 `calculateMetadata` 从 inputProps 现算，别为每个分辨率注册一个 composition。
6. worker 的头注释里写 `react-motion-render*/pre-encode.mp4` 会把块注释提前结束（`*/`）——踩过，注释里别出现连续星号斜杠。
7. ffmpeg 快路径的 textfile 必须和 cwd 同一个目录：drawtext 的 `textfile='t0.txt'` 是相对 **ffmpeg 的 cwd** 解析的，
   cwd 不指到临时目录就会"找不到文件"（不是权限，是路径）。
8. 可变字体（NotoSerifSC-VF.ttf）给 **drawtext** 用是可行的：实测出片后 OCR 认得出汉字（默认实例偏细但可读）；
   给浏览器用必须显式 `font-weight: 400`。
9. `plugins\.deprecated`（点开头）会被插件发现器跳过 → `/plugins doctor` 干净。**别**用 `_deprecated` 这种下划线前缀，
   那会被当成"没有清单的插件目录"记一条诊断噪音（上一版就是这个）。
