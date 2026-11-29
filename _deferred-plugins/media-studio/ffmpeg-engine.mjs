/**
 * ffmpeg 快路径：纯文字卡。
 *
 * 为什么单开一个文件：Remotion 那条路每帧都要过一遍浏览器，静态文字卡
 * 实测慢 29–35 倍（3 秒文字卡 12,133 ms vs 415 ms）。静态画面 ffmpeg 一次滤镜就出片，
 * 所以 media_* 的视频工具按输入类型分流（见 index.mjs 的 pickEngine）。
 *
 * 这里的核心逻辑**整段来自 plugins/_deprecated/code-video/index.mjs**（旧插件只读不改，
 * 所以是复制进来，不是 import：`_deprecated` 里的相对 import 少一层，原地加载不成立）。
 * 原样保真的几条实测结论：
 *   · 中文走 drawtext + 显式 fontfile；盘符冒号必须转义成 `C\:/`；
 *   · 文案走 textfile + expansion=none（内联转义本机会吃单引号，textfile 的内容也会被
 *     文本展开，`%` 不关展开会报 "Stray %"）；
 *   · 临时目录放**输出文件旁边**（工作区内）：本机 ffmpeg.exe 写 %TEMP% 是 Permission denied，
 *     而 node 写同样的路径成功——所以 cwd 也得指到这里，textfile 才写得进去读得出来；
 *   · 字体不对时 ffmpeg **仍然 exit 0**、画面全是方块 → 出片后必须抽帧 OCR，工具里只保证
 *     "用的是真存在的字体文件"并把用了哪个字体报回去。
 *
 * 编码参数与旧插件一致（libx264 / yuv420p / faststart），crf+preset 提到插件的 config 里。
 */
import {t} from '../../src/i18n.mjs';
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {runChild} from '../../src/plugin-guard.mjs';
import {requireFfmpeg} from './ffmpeg-runtime.mjs';

/** ffmpeg 滤镜里写盘符路径：反斜杠统一成 `/`，冒号转义（否则被当选项分隔符）。 */
export function escapeFilterPath(file) {
  return String(file).replace(/\\/g, '/').replace(/:/g, '\\:');
}

/**
 * CSS 写法的颜色 → ffmpeg 滤镜认的写法。
 * 认不出就返回 null（**不抛**）：由调用方决定是报错还是改走 Remotion
 * （`rgb()/hsl()` 这类 ffmpeg 滤镜确实不认，硬转要自己写解析，不值得）。
 */
export function toFfmpegColor(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^0x[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(text)) return `0x${text.slice(1)}`.toLowerCase();
  if (/^[a-z]+$/i.test(text)) return text;
  return null;
}

/** 工作区内的临时目录（**不能放 %TEMP%**：本机 ffmpeg 写不进去）。 */
function makeTempNear(outputDir, name) {
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return join(outputDir, `.media-ffmpeg-tmp-${name}-${stamp}`);
}

/**
 * ffmpeg 失败时把话说全。
 * 本机实测：ffmpeg.exe 对某些目录（%TEMP%、以及部分工作区目录）写文件是 Permission denied，
 * 而同一个进程用 node 写同样的路径却成功 —— 这条提示必须带上"换目录"，不然下一个人会查代码。
 */
function ffmpegFailure(result) {
  const stderr = String(result.stderr || '').trim();
  const permission = /Permission denied|Error opening output/i.test(stderr);
  const hint = permission
    ? t('plugin.media-studio.ffmpeg-engine.hint.ffmpeg-could-write-output')
    : '';
  return new Error(t('plugin.media-studio.ffmpeg-engine.ffmpeg-failure.ffmpeg-failed-exit-code', {arg1: `${result.code}`, arg2: `${stderr.slice(-600) || t('plugin.media-studio.ffmpeg-engine.ffmpeg-failure.no-output')}`, hint: `${hint}`}));
}

