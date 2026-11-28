import {t} from '../../src/i18n.mjs';
import {registerM1} from './m1/tools.mjs';
/**
 * media-studio「媒体工坊」：code-video + code-image 的合并版。
 *
 * 引擎分工（三段）：**文字卡按输入分流**（见 pickEngine）、
 * **用户 React 组件只走 Remotion（Edge headless 渲帧）**、**图片处理走 sharp**、
 * 回读/探测走 PATH 上的 ffmpeg（不装 ffprobe，仍靠 `ffmpeg -i` 解析）。
 *
 * 为什么要有 ffmpeg 快路径（不是历史包袱）：Remotion 出静态画面每帧都要过一遍浏览器，
 * 实测慢 29–35 倍（3 秒文字卡 12,133 ms → 415 ms）。合并版第一版把这个代价吃在了纯静态活儿上，
 * 现在按输入类型分流：静态活儿默认走 ffmpeg（快、稳），要动效就显式 engine:'remotion'；
 * 判不准时退回 ffmpeg，并在返回体 engine_hint 里把话说清楚。
 *
 * 结论全部有实测证据（spike 与量具：backend-lab\_spike\remotion、
 * backend-lab\out\remotion-media-studio\）：
 *   · Edge 156 可以当 Remotion 的 browserExecutable，但必须 chromeMode='chrome-for-testing'
 *     （默认的 headless-shell 是另一种二进制，配自定义浏览器直接报错）。
 *   · 素材进浏览器只有一条路：拷进 **bundle 目录的 `public/<runId>/`**，再用 staticFile 引用。
 *     staticFile 的真身是 `/public/<name>`：拷到 bundle 根目录会 404（踩过）。
 *   · 字体同理：把**字体文件本体**拷进 public，用 FontFace API 加载 + delayRender 卡住前几帧，
 *     否则第一帧掉到兜底字体（Noto Serif SC 是可变字体，weight 必须显式 400）。
 *   · 分辨率/帧率/时长由 composition 的 calculateMetadata 从 inputProps 现算，
 *     不用为每个规格单独注册 composition；用户组件的写死规格也能被参数覆盖。
 *   · **渲染必须另起进程**：Remotion 的 ffmpeg 把 pre-encode.mp4 写在 `os.tmpdir()`，
 *     而本机 ffmpeg 写 %TEMP% 是 Permission denied（node 能写、ffmpeg 不能）。
 *     → 见 render-worker.mjs 头部的完整说明。代价：每个渲染一次 node 冷启动（~100ms）。
 *   · bundle 12–17 s，磁盘上留 stamp：源没变就跳过重打（热重载不用再等）。
 *
 * 依赖装在**插件目录**（plugins/media-studio/node_modules）：remotion / @remotion/bundler /
 * @remotion/renderer / react 是版本必须严格对齐的三件套，还带平台二进制
 * （@remotion/compositor-win32-x64-msvc）。跟项目根的依赖树混在一起，一次 `npm i` 的 reify
 * 就可能把它们挪走/降级（本机踩过整棵树重装）。装在插件目录 = reload 只需重新 import，
 * 路径不漂；插件被搬到 ~/.shen2/plugins 或当 npm 包发出去也跟着走。
 * sharp 在插件目录或项目根解析。
 * 找不到时回落到插件目录同名依赖。
 *
 * 中文水印：sharp 的 SVG+Pango 在本机实测能出中文（code-image 验过，这里原样保留）。
 */
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tool} from '../../src/tool-helper.mjs';
import {ensureParent, fileBytes, refuseOverwrite, resolveInside, resolveWorkspaceRoot, runChild} from '../../src/plugin-guard.mjs';
import {escapeFilterPath, renderTextCardFfmpeg, toFfmpegColor} from './ffmpeg-engine.mjs';
import {withFfmpeg} from './ffmpeg-runtime.mjs';

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));
const BUILTIN_ENTRY = join(PLUGIN_DIR, 'remotion', 'index.jsx');
const WORKER = join(PLUGIN_DIR, 'render-worker.mjs');

/** 中文字体候选：Noto Serif SC 优先（本机已验、可变字体），其次系统常见位。 */
const FONT_CANDIDATES = [
  'C:/Windows/Fonts/NotoSerifSC-VF.ttf',
  'C:/Windows/Fonts/NotoSansSC-VF.ttf',
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/simhei.ttf',
  'C:/Windows/Fonts/Deng.ttf',
  '/usr/share/fonts/truetype/noto/NotoSerifCJK-Regular.ttc',
  '/System/Library/Fonts/PingFang.ttc',
];
/** 浏览器候选：本机有 Edge，Chrome 次之（Remotion 要 Chromium 系）。 */
const BROWSER_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const FORMATS = {png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', avif: 'avif', tif: 'tiff', tiff: 'tiff'};
const POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'center'];

/** ffmpeg 滤镜里写盘符路径的转义：实现在 ffmpeg-engine.mjs（一条引擎一份，别抄两份）。 */
export {escapeFilterPath};

export function resolveFontFile(configured) {
  const explicit = String(configured || '').trim();
  if (explicit) return existsSync(explicit) ? explicit : '';
  if (process.platform === 'win32') return FONT_CANDIDATES.find(file => existsSync(file)) || '';
  return FONT_CANDIDATES.find(file => file.startsWith('/') && existsSync(file)) || '';
}

export function resolveBrowser(configured) {
  const explicit = String(configured || '').trim();
  if (explicit) return existsSync(explicit) ? explicit : '';
  if (process.platform === 'win32') return BROWSER_CANDIDATES.find(file => existsSync(file)) || '';
  return BROWSER_CANDIDATES.find(file => file.startsWith('/') && existsSync(file)) || '';
}

/**
 * 解析 `ffmpeg -i` 的 stderr（**不编**：解析不到就是 null）。与 code-video 同口径，
 * 额外给 color_range（Remotion 出来的是全色域还是限制色域，得能看见）。
 */
