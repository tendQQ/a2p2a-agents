import {pluginRow} from './plugins/store.mjs';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {atomicJson,readJson} from './storage.mjs';

import {resolveHome} from './home.mjs';
import {resolveLanguage,setLanguage} from './i18n.mjs';

export {resolveHome};
export const HOME=resolveHome();
const CONFIG=(home=HOME)=>join(home,'config.json');
export const API_KEY_ENV='SHEN_API_KEY';

const CORE_WRITE_LOCK_DEFAULT=30000;
const DEFAULTS={
 baseURL:'https://api.deepseek.com/v1',
 model:'deepseek-flash',
 sessionId:'shen-main',
 // ★ 一次模型调用的两条超时（毫秒；用户口径 2026-11-13，实测定下来的值，别自己再调）：
 //   streamIdleTimeoutMs = 内核的「流空闲超时」。它只管**两个数据块之间的空档**（idleWatchdog
 //     每等到一个块就重新计时，见 @deepseek-ai/dsh-timeout），实测最坏 23.4s 首字、19.1s 块间空档，
 //     所以必须 ≥120s；**绝不能设 10s**（会误杀完全正常的慢请求）。
 //   timeoutMs = 单次请求的上限（openai SDK 的 request timeout；SDK 默认本来就是 600000，这里显式钉住，
 //     免得哪天依赖升级把默认改短了没人知道）。
 // 每个模型都能在 models.json 里用自己的 streamIdleTimeoutMs / timeoutMs 覆盖这两条。
 modelTimeouts:{streamIdleTimeoutMs:120000,timeoutMs:600000},
 // 改造 D（用户口径 2026-11-13）：面向用户的最终回复走结构化工具 send_message。
 // ★ 默认**开**；设成 false 就回到"直接在正文里说"的老行为（模型忘调工具/工具坏了时的逃生门）。
 outputViaTool:true,
 // ───────── r59 四个开关（默认值全部 = 与以前一模一样的行为，不偷偷放开并发）─────────
 // 同一工作区最多并行几个 job。**必须保持 1**：这是"一个工作区同一时刻只有一段会话活动"的
 // 那条基线；设成 N>1 才允许并行（给"同一个工作区跑多个后端、各管一个方向"留的口子）。
 workspaceConcurrency:1,
 // 排队等写锁的上限（毫秒）：同一个路径上撞车是**排队**（口径：「直接把他的往后拖」），
 // 只有排太久（默认 30s）才算失败——那说明前面那个写卡住了，不是冲突。

 // 补尾巴：kernel.submit 在 turn/end 就返回，之后等会话"没有在跑的工具 + idle"安静满这么多毫秒，
 // 才让同工作区的下一个 job 开跑（尾轮宽限期）。
 writeLockTimeoutMs:CORE_WRITE_LOCK_DEFAULT,
 tailGraceMs:600,
 // 补尾巴最多等多久（尾轮一直不结束就放行，不把队列锁死）。
 tailMaxWaitMs:120000,
};

// Registered operational settings. Definitions keep defaults, validation and
// environment naming in one place; each config.json read is scoped to its home.
const int=(value,min=1,max=Number.MAX_SAFE_INTEGER)=>({value,type:`integer ${min}..${max}`,
 check:n=>Number.isSafeInteger(n)&&n>=min&&n<=max});
const ms=(value,min=1)=>int(value,min,0x7fffffff);
const delays=value=>({value,type:'nonempty array of positive timer milliseconds',check:v=>Array.isArray(v)&&v.length>0&&v.every(ms(1).check)});
const directory={value:'',type:'empty string or absolute path',string:true,
 check:v=>typeof v==='string'&&!v.includes('\0')&&(v===''||isAbsolute(v))};
