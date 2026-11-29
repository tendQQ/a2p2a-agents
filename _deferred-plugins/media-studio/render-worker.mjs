/**
 * media-studio 的渲染 worker：**一个渲染一个进程**。
 *
 * 为什么必须另起进程（不是洁癖，是本机实测的硬约束）：
 *   Remotion 出片时先把自己的 ffmpeg 指到 os.tmpdir() 下的 react-motion-render-XXXX 目录里的
 *   pre-encode.mp4（临时工作目录），
 *   而本机 ffmpeg **写 %TEMP% 会 Permission denied**（node 能写、ffmpeg 不能——同一个坑
 *   在旧版中已遇到）。父进程把这个 worker 的 TEMP/TMP 指到工作区内的可写目录就解决了。
 *   TEMP 是进程级环境变量：如果在本进程里改，宿主里别的工具并发 spawn 的子进程也会继承它，
 *   而那个目录渲完是要删的 —— 所以只能隔离到子进程。
 *
 * 协议：argv[2] = 一个 JSON 任务文件的路径；stdout 最后一行打印 `{ok,result|error}`。
 */
import {copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {remotionBinaries} from './remotion-runtime.mjs';

const jobFile = process.argv[2];
const job = JSON.parse(readFileSync(jobFile, 'utf8'));

const emit = payload => process.stdout.write(`${JSON.stringify(payload)}\n`);

try {
  const binariesDirectory = remotionBinaries(join(tmpdir(), 'remotion-native'));
  const {bundle} = await import('@remotion/bundler');
  const renderer = await import('@remotion/renderer');

  // ── bundle（带磁盘 stamp：源没变就直接用现成的 bundle 目录） ────────────────
  let serveUrl = job.serveUrlOutDir;
  let bundleMs = 0;
  let cached = Boolean(job.skipBundle);
  if (!job.skipBundle) {
    const started = Date.now();
    serveUrl = await bundle({
      entryPoint: job.entryPoint,
      outDir: job.serveUrlOutDir,
      ...(job.publicDir ? {publicDir: job.publicDir} : {}),
      onProgress: () => {},
      // 用户组件在自己的工程里 import 'remotion'：把插件的 node_modules 加进解析根，
      // 用户不用在自己目录里再装一份 React/Remotion（spike 实测）。
      webpackOverride: config => ({...config, resolve: {...config.resolve, modules: [job.nodeModules, 'node_modules']}}),
      // 我们的包装入口只做副作用 import，registerRoot 在被导入的入口里 —— 这条警告按设计关掉
      ignoreRegisterRootWarning: job.wrapperEntry === true,
    });
    bundleMs = Date.now() - started;
    if (job.stampFile) writeFileSync(job.stampFile, job.stamp || '', 'utf8');
  }

  // ── 素材进 bundle 的 public/<runId>/（浏览器读不了 file://） ────────────────
  const copied = [];
  for (const asset of job.assets || []) {
    const target = join(serveUrl, 'public', asset.name);
    mkdirSync(join(serveUrl, 'public', asset.name.split('/').slice(0, -1).join('/')), {recursive: true});
    copyFileSync(asset.from, target);
    copied.push(asset.name);
  }

  // ── 选 composition（规格由 inputProps + calculateMetadata 现算） ────────────
  const selectStart = Date.now();
  const composition = await renderer.selectComposition({
    serveUrl, id: job.compositionId, inputProps: job.inputProps,
    binariesDirectory, browserExecutable: job.browserExecutable, chromeMode: 'chrome-for-testing',
  });
  const selectMs = Date.now() - selectStart;
  if (Number.isInteger(job.width)) composition.width = job.width;
  if (Number.isInteger(job.height)) composition.height = job.height;
  if (Number.isInteger(job.fps)) composition.fps = job.fps;
  if (Number.isFinite(job.durationSeconds)) {
    composition.durationInFrames = Math.max(1, Math.round(job.durationSeconds * composition.fps));
  }

  const started = Date.now();
  await renderer.renderMedia({
    composition, serveUrl, codec: 'h264', outputLocation: job.out, inputProps: job.inputProps,
    binariesDirectory, browserExecutable: job.browserExecutable, chromeMode: 'chrome-for-testing',
    crf: job.crf, x264Preset: job.x264Preset, pixelFormat: 'yuv420p',
    ...(job.concurrency > 0 ? {concurrency: job.concurrency} : {}),
    timeoutInMilliseconds: job.timeoutMs, overwrite: true, logLevel: 'error', muted: true, enforceAudioTrack: false,
  });
  const renderMs = Date.now() - started;

  emit({
    ok: true,
    result: {
      bundleMs, bundleCached: cached, compositionMs: selectMs, renderMs, assets: copied.length,
      frames: composition.durationInFrames, width: composition.width, height: composition.height,
      fps: composition.fps, perFrameMs: Number((renderMs / Math.max(1, composition.durationInFrames)).toFixed(1)),
    },
  });
} catch (error) {
  emit({ok: false, error: String(error?.message || error).slice(0, 1200)});
  process.exitCode = 1;
} finally {
  try { rmSync(jobFile, {force: true}); } catch { /* ignore */ }
}

// 没用的 import 提示：existsSync/statSync 只在某些分支用到，避免 tree-shake 噪音
void existsSync;
void statSync;