export function parseFfmpegInfo(stderr) {
  const text = String(stderr || '');
  const durationMatch = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : null;
  const videoLine = text.split(/\r?\n/).find(line => /Stream #\d+:\d+.*: Video: /.test(line)) || '';
  const videoMatch = videoLine.match(/Video:\s*([A-Za-z0-9_]+)/);
  const sizeMatch = videoLine.match(/(\d{2,5})x(\d{2,5})/);
  const fpsMatch = videoLine.match(/(\d+(?:\.\d+)?)\s*fps/);
  const audioLine = text.split(/\r?\n/).find(line => /Stream #\d+:\d+.*: Audio: /.test(line)) || '';
  const audioMatch = audioLine.match(/Audio:\s*([A-Za-z0-9_]+)/);
  const rangeMatch = videoLine.match(/\((pc|tv|limited|full|unknown)/i);
  return {
    duration: duration == null ? null : Number(duration.toFixed(3)),
    codec: videoMatch ? videoMatch[1].toLowerCase() : null,
    width: sizeMatch ? Number(sizeMatch[1]) : null,
    height: sizeMatch ? Number(sizeMatch[2]) : null,
    fps: fpsMatch ? Number(fpsMatch[1]) : null,
    audio: audioMatch ? audioMatch[1].toLowerCase() : null,
    color_range: rangeMatch ? rangeMatch[1].toLowerCase() : null,
  };
}

/** 依赖 loader：先找插件目录，再找项目根；缺了就把安装命令说全（不假装能出片）。 */
async function importDep(name) {
  try {
    return await import(name);
  } catch (error) {
    throw new Error(t('plugin.media-studio.import-dep.missing-dependency-name-arg2', {name: `${name}`, arg2: `${String(error?.message || error).slice(0, 160)}`}) +
      `cd "${PLUGIN_DIR}" && npm.cmd install --registry=https://registry.npmmirror.com`);
  }
}

async function loadSharp() {
  const mod = await importDep('sharp');
  return mod.default || mod;
}

async function probeVideo(ffmpeg, file, {signal} = {}) {
  const result = await runChild(ffmpeg, ['-hide_banner', '-i', file], {timeoutMs: 30000, signal});
  const info = parseFfmpegInfo(result.stderr);
  const found = Object.values(info).filter(value => value != null).length;
  if (!found) {
    return {
      ok: false, path: file, bytes: fileBytes(file),
      error: t('plugin.media-studio.probe-video.ffmpeg-could-read-any', {arg1: `${result.code}`}),
      raw: result.stderr.trim().slice(0, 800),
    };
  }
  return {ok: true, path: file, bytes: fileBytes(file), ...info};
}

/**
 * 精确帧数：解码一遍数 `frame=`。**只在短片上做**（超过 limitSeconds 只给估算并说明），
 * 因为数帧是 O(帧数) 的解码，不是元数据读取。
 */
async function countFrames(ffmpeg, file, {limitSeconds = 120, duration = null, fps = null, signal} = {}) {
  if (duration != null && duration > limitSeconds) {
    return {
      frame_count: duration != null && fps != null ? Math.round(duration * fps) : null,
      frame_count_exact: false,
      frame_count_note: t('plugin.media-studio.count-frames.duration-duration-limit-seconds-frames', {duration: `${duration}`, limitSeconds: `${limitSeconds}`}),
    };
  }
  const result = await runChild(ffmpeg, ['-hide_banner', '-i', file, '-map', '0:v:0', '-f', 'null', '-'],
    {timeoutMs: 600000, signal});
  const matches = [...String(result.stderr).matchAll(/frame=\s*(\d+)/g)];
  const frames = matches.length ? Number(matches[matches.length - 1][1]) : null;
  if (frames == null) return {frame_count: null, frame_count_exact: false, frame_count_note: t('plugin.media-studio.count-frames.frame-count-failed-ffmpeg')};
  return {frame_count: frames, frame_count_exact: true};
}

function normalizeSlides(slides, defaultSeconds) {
  if (!Array.isArray(slides) || !slides.length) throw new Error(t('plugin.media-studio.normalize-slides.slides-empty-provide-least'));
  if (slides.length > 120) throw new Error(t('plugin.media-studio.normalize-slides.too-many-slides-arg1', {arg1: `${slides.length}`}));
  return slides.map((raw, index) => {
    const slide = typeof raw === 'string' ? {text: raw} : (raw && typeof raw === 'object' ? raw : {});
    const text = String(slide.text ?? '').trim();
    if (!text) throw new Error(t('plugin.media-studio.normalize-slides.slide-arg1-has-no', {arg1: `${index + 1}`}));
    const seconds = Number(slide.seconds ?? defaultSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(t('plugin.media-studio.normalize-slides.slide-arg1-has-invalid', {arg1: `${index + 1}`, arg2: `${JSON.stringify(slide.seconds)}`}));
    if (seconds > 60) throw new Error(t('plugin.media-studio.normalize-slides.slide-arg1-duration-seconds', {arg1: `${index + 1}`, seconds: `${seconds}`}));
    return {text, subtitle: String(slide.subtitle ?? '').trim(), seconds, background: String(slide.background || '').trim()};
  });
}

function checkSize(width, height) {
  for (const [label, value] of [['width', width], ['height', height]]) {
    if (!Number.isInteger(value) || value < 16 || value > 4320) throw new Error(t('plugin.media-studio.check-size.label-invalid-value', {label: `${label}`, value: `${value}`}));
  }
}

function checkFps(value) {
  if (!Number.isInteger(value) || value < 1 || value > 120) throw new Error(t('plugin.media-studio.check-fps.invalid-fps-value', {value: `${value}`}));
}

/** 颜色归一：老的 ffmpeg 入参是 `0xRRGGBB`（CSS 不认），转成 `#RRGGBB`；认不出就报错，不静默变色。 */
function cssColor(value, fallback) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  const hex6 = text.match(/^0x([0-9a-f]{6})$/i);
  if (hex6) return `#${hex6[1]}`;
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return text;
  if (/^(rgba?|hsla?)\(/i.test(text)) return text;
  if (/^[a-z]+$/i.test(text)) return text;
  throw new Error(t('plugin.media-studio.css-color.unrecognized-background-color-arg1', {arg1: `${JSON.stringify(value)}`}));
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function formatOf(file, explicit) {
  const wanted = String(explicit || '').trim().toLowerCase();
  if (wanted) {
    const format = FORMATS[wanted];
    if (!format) throw new Error(t('plugin.media-studio.format-of.unsupported-format-explicit-available', {explicit: `${explicit}`, arg2: `${Object.keys(FORMATS).join(' / ')}`}));
    return format;
  }
  const ext = String(file).split('.').pop().toLowerCase();
  const format = FORMATS[ext];
  if (!format) throw new Error(t('plugin.media-studio.format-of.cannot-infer-format-filename', {arg1: `${ext ? '.' + ext : t('plugin.media-studio.format-of.no-extension')}`, arg2: `${Object.keys(FORMATS).join(' / ')}`}));
  return format;
}

async function openImage(sharp, file, maxPixels) {
  try {
    const image = sharp(file, {limitInputPixels: maxPixels, failOn: 'error'});
    const meta = await image.metadata();
    if (!meta.width || !meta.height) throw new Error(t('plugin.media-studio.open-image.cannot-read-dimensions-input'));
    image.meta = meta;
    return image;
  } catch (error) {
    throw new Error(t('plugin.media-studio.open-image.cannot-read-image-file', {file: `${file}`, arg2: `${String(error?.message || error).slice(0, 160)}`}));
  }
}

function reportOf(image, inFile, outFile, ms) {
  const meta = image.meta || {};
  return {
    ok: true, input: inFile, path: outFile, format: meta.format, width: meta.width, height: meta.height,
    channels: meta.channels ?? null, ms, bytes: fileBytes(outFile),
  };
}

/** 把 props 里「等于素材名的字符串」改写成 `<runId>/<name>`（素材落在 bundle 的 public/<runId>/ 下）。 */
function prefixAssets(value, names, runId) {
  if (typeof value === 'string') return names.includes(value) ? `${runId}/${value}` : value;
  if (Array.isArray(value)) return value.map(item => prefixAssets(item, names, runId));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = prefixAssets(item, names, runId);
    return out;
  }
  return value;
}

/** 引擎取值（video 类工具共用）。 */
const ENGINE_MODES = ['auto', 'ffmpeg', 'remotion'];

/**
 * 引擎分流：**按输入类型判，不按玄学**（这是合并版第一版的退化补丁，别再改成"永远 Remotion"）。
 *
 * · 显式 `engine:'ffmpeg'|'remotion'` 优先；
 * · `auto` 走 ffmpeg：纯文字卡、无 React 组件、无逐帧动效参数；
 * · `auto` 走 remotion：用户 React 组件；带了 remotion-only 动效参数（文字 `rise`）；
 *   ffmpeg 这条根本做不了的输入（没字体文件给 drawtext、颜色写法 `rgb()/hsl()` 滤镜不认）；
 * · 判不准就**退回 ffmpeg**（快、稳），并在返回体 `engine_hint` 里告诉调用方怎么要更强动效。
 *
 * 显式 `engine:'ffmpeg'` 但输入里带着 ffmpeg 做不了的动效时**当场报错**：
 * 静默把动效丢掉才是真退化，宁可让调用方重新选一次。
 */
export function pickEngine(requested, facts = {}) {
  const wanted = String(requested ?? 'auto').trim().toLowerCase() || 'auto';
  if (!ENGINE_MODES.includes(wanted)) {
    throw new Error(t('plugin.media-studio.pick-engine.engine-must-arg1-got', {arg1: `${ENGINE_MODES.join(' / ')}`, arg2: `${JSON.stringify(requested)}`}));
  }
  const {kind = 'text', rise = 0, hasFont = true, ffmpegColorOk = true} = facts;
  const motion = Number(rise) > 0;
  const motionLabel = 'rise';
  if (wanted !== 'auto') {
    if (wanted === 'ffmpeg' && kind === 'react') {
      throw new Error(t('plugin.media-studio.pick-engine.engine-ffmpeg-cannot-render') +
        t('plugin.media-studio.pick-engine.tool-accepts-only-auto'));
    }
    if (wanted === 'ffmpeg' && motion) {
      throw new Error(t('plugin.media-studio.pick-engine.engine-ffmpeg-cannot-render.2', {motionLabel: `${motionLabel}`}) +
        t('plugin.media-studio.pick-engine.remove-animation-options-set'));
    }
    if (wanted === 'ffmpeg' && kind === 'text' && !hasFont) {
      throw new Error(t('plugin.media-studio.pick-engine.engine-ffmpeg-text-cards') +
        t('plugin.media-studio.pick-engine.set-config-font-file-font'));
    }
    return {engine: wanted, requested: wanted, reason: t('plugin.media-studio.pick-engine.explicitly-selected-engine-wanted', {wanted: `${wanted}`})};
  }
  if (kind === 'react') {
    return {engine: 'remotion', requested: wanted, reason: t('plugin.media-studio.pick-engine.auto-user-authored-react')};
  }
  if (kind === 'text' && !hasFont) {
    return {
      engine: 'remotion', requested: wanted,
      reason: t('plugin.media-studio.pick-engine.auto-no-font-han'),
    };
  }
  if (motion) {
    return {
      engine: 'remotion', requested: wanted,
      reason: t('plugin.media-studio.pick-engine.auto-some-motion-settings', {motionLabel: `${motionLabel}`}),
    };
  }
  if (!ffmpegColorOk) {
    return {
      engine: 'remotion', requested: wanted,
      reason: t('plugin.media-studio.pick-engine.auto-ffmpeg-filters-do'),
    };
  }
  return {
    engine: 'ffmpeg', requested: wanted,
    reason: t('plugin.media-studio.pick-engine.auto-using-ffmpeg-fast'),
    hint: t('plugin.media-studio.pick-engine.using-ffmpeg-fast-static'),
  };
}

export default {
  async setup(api) {
    const settings = {
      fontFile: resolveFontFile(api.config.fontFile),
      browser: resolveBrowser(api.config.browserExecutable),
      fps: Number(api.config.fps) || 30,
      width: Number(api.config.width) || 1920,
      height: Number(api.config.height) || 1080,
      fontSize: Number(api.config.fontSize) || 72,
      timeoutMs: Math.max(5000, Number(api.config.timeoutMs) || 180000),
      quality: Number(api.config.quality) || 82,
      maxPixels: Number(api.config.maxPixels) || 40_000_000,
      fontFamily: String(api.config.fontFamily || 'Microsoft YaHei'),
      crf: Number(api.config.crf) || 23,
      ffmpegCrf: Number(api.config.ffmpegCrf) || 20,
      x264Preset: String(api.config.x264Preset || 'veryfast'),
      concurrency: Number(api.config.concurrency) || 0,
      maxCountSeconds: Number(api.config.maxCountSeconds) || 120,
      compositionRoot: String(api.config.compositionRoot || ''),
    };
    const workRoot = api.dataDir || join(PLUGIN_DIR, '.data');
    const buildRoot = join(workRoot, 'build');
    const jobRoot = join(workRoot, 'jobs');
    const tempRoot = join(workRoot, 'tmp');
    for (const dir of [workRoot, buildRoot, jobRoot, tempRoot]) mkdirSync(dir, {recursive: true});

    const hasRemotion = existsSync(join(PLUGIN_DIR, 'node_modules', '@remotion', 'renderer', 'package.json'));
    if (hasRemotion) api.log('info', `Remotion 依赖：插件目录内（${join(PLUGIN_DIR, 'node_modules')}）`);
    else api.log('warn', "Remotion is not installed in the plugin directory. Image tools and media_probe are available, but renders that require Remotion will return an error. See the README for Remotion setup.");
    if (settings.fontFile) api.log('info', `中文字体：${settings.fontFile}`);
    else api.log('warn', "No font with Han glyphs was found. Text cards use a fallback font and may show boxes; media_text_video reports a warning.");
    if (settings.browser) api.log('info', `渲染浏览器：${settings.browser}`);
    else api.log('warn', "Edge or Chrome not found; video tools will require config.browserExecutable.");

    const timeoutOf = exec => {
      const asked = Number(exec?.timeoutMs) || 0;
      return asked > 0 ? Math.min(Math.max(asked, 5000), 900000) : settings.timeoutMs;
    };
    const abortIfNeeded = exec => {
      if (exec?.signal?.aborted) throw new Error(t('plugin.media-studio.abort-if-needed.canceled-before-rendering-started'));
    };
    /** 视频渲染工具共用的规格解析：给了就必须合法（不许静默回落到默认值）。 */
    const specOf = args => {
      if (args.fps != null) checkFps(Number(args.fps));
      if (args.width != null || args.height != null) {
        checkSize(Number(args.width ?? settings.width), Number(args.height ?? settings.height));
      }
      return {
        fps: args.fps == null ? settings.fps : Number(args.fps),
        width: args.width == null ? settings.width : Number(args.width),
        height: args.height == null ? settings.height : Number(args.height),
      };
    };

    /** 源码指纹：源文件变了才重打 bundle。 */
    const stampOf = files => files.map(file => {
      try {
        const info = statSync(file);
        return `${file}:${info.size}:${Math.round(info.mtimeMs)}`;
      } catch { return `${file}:missing`; }
    }).join('|');
    const builtinSources = () => {
      const dir = join(PLUGIN_DIR, 'remotion');
      return readdirSync(dir).filter(name => name.endsWith('.jsx') || name.endsWith('.tsx')).map(name => join(dir, name));
    };

    /** 渲染串行化：同一进程里两个 Remotion 渲染同时跑会抢 CPU / bundle 目录。 */
    let chain = Promise.resolve();
    const serialized = async fn => {
      const previous = chain;
      let release;
      chain = new Promise(resolve => { release = resolve; });
      await previous;
      try { return await fn(); } finally { release(); }
    };

    /**
     * 跑渲染 worker（独立进程 + 独立 TEMP）。取消/超时都把进程树一起收掉。
     */
    function runWorker({jobFile, tempDir, timeoutMs, signal}) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('已取消：渲染还没开始就被中断'));
        const child = spawn(process.execPath, [WORKER, jobFile], {
          windowsHide: true, cwd: PLUGIN_DIR,
          env: {...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir},
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        let timer = null;
        let stopped = '';
        const killTree = () => {
          try { child.kill(); } catch { /* ignore */ }
          if (process.platform === 'win32' && child.pid) {
            try {
              const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
              killer.on('error', () => {});
            } catch { /* ignore */ }
          }
        };
        const finish = value => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          try { signal?.removeEventListener('abort', onAbort); } catch { /* ignore */ }
          resolve(value);
        };
        const onAbort = () => { stopped = stopped || 'cancel'; killTree(); };
        child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
        child.on('error', error => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          reject(new Error(t('plugin.media-studio.run-worker.could-start-renderer-arg1', {arg1: `${String(error?.message || error)}`})));
        });
        child.on('close', code => {
          if (stopped === 'cancel') return finish({cancelled: true, stderr});
          if (stopped === 'timeout') return finish({timedOut: true, stderr});
          const lines = stdout.split(/\r?\n/).filter(Boolean);
          // 从后往前找第一行「带 ok 字段的 JSON」：worker 崩溃时 stdout 可能是空的，
          // 直接把空串当 {} 会得到一条没有内容的错误（踩过）。
          let parsed = null;
          for (let index = lines.length - 1; index >= 0; index--) {
            try {
              const candidate = JSON.parse(lines[index]);
              if (candidate && typeof candidate === 'object' && 'ok' in candidate) { parsed = candidate; break; }
            } catch { /* 不是 JSON，接着往前找 */ }
          }
          if (!parsed) {
            return finish({failed: true, error: t('plugin.media-studio.run-worker.renderer-did-respond-exit', {code: `${code}`, arg2: `${(stderr || stdout).slice(-900) || t('plugin.media-studio.run-worker.no-output')}`})});
          }
          return finish({...parsed, stderr});
        });
        timer = setTimeout(() => { stopped = stopped || 'timeout'; killTree(); }, timeoutMs);
        if (signal) signal.addEventListener('abort', onAbort, {once: true});
      });
    }

    /**
     * 一次渲染的完整流程：算 bundle 目录/stamp → 素材名加 runId 前缀 → 起 worker → 清临时物。
     */
    async function renderWithRemotion({entryFile, userEntry = null, compositionId, inputProps, out, width, height, fps,
      durationSeconds, assets = [], publicDir = undefined, rebundle = false, exec}) {
      if (!settings.browser) {
        throw new Error(t('plugin.media-studio.render-with-remotion.no-chromium-browser-edge') +
          t('plugin.media-studio.render-with-remotion.absolute-path-msedge-exe'));
      }
      if (!existsSync(join(PLUGIN_DIR, 'node_modules', '@remotion', 'renderer', 'package.json'))) {
        throw new Error(t('plugin.media-studio.render-with-remotion.plugin-directory-has-no', {PLUGIN_DIR: `${PLUGIN_DIR}`}) +
          '--registry=https://registry.npmmirror.com');
      }
      return serialized(async () => {
        abortIfNeeded(exec);
        const isBuiltin = !userEntry;
        const serveUrlOutDir = isBuiltin
          ? join(buildRoot, 'builtin')
          : join(buildRoot, `user-${createHash('sha1').update(userEntry).digest('hex').slice(0, 10)}`);
        const stampSourceFiles = isBuiltin ? builtinSources() : [userEntry];
        const stampFile = join(serveUrlOutDir, '.media-studio-stamp');
        const stamp = stampOf(stampSourceFiles);
        let skipBundle = false;
        if (!rebundle && existsSync(stampFile) && existsSync(join(serveUrlOutDir, 'index.html'))) {
          try { skipBundle = String(readFileSync(stampFile, 'utf8')).trim() === stamp; } catch { skipBundle = false; }
        }
        const runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const names = assets.map(asset => asset.name);
        const props = prefixAssets(inputProps, names, runId);
        const jobFile = join(jobRoot, `${runId}.json`);
        const tempDir = join(tempRoot, runId);
        mkdirSync(tempDir, {recursive: true});
        const timeoutMs = timeoutOf(exec);
        writeFileSync(jobFile, JSON.stringify({
          entryPoint: entryFile, wrapperEntry: Boolean(userEntry), serveUrlOutDir, publicDir,
          nodeModules: join(PLUGIN_DIR, 'node_modules'), skipBundle, stampFile, stamp,
          compositionId, inputProps: props, out, width, height, fps, durationSeconds,
          assets: assets.map(asset => ({from: asset.from, name: `${runId}/${asset.name}`})),
          browserExecutable: settings.browser, crf: settings.crf, x264Preset: settings.x264Preset,
          concurrency: settings.concurrency, timeoutMs: timeoutMs + 20000,
        }), 'utf8');
        try {
          const outcome = await runWorker({jobFile, tempDir, timeoutMs, signal: exec?.signal});
          if (outcome.cancelled) throw new Error(t('plugin.media-studio.render-with-remotion.render-canceled-partial-output'));
          if (outcome.timedOut) throw new Error(t('plugin.media-studio.render-with-remotion.render-timed-out-timeout-ms', {timeoutMs: `${timeoutMs}`, compositionId: `${compositionId}`}));
          if (outcome.failed) throw new Error(outcome.error);
          if (!outcome.ok) throw new Error(t('plugin.media-studio.render-with-remotion.remotion-rendering-failed-arg1', {arg1: `${String(outcome.error || '').slice(0, 800)}`}));
          return {...outcome.result, publicAssets: outcome.result.assets};
        } finally {
          try { rmSync(jobFile, {force: true}); } catch { /* ignore */ }
          try { rmSync(tempDir, {recursive: true, force: true}); } catch { /* ignore */ }
          try { rmSync(join(serveUrlOutDir, 'public', runId), {recursive: true, force: true}); } catch { /* ignore */ }
        }
      });
    }

    // ── 1. 回读 ────────────────────────────────────────────────────────────────
    api.registerTool({
      ...tool('media_probe', 'Probe media: duration, resolution, fps, frame count, codec (ffmpeg -i).',
        {path: {type: 'string'}, exact_frames: {type: 'boolean'}}, ['path'], (args, exec) => withFfmpeg(async ffmpeg => {
          const root = resolveWorkspaceRoot(exec);
          const file = resolveInside(root, args.path, {label: 'path', mustExist: true});
          const info = await probeVideo(ffmpeg, file, {signal: exec?.signal});
          if (exec?.signal?.aborted) throw new Error(t('plugin.media-studio.setup.media-probe-canceled'));
          if (!info.ok) return {...info, engine: t('plugin.media-studio.setup.ffmpeg-ffprobe-installed')};
          const frames = args.exact_frames === false
            ? {frame_count: null, frame_count_exact: false, frame_count_note: t('plugin.media-studio.frames.exact-frames-false-frames')}
            : await countFrames(ffmpeg, file, {
              limitSeconds: settings.maxCountSeconds, duration: info.duration, fps: info.fps, signal: exec?.signal,
            });
          return {...info, ...frames, engine: t('plugin.media-studio.setup.ffmpeg-ffprobe-installed')};
        })), scope: 'both',
    });

    // ── 2. 中文文字卡 → mp4（两条引擎：ffmpeg 快路径 / Remotion 动效） ────────────
    api.registerTool({
      ...tool('media_text_video', 'Render a text-card mp4; engine auto = ffmpeg fast path, remotion for motion.',
        {out: {type: 'string'}, slides: {type: 'array', items: {type: 'object'}}, seconds: {type: 'number'},
          fps: {type: 'integer'}, width: {type: 'integer'}, height: {type: 'integer'}, background: {type: 'string'},
          font_size: {type: 'integer'}, color: {type: 'string'}, rise: {type: 'integer'},
          engine: {type: 'string', enum: ['auto', 'ffmpeg', 'remotion']}, overwrite: {type: 'boolean'}},
        ['out', 'slides'], (args, exec) => withFfmpeg(async ffmpeg => {
          const root = resolveWorkspaceRoot(exec);
          const out = resolveInside(root, args.out, {label: 'out'});
          abortIfNeeded(exec);
          const slides = normalizeSlides(args.slides, Number(args.seconds) || 3);
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          const {fps, width, height} = specOf(args);
          const fontSize = Number(args.font_size) || settings.fontSize;
          if (fontSize < 8 || fontSize > Math.floor(height / 2)) throw new Error(t('plugin.media-studio.setup.invalid-font-size-font-size', {fontSize: `${fontSize}`}));
          const rise = args.rise == null ? null : Number(args.rise);
          if (rise != null && (!Number.isInteger(rise) || rise < 0 || rise > 400)) throw new Error(t('plugin.media-studio.setup.invalid-rise-arg1-pixels', {arg1: `${args.rise}`}));
          // 颜色先归一（两条引擎共用同一套校验与报错口径），再看 ffmpeg 滤镜认不认这套写法。
          const titleColor = cssColor(args.color, '#ffffff');
          const defaultBackground = cssColor(args.background, '#14213d');
          const slideColors = slides.map(slide => ({...slide, background: cssColor(slide.background, '')}));
          const ffmpegColorOk = Boolean(toFfmpegColor(titleColor)) && Boolean(toFfmpegColor(defaultBackground)) &&
            slideColors.every(slide => !slide.background || Boolean(toFfmpegColor(slide.background)));
          const picked = pickEngine(args.engine, {
            kind: 'text', rise, hasFont: Boolean(settings.fontFile), ffmpegColorOk,
          });
          const durationSeconds = slides.reduce((sum, slide) => sum + slide.seconds, 0);
          if (picked.engine === 'ffmpeg') {
            const done = await renderTextCardFfmpeg({
              ffmpeg, font: settings.fontFile, slides: slideColors, out, fps, width, height, fontSize,
              color: titleColor, defaultBackground, crf: settings.ffmpegCrf, preset: settings.x264Preset,
              timeoutMs: timeoutOf(exec), signal: exec?.signal,
            });
            const info = await probeVideo(ffmpeg, out);
            return {
              ok: true, path: out, engine: 'ffmpeg', engine_requested: picked.requested,
              engine_reason: picked.reason, ...(picked.hint ? {engine_hint: picked.hint} : {}),
              slides: slides.length, ms: done.ms, pipeline: done.pipeline,
              bytes: info.bytes, duration: info.duration, expected_seconds: Number(durationSeconds.toFixed(3)),
              expected_frames: Math.round(durationSeconds * fps),
              width: info.width, height: info.height, fps: info.fps, codec: info.codec,
              color_range: info.color_range, font: settings.fontFile,
              verify: t('plugin.media-studio.setup.check-glyphs-sample-frame'),
            };
          }
          const assets = [];
          if (settings.fontFile) {
            const ext = settings.fontFile.slice(settings.fontFile.lastIndexOf('.'));
            assets.push({from: settings.fontFile, name: `font${ext}`});
          }
          const props = {
            slides: slideColors,
            fontSize, color: titleColor,
            defaultBackground,
            fontUrl: assets.length ? assets[0].name : null,
            fadeSeconds: 0.4, rise: rise == null ? 24 : rise, durationSeconds, fps, width, height,
          };
          const rendered = await renderWithRemotion({
            entryFile: BUILTIN_ENTRY, compositionId: 'TextCard', inputProps: props, out, width, height, fps, durationSeconds, assets, exec,
          });
          const info = await probeVideo(ffmpeg, out);
          return {
            ok: true, path: out, engine: 'remotion', engine_requested: picked.requested, engine_reason: picked.reason,
            slides: slides.length, bytes: info.bytes, duration: info.duration, expected_seconds: Number(durationSeconds.toFixed(3)),
            width: info.width, height: info.height, fps: info.fps, codec: info.codec, color_range: info.color_range,
            font: settings.fontFile || null, browser: settings.browser,
            verify: settings.fontFile
              ? t('plugin.media-studio.setup.inspect-sample-frame-ocr')
              : t('plugin.media-studio.setup.warning-no-font-han'),
            ...rendered,
          };
        })), scope: 'both',
    });

    // ── 3. 用户逐帧 React 组件 → mp4（只有 Remotion 这一条路） ──────────────────────
    api.registerTool({
      ...tool('media_react_video', 'Render a Remotion React entry from the workspace to mp4 (composition id).',
        {out: {type: 'string'}, composition: {type: 'string'}, entry: {type: 'string'}, props: {type: 'object'},
          fps: {type: 'integer'}, width: {type: 'integer'}, height: {type: 'integer'},
          duration_seconds: {type: 'number'}, rebundle: {type: 'boolean'},
          engine: {type: 'string', enum: ['auto', 'remotion']}, overwrite: {type: 'boolean'}},
        ['out', 'composition'], (args, exec) => withFfmpeg(async ffmpeg => {
          const root = resolveWorkspaceRoot(exec);
          const out = resolveInside(root, args.out, {label: 'out'});
          abortIfNeeded(exec);
          const compositionId = String(args.composition || '').trim();
          if (!compositionId) throw new Error(t('plugin.media-studio.setup.composition-empty-specify-composition'));
          const entryRaw = String(args.entry || '').trim();
          if (!entryRaw) throw new Error(t('plugin.media-studio.setup.entry-empty-specify-remotion'));
          const picked = pickEngine(args.engine, {kind: 'react'});
          const entryFile = existsSync(entryRaw)
            ? resolveInside(root, entryRaw, {label: 'entry', mustExist: true})
            : resolveInside(root, join(settings.compositionRoot || root, entryRaw), {label: 'entry', mustExist: true});
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          // 包一层副作用 import：包装文件放在插件目录里，这样 'remotion'/'react' 按插件的
          // node_modules 解析（用户的 .tsx 也照此解析）。用户入口本身必须调 registerRoot。
          const wrapper = join(workRoot, 'user-entry.jsx');
          writeFileSync(wrapper, `import '${entryFile.replace(/\\/g, '/')}';\n`, 'utf8');
          const publicDir = settings.compositionRoot && existsSync(join(settings.compositionRoot, 'public'))
            ? join(settings.compositionRoot, 'public') : undefined;
          const width = args.width == null ? null : Number(args.width);
          const height = args.height == null ? null : Number(args.height);
          const fps = args.fps == null ? null : Number(args.fps);
          const durationSeconds = args.duration_seconds == null ? null : Number(args.duration_seconds);
          if (width != null || height != null) checkSize(width ?? settings.width, height ?? settings.height);
          if (fps != null) checkFps(fps);
          if (durationSeconds != null && (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 3600)) {
            throw new Error(t('plugin.media-studio.setup.invalid-duration-seconds-arg1', {arg1: `${args.duration_seconds}`}));
          }
          const rendered = await renderWithRemotion({
            entryFile: wrapper, userEntry: entryFile, compositionId,
            inputProps: (args.props && typeof args.props === 'object') ? args.props : {},
            out, width, height, fps, durationSeconds, rebundle: args.rebundle === true, publicDir, exec,
          });
          const info = await probeVideo(ffmpeg, out);
          return {
            ok: true, path: out, engine: 'remotion', engine_requested: picked.requested, engine_reason: picked.reason,
            composition: compositionId, entry: entryFile,
            bytes: info.bytes, duration: info.duration, width: info.width, height: info.height,
            fps: info.fps, codec: info.codec, color_range: info.color_range, ...rendered,
          };
        })), scope: 'both',
    });

    // ── 5-8. 图片（sharp）：转码 / 缩略图 / 拼图 / 水印 —— 原 code-image 的四条 ─────
    const sharpOf = () => loadSharp();

    api.registerTool({
      ...tool('media_image_convert', 'Convert an image to png/jpeg/webp/avif and report real width, height and size.',
        {path: {type: 'string'}, out: {type: 'string'}, format: {type: 'string'}, quality: {type: 'integer'}, overwrite: {type: 'boolean'}},
        ['path', 'out'], async (args, exec) => {
          const root = resolveWorkspaceRoot(exec);
          const input = resolveInside(root, args.path, {label: 'path', mustExist: true});
          const out = resolveInside(root, args.out, {label: 'out'});
          const format = formatOf(out, args.format);
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          const sharp = await sharpOf();
          const started = Date.now();
          const image = await openImage(sharp, input, settings.maxPixels);
          const quality = args.quality == null ? settings.quality : Number(args.quality);
          if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new Error(t('plugin.media-studio.setup.invalid-quality-arg1', {arg1: `${JSON.stringify(args.quality)}`}));
          await image.toFormat(format, {quality}).toFile(out);
          return {...reportOf(await openImage(sharp, out, settings.maxPixels), input, out, Date.now() - started), requested_format: format};
        }), scope: 'both',
    });

    api.registerTool({
      ...tool('media_image_thumb', 'Resize an image to a max edge (optional cover crop) and report the real output size.',
        {path: {type: 'string'}, out: {type: 'string'}, size: {type: 'integer'}, width: {type: 'integer'},
          height: {type: 'integer'}, mode: {type: 'string'}, quality: {type: 'integer'}, overwrite: {type: 'boolean'}},
        ['path', 'out'], async (args, exec) => {
          const root = resolveWorkspaceRoot(exec);
          const input = resolveInside(root, args.path, {label: 'path', mustExist: true});
          const out = resolveInside(root, args.out, {label: 'out'});
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          const size = args.size == null ? null : Number(args.size);
          const width = args.width == null ? null : Number(args.width);
          const height = args.height == null ? null : Number(args.height);
          if (size == null && width == null && height == null) throw new Error(t('plugin.media-studio.setup.provide-size-width-height'));
          for (const [label, value] of [['size', size], ['width', width], ['height', height]]) {
            if (value != null && (!Number.isFinite(value) || value < 1 || value > 20000)) throw new Error(t('plugin.media-studio.setup.label-invalid-value', {label: `${label}`, value: `${value}`}));
          }
          const mode = String(args.mode || 'inside');
          if (!['inside', 'cover', 'contain'].includes(mode)) throw new Error(t('plugin.media-studio.setup.mode-must-inside-cover', {mode: `${mode}`}));
          const format = formatOf(out, null);
          const quality = args.quality == null ? settings.quality : Number(args.quality);
          const sharp = await sharpOf();
          const started = Date.now();
          const image = await openImage(sharp, input, settings.maxPixels);
          await image.resize({
            width: width ?? size ?? undefined, height: height ?? size ?? undefined,
            fit: mode === 'contain' ? 'inside' : mode, withoutEnlargement: true,
          }).toFormat(format, {quality}).toFile(out);
          return {...reportOf(await openImage(sharp, out, settings.maxPixels), input, out, Date.now() - started), mode};
        }), scope: 'both',
    });

    api.registerTool({
      ...tool('media_image_grid', 'Tile images into one grid image with columns, cell size and gap.',
        {images: {type: 'array', items: {type: 'string'}}, out: {type: 'string'}, columns: {type: 'integer'},
          cell: {type: 'integer'}, gap: {type: 'integer'}, background: {type: 'string'},
          quality: {type: 'integer'}, overwrite: {type: 'boolean'}},
        ['images', 'out'], async (args, exec) => {
          const root = resolveWorkspaceRoot(exec);
          const files = (args.images || []).map((item, index) => resolveInside(root, item, {label: `images[${index}]`, mustExist: true}));
          if (!files.length) throw new Error(t('plugin.media-studio.setup.images-empty-provide-least'));
          if (files.length > 64) throw new Error(t('plugin.media-studio.setup.too-many-images-arg1', {arg1: `${files.length}`}));
          const out = resolveInside(root, args.out, {label: 'out'});
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          const columns = Number(args.columns) || Math.min(3, files.length);
          if (!Number.isInteger(columns) || columns < 1 || columns > 16) throw new Error(t('plugin.media-studio.setup.invalid-columns-columns', {columns: `${columns}`}));
          const cell = Number(args.cell) || 320;
          if (!Number.isInteger(cell) || cell < 16 || cell > 4000) throw new Error(t('plugin.media-studio.setup.invalid-cell-cell', {cell: `${cell}`}));
          const gap = args.gap == null ? 8 : Number(args.gap);
          if (!Number.isInteger(gap) || gap < 0 || gap > 200) throw new Error(t('plugin.media-studio.setup.invalid-gap-gap', {gap: `${gap}`}));
          const background = String(args.background || '#101010');
          const rows = Math.ceil(files.length / columns);
          const totalWidth = columns * cell + (columns + 1) * gap;
          const totalHeight = rows * cell + (rows + 1) * gap;
          if (totalWidth > 20000 || totalHeight > 20000) throw new Error(t('plugin.media-studio.setup.resulting-grid-too-large', {totalWidth: `${totalWidth}`, totalHeight: `${totalHeight}`}));
          const sharp = await sharpOf();
          const started = Date.now();
          const composites = [];
          for (let index = 0; index < files.length; index++) {
            const image = await openImage(sharp, files[index], settings.maxPixels);
            const buffer = await image.resize({width: cell, height: cell, fit: 'inside', background}).png().toBuffer();
            const meta = await sharp(buffer).metadata();
            const width = meta.width ?? cell;
            const height = meta.height ?? cell;
            const column = index % columns;
            const row = Math.floor(index / columns);
            composites.push({
              input: buffer,
              left: gap + column * (cell + gap) + Math.round((cell - width) / 2),
              top: gap + row * (cell + gap) + Math.round((cell - height) / 2),
            });
          }
          const format = formatOf(out, null);
          await sharp({create: {width: totalWidth, height: totalHeight, channels: 4, background}})
            .composite(composites).toFormat(format, {quality: args.quality == null ? settings.quality : Number(args.quality)})
            .toFile(out);
          const meta = await sharp(out).metadata();
          return {
            ok: true, path: out, images: files.length, columns, rows, cell, gap,
            width: meta.width, height: meta.height, format: meta.format, bytes: fileBytes(out), ms: Date.now() - started,
          };
        }), scope: 'both',
    });

    api.registerTool({
      ...tool('media_image_watermark', 'Stamp text or an image watermark (position, opacity, angle) onto an image.',
        {path: {type: 'string'}, out: {type: 'string'}, text: {type: 'string'}, image: {type: 'string'},
          position: {type: 'string'}, opacity: {type: 'number'}, font_size: {type: 'integer'}, color: {type: 'string'},
          font_family: {type: 'string'}, angle: {type: 'number'}, margin: {type: 'integer'},
          quality: {type: 'integer'}, overwrite: {type: 'boolean'}},
        ['path', 'out'], async (args, exec) => {
          const root = resolveWorkspaceRoot(exec);
          const input = resolveInside(root, args.path, {label: 'path', mustExist: true});
          const out = resolveInside(root, args.out, {label: 'out'});
          const text = String(args.text ?? '').trim();
          const stampFile = String(args.image ?? '').trim();
          if (!text && !stampFile) throw new Error(t('plugin.media-studio.setup.provide-text-text-watermark'));
          if (text && stampFile) throw new Error(t('plugin.media-studio.setup.provide-only-one-text'));
          const position = String(args.position || 'bottom-right');
          if (!POSITIONS.includes(position)) throw new Error(t('plugin.media-studio.setup.position-must-arg1-got', {arg1: `${POSITIONS.join(' / ')}`, position: `${position}`}));
          const opacity = args.opacity == null ? 0.6 : Number(args.opacity);
          if (!Number.isFinite(opacity) || opacity <= 0 || opacity > 1) throw new Error(t('plugin.media-studio.setup.invalid-opacity-arg1-greater', {arg1: `${args.opacity}`}));
          const angle = args.angle == null ? 0 : Number(args.angle);
          if (!Number.isFinite(angle) || angle < -360 || angle > 360) throw new Error(t('plugin.media-studio.setup.invalid-angle-arg1', {arg1: `${args.angle}`}));
          const margin = args.margin == null ? 24 : Number(args.margin);
          if (!Number.isInteger(margin) || margin < 0 || margin > 1000) throw new Error(t('plugin.media-studio.setup.invalid-margin-margin', {margin: `${margin}`}));
          refuseOverwrite(out, {overwrite: args.overwrite === true});
          ensureParent(out);
          const sharp = await sharpOf();
          const started = Date.now();
          const base = await openImage(sharp, input, settings.maxPixels);
          const baseWidth = base.meta.width;
          const baseHeight = base.meta.height;
          const family = String(args.font_family || settings.fontFamily);

          let overlay;
          let overlayWidth;
          let overlayHeight;
          if (text) {
            const fontSize = args.font_size == null ? Math.max(14, Math.round(baseWidth / 28)) : Number(args.font_size);
            if (!Number.isFinite(fontSize) || fontSize < 6 || fontSize > 2000) throw new Error(t('plugin.media-studio.setup.invalid-font-size-arg1', {arg1: `${args.font_size}`}));
            const color = String(args.color || '#ffffff');
            const guessWidth = Math.max(fontSize * 2, Math.ceil(text.length * fontSize * 1.2) + margin * 2);
            const guessHeight = Math.ceil(fontSize * 1.8) + margin * 2;
            const svg = `<svg width="${guessWidth}" height="${guessHeight}" xmlns="http://www.w3.org/2000/svg">` +
              `<text x="${margin}" y="${Math.ceil(fontSize * 1.2) + margin}" font-family="${escapeXml(family)}" ` +
              `font-size="${fontSize}" fill="${escapeXml(color)}" fill-opacity="${opacity}">${escapeXml(text)}</text></svg>`;
            let rendered;
            try {
              rendered = await sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
            } catch (error) {
              throw new Error(t('plugin.media-studio.setup.could-render-text-watermark', {arg1: `${String(error?.message || error).slice(0, 200)}`}));
            }
            overlay = await sharp(rendered).trim().png().toBuffer();
            const meta = await sharp(overlay).metadata();
            overlayWidth = meta.width;
            overlayHeight = meta.height;
          } else {
            const stamp = resolveInside(root, stampFile, {label: 'image', mustExist: true});
            const stampImage = await openImage(sharp, stamp, settings.maxPixels);
            const wantWidth = Math.max(16, Math.round(baseWidth * 0.18));
            overlay = await stampImage.resize({width: wantWidth, fit: 'inside'}).ensureAlpha(opacity).png().toBuffer();
            const meta = await sharp(overlay).metadata();
            overlayWidth = meta.width;
            overlayHeight = meta.height;
          }

          if (angle !== 0) {
            overlay = await sharp(overlay).rotate(angle, {background: {r: 0, g: 0, b: 0, alpha: 0}}).png().toBuffer();
            const meta = await sharp(overlay).metadata();
            overlayWidth = meta.width;
            overlayHeight = meta.height;
          }
          const left = position.endsWith('left') ? margin : position === 'center' ? Math.round((baseWidth - overlayWidth) / 2) : baseWidth - overlayWidth - margin;
          const top = position.startsWith('top') ? margin : position === 'center' ? Math.round((baseHeight - overlayHeight) / 2) : baseHeight - overlayHeight - margin;
          const format = formatOf(out, null);
          await sharp(input, {limitInputPixels: settings.maxPixels})
            .composite([{input: overlay, left: Math.max(0, left), top: Math.max(0, top)}])
            .toFormat(format, {quality: args.quality == null ? settings.quality : Number(args.quality)}).toFile(out);
          const meta = await sharp(out).metadata();
          return {
            ok: true, path: out, kind: text ? 'text' : 'image', text: text || null, position, opacity, angle,
            font_family: text ? family : null,
            overlay: {width: overlayWidth, height: overlayHeight, left: Math.max(0, left), top: Math.max(0, top)},
            width: meta.width, height: meta.height, format: meta.format, bytes: fileBytes(out), ms: Date.now() - started,
            verify: text ? t('plugin.media-studio.setup.if-font-cannot-render') : '',
          };
        }), scope: 'both',
    });

    registerM1(api);

    api.log('info', `已挂 11 个工具：2 个视频渲染、1 个媒体探测、4 个图片编辑、4 个 M1 后端工具；React 组件只走 Remotion）+ 回读 1（ffmpeg）+ 图片 4（sharp）；超时 ${settings.timeoutMs}ms`);
    return () => {
      // 每个渲染都是独立子进程，渲完就退；这里没有常驻句柄要放
    };
  },
};
