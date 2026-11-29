import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {TextDecoder} from 'node:util';

const versions = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07']);
const maxFrameBytes = 16 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', {fatal:true});
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = id => typeof id === 'string' || Number.isSafeInteger(id);

export class StdioMcpClient {
 #child;
 #exit;
 #reading = [];
 #bytes = 0;
 #pending = new Map();
 #id = 0;
 #failure;
 #closing;
 #init;
 #onChanged;
 #onWire;
 #exitStatus;

 constructor({onChanged, onWire} = {}) {
  this.#onChanged = onChanged;
  this.#onWire = onWire;
 }

 async connect({command, args = [], cwd, env, timeout = 60000}) {
  if (this.#child || this.#failure) throw Error('MCP client can only connect once');
  const child = spawn(command, args, {cwd:cwd || undefined, env, stdio:['pipe','pipe','pipe'], windowsHide:true});
  this.#child = child;
  child.stderr.resume(); // keep stderr separate from protocol and avoid exposing secrets in logs
  child.stdout.on('data', chunk => this.#receive(chunk));
  this.#exit = new Promise(resolve => child.once('close', (code, signal) => {
   this.#exitStatus = {code, signal};
   resolve();
   this.#fail(Error(`MCP process exited (${signal ?? code})`));
   this.onclose?.(this.#failure);
  }));
  child.on('error', error => this.#fail(Error(`MCP process: ${error.message}`, {cause:error})));
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', error => this.#fail(error));
  this.#init = await this.request('initialize', {
   protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name:'dsh-mcp-client', version:'0.0.1'}
  }, {timeout});
  if (!isObject(this.#init) || !versions.has(this.#init.protocolVersion) || !isObject(this.#init.capabilities) ||
      !isObject(this.#init.serverInfo) || typeof this.#init.serverInfo.name !== 'string' ||
      typeof this.#init.serverInfo.version !== 'string' ||
      (this.#init.instructions !== undefined && typeof this.#init.instructions !== 'string')) {
   throw Error('Invalid MCP initialize reply or unsupported protocol version');
  }
  this.#send({method:'notifications/initialized'});
 }

 getServerCapabilities() { return this.#init?.capabilities; }
 getInstructions() { return this.#init?.instructions; }

 async listTools(_params, {timeout = 60000} = {}) {
  const tools = [];
  const cursors = new Set();
  const deadline = Date.now() + timeout;
  let cursor;
  do {
   const result = await this.request('tools/list', cursor === undefined ? undefined : {cursor}, {timeout:Math.max(1,deadline-Date.now())});
   if (Date.now() >= deadline) throw Error(`MCP tools/list timed out after ${timeout} ms`);
   if (!isObject(result) || !Array.isArray(result.tools) || result.tools.some(tool => !isObject(tool) ||
       typeof tool.name !== 'string' || !tool.name || !isObject(tool.inputSchema) || tool.inputSchema.type !== 'object' ||
       (tool.description !== undefined && typeof tool.description !== 'string'))) throw Error('Invalid MCP tools/list result');
   for (const tool of result.tools) tools.push(tool);
   cursor = result.nextCursor;
   if (cursor !== undefined) {
    if (typeof cursor !== 'string' || cursors.has(cursor) || cursors.size >= 1000) throw Error('Invalid or repeated MCP tools/list cursor');
    cursors.add(cursor);
   }
  } while (cursor !== undefined);
  return {tools};
 }

 callTool(params, options) { return this.request('tools/call', params, options); }
 listResources(params, options) { return this.request('resources/list', params, options); }
 listResourceTemplates(params, options) { return this.request('resources/templates/list', params, options); }
 readResource(params, options) { return this.request('resources/read', params, options); }

 request(method, params, {timeout = 60000, signal} = {}) {
  if (this.#failure) return Promise.reject(this.#failure);
  if (signal?.aborted) return Promise.reject(signal.reason);
  const id = ++this.#id;
  const ms = Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 2147483647) : 60000;
  return new Promise((resolve, reject) => {
   const finish = (error, result) => {
    if (!this.#pending.delete(id)) return;
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    if (error !== undefined) reject(error); else resolve(result);
   };
   const abort = error => {
    finish(error);
    if (method !== 'initialize') {
     try { this.#send({method:'notifications/cancelled', params:{requestId:id, reason:String(error)}}); } catch {}
    }
   };
   const cancel = () => abort(signal.reason ?? Error(`MCP ${method} canceled`));
   const timer = setTimeout(() => abort(Error(`MCP ${method} timed out after ${ms} ms`)), ms);
   this.#pending.set(id, finish);
   signal?.addEventListener('abort', cancel, {once:true});
   try { this.#send({id, method, ...(params === undefined ? {} : {params})}); }
   catch (error) { finish(error); }
  });
 }

 #send(message) {
  if (this.#failure) throw this.#failure;
  if (!this.#child?.stdin.writable) throw Error('MCP process input is closed');
  const line = JSON.stringify({jsonrpc:'2.0', ...message});
  this.#onWire?.('>', line);
  this.#child.stdin.write(line+'\n');
 }

 #receive(chunk) {
  if (this.#failure) return;
  try {
   for (let start = 0; start < chunk.length;) {
    const newline = chunk.indexOf(10, start);
    const end = newline < 0 ? chunk.length : newline;
    this.#bytes += end - start;
    if (this.#bytes > maxFrameBytes) throw Error('MCP JSON-RPC frame exceeds size limit');
    this.#reading.push(chunk.subarray(start, end));
    if (newline < 0) break;
    const line = decoder.decode(Buffer.concat(this.#reading, this.#bytes)).trim();
    this.#reading = [];
    this.#bytes = 0;
    if (line) this.#handle(line);
    start = end + 1;
   }
  } catch (error) { this.#fail(error); void this.close().catch(() => {}); }
 }

 #handle(line) {
  this.#onWire?.('<', line);
  let msg;
  try { msg = JSON.parse(line); }
  catch (cause) { throw Error('Invalid JSON from MCP process', {cause}); }
  if (!isObject(msg) || msg.jsonrpc !== '2.0' || (Object.hasOwn(msg, 'id') && !validId(msg.id))) throw Error('Invalid MCP JSON-RPC envelope');
  if (typeof msg.method === 'string') {
   if (Object.hasOwn(msg, 'id')) {
    this.#send(msg.method === 'ping' ? {id:msg.id,result:{}} : {id:msg.id,error:{code:-32601,message:'Method not found'}});
   } else if (msg.method === 'notifications/tools/list_changed') {
    this.#onChanged?.();
   }
   return;
  }
  const hasResult = Object.hasOwn(msg,'result'), hasError = Object.hasOwn(msg,'error');
  if (!validId(msg.id) || hasResult === hasError || (hasError && (!isObject(msg.error) ||
      !Number.isInteger(msg.error.code) || typeof msg.error.message !== 'string'))) throw Error('Invalid MCP JSON-RPC response');
  if (hasError) this.#pending.get(msg.id)?.(Object.assign(Error(msg.error.message), {code:msg.error.code, data:msg.error.data}));
  else this.#pending.get(msg.id)?.(undefined, msg.result);
 }

 #fail(error) {
  if (this.#failure) return;
  this.#failure = error;
  this.#reading = [];
  this.#bytes = 0;
  for (const finish of this.#pending.values()) finish(error);
 }

 close() {
  return this.#closing ??= Promise.resolve().then(async () => {
   this.#fail(Error('MCP client closed'));
   if (!this.#child || this.#exitStatus) return;
   this.#child.stdin.end();
   for (const signal of ['SIGTERM','SIGKILL']) {
    await Promise.race([this.#exit, delay(500, undefined, {ref:false})]);
    if (this.#exitStatus) return;
    this.#child.kill(signal);
   }
   await Promise.race([this.#exit, delay(1500, undefined, {ref:false})]);
   if (!this.#exitStatus) throw Error('MCP subprocess closure could not be confirmed');
  });
 }
}
