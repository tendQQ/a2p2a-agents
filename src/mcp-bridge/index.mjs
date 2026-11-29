// Adapted from @deepseek-ai/dsh-mcp-client 0.2.0-rc.2 (MIT), see LICENSE.
// Keep the DSH registry and output projection. Use the
// local protocol client for stdio and the official transport for existing HTTP configs.
import {loadDsh, resolveBundled} from '../dsh-loader.mjs';
import {StdioMcpClient, isObject} from '../mcp-client.mjs';
import {pathToFileURL} from 'node:url';
import {mcpRedactor} from '../mcp-management.mjs';
import {MCP_STARTUP_TIMEOUT_MS} from '../mcp.mjs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const {assertNever} = await loadDsh('dsh-util-values');
const {scrubbedParentEnv} = await loadDsh('dsh-subprocess');
const {isImageAdmissionError} = await loadDsh('dsh-attachment');
const {assertSupportedJsonSchema} = await loadDsh('dsh-tools');
const sdkEntry = () => resolveBundled('@modelcontextprotocol/client');
const httpSdk = () => import(pathToFileURL(sdkEntry()).href);
//#region lib/types/transport.js
/**
* Transport factory: creates the appropriate MCP transport based on the
* plugin's resolved config. Stdio spawns a child process (with credential
* scrubbing); Streamable HTTP connects to a URL.
*
* @module
*/
/**
* The subprocess seam's scrubbed parent env (credential-shaped and stale
* `DSH_*` names dropped), plus the spec's explicit env.
*/
function buildChildEnv(extra) {
	return {
		...scrubbedParentEnv(),
		...extra
	};
}
/**
* Create an MCP transport from the resolved plugin config.
*
* @param config - Resolved plugin config discriminated on `transport`.
* @returns A connected-ready MCP Transport (stdio or Streamable HTTP).
*/
async function createGeneration(config, onChanged) {
 if (config.transport === 'stdio') {
  const client = new StdioMcpClient({onChanged});
  return {
   client,
   connect: () => client.connect({...config, env:buildChildEnv(config.env), timeout:config.startupTimeoutMs}),
   close: () => client.close(),
   parseCallResult: validateStdioResult
  };
 }
 const {Client, StreamableHTTPClientTransport, specTypeSchemas} = await httpSdk();
 const client = new Client({name:'dsh-mcp-client', version:'0.0.1'}, {
  capabilities:{}, versionNegotiation:{mode:'auto'},
  listChanged:{tools:{autoRefresh:false, debounceMs:0, onChanged}}
 });
 const transport = new StreamableHTTPClientTransport(new URL(config.url), {
  requestInit:{headers:config.headers},
  reconnectionOptions:{initialReconnectionDelay:500,maxReconnectionDelay:1000,reconnectionDelayGrowFactor:2,maxRetries:0}
 });
 let closing;
 return {
  client, connect: () => client.connect(transport, {timeout:config.startupTimeoutMs}),
  close: (graceful) => closing ??= (async () => {
   if (graceful && transport.sessionId) {
    try { await deadline(transport.terminateSession(), 1000, 'HTTP session termination'); } catch {}
   }
   if (client.transport !== undefined) await client.close();
   else await transport.close();
  })(),
  parseCallResult(value) {
   const parsed = specTypeSchemas.CallToolResult['~standard'].validate(value);
   if (parsed.issues) throw Error(parsed.issues.map(issue=>issue.message).join('; '));
   return parsed.value;
  }
 };
}
const field = (obj, key) => typeof obj[key] === 'string';
function validateStdioResult(value) {
 if (!isObject(value) || !Array.isArray(value.content) ||
     (value.isError !== undefined && typeof value.isError !== 'boolean') ||
     (value.structuredContent !== undefined && !isObject(value.structuredContent))) throw Error('Invalid MCP call result');
 for (const block of value.content) {
  if (!isObject(block)) throw Error('Invalid MCP content block');
  const valid = {
   text: () => field(block, 'text'),
   image: () => field(block, 'data') && field(block, 'mimeType'),
   audio: () => field(block, 'data') && field(block, 'mimeType'),
   resource_link: () => field(block, 'name') && field(block, 'uri'),
   resource: () => isObject(block.resource) && field(block.resource, 'uri') &&
      (field(block.resource, 'text') || field(block.resource, 'blob'))
  };
  if (!Object.hasOwn(valid, block.type) || !valid[block.type]()) throw Error('Invalid MCP content block');
 }
 return value;
}
//#endregion
//#region lib/types/tools.js
// Discover raw names and bind them to model-facing names. Legacy plugin
// adapters retain their historical `mcp__...` namespace.
/** Model function names are limited to 64 ASCII letters, digits, underscores or hyphens. */
const MAX_PUBLIC_NAME_LENGTH = 64;
const INVALID_NAME_CHARS = /[^A-Za-z0-9_-]/g;
/** Hex chars of the SHA-256 identity hash appended on lossy normalization. */
const HASH_LENGTH = 12;
/** Raster formats supported by the durable attachment vocabulary. */
const IMAGE_MEDIA_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif"
];
/** Canonical RFC 4648 base64, excluding whitespace and URL-safe aliases. */
const CANONICAL_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/**
* Derive the model-facing public name for one MCP tool.
*
* Deterministic pure function of `(serverName, rawName)`: the clean case is
* `mcp__<serverName>__<rawName>` verbatim. When character replacement or
* truncation to the DeepSeek function-name contract (64 chars,
* `[A-Za-z0-9_-]`) changes the name, a 12-hex-char SHA-256 hash of the
* identity is appended so distinct MCP identities never collapse into the
* same public name.
*
* @param serverName - Stable local namespace from plugin config.
* @param rawName - The MCP server's own tool name.
* @returns The globally unique, model-facing ToolRuntime name.
*/
function publicToolName(serverName, rawName) {
	const joined = `mcp__${serverName}__${rawName}`;
	const normalized = joined.replace(INVALID_NAME_CHARS, "_");
	if (normalized === joined && normalized.length <= MAX_PUBLIC_NAME_LENGTH) return normalized;
	const hash = createHash("sha256").update(`${serverName}\0${rawName}`).digest("hex").slice(0, HASH_LENGTH);
	return `${normalized.slice(0, MAX_PUBLIC_NAME_LENGTH - HASH_LENGTH - 1)}_${hash}`;
}
function deadline(work, ms, label) {
 let timer;
 return Promise.race([work,new Promise((_, reject) => {
  timer = setTimeout(() => reject(Error(`MCP ${label} timed out after ${ms} ms`)), ms);
 })]).finally(() => clearTimeout(timer));
}

