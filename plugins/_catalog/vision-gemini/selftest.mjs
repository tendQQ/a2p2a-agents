import assert from 'node:assert/strict';
import {mkdtemp, writeFile, truncate, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import plugin, {createHandlers} from './index.mjs';

const host = 'https://generativelanguage.googleapis.com';
const key = 'offline-test-placeholder';
const env = {SHEN_GEMINI_KEY: key};
const uri = `${host}/v1beta/files/mock1`;
const success = {candidates: [{content: {parts: [{text: '识别结果'}]}}], usageMetadata: {promptTokenCount: 42, candidatesTokenCount: 7}};
const meta = async () => ({video: true, audio: true, duration: 180});
const dir = await mkdtemp(join(tmpdir(), 'shen-gemini-selftest-'));
const mp4 = join(dir, 'test.mp4');
const audio = join(dir, 'test.m4a');
const large = join(dir, 'large.mp4');
const route = (fn = () => Response.json(success), opts = {}) => {
  const calls = [];
  const handlers = createHandlers({env, probe: meta, pollMs: 1, ...opts, fetcher: async (url, init) => {
    assert.equal(url.origin, host, 'mock must never be called for another origin');
    calls.push({url, init, body: typeof init.body === 'string' ? JSON.parse(init.body) : null});
    return fn(url, init);
  }});
  return {calls, ...handlers};
};
let fails = 0, count = 0;
const test = async (name, fn) => {
  ++count;
  try { await fn(); console.log(`PASS ${name}`); }
  catch (error) { ++fails; console.error(`FAIL ${name}\n${error.stack}`); }
};

try {
  await writeFile(mp4, 'fake video data, preserved byte-for-byte');
  await writeFile(audio, 'fake audio data');
  await writeFile(large, 'fake large media');
  // 16 MB raw is >20 MB after base64; force Files API without requiring a huge fixture.
  await truncate(large, 16_000_000);
  await test('three tools register on both sides, without key or network', async () => {
    const tools = [];
    await plugin.setup({registerTool: tool => tools.push(tool)});
    assert.deepEqual(tools.map(t => [t.name, t.scope]), [['video_understand', 'both'], ['audio_understand', 'both'], ['video_segment', 'both']]);
  });
  await test('video inline: model, query key, media+text, original bytes, 1fps and usage', async () => {
    const r = route();
    const result = await r.video_understand({path: mp4});
    assert.deepEqual(result, {ok: true, text: '识别结果', usage: {promptTokens: 42, completionTokens: 7, videoSeconds: 180}, model: 'gemini-2.5-flash'});
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].url.href, `${host}/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`);
    const [media, prompt] = r.calls[0].body.contents[0].parts;
    assert.equal(media.inline_data.mime_type, 'video/mp4');
    assert.equal(Buffer.from(media.inline_data.data, 'base64').toString(), 'fake video data, preserved byte-for-byte');
    assert.deepEqual(media.videoMetadata, {fps: 1});
    assert.match(prompt.text, /声音与配乐/);
  });
  await test('configured model and high=5fps', async () => {
    const r = route(undefined, {env: {...env, SHEN_GEMINI_MODEL: 'gemini-2.5-pro'}});
    assert.equal((await r.video_understand({path: mp4, question: 'what?', detail: 'high'})).model, 'gemini-2.5-pro');
    assert.equal(r.calls[0].url.href, `${host}/v1beta/models/gemini-2.5-pro:generateContent?key=${key}`);
    assert.deepEqual(r.calls[0].body.contents[0].parts[0].videoMetadata, {fps: 5});
  });
  await test('video segment: media Part has protobuf offsets; usage counts segment only', async () => {
    const r = route();
    const result = await r.video_segment({path: mp4, startSec: 12, endSec: 90.5, question: '片段内容？'});
    assert.equal(result.usage.videoSeconds, 78.5);
    const [media, prompt] = r.calls[0].body.contents[0].parts;
    assert.deepEqual(media.videoMetadata, {fps: 1, startOffset: '12s', endOffset: '90.5s'});
    assert.equal(prompt.text, '片段内容？');
  });
  await test('audio: standalone MIME and video audio-track prompt', async () => {
    const r = route();
    assert.equal((await r.audio_understand({path: audio})).usage.videoSeconds, 0);
    assert.equal((await r.audio_understand({path: mp4})).usage.videoSeconds, 180);
    assert.equal(r.calls[0].body.contents[0].parts[0].inline_data.mime_type, 'audio/mp4');
    assert.equal(r.calls[0].body.contents[0].parts[0].videoMetadata, undefined);
    assert.match(r.calls[0].body.contents[0].parts[1].text, /时间顺序/);
    assert.match(r.calls[1].body.contents[0].parts[1].text, /^只分析音轨/);
  });
  await test('missing key: exact error and zero requests for all three tools', async () => {
    const r = route(undefined, {env: {}});
    for (const name of ['video_understand', 'audio_understand', 'video_segment']) {
      assert.deepEqual(await r[name]({path: mp4}), {ok: false, error: '未配置 SHEN_GEMINI_KEY'});
    }
    assert.equal(r.calls.length, 0);
  });
  await test('duration guards: over 30 min requires explicit low or segment; >600s refused', async () => {
    const r = route(undefined, {probe: async () => ({video: true, audio: true, duration: 1800.01})});
    for (const args of [{path: mp4}, {path: mp4, detail: 'high'}]) assert.match((await r.video_understand(args)).error, /明确传 detail:'low'/);
    assert.match((await r.audio_understand({path: mp4})).error, /video_segment/);
    assert.match((await r.video_segment({path: mp4, startSec: 0, endSec: 601, question: '片段？'})).error, /超过 10 分钟/);
    assert.match((await r.video_segment({path: mp4, startSec: 1800, endSec: 1801, question: '片段？'})).error, /超过媒体时长/);
    assert.equal(r.calls.length, 0);
    assert.equal((await r.video_understand({path: mp4, detail: 'low'})).ok, true);
    assert.equal((await r.video_segment({path: mp4, startSec: 0, endSec: 600, question: '片段？'})).ok, true);
    assert.equal(r.calls[1].body.contents[0].parts[0].videoMetadata.startOffset, '0s');
  });
  const flow = (generate, poll = () => Response.json({name: 'files/mock1', uri, state: 'ACTIVE'})) => async (url, init) => {
    if (init.headers?.['X-Goog-Upload-Command'] === 'start') {
      assert.equal(init.headers['X-Goog-Upload-Header-Content-Length'], '16000000');
      return new Response(null, {headers: {'X-Goog-Upload-URL': `${host}/upload/v1beta/files?upload_id=mock`}});
    }
    if (init.headers?.['X-Goog-Upload-Command'] === 'upload, finalize') {
      assert.equal(init.duplex, 'half');
      assert.equal(init.headers['Content-Length'], '16000000');
      let bytes = 0;
      for await (const chunk of init.body) bytes += chunk.length;
      assert.equal(bytes, 16_000_000);
      return Response.json({file: {name: 'files/mock1', uri, state: 'PROCESSING'}});
    }
    if (url.pathname.startsWith('/v1beta/models/')) return generate(url, init);
    if (init.method === 'DELETE') return Response.json({});
    return poll(url, init);
  };
  await test('resumable stream, poll ACTIVE, fileData+text+offsets, immediate DELETE', async () => {
    const r = route(flow(() => Response.json(success)));
    assert.equal((await r.video_segment({path: large, startSec: 60, endSec: 90, question: '片段？'})).ok, true);
    assert.equal(r.calls.length, 5);
    assert.equal(r.calls[0].url.href, `${host}/upload/v1beta/files?key=${key}`);
    assert.deepEqual(r.calls[3].body.contents[0].parts, [
      {videoMetadata: {fps: 1, startOffset: '60s', endOffset: '90s'}, fileData: {mimeType: 'video/mp4', fileUri: uri}}, {text: '片段？'}]);
    assert.equal(r.calls[4].init.method, 'DELETE');
    assert.equal(r.calls[4].url.href, `${uri}?key=${key}`);
  });
  await test('HTTP failure: status/body capped and redacted; uploaded file still deleted', async () => {
    const r = route(flow(() => new Response(`bad key=${key} ${'x'.repeat(300)}`, {status: 429})));
    const result = await r.video_understand({path: large});
    assert.equal(result.ok, false);
    const label = 'Gemini 推理 HTTP 429: ';
    assert.ok(result.error.startsWith(label + 'bad key=[REDACTED]'));
    assert.equal(result.error.slice(label.length).length, 200);
    assert.equal(r.calls.at(-1).init.method, 'DELETE');
  });
  await test('cancelling an in-flight inference still uses a fresh DELETE signal', async () => {
    const controller = new AbortController();
    const r = route(flow((_url, init) => {
      controller.abort();
      init.signal.throwIfAborted();
    }));
    assert.equal((await r.video_understand({path: large}, {signal: controller.signal})).error, '已取消 Gemini 请求');
    assert.equal(r.calls.at(-1).init.method, 'DELETE');
    assert.equal(r.calls.at(-1).init.signal.aborted, false);
  });
  await test('unsafe upload URL rejected before sending file bytes', async () => {
    const r = route(() => new Response(null, {headers: {'X-Goog-Upload-URL': 'https://example.invalid/upload/v1beta/files'}}));
    assert.match((await r.video_understand({path: large})).error, /URL 不符合预期/);
    assert.equal(r.calls.length, 1);
  });
} finally {
  await rm(dir, {recursive: true, force: true});
}
console.log(`${count - fails}/${count} PASS${fails ? `; ${fails} FAIL` : ''}`);
process.exitCode = fails ? 1 : 0;
