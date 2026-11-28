import {t} from '../../src/i18n.mjs';
import {createReadStream, createWriteStream, existsSync} from 'node:fs';
import {mkdtemp, readFile, realpath, rm, stat} from 'node:fs/promises';
import {isAbsolute, extname, join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile, spawn} from 'node:child_process';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';

const exec = promisify(execFile);
const HOST = 'https://generativelanguage.googleapis.com';
const MODEL_DEFAULT = 'gemini-2.5-flash';
const INLINE_LIMIT = 20_000_000;
const FILE_LIMIT = 2_000_000_000;
const TOTAL_MS = 300_000;
const CLEANUP_MS = 10_000;
const FORMATS = {
  '.mp4': ['video/mp4', 'mov'], '.mov': ['video/mov', 'mov'],
  '.mkv': ['video/x-matroska', 'matroska'], '.webm': ['video/webm', 'matroska'],
  '.mp3': ['audio/mpeg', 'mp3'], '.wav': ['audio/wav', 'wav'], '.m4a': ['audio/mp4', 'mov'],
};
const VIDEO_QUESTION = '完整描述这段视频：画面内容、镜头变化、字幕/文字、声音与配乐，以及你注意到的任何异常';
const AUDIO_QUESTION = '这段音频里说了什么？按时间顺序列出内容，标出人声/音乐/音效各自出现的时间段';
const LONG_ERROR = t('plugin.vision-gemini.long-error.video-exceeds-minutes-use');
const fileNameRE = /^files\/[a-zA-Z0-9_-]+$/;

function executable(name) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const platform = process.platform === 'win32' ? 'win32-x64-msvc'
    : process.platform === 'darwin' ? `darwin-${process.arch}` : `linux-${process.arch}-gnu`;
  const bundled = fileURLToPath(new URL(`../media-studio/node_modules/@remotion/compositor-${platform}/${name}${suffix}`, import.meta.url));
  return existsSync(bundled) ? bundled : `${name}${suffix}`;
}

async function probeMedia(path, demuxer, signal) {
  try {
    const {stdout} = await exec(executable('ffprobe'), ['-v', 'error', '-protocol_whitelist', 'file',
      '-f', demuxer, '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', '-i', path],
      {signal, timeout: 15_000, windowsHide: true, maxBuffer: 128_000});
    const {format, streams} = JSON.parse(stdout);
    const duration = Number(format?.duration);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error(t('plugin.vision-gemini.probe-media.media-file-has-no'));
    return {duration, video: streams?.some(s => s.codec_type === 'video'), audio: streams?.some(s => s.codec_type === 'audio')};
  } catch (error) {
    if (signal.aborted) throw error;
    if (error.code === 'ENOENT') throw new Error(t('plugin.vision-gemini.probe-media.local-ffprobe-unavailable-duration'));
    throw new Error(t('plugin.vision-gemini.probe-media.duration-could-checked-before'));
  }
}