function discover(client, config, {force = false} = {}) {
 if (!force && client.getServerCapabilities()?.tools === undefined) return Promise.resolve({tools:[]});
 const timeout = config.startupTimeoutMs;
 return deadline(client.listTools(undefined, {cacheMode:'refresh',timeout,signal:AbortSignal.timeout(timeout)}), timeout, 'tools/list');
}

/** Probe a separate transport, with no registration or reconnect timer. */
export async function probeMcpServer(config) {
 const started = performance.now();
 const adapter = await createGeneration(config);
 let failure;
 try {
  await deadline(adapter.connect(), config.startupTimeoutMs, 'initialize (handshake)');
  const {tools} = await discover(adapter.client, config, {force:true});
  return {tools:tools.map(tool => tool.name),elapsedMs:Math.round(performance.now()-started)};
 } catch (error) {
  failure = error;
  throw error;
 } finally {
  try { await adapter.close(true); }
  catch (error) { if (!failure) throw error; }
 }
}

/** Keep raw names on the wire, allocating public names at the registry. */
function bindTools(ctx, config, adapter, tools, previous, names, reserved, claims, log) {
 const redact = mcpRedactor(config);
 const definitions = new Map();
 const rawNames = new Set();
 const available = (name,owner) => !definitions.has(name) && (previous.has(name) || !ctx.tools.get(name)) &&
  (!claims.has(name) || claims.get(name)===owner) && !reserved.has(name) && !['run_code','mcp_tool_detail'].includes(name);
 for (const tool of tools) {
  if (rawNames.has(tool.name)) throw Error(`Duplicate raw MCP tool name: ${tool.name}`);
  rawNames.add(tool.name);
  const base = config.legacyNames ? publicToolName(config.serverName, tool.name) :
   `${config.serverName}_${tool.name}`.toLowerCase().replace(INVALID_NAME_CHARS, '_').slice(0, MAX_PUBLIC_NAME_LENGTH);
  const owner = `${config.serverName}\0${tool.name}`;
  let name = names.get(tool.name) ?? base;
  if (!config.legacyNames && !available(name,owner)) {
   let n = 2;
   do {
    const suffix = `_${n++}`;
    name = base.slice(0, MAX_PUBLIC_NAME_LENGTH-suffix.length) + suffix;
   } while (!available(name,owner));
   log(`tool name collision: ${base} -> ${name} (wire tool: ${tool.name})`);
  }
  if (!config.legacyNames) claims.set(name,owner);
  names.set(tool.name,name);
  definitions.set(name,createMcpToolDefinition(ctx,{
   name, rawName:tool.name,
   description:config.legacyNames ? tool.description ?? '' : `[mcp:${config.serverName}] ${tool.description ?? ''}`,
   inputSchema:tool.inputSchema, outputSchema:tool.outputSchema,
   taskRequired:tool.execution?.taskSupport === 'required',
   parseCallResult:adapter.parseCallResult, redact,
   call:(args, execution) => adapter.client.callTool({name:tool.name,arguments:args},{
    signal:execution.signal,timeout:config.toolCallTimeoutMs,toolDefinition:tool
   })
  }));
 }
 for (const dispose of previous.values()) dispose();
 previous.clear();
 try { for (const [name, definition] of definitions) previous.set(name,ctx.tools.register(definition)); }
 catch (error) {
  for (const dispose of previous.values()) dispose();
  previous.clear();
  throw error;
 }
}
/** Keep a supported advertised schema; unsupported MCP vocabulary falls back to JsonValue. */
function supportedOutputSchema(candidate) {
	if (candidate === void 0) return void 0;
	try {
		assertSupportedJsonSchema(candidate);
		return candidate;
	} catch {
		return;
	}
}
/**
* Adapt an upstream MCP tool to canonical values and durable image content.
* Registration, provider lifetime, deadlines, and transport belong to the caller.
* @param ctx - plugin context carrying optional attachment and model services.
* @param options - upstream tool fields and its raw-result callback.
* @returns the unregistered ToolRuntime definition.
*/
function createMcpToolDefinition(ctx, options) {
	const { name, rawName, description, inputSchema } = options;
	const projections = /* @__PURE__ */ new WeakMap();
	return {
		name,
		description,
		parameters: inputSchema,
		output: createOutput(rawName, supportedOutputSchema(options.outputSchema)),
		execute: createExecutor(ctx, options, projections),
		projectContent(exec, result) {
			const projection = projections.get(exec);
			if (projection === void 0) return void 0;
			projections.delete(exec);
			if (result.isError) return void 0;
			if (!isDeepStrictEqual(result.value, projection.value)) return void 0;
			if (!isDeepStrictEqual(result.content, projection.fallback)) return void 0;
			return projection.content;
		}
	};
}
/** Build the canonical result schema and existing Native text projection. */
function createOutput(rawName, structuredSchema) {
	return {
		schema: {
			type: "object",
			properties: {
				content: {
					type: "array",
					items: {}
				},
				structuredContent: structuredSchema ?? {}
			},
			required: structuredSchema === void 0 ? ["content"] : ["content", "structuredContent"],
			additionalProperties: false
		},
		render(_args, value) {
			return [{
				type: "text",
				text: extractText(value.content, rawName)
			}];
		}
	};
}
/**
* Invoke the caller-owned raw-result callback and prepare canonical content.
* MCP isError results reject before image storage so ToolRuntime records failure.
*/
function createExecutor(ctx, options, projections) {
	const { rawName, taskRequired, redact = String } = options;
	return async (args, exec) => {
		if (taskRequired) throw new Error(`Tool "${rawName}" requires task-based execution, which this bridge does not support`);
		const argsObj = typeof args === "object" && args !== null ? args : {};
		let result;
		try { result = (options.parseCallResult ?? validateStdioResult)(await options.call(argsObj, exec)); }
		catch (error) { throw new Error(redact(`Tool "${rawName}" failed: ${error.message}`)); }
		const content = result.content;
		const text = extractText(content, rawName);
		if (result.isError === true) throw new Error(redact(text));
		const value = {
			content,
			...result.structuredContent !== void 0 ? { structuredContent: result.structuredContent } : {}
		};
		if (containsImage(content)) {
			const fallback = [{
				type: "text",
				text: extractText(content, rawName)
			}];
			const projected = await prepareImageProjection(ctx, exec, content, rawName);
			projections.set(exec, {
				value,
				fallback,
				content: projected
			});
		}
		return value;
	};
}
/** Whether an untrusted MCP content array contains a declared image block. */
function containsImage(content) {
	return content.some((value) => isRecord(value) && value.type === "image");
}
/** Narrow one JSON value to a string-keyed object. */
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Narrow a declared MIME string to the durable image vocabulary. */
function isImageMediaType(value) {
	return IMAGE_MEDIA_TYPES.includes(value);
}
/** Decode one projected image without accepting base64 aliases. */
function decodeImage(block) {
	if (!isImageMediaType(block.mimeType)) throw new Error("the declared media type is not PNG, JPEG, WebP, or GIF");
	if (!CANONICAL_BASE64.test(block.data)) throw new Error("the image data is not canonical base64");
	const data = Buffer.from(block.data, "base64");
	if (data.toString("base64") !== block.data) throw new Error("the image data is not canonical base64");
	return {
		data,
		mediaType: block.mimeType
	};
}
/**
* Resolve the active model route and durable store for an image-bearing result.
* @param ctx - plugin context with optional services.
* @param exec - exact tool execution whose agent supplies the latest route.
* @returns the attachment store after exact positive image-capability proof.
*/
async function resolveImageAdmission(ctx, exec) {
	const attachments = ctx.get("attachments");
	if (attachments === void 0) throw new Error("no attachment store is mounted");
	const routed = exec.agent?.session.requestHeader()?.config;
	const provider = routed?.provider ?? exec.agent?.options.provider;
	const model = routed?.model ?? exec.agent?.options.model;
	const llm = ctx.get("llm");
	if (provider === void 0 || model === void 0 || llm === void 0) throw new Error("the current model route could not be resolved");
	let info;
	try {
		info = await llm.resolveModelInfo(provider, model, exec.signal);
	} catch {
		throw new Error("the current model route could not be verified");
	}
	if (info.inputModalities === void 0 || !info.inputModalities.includes("image")) throw new Error(`model "${model}" does not declare image input`);
	if (exec.signal.aborted) throw new Error("the tool call was canceled before image storage");
	return attachments;
}
/** Stable diagnostic text for an image block that was not admitted. */
function imageDiagnostic(block, reason) {
	return `[image unavailable: ${block.mimeType ?? "unknown media type"}; ${reason}; raw image data remains available to programmatic callers]`;
}
/**
* Decode, preflight, and durably save one MCP result's ordered image batch.
* Any refusal projects every image as text while retaining the canonical raw
* value for programmatic callers.
*/
async function prepareImageProjection(ctx, exec, content, toolName) {
	const decoded = [];
	const validationErrors = /* @__PURE__ */ new Map();
	const imageIndexes = [];
	for (const [index, value] of content.entries()) {
		if (!isRecord(value) || value.type !== "image") continue;
		imageIndexes.push(index);
		try {
			decoded.push(decodeImage(value));
		} catch (error) {
			validationErrors.set(index, error.message);
		}
	}
	if (validationErrors.size > 0) return projectContent(content, toolName, (block, index) => ({
		type: "text",
		text: imageDiagnostic(block, validationErrors.get(index) ?? "another image in the same result was invalid")
	}));
	let attachments;
	try {
		attachments = await resolveImageAdmission(ctx, exec);
	} catch (error) {
		const reason = error.message;
		return projectContent(content, toolName, (block) => ({
			type: "text",
			text: imageDiagnostic(block, reason)
		}));
	}
	try {
		const refs = await attachments.saveImages(decoded);
		const byIndex = new Map(imageIndexes.map((index, offset) => [index, refs[offset]]));
		return projectContent(content, toolName, (_block, index) => ({
			type: "image",
			attachment: byIndex.get(index)
		}));
	} catch (error) {
		const reason = isImageAdmissionError(error) ? `image admission rejected the result: ${error.message}` : "durable image storage rejected the result";
		return projectContent(content, toolName, (block) => ({
			type: "text",
			text: imageDiagnostic(block, reason)
		}));
	}
}
/**
* Extract text from an MCP content array into a single string.
* - text blocks: join with '\n'
* - image/audio/resource blocks: replaced with a placeholder
*
* Policy-owned canonical-value replacements may omit fields required on the MCP wire.
*/
function extractText(mcpContent, toolName) {
	return projectContent(mcpContent, toolName).map((block) => block.text).join("\n");
}
/**
* Project ordered MCP blocks into the core content vocabulary.
* Text-like runs are newline-coalesced; admitted images split those runs at
* their original position.
*/
function projectContent(mcpContent, toolName, image = (block) => ({
	type: "text",
	text: imageDiagnostic(block, "this result was not admitted to durable model context")
})) {
	const projected = [];
	const text = [];
	const flushText = () => {
		if (text.length === 0) return;
		projected.push({
			type: "text",
			text: text.splice(0).join("\n")
		});
	};
	for (const [index, value] of mcpContent.entries()) {
		if (!isRecord(value)) {
			text.push("[unsupported MCP content block: expected an object]");
			continue;
		}
		const block = value;
		switch (block.type) {
			case "text":
				if (block.text !== void 0) text.push(block.text);
				break;
			case "image":
				flushText();
				projected.push(image(block, index));
				break;
			case "resource_link":
				if (block.name === void 0 || block.uri === void 0) text.push("[resource link unavailable: the MCP block is missing its name or URI]");
				else text.push(`Resource link: ${block.name} (${block.uri})`);
				break;
			case "audio":
				text.push(`[audio result unsupported: ${block.mimeType ?? "unknown media type"}; raw audio data remains available to programmatic callers]`);
				break;
			case "resource":
				text.push("[embedded resource unsupported; raw resource data remains available to programmatic callers]");
				break;
			default: text.push(`[unsupported MCP content type: ${block.type}]`);
		}
	}
	flushText();
	return projected.length > 0 ? projected : [{
		type: "text",
		text: `(${toolName} returned no model-visible content)`
	}];
}
//#endregion
//#region lib/types/connection.js
// One outage gets two retries. Never replay a tool call: its side effect
// might already have happened before the transport failed.
const RECONNECT_DELAYS = [500,1000];
const STABLE_MS = 30000;
const MAX_INSTRUCTION_BYTES = 32768;

