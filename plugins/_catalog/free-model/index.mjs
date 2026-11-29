// Kilo integration based on dsh-our-free-model v2.9.2 by Ebony-Vinyl (MIT).
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {atomicJson} from 'a2p2a-agents/host';

const ID = 'free-model';
const MODEL = 'kilo-auto/free';
const ENDPOINT = 'https://ai-gateway.kilo.ai/api/v1/chat/completions';
const ENV = 'SHEN_KEY_FREE_MODEL_KILO_PLUGIN';
const LOCAL_MARKER = 'configured-by-free-model';
const ROW = Object.freeze({
  id: ID,
  label: 'Kilo Auto Free (text only)',
  baseURL: 'http://127.0.0.1:0/v1',
  model: MODEL,
  apiKeyEnv: ENV,
  vision: false,
  contextWindow: 256000,
  maxTokens: 8192,
  reasoningEffort: 'off',
  reasoningEfforts: false,
  note: 'Managed by free-model (Kilo public gateway). Do not edit this entry.',
});
const MAX_DURATION_MS = 90_000;
const MAX_SSE_BYTES = 8 * 1024 * 1024;
const MAX_EVENT_CHARS = 1024 * 1024;

function readRegistry(file) {
  let source;
  try {
    source = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {version: 1, items: [], frontend: '', backend: ''};
    throw error;
  }
  const registry = JSON.parse(source.replace(/^\uFEFF/, ''));
  if (registry?.version !== 1 || !Array.isArray(registry.items)) {
    throw new Error('Unsupported models.json format. The existing model list was left alone.');
  }
  return registry;
}

function inputMessages(messages) {
  const out = [];
  for (const {role, content} of messages) {
    if (!['system', 'developer', 'user', 'assistant'].includes(role)) {
      throw Object.assign(new Error('Kilo free supports text chats only. Start a new chat without tool history.'), {code: 'INVALID_REQUEST'});
    }
    const parts = [];
    for (const part of content) {
      if (part.type === 'text') parts.push(part.text);
      else if (part.type !== 'reasoning') {
        throw Object.assign(new Error('Kilo free cannot send attachments or tool history. Start a new text chat.'), {code: 'INVALID_REQUEST'});
      }
    }
    if (parts.length) out.push({role: role === 'developer' ? 'system' : role, content: parts.join('\n')});
  }
  return out;
}

// Parse complete SSE events across UTF-8 splits, CRLF, data lines and queue comments.
async function* sseData(body) {
  const decoder = new TextDecoder();
  let pending = '';
  let lines = [];
  let eventChars = 0;
  let totalBytes = 0;
  for await (const bytes of body) {
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_SSE_BYTES) throw new Error('Kilo SSE response exceeded 8 MiB.');
    pending += decoder.decode(bytes, {stream: true});
    let start = 0;
    for (let end = pending.indexOf('\n'); end !== -1; end = pending.indexOf('\n', start)) {
      const line = pending.slice(start, end).replace(/\r$/, '');
      start = end + 1;
      if (!line) {
        const payload = lines.join('\n');
        lines = [];
        eventChars = 0;
        if (payload) yield payload;
      } else if (line.startsWith('data:')) {
        eventChars += line.length;
        if (eventChars > MAX_EVENT_CHARS) throw new Error('Kilo SSE event exceeded 1 MiB.');
        lines.push(line.slice(5).replace(/^ /, ''));
      }
    }
    pending = pending.slice(start);
    if (pending.length > MAX_EVENT_CHARS) throw new Error('Kilo SSE line exceeded 1 MiB.');
  }
}

function httpFailure(status) {
  if (status === 401 || status === 403) return ['AUTH', 'anonymous access was denied'];
  if (status === 404) return ['INVALID_REQUEST', 'the endpoint or model is unavailable'];
  if (status === 429) return ['RATE_LIMIT', 'the free gateway rate limit was reached'];
  if (status >= 500) return ['SERVER', 'the gateway returned a server error'];
  return ['INVALID_REQUEST', 'the gateway rejected the request'];
}

function failure(code, message, aborted = false) {
  return {type: 'finish', reason: {kind: aborted ? 'aborted' : 'error', failure: {code, message}}};
}