function encodeArgs({fps, crf, preset}) {
  return ['-c:v', 'libx264', '-preset', String(preset || 'veryfast'), '-crf', String(crf ?? 20),
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', String(fps)];
}

/**
 * 纯文字卡：每页一条 lavfi 色块 + drawtext（主标题 / 可选副标题），页首页尾整帧淡入淡出，
 * 全部 concat 成一条。与旧 code-video 的 video_from_text 逐条同义。
 *
 * slides 必须是**已归一化**的 `{text, subtitle, seconds, background}`（校验在 index.mjs 里做，
 * 一条都不在这里重复，免得两边口径漂）。
 */
export async function renderTextCardFfmpeg({
  ffmpeg = requireFfmpeg(), font, slides, out, fps, width, height, fontSize, color, defaultBackground,
  crf, preset, timeoutMs, signal,
}) {
  if (!font) {
    throw new Error(t('plugin.media-studio.ffmpeg-engine.render-text-card-ffmpeg.no-font-han-glyphs') +
      t('plugin.media-studio.ffmpeg-engine.render-text-card-ffmpeg.set-plugin-config-font-file'));
  }
  const titleColor = toFfmpegColor(color) || 'white';
  const temp = makeTempNear(dirname(out), 'text');
  mkdirSync(temp, {recursive: true});
  try {
    const inputs = [];
    const chains = [];
    slides.forEach((slide, index) => {
      // 文案落成 textfile：内联转义在本机会吃掉单引号（实测），textfile 才稳。
      writeFileSync(join(temp, `t${index}.txt`), slide.text, 'utf8');
      const background = toFfmpegColor(slide.background) || toFfmpegColor(defaultBackground) || '0x14213d';
      inputs.push('-f', 'lavfi', '-i', `color=c=${background}:s=${width}x${height}:d=${slide.seconds}:r=${fps}`);
      const filters = [];
      const titleY = slide.subtitle ? '(h-text_h)/2-60' : '(h-text_h)/2';
      filters.push(`drawtext=fontfile='${escapeFilterPath(font)}':textfile='t${index}.txt':expansion=none:` +
        `fontcolor=${titleColor}:fontsize=${fontSize}:x=(w-text_w)/2:y=${titleY}`);
      if (slide.subtitle) {
        writeFileSync(join(temp, `s${index}.txt`), slide.subtitle, 'utf8');
        filters.push(`drawtext=fontfile='${escapeFilterPath(font)}':textfile='s${index}.txt':expansion=none:` +
          `fontcolor=0xB4C8E6:fontsize=${Math.max(12, Math.round(fontSize * 0.45))}:x=(w-text_w)/2:y=h/2+40`);
      }
      if (slide.seconds > 0.8) {
        const fadeOut = (slide.seconds - 0.4).toFixed(3);
        filters.push('fade=t=in:st=0:d=0.4', `fade=t=out:st=${fadeOut}:d=0.4`);
      }
      chains.push(`[${index}:v]${filters.join(',')}[v${index}]`);
    });
    const concat = slides.map((_, index) => `[v${index}]`).join('') + `concat=n=${slides.length}:v=1:a=0[v]`;
    const result = await runChild(ffmpeg, [
      '-y', '-v', 'error', ...inputs,
      '-filter_complex', [...chains, concat].join(';'), '-map', '[v]',
      ...encodeArgs({fps, crf, preset}),
      out,
    ], {cwd: temp, timeoutMs, signal});
    if (result.cancelled) throw new Error(t('plugin.media-studio.ffmpeg-engine.render-text-card-ffmpeg.render-canceled-partial-output'));
    if (result.timedOut) throw new Error(t('plugin.media-studio.ffmpeg-engine.render-text-card-ffmpeg.ffmpeg-render-timed-out', {timeoutMs: `${timeoutMs}`, arg2: `${slides.length}`}));
    if (result.code !== 0) throw ffmpegFailure(result);
    return {ms: result.ms, pipeline: 'ffmpeg drawtext + concat', font};
  } finally {
    try { rmSync(temp, {recursive: true, force: true}); } catch { /* ignore */ }
  }
}