function startConnection(ctx, config, {report,reserved,claims,log}) {
 const label = `mcp-client(${config.serverName})`;
 const warn = message => log(`${label}: ${message}`);
 const registrations = new Map(), names = new Map();
 const redact = mcpRedactor(config);
 let current, settling, timer, retry = 0, disposed = false, instructions = '';
 function clearTools() {
  instructions = '';
  for (const dispose of registrations.values()) dispose();
  registrations.clear();
 }
 function schedule(reason) {
  if (disposed) return;
  if (retry >= RECONNECT_DELAYS.length) {
   report({state:'unavailable',reason});
   warn(`unavailable after ${retry} retries: ${reason}`);
   return;
  }
  const ms = RECONNECT_DELAYS[retry++];
  report({state:'reconnecting',reason,attempt:retry});
  warn(`${reason}; retry ${retry}/${RECONNECT_DELAYS.length} in ${ms} ms`);
  timer = setTimeout(() => {timer = undefined; settling = connect();}, ms);
  timer.unref();
 }
 function register(generation, tools) {
  bindTools(ctx,config,generation.adapter,tools,registrations,names,reserved,claims,warn);
  generation.tools = tools;
 }
 async function down(generation, error) {
  if (disposed || current !== generation || generation.down) return;
  generation.down = true;
  const reason = redact(error?.message ?? String(error));
  report({state:'reconnecting',reason});
  if (generation.connectedAt && Date.now()-generation.connectedAt >= STABLE_MS) retry = 0;
  clearTools();
  try { await generation.adapter?.close(); }
  catch (closeError) {
   if (!disposed) {
    const message = `${reason}; reconnect stopped: could not confirm transport closure: ${closeError.message}`;
    report({state:'unavailable',reason:message});
    warn(message);
   }
   return;
  }
  if (current === generation) current = undefined;
  schedule(reason);
 }
 async function connect() {
  const generation = {refreshing:false,dirty:false};
  current = generation;
  const live = () => !disposed && current === generation && !generation.down;
  async function changed() {
   generation.dirty = true;
   if (!generation.connectedAt || generation.refreshing || !live()) return;
   generation.refreshing = true;
   try {
    while (generation.dirty && live()) {
     generation.dirty = false;
     const {tools} = await discover(generation.adapter.client,config);
     if (live()) register(generation,tools);
    }
   } catch (error) { if (live()) warn(`tools/list refresh failed: ${error.message}`); }
   finally {generation.refreshing = false;}
  }
  let phase = 'handshake';
  try {
   const adapter = await createGeneration(config,() => void changed());
   generation.adapter = adapter;
   if (!live()) { await adapter.close(); return; }
   adapter.client.onclose = error => {
    if (!live()) return;
    generation.closed = error ?? Error('MCP transport disconnected');
    if (generation.connectedAt) settling = down(generation,generation.closed);
   };
   if (config.transport !== 'stdio') adapter.client.onerror = error => {
    if (!generation.connectedAt || !live()) return;
    if (error?.status === 404 || error?.details?.status === 404 ||
        error?.message === 'fetch failed' || /maximum reconnection attempts|SSE stream disconnected/i.test(error?.message ?? '')) {
     settling = down(generation,Error(`MCP HTTP transport disconnected: ${error.message}`,{cause:error}));
    }
   };
   await deadline(adapter.connect(),config.startupTimeoutMs,'initialize (handshake)');
   if (!live()) return;
   if (generation.closed) throw generation.closed;
   phase = 'tools/list';
   const serverText = adapter.client.getInstructions()?.trimEnd() ?? '';
   const text = serverText ? `### MCP server: ${config.serverName}\n\n${serverText}` : '';
   if (Buffer.byteLength(text) > MAX_INSTRUCTION_BYTES) throw Error('MCP server instructions exceed size limit');
   const {tools} = await discover(adapter.client,config,{force:config.forceDiscovery});
   if (!live()) return;
   if (generation.closed) throw generation.closed;
   register(generation,tools);
   instructions = text;
   generation.connectedAt = Date.now();
   report({state:'connected'});
   if (generation.dirty) void changed();
  } catch (error) { await down(generation,Error(`${phase}: ${error.message}`,{cause:error})); }
 }
 settling = connect();
 return {
  ready:settling,
  instructions:() => instructions,
  toolNames:() => [...registrations.keys()],
  avoidConflicts() {
   if (!config.legacyNames && current?.tools && !current.down && [...registrations.keys()].some(name => reserved.has(name))) {
    try { register(current,current.tools); }
    catch (error) { settling = down(current,error); }
   }
  },
  resources:{async request(request,exec) {
   const client = current?.adapter?.client;
   if (!client || !current.connectedAt || current.down) throw Error(`${label}: server is disconnected`);
   const options = {signal:exec.signal,timeout:config.toolCallTimeoutMs};
   switch (request.method) {
    case 'resources/list': return client.listResources(request.cursor === undefined ? undefined : {cursor:request.cursor},options);
    case 'resources/templates/list': return client.listResourceTemplates(request.cursor === undefined ? undefined : {cursor:request.cursor},options);
    case 'resources/read': return client.readResource({uri:request.uri},options);
    default: return assertNever(request);
   }
  }},
  async dispose() {
   disposed = true;
   clearTimeout(timer);
   clearTools();
   try { await current?.adapter?.close(true); }
   catch (error) { warn(`dispose: ${error.message}`); }
   await settling;
  }
 };
}
//#endregion
//#region lib/types/server-context.js
/**
* Publish connection-owned MCP resources and literal server instructions.
*
* @module @deepseek-ai/dsh-mcp-client
*/
/**
* Contribute server context to the services enabled by this composition.
* @param ctx - server plugin's registration scope and effect owner.
* @param server - configured server identity.
* @param connection - live resource operations and successful instruction snapshot.
*/
function registerServerContext(ctx, server, connection) {
	ctx.inject(["mcpResources"], (inner) => {
		inner.mcpResources.register(server, connection.resources);
	});
	ctx.inject(["systemPrompt"], (inner) => {
		inner.systemPrompt.section({
			name: `mcp:${server}`,
			order: inner.systemPrompt.getSectionOrder("MCP_SERVERS"),
			interpolate: false,
			text: () => connection.instructions()
		});
	});
}
//#endregion
// A DSH fiber owns the registrations and disposal. The kernel mounts it
// independently of the user-facing plugin host and its switches.
export function mcpBridge({report,reserved,claims,log,onConnection}) {
 return {
  name:'mcp-client',
  inject:['tools'],
  async apply(ctx,config) {
   const connection = startConnection(ctx,{
    ...config,
    transport:config.transport ?? 'stdio',
    startupTimeoutMs:config.startupTimeoutMs ?? MCP_STARTUP_TIMEOUT_MS,
    toolCallTimeoutMs:config.toolCallTimeoutMs ?? 60000
   },{report,reserved,claims,log});
   onConnection(connection);
   let stopping;
   const dispose = () => stopping ??= connection.dispose();
   ctx.on('internal/plugin',fiber => {
    if (fiber === ctx.fiber && fiber.uid === null) return dispose();
   },{global:true});
   ctx.effect(() => dispose,'mcp-client.connection');
   registerServerContext(ctx,config.serverName,connection);
   await connection.ready;
  }
 };
}
export {createMcpToolDefinition};