async function* kiloStream(options, lifetime) {
  const deadline = AbortSignal.timeout(MAX_DURATION_MS);
  const signals = [lifetime, deadline];
  if (options.signal) signals.push(options.signal);
  const signal = AbortSignal.any(signals);
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: {'Content-Type': 'application/json', Accept: 'text/event-stream'},
      body: JSON.stringify({model: MODEL, messages: inputMessages(options.messages), stream: true, max_tokens: ROW.maxTokens}),
      signal,
    });
    if (!response.ok) {
      const [code, detail] = httpFailure(response.status);
      await response.body?.cancel();
      yield failure(code, `Kilo HTTP ${response.status}: ${detail}.`);
      return;
    }
    if (!response.body || !/^text\/event-stream(?:\s*;|\s*$)/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel();
      yield failure('INVALID_RESPONSE', `Kilo HTTP ${response.status} did not return SSE.`);
      return;
    }
    let text = '';
    let usage;
    let finish;
    let done = false;
    for await (const data of sseData(response.body)) {
      if (data === '[DONE]') {
        done = true;
        break;
      }
      let frame;
      try { frame = JSON.parse(data); }
      catch { throw new Error('Kilo sent an invalid SSE JSON event.'); }
      if (frame?.error) {
        const status = Number(frame.error.code);
        const [code, detail] = httpFailure(status);
        yield failure(code, `Kilo SSE error${Number.isInteger(status) ? ` ${status}` : ''}: ${detail}.`);
        return;
      }
      const choice = frame?.choices?.[0];
      if (choice?.delta?.tool_calls?.length || choice?.delta?.function_call) {
        yield failure('INVALID_RESPONSE', 'Kilo returned an unsupported tool call.');
        return;
      }
      const delta = choice?.delta?.content;
      if (typeof delta === 'string' && delta.length) {
        if (!text) yield {type: 'block-start', index: 0, blockType: 'text'};
        text += delta;
        yield {type: 'text-delta', index: 0, text: delta};
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (frame?.usage) usage = frame.usage;
    }
    if (!done || !finish) {
      yield failure('TRANSPORT', 'Kilo SSE ended before its completion markers.');
      return;
    }
    if (!['stop', 'length'].includes(finish)) {
      yield failure('INVALID_RESPONSE', 'Kilo did not finish with a text completion.');
      return;
    }
    if (!text.trim()) {
      yield failure('EMPTY_RESPONSE', 'Kilo finished without visible text.');
      return;
    }
    yield {type: 'block-end', index: 0, block: {type: 'text', text}};
    if ([usage?.prompt_tokens, usage?.completion_tokens, usage?.total_tokens].every(Number.isFinite)) {
      yield {type: 'usage', usage: {inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens, totalTokens: usage.total_tokens}};
    }
    yield {type: 'finish', reason: {kind: finish === 'length' ? 'max-tokens' : 'stop'}};
  } catch (error) {
    if (lifetime.aborted || options.signal?.aborted) yield failure('ABORTED', 'Kilo request cancelled.', true);
    else if (deadline.aborted) yield failure('TIMEOUT', 'Kilo request timed out after 90 seconds.');
    else if (error.code === 'INVALID_REQUEST') yield failure(error.code, error.message);
    else if (error instanceof TypeError) yield failure('TRANSPORT', 'Kilo gateway connection failed or was interrupted.');
    else yield failure('INVALID_RESPONSE', error.message);
  }
}

export async function setup(api) {
  if (api.core.version !== '0.2.0') throw new Error('free-model requires the a2p2a-agents 0.2.0 plugin host.');
  const host = dirname(import.meta.resolve('a2p2a-agents/host'));
  const {loadRegistry} = await import(`${host}/models.mjs`);
  const {pluginRow} = await import(`${host}/plugins/store.mjs`);
  const file = join(api.home, 'models.json');
  const selectionFile = join(api.dataDir, 'previous-models.json');
  const registry = readRegistry(file);
  const current = registry.items.filter(item => item?.id === ID);
  if (current.length > 1 || (current.length === 1 && !isDeepStrictEqual(current[0], ROW))) {
    throw new Error(`Model id ${ID} is already in use or was edited. The existing entry was left alone.`);
  }
  if (loadRegistry(api.home).items.some(item => item.id !== ID && item.apiKeyEnv === ENV)) {
    throw new Error(`Environment name ${ENV} is already used by another model.`);
  }

  const lifetime = new AbortController();
  const markerBefore = process.env[ENV];
  const needsMarker = !markerBefore;
  let detach;
  const attach = kernel => {
    if (!kernel || detach) return;
    if (typeof kernel.ctx?.on !== 'function' || !kernel.ctx.llm) throw new Error('Cordis llm/stream is unavailable.');
    detach = kernel.ctx.on('llm/stream', (options, next) => {
      if (options.provider !== ID || options.model !== MODEL) return next();
      // Recheck ownership at the point of egress. An edited/replaced entry must never be routed to Kilo.
      if (!isDeepStrictEqual(readRegistry(file).items.find(item => item?.id === ID), ROW)) return next();
      return kiloStream(options, lifetime.signal);
    });
  };

  try {
    attach(api.core.kernel);
    api.registerToolFactory(({core}) => {
      attach(core.kernel);
      return [];
    });
    if (!current.length) {
      atomicJson(selectionFile, {frontend: registry.frontend, backend: registry.backend});
      registry.items.push({...ROW});
      if (!registry.frontend) registry.frontend = ID;
      if (!registry.backend) registry.backend = ID;
      atomicJson(file, registry);
    }
    if (needsMarker) process.env[ENV] = LOCAL_MARKER;
  } catch (error) {
    detach?.();
    throw error;
  }

  return async () => {
    lifetime.abort();
    detach?.();
    if (needsMarker && process.env[ENV] === LOCAL_MARKER) {
      if (markerBefore === undefined) delete process.env[ENV];
      else process.env[ENV] = markerBefore;
    }
    if (pluginRow(api.home, ID)?.enabled !== false) return;

    const latest = readRegistry(file);
    const owned = latest.items.find(item => item?.id === ID);
    if (!isDeepStrictEqual(owned, ROW)) return;
    let previous = {};
    try { previous = JSON.parse(readFileSync(selectionFile, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') api.log('warn', 'Previous model selections could not be read.'); }
    latest.items = latest.items.filter(item => item !== owned);
    for (const role of ['frontend', 'backend']) {
      if (latest[role] !== ID) continue;
      const suggested = previous?.[role];
      latest[role] = latest.items.find(item => item?.id === suggested)?.id ?? latest.items.find(item => item?.id)?.id ?? '';
    }
    atomicJson(file, latest);
    const kernel = api.core.kernel;
    if (kernel?.routes().some(route => route.route === ID)) await kernel.reloadModels(loadRegistry(api.home).items);
  };
}
