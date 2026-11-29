/**
 * Stable public contract for trusted Node plugins: import from `a2p2a-agents/host`.
 * Consider backward compatibility before changing any exported name, signature or behavior.
 * Stateful capabilities must use the host-injected setup API or tool execution context.
 */
import {language as activeLanguage} from './i18n.mjs';
import {HOME,resolvePluginSettings as resolveSettings} from './config.mjs';
import {fetchFollowing} from './web-tools.mjs';
import {sendMessageTools} from './send-tool.mjs';
/**
 * Registration shapes (JSDoc; no TS build step required).
 * @typedef {'frontend'|'backend'|'both'} ToolScope
 * @typedef {{[key:string]:unknown}} JsonSchema
 * @typedef {{goal:string,workspace?:string,model?:string}} SpawnArgs
 * @typedef {{taskId:number,queued:true}} SpawnReceipt
 * @typedef {{side?:'frontend'|'backend',cwd?:string,home?:string,config?:Object,core?:Object,signal?:AbortSignal}} ToolContext
 * @typedef {{name:string,description:string,parameters?:JsonSchema,required?:string[],scope?:ToolScope,propagateErrors?:boolean,execute:(args:Object,exec:ToolContext)=>unknown}} ToolDeclaration
 * @typedef {{name:string,description?:string,usage?:string,run:(context:Object)=>unknown}} CommandDeclaration
 * @typedef {{channel:string,sender:string,text:string,attachments:unknown[],source?:unknown}} ChannelMessage
 * @typedef {{state:string,detail?:string,label?:string,configured?:boolean}} ChannelStatus
 * @typedef {{to?:string,text:string,id?:string}} ChannelSend
 * @typedef {{to?:string,path:string,kind?:string}} ChannelMedia
 * @typedef {{ok?:boolean,queued?:boolean,id?:string,to?:string,error?:string,state?:string,note?:string}} ChannelReceipt
 * @typedef {(message:ChannelMessage)=>unknown} IncomingHandler
 * @typedef {{core:Object,write:(chunk:string)=>void,onIncoming:IncomingHandler}} ChannelContext
 * @typedef {{id:string,name?:string,description?:string,status?:()=>ChannelStatus,start?:(context:ChannelContext)=>unknown,stop?:()=>unknown,onMessage?:(fn:IncomingHandler)=>unknown,setIncoming?:(fn:IncomingHandler)=>unknown,send?:(args:ChannelSend)=>ChannelReceipt|Promise<ChannelReceipt>,sendFile?:(args:ChannelMedia)=>ChannelReceipt|Promise<ChannelReceipt>,deliveryStatus?:(id:string)=>('queued'|'sent'|'failed'|''),login?:(options:Object)=>unknown}} ChannelDeclaration
 * @typedef {{id:string,home:string,dir:string,dataDir:string,config:Object,core:Object,registerTool:(decl:ToolDeclaration)=>Object,registerCommand:(decl:CommandDeclaration)=>string,registerChannel:(decl:ChannelDeclaration)=>string,readPluginConfig:()=>Object,writePluginConfig:(patch:Object)=>Object,listWorkspaces:()=>Object[],log:(level:string,message:string,fields?:Object)=>void}} PluginSetupApi
 */


// Build and validate a standard tool declaration from its JSON Schema properties.
export {tool} from './tool-helper.mjs';
// Build the optional paging properties supported by the active schema format.
export {pageProperties} from './tool-helper.mjs';
// Normalize and bound paging arguments for a result of the given size.
export {pageArgs} from './tool-helper.mjs';
// Identify the plugin manifest contract version.
export {API_VERSION} from './plugins/manifest.mjs';
// List recognized manifest runtimes.
export {RUNTIMES} from './plugins/manifest.mjs';
// List recognized plugin capability kinds.
export {KINDS} from './plugins/manifest.mjs';
// List recognized frontend/backend tool scopes.
export {SCOPES} from './plugins/manifest.mjs';
// Validate and normalize a plugin manifest before registration.
export {parseManifest} from './plugins/manifest.mjs';
// Validate and normalize a tool declaration using the host's registration rules.
export {normalizeTool} from './plugins/host.mjs';
// Validate a command declaration's name and run callback.
export {validateCommand} from './plugins/host.mjs';
// Validate a channel declaration's registration ID.
export {validateChannel} from './plugins/host.mjs';