async function remuxMkv(path, target, signal) {
  const remuxSignal = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  let child;
  try {
    // Stream compressed tracks into a fragmented MP4 without re-encoding or dropping audio.
    child = spawn(executable('ffmpeg'), ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-f', 'matroska',
      '-i', path, '-map', '0:v', '-map', '0:a?', '-sn', '-dn', '-c', 'copy',
      '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1'],
      {signal: remuxSignal, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']});
    const exit = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}`)));
    });
    let bytes = 0;
    const limit = new Transform({transform(chunk, _encoding, done) {
      bytes += chunk.length;
      done(bytes > FILE_LIMIT ? new Error(t('plugin.vision-gemini.transform.remuxed-media-exceeds-gb')) : null, chunk);
    }});
    await Promise.all([exit, pipeline(child.stdout, limit, createWriteStream(target, {flags: 'wx'}), {signal: remuxSignal})]);
  } catch (error) {
    child?.kill();
    if (signal.aborted) throw error;
    if (error.code === 'ENOENT') throw new Error(t('plugin.vision-gemini.remux-mkv.local-ffmpeg-unavailable-mkv'));
    throw new Error(t('plugin.vision-gemini.remux-mkv.mkv-could-remuxed-into'));
  }
}

function keyUrl(path, key) {
  const url = new URL(path, HOST);
  url.searchParams.set('key', key);
  return url;
}
function serviceUrl(value, type) {
  const url = new URL(value);
  const matcher = type === 'upload' ? /^\/upload\/v1beta\/files(?:\/|$)/ : /^\/v1beta\/files\/[a-zA-Z0-9_-]+$/;
  if (url.origin !== HOST || url.username || url.password || !matcher.test(url.pathname)) {
    throw new Error(t('plugin.vision-gemini.service-url.gemini-returned-unexpected-type', {type: `${type}`}));
  }
  return url;
}
function redact(text, key) {
  return String(text).replaceAll(key, '[REDACTED]').replaceAll(encodeURIComponent(key), '[REDACTED]');
}
async function errorPreview(res, key) {
  const reader = res.body?.getReader();
  if (!reader) return t('plugin.vision-gemini.error-preview.empty-response');
  const utf8 = new TextDecoder();
  let text = '';
  try {
    while (text.length < 240 + key.length * 3) {
      const {value, done} = await reader.read();
      if (done) { text += utf8.decode(); break; }
      text += utf8.decode(value.subarray(0, 2048 + key.length * 3), {stream: true});
    }
  } finally { void reader.cancel().catch(() => {}); }
  return Array.from(redact(text, key)).slice(0, 200).join('') || t('plugin.vision-gemini.error-preview.empty-response');
}
async function request(fetcher, url, options, label, key) {
  const res = await fetcher(url, {...options, redirect: 'error'});
  if (!res.ok) {
    let preview;
    try { preview = await errorPreview(res, key); } catch { preview = t('plugin.vision-gemini.request.could-read-response-body'); }
    throw new Error(`${label} HTTP ${res.status}: ${preview}`);
  }
  return res;
}

async function upload(fetcher, key, path, size, mimeType, signal, remember, pollMs) {
  const start = await request(fetcher, keyUrl('/upload/v1beta/files', key), {
    method: 'POST', signal,
    headers: {'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': mimeType},
    body: JSON.stringify({file: {displayName: 'shen-vision-gemini'}}),
  }, t('plugin.vision-gemini.start.start-upload'), key);
  const uploadUrl = serviceUrl(start.headers.get('x-goog-upload-url'), 'upload');
  await start.body?.cancel();
  const stream = createReadStream(path, {start: 0, end: size - 1, signal});
  // If fetch rejects before consuming the body, don't let a later stream error escape the tool.
  stream.on('error', () => {});
  try {
    const response = await request(fetcher, uploadUrl, {
      method: 'POST', signal, duplex: 'half', body: stream,
      headers: {'Content-Length': String(size), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize'},
    }, t('plugin.vision-gemini.response.upload-media'), key);
    let {file} = await response.json();
    if (!fileNameRE.test(file?.name)) throw new Error(t('plugin.vision-gemini.upload.upload-succeeded-but-returned'));
    const name = file.name;
    remember(name);
    while (file.state === 'PROCESSING') {
      await wait(pollMs, undefined, {signal});
      file = await (await request(fetcher, keyUrl(`/v1beta/${name}`, key), {signal}, t('plugin.vision-gemini.upload.check-media-status'), key)).json();
    }
    if (file.state !== 'ACTIVE') throw new Error(t('plugin.vision-gemini.upload.gemini-could-process-media'));
    const uri = serviceUrl(file.uri, 'file');
    if (uri.pathname !== `/v1beta/${name}` || uri.search || uri.hash) throw new Error(t('plugin.vision-gemini.upload.gemini-returned-mismatched-file'));
    return uri.href;
  } finally { stream.destroy(); }
}

function checkTime(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9;
}
function offset(value) {
  // REST uses protobuf Duration: seconds plus `s`, optionally with a decimal fraction.
  return `${value.toFixed(9).replace(/\.?0+$/, '')}s`;
}
function localAbsolute(path) {
  return typeof path === 'string' && isAbsolute(path) && !path.includes('\0') && !/^[\\/]{2}/.test(path)
    && (process.platform !== 'win32' || /^[a-z]:[\\/][^:]*$/i.test(path));
}
async function validatedFile(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size === 0) throw new Error(t('plugin.vision-gemini.validated-file.path-must-point-nonempty'));
  if (info.size > FILE_LIMIT) throw new Error(t('plugin.vision-gemini.validated-file.file-exceeds-gb-was'));
  return info;
}
function getUsage(usage, videoSeconds) {
  return {promptTokens: usage?.promptTokenCount ?? null, completionTokens: usage?.candidatesTokenCount ?? null, videoSeconds};
}

export function createHandlers({fetcher = (...args) => globalThis.fetch(...args), env = process.env,
  probe = probeMedia, remux = remuxMkv, timeoutMs = TOTAL_MS, pollMs = 1000} = {}) {
  const run = mode => async (args = {}, context = {}) => {
    const key = env.SHEN_GEMINI_KEY?.trim();
    if (!key) return {ok: false, error: t('plugin.vision-gemini.run.shen-gemini-key-configured')};
    const model = env.SHEN_GEMINI_MODEL?.trim() || MODEL_DEFAULT;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) return {ok: false, error: t('plugin.vision-gemini.run.shen-gemini-model-must')};
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = context.signal ? AbortSignal.any([deadline, context.signal]) : deadline;
    const segment = mode === 'segment';
    const audio = mode === 'audio';
    let uploadedName, temp, result, videoSeconds = null, usage;
    try {
      if (!localAbsolute(args.path)) throw new Error(t('plugin.vision-gemini.run.path-must-absolute-local'));
      const ext = extname(args.path).toLowerCase();
      const format = Object.hasOwn(FORMATS, ext) ? FORMATS[ext] : null;
      if (!format || (!audio && !format[0].startsWith('video/'))) throw new Error(t('plugin.vision-gemini.run.unsupported-media-file-extension'));
      const video = format[0].startsWith('video/');
      let [mimeType, demuxer] = format;
      const detail = args.detail === undefined ? 'low' : args.detail;
      if (detail !== 'low' && detail !== 'high') throw new Error(t('plugin.vision-gemini.run.detail-must-low-high'));
      const {startSec, endSec} = args;
      if (segment && (!checkTime(startSec) || !checkTime(endSec) || endSec - startSec < 1e-9)) throw new Error(t('plugin.vision-gemini.run.start-sec-end-sec-must-valid'));
      if (segment && endSec - startSec > 600) throw new Error(t('plugin.vision-gemini.run.selected-segment-exceeds-minutes'));
      if (args.question !== undefined && typeof args.question !== 'string') throw new Error(t('plugin.vision-gemini.run.question-must-string'));
      const question = args.question?.trim() || (segment ? '' : audio ? AUDIO_QUESTION : VIDEO_QUESTION);
      if (!question) throw new Error(t('plugin.vision-gemini.run.video-segment-requires-question'));
      let path = await realpath(args.path);
      if (!localAbsolute(path)) throw new Error(t('plugin.vision-gemini.run.resolved-path-local-nothing'));
      let {size} = await validatedFile(path);
      const meta = await probe(path, demuxer, signal);
      if (video && !meta.video) throw new Error(t('plugin.vision-gemini.run.file-has-no-video'));
      if (audio && !meta.audio) throw new Error(t('plugin.vision-gemini.run.file-has-no-audio'));
      if (segment && endSec > meta.duration) throw new Error(t('plugin.vision-gemini.run.end-sec-exceeds-media-duration', {arg1: `${meta.duration}`}));
      if (video && !segment && meta.duration > 1800 && !(mode === 'video' && args.detail === 'low')) throw new Error(LONG_ERROR);
      videoSeconds = segment ? Number((endSec - startSec).toFixed(9)) : video ? meta.duration : 0;
      if (ext === '.mkv') {
        temp = await mkdtemp(join(tmpdir(), 'shen-gemini-'));
        const target = join(temp, 'media.mp4');
        await remux(path, target, signal);
        ({size} = await validatedFile(target));
        const converted = await probe(target, 'mov', signal);
        if (size >= FILE_LIMIT || !converted.video || (meta.audio && !converted.audio) || Math.abs(meta.duration - converted.duration) > 0.25) {
          throw new Error(t('plugin.vision-gemini.run.remuxed-mkv-failed-integrity'));
        }
        path = target;
        mimeType = 'video/mp4';
      }
      const text = audio && video ? `只分析音轨，不描述画面。\n${question}` : question;
      const media = video ? {videoMetadata: {fps: detail === 'high' ? 5 : 1,
        ...(segment ? {startOffset: offset(startSec), endOffset: offset(endSec)} : {})}} : {};
      const makeBody = part => JSON.stringify({contents: [{parts: [part, {text}]}]});
      const blankInline = makeBody({...media, inline_data: {mime_type: mimeType, data: ''}});
      signal.throwIfAborted();
      if (size <= INLINE_LIMIT && Buffer.byteLength(blankInline) + Math.ceil(size / 3) * 4 <= INLINE_LIMIT) {
        const buf = await readFile(path, {signal});
        if (buf.length !== size) throw new Error(t('plugin.vision-gemini.run.file-size-changed-during'));
        media.inline_data = {mime_type: mimeType, data: buf.toString('base64')};
      } else {
        const fileUri = await upload(fetcher, key, path, size, mimeType, signal, name => { uploadedName = name; }, pollMs);
        media.fileData = {mimeType, fileUri};
      }
      signal.throwIfAborted();
      const data = await (await request(fetcher, keyUrl(`/v1beta/models/${model}:generateContent`, key), {
        method: 'POST', signal, headers: {'Content-Type': 'application/json'}, body: makeBody(media),
      }, t('plugin.vision-gemini.data.gemini-inference'), key)).json();
      usage = getUsage(data.usageMetadata, videoSeconds);
      const first = data.candidates?.[0];
      const answer = first?.content?.parts?.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('\n');
      if (!answer?.trim()) throw new Error(t('plugin.vision-gemini.run.gemini-returned-no-readable', {arg1: `${data.promptFeedback?.blockReason || first?.finishReason || t('plugin.vision-gemini.run.no-candidate')}`}));
      result = {ok: true, text: redact(answer, key), usage, model};
    } catch (error) {
      const msg = context.signal?.aborted ? t('plugin.vision-gemini.msg.gemini-request-canceled')
        : deadline.aborted ? t('plugin.vision-gemini.msg.gemini-upload-inference-timed') : error?.message || error;
      result = {ok: false, error: redact(msg, key), model, ...(usage ? {usage} : {})};
    } finally {
      if (uploadedName) {
        try {
          await request(fetcher, keyUrl(`/v1beta/${uploadedName}`, key), {
            method: 'DELETE', signal: AbortSignal.timeout(CLEANUP_MS),
          }, t('plugin.vision-gemini.run.delete-temporary-gemini-file'), key);
        } catch (error) {
          result.cleanupWarning = t('plugin.vision-gemini.run.could-confirm-deletion-uploaded-name', {uploadedName: `${uploadedName}`, arg2: `${redact(error?.message || error, key)}`});
        }
      }
      if (temp) {
        try { await rm(temp, {recursive: true, force: true}); }
        catch { result.localCleanupWarning = t('plugin.vision-gemini.run.could-remove-local-temporary', {temp: `${temp}`}); }
      }
    }
    return result;
  };
  return {video_understand: run('video'), audio_understand: run('audio'), video_segment: run('segment')};
}

export default {
  setup(api) {
    const handlers = createHandlers();
    const path = {type: 'string', description: '本机文件绝对路径；会将媒体上传至 Google'};
    const question = {type: 'string'};
    const definitions = [
      ['video_understand', t('plugin.vision-gemini.definitions.analyze-video-audio-native'),
        {path, question, detail: {type: 'string', enum: ['low', 'high'], description: 'low=1fps，high=5fps 且更贵'}}, ['path']],
      ['audio_understand', t('plugin.vision-gemini.definitions.analyze-audio-file-video'), {path, question}, ['path']],
      ['video_segment', t('plugin.vision-gemini.definitions.analyze-only-specified-video'),
        {path, startSec: {type: 'number'}, endSec: {type: 'number'}, question}, ['path', 'startSec', 'endSec', 'question']],
    ];
    for (const [name, description, properties, required] of definitions) {
      api.registerTool({name, description, scope: 'both', parameters: {type: 'object', properties, required}, execute: handlers[name]});
    }
  },
};