const CORE={
 pluginMirrors:{value:[],type:'array of up to 8 URL template strings',
  check:v=>Array.isArray(v)&&v.length<=8&&v.every(s=>typeof s==='string'&&s.length<=2048)},
 mirrorFirst:{value:false,type:'boolean',check:v=>typeof v==='boolean'},
 'processPlugins.readyTimeoutMs':ms(30000),
 'processPlugins.callTimeoutMs':ms(300000),
 'modelRetry.maxRetries':int(5,0),
 'modelRetry.schedules.network':delays([2000,4000,8000,16000,32000]),
 'modelRetry.schedules.rate':delays([10000,30000,60000,120000,180000]),
 'modelRetry.maxRetryAfterMs':ms(180000),
 'delivery.relayExpiresMs':ms(180000),
 'command.defaultTimeoutMs':ms(120000,1000),
 'command.maxTimeoutMs':ms(600000,1000),
 'command.maxCaptureChars':int(2000000),
 'command.outputTailChars':int(20000),
 'command.tempDir':directory,
 'command.snapshotMaxFiles':int(4000),
 'command.snapshotMaxDepth':int(12,0),
 'modelProbe.timeoutMs':ms(30000),
 'webFetchFollow.idleTimeoutMs':ms(15000),
 'webFetchFollow.maxResponseBytes':int(2097152),
 'webFetchFollow.maxTextChars':int(50000),
 'webFetchFollow.totalTimeoutMs':ms(0,0),
 'files.readPageChars':int(50000),
 'files.maxReadPageChars':int(200000),
 'pluginFull.maxFileReadBytes':int(67108864),
 'pluginFull.shellTimeoutMs':ms(120000),
 'pluginFull.shellMaxBufferBytes':int(16777216),
 'knowledge.searchPageSize':int(30),
 'knowledge.listPageSize':int(0,0),
 'context.memoryMaxBytes':int(0,0),
 'context.knowledgeIndexMaxBytes':int(0,0),
 'context.workspaceNoteMaxBytes':int(2000),
 'context.libraryIndexMaxBytes':int(1200),
 'context.libraryIndexMaxEntries':int(40),
 'context.residentTaskLimit':int(20),
 'effects.maxAttempts':int(8),
 'effects.minDelayMs':ms(2000),
 'effects.maxDelayMs':ms(60000),
 'effects.scanIntervalMs':ms(1000),
 'tasks.listPageSize':int(50),
 'tasks.maxSteers':int(20),
 'tasks.maxSteerCodePoints':int(4000),
 'spawn.maxDepth':int(2,0),
 'spawn.maxChildren':int(5,0),
 'spawn.maxTree':int(20),
 'watchdog.stallMinutes':int(20),
 'watchdog.scanIntervalMs':ms(60000),
 'triggers.scanIntervalMs':ms(1000),
 'triggers.eventDedupeMs':ms(60000),
 'workspacesRoot':directory,
 'diagnostics.errorDetailMaxChars':int(160,1,10000),
 'writeLockTimeoutMs':ms(CORE_WRITE_LOCK_DEFAULT),
};
const PLUGINS={
 'web-search':{
  batchConcurrency:int(1,1,4),batchTimeoutMs:ms(0,0),requestTimeoutMs:ms(20000),
  batchMaxQueries:int(12),defaultLimit:int(8),maxLimit:int(20),batchDefaultPerQuery:int(5),batchMaxPerQuery:int(10),
 },
 'ui-web':{port:int(7788,1,65535),maxBodyBytes:int(65536),sseHeartbeatMs:ms(15000)},
 'connector-wechat':{
  outboundMediaMaxBytes:int(20971520),pollTimeoutMs:ms(36000),apiTimeoutMs:ms(15000),
  mediaTimeoutMs:ms(120000),loginTimeoutMs:ms(480000),sendMaxAttempts:int(3),sendRetryBaseMs:ms(500),
  outboxMaxAttempts:int(3),outboxRetryMaxMs:ms(60000),readEscalateAfter:int(3),readDeadAfterMs:ms(86400000),
 },
};
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const own=(object,key)=>object!=null&&Object.hasOwn(object,key)?object[key]:undefined;
const envKey=key=>'SHEN_'+key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^a-zA-Z0-9]/g,'_').toUpperCase();
function getAt(obj,path,source){
 const parts=path.split('.');
 for(const [i,part] of parts.entries()){
  if(obj===undefined)return undefined;
  if(!isObject(obj))throw Error(`Invalid config ${parts.slice(0,i).join('.')||'(root)'} (${source}): expected an object`);
  obj=own(obj,part);
 }
 return obj;
}
function putAt(obj,path,value){
 const parts=path.split('.');
 for(const part of parts.slice(0,-1))obj=obj[part]??={};
 obj[parts.at(-1)]=value;
}
function checked(def,value,key,source){
 // Do not echo values (paths and malformed objects can contain secrets).
 if(!def.check(value))throw Error(`Invalid config ${key} (${source}): expected ${def.type}`);
 return value;
}
function effective(def,keys,file,plugin,fallback=def.value,environment=process.env){
 for(const key of keys){
  const env=envKey(key);
  if(!Object.hasOwn(environment,env))continue;
  const raw=environment[env];
  let value=raw;
  // Preserve #327's decimal/blank environment syntax for spawn quotas.
  if(key.startsWith('spawn.')){
   if(raw===undefined||raw.trim()==='')continue;
   value=/^\d+$/.test(raw.trim())?Number(raw):NaN;
  }else if(!def.string){try{value=JSON.parse(raw);}catch{throw Error(`Invalid config ${key} (${env}): expected ${def.type}`);}}
  return checked(def,value,key,env);
 }
 for(const key of keys){
  const value=getAt(file,key,'config.json');
  if(value!==undefined)return checked(def,value,key,'config.json');
 }
 if(plugin!==undefined)return checked(def,plugin,keys[0],'plugins.json');
 return structuredClone(fallback);
}
const pluginKey=(id,key)=>`${id}.${key}`;
function definition(key){
 const [head,leaf,...rest]=key.split('.');
 return own(CORE,key)??(!rest.length?own(own(PLUGINS,head),leaf):undefined)
  ??(/^processPlugins\.[a-z][a-z0-9-]{1,40}\.(readyTimeoutMs|callTimeoutMs)$/.test(key)?CORE[`processPlugins.${rest[0]}`]:undefined);
}
export function validateConfigValue(key,value){
 const def=definition(key);
 if(def)checked(def,value,key,'config.json');
}
export function configDefaults(group){
 if(Object.hasOwn(PLUGINS,group))return Object.fromEntries(Object.entries(PLUGINS[group]).map(([key,def])=>[key,structuredClone(def.value)]));
 const out={};
 for(const [key,def] of Object.entries(CORE)){
  if(!group||key.startsWith(`${group}.`))putAt(out,group?key.slice(group.length+1):key,structuredClone(def.value));
 }
 return out;
}
export function loadConfigFile(home=HOME){return readJson(CONFIG(home),{});}
export function initLanguage(home=HOME){
 return setLanguage(resolveLanguage(undefined,undefined,undefined,loadConfigFile(home)?.language));
}
export function loadConfig(home=HOME){return configWithDefaults(loadConfigFile(home));}
function configWithDefaults(raw){
 const out={...DEFAULTS,...raw};
 for(const [key,def] of Object.entries(CORE)){
  // Clone a section before writing effective values (never mutate raw or DEFAULTS).
  let value;
  try{value=effective(def,[key],raw);}
  catch(error){
   // An invalid spawn quota must not block normal dispatch or application startup.
   // The dispatcher reads the same settings separately and fails closed for spawn_task.
   if(key==='pluginMirrors'||key==='mirrorFirst')value=structuredClone(def.value);
   else if(key.startsWith('spawn.'))value=null;
   else throw error;
  }
  if(key.includes('.')){
   const head=key.split('.')[0];
   if(out[head]===raw?.[head])out[head]=isObject(raw?.[head])?structuredClone(raw[head]):{};
  }
  putAt(out,key,value);
 }
 const retry=out.modelRetry;
 if([retry.schedules.network,retry.schedules.rate].some(table=>table.some(ms=>ms>retry.maxRetryAfterMs)))
  throw Error('Invalid config modelRetry.maxRetryAfterMs: must be at least every delay in modelRetry.schedules');
 if(out.effects.minDelayMs>out.effects.maxDelayMs)throw Error('Invalid config effects.maxDelayMs: must be at least effects.minDelayMs');
 return out;
}
export function showRuntimeConfig(home=HOME){
 const config=loadConfig(home);
 for(const [id,defs] of Object.entries(PLUGINS)){
  const effective=resolvePluginSettings({home,id});
  config[id]=Object.fromEntries(Object.keys(defs).map(key=>[key,effective[key]]));
 }
 return config;
}
const resolvedPlugins=new WeakSet();
export function resolvePluginSettings({home,id,runtime,declared={},user,guest=false}){
 user??=(home?pluginRow(home,id)?.config:undefined)??{};
 if(resolvedPlugins.has(user))return user;
 const file=home?loadConfigFile(home):{};
 const settings={...declared,...user};
 for(const [key,def] of Object.entries(own(PLUGINS,id)||{})){
  const fallback=id==='ui-web'&&key==='port'&&guest?GUEST_WEB_PORT:def.value;
  settings[key]=effective(def,[pluginKey(id,key)],file,own(user,key),fallback);
 }
 if(runtime==='process'){
  for(const key of ['readyTimeoutMs','callTimeoutMs']){
   const global=`processPlugins.${key}`;
   settings[key]=effective(CORE[global],[`processPlugins.${id}.${key}`,global],file,own(user,key));
  }
 }
 resolvedPlugins.add(settings);
 return settings;
}
export function restrictSettings(settings,restrict){
 const restricted=restrict(settings);
 resolvedPlugins.add(restricted);
 return restricted;
}
const GUEST_WEB_PORT=7793;
/** Validate all registered leaves in a proposed file before persisting CLI edits. */
export function parsePluginSetting(id,key,raw,runtime){
 const field=runtime==='process'&&['readyTimeoutMs','callTimeoutMs'].includes(key)
  ?`processPlugins.${id}.${key}`:pluginKey(id,key);
 const def=definition(field);
 if(!def)return undefined;
 let value;
 try{value=JSON.parse(raw);}catch{throw Error(`Invalid config ${field} (plugins.json): expected ${def.type}`);}
 return checked(def,value,field,'plugins.json');
}
export function validateConfigFile(file){
 for(const key of Object.keys(CORE).concat(Object.entries(PLUGINS).flatMap(([id,defs])=>Object.keys(defs).map(key=>pluginKey(id,key))))){
  const value=getAt(file,key,'config.json');
  if(value!==undefined)validateConfigValue(key,value);
 }
 for(const id of Object.keys(file.processPlugins||{})){
  if(!/^[a-z][a-z0-9-]{1,40}$/.test(id))continue;
  for(const field of ['readyTimeoutMs','callTimeoutMs']){
   const key=`processPlugins.${id}.${field}`;
   const value=getAt(file,key,'config.json');
   if(value!==undefined)validateConfigValue(key,value);
  }
 }
 configWithDefaults(file);
}
/** Direct JS factories also use this accessor, without reading an unrelated home. */
export function resolveCoreSettings(group,home,environment=process.env){
 const out={};
 const file=home?loadConfigFile(home):{};
 for(const [key,def] of Object.entries(CORE)){
  if(key.startsWith(`${group}.`))putAt(out,key.slice(group.length+1),effective(def,[key],file,undefined,def.value,environment));
 }
 return out;
}
export function resolvePluginDownloadSettings(home,warn=message=>console.error(message)){
 const file=loadConfigFile(home);
 const out={};
 for(const key of ['pluginMirrors','mirrorFirst']){
  try{out[key]=effective(CORE[key],[key],file);}
  catch(error){warn(error.message);out[key]=structuredClone(CORE[key].value);}
 }
 return out;
}
export function writeConfigFile(next){mkdirSync(HOME,{recursive:true});return atomicJson(CONFIG(),next||{});}
// Preserve the legacy persisted defaults, but don't freeze environment values or
// new derived defaults into config.json (which would shadow plugin settings).
export function saveConfig(patch){return writeConfigFile({...DEFAULTS,...loadConfigFile(),...patch});}
export const CONFIG_DEFAULTS={...DEFAULTS,...configDefaults(),...Object.fromEntries(Object.keys(PLUGINS).map(id=>[id,configDefaults(id)]))};

// ────────────────────────────────────────────────────────────────────────────
// 凭据只有**一个真相**：models.mjs 管的 credentials.json，格式 `{version,keys:{ENV:值}}`。
//
// 这里原来还留着老的单密钥格式（`{apiKey:'sk-...'}`）读写函数：读同一个文件、
// 却按另一种结构解，等于同一份数据两个说法——用户就被它误导过，差点以为文件结构不对。
// 那几个函数全项目没人调用（loadKeys/saveKey/applyKeys 才是真路径），已删除。
// 老格式若还留在磁盘上，models.mjs 的 loadKeys 会在第一次读到时就地升级成新格式。
// ────────────────────────────────────────────────────────────────────────────

export {CONFIG as configPath};