// Read built-in defaults for a plugin or core settings group.
export {configDefaults} from './config.mjs';
// Resolve plugin settings from defaults, manifest, saved overrides and explicit home.
function resolveSettingsForPlugin(idOrOptions,options={}){
 return resolveSettings(typeof idOrOptions==='string'?{home:HOME,...options,id:idOrOptions}:idOrOptions);
}
export {resolveSettingsForPlugin as resolvePluginSettings};
// Resolve effective core settings for a named group.
export {resolveCoreSettings} from './config.mjs';
// Read only the calling plugin's saved overrides (not effective defaults).
export function readPluginConfig(api){return api.readPluginConfig();}
// Persist a patch to only the calling plugin's config section; reload to apply.
export function writePluginConfig(api,patch){return api.writePluginConfig(patch);}

// Translate a key in the active language.
export {t} from './i18n.mjs';
// Return the active host language ('zh-CN' or 'en').
export function language(){return activeLanguage;}
// Interpolate named placeholders in an already selected message.
export {interpolate} from './i18n.mjs';
// Register translations under plugin.<id>.*; returns a disposer.
export {registerPluginCatalog as registerCopyCatalog} from './i18n.mjs';

// Build a channel connector with the standard lifecycle and failure tracking.
export {createChannelSkeleton} from './channel-kit.mjs';
// Classify transport read failures consistently with built-in connectors.
export {classifyReadFailure} from './channel-kit.mjs';
// Count consecutive failures before escalating connector state.
export {FAIL_ESCALATE_AFTER} from './channel-kit.mjs';
// Elapsed failure period after which the connector is considered dead.
export {DEAD_AFTER_MS} from './channel-kit.mjs';
// Choose the standard polling backoff after consecutive failures.
export {defaultBackoff} from './channel-kit.mjs';
// Normalize and stamp an inbound message with the registered channel ID.
export {channelMessage} from './channel.mjs';
// Safely get the connector's local status snapshot.
export {channelStatus} from './channel.mjs';
// Bind normalized inbound delivery to a connector without starting it.
export {bindChannelIncoming} from './channel.mjs';
// Start a connector and wire its inbound callback using the host contract.
export {connectChannel} from './channel.mjs';
// Build the standard model-facing channel send tool.
export {sendMessageTools} from './send-tool.mjs';
// Send text via the supplied live channel registry (queued does not mean sent).
export function sendMessage(args,{channels,side,echo,waitForReceipt}={}){
 return sendMessageTools({channels,side,echo})[0].execute(args,{waitForReceipt});
}

// Fetch a public URL, revalidating the destination at each redirect.
export {fetchFollowing};
// Perform a bounded public HTTP(S) GET using the same validated redirect path.
export function httpRequest(url,{timeoutMs=30000,maxHops=5,signal,home}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw new RangeError('timeoutMs must be an integer from 1 to 120000');
 if(!Number.isInteger(maxHops)||maxHops<0||maxHops>10)throw new RangeError('maxHops must be an integer from 0 to 10');
 const deadline=AbortSignal.timeout(timeoutMs);
 return fetchFollowing(url,{home,maxHops,guestPublicGet:true,signal:signal?AbortSignal.any([signal,deadline]):deadline});
}

// Read an on-disk JSON file via the host's tolerant storage reader.
export {readJson} from './storage.mjs';
// Atomically write JSON using the host's storage implementation.
export {atomicJson} from './storage.mjs';
// Send a structured log record through the calling plugin's prefixed logger.
export function log(api,level,message,fields){return api.log(level,message,fields);}

// Read a detached snapshot of registered workspaces from the injected setup API.
export function listWorkspaces(api){return api.listWorkspaces();}
// Queue a child of the current backend task through its injected tool context.
export function spawnTask(exec,args){
 if(typeof exec?.spawnTask!=='function')throw new Error('spawn_task: no active backend task capability');
 return exec.spawnTask(args,exec);
}
// Resolve the working root supplied in a tool's execution context.
export {resolveWorkspaceRoot} from './plugin-guard.mjs';
// Resolve a path within a workspace, with the host's traversal checks.
export {resolveInside} from './plugin-guard.mjs';
// Create the parent directory of an output file.
export {ensureParent} from './plugin-guard.mjs';
// Reject an existing output unless overwrite was explicitly requested.
export {refuseOverwrite} from './plugin-guard.mjs';
// Read a file's size in bytes.
export {fileBytes} from './plugin-guard.mjs';
// Run a subprocess with the workspace helper's timeout and output limits.
export {runChild} from './plugin-guard.mjs';
