/**
 * 插件清单（shen-plugin.json）的读取与校验。
 * 纪律：**写错就当场报错**，不静默修正——静默修正会把错误藏起来（同 tool-helper.mjs）。
 */
import {t,translate} from '../i18n.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

export const API_VERSION='1';
export const RUNTIMES=['node','process','mcp'];
// ★ 只保留**真有消费链**的能力（用户口径 2026-10-17：语言包/空壳插槽删掉）：
//   语言包（locale）只有"登记"没有"读取"，已删除；service 由 host.startServices 真正启动，保留。
export const KINDS=['tools','commands','prompt','ui','channel','service','mcp','events','driver'];
export const SCOPES=['frontend','backend','both'];

/** 清单文件名（按顺序找第一个存在的）。 */
export const MANIFEST_NAMES=['shen-plugin.json','plugin.json'];

export function manifestPath(dir){
 for(const name of MANIFEST_NAMES){
  const file=join(dir,name);
  if(existsSync(file))return file;
 }
 return '';
}

/** 校验一份清单，返回 {ok, manifest} 或 {ok:false, error}。 */
export function parseManifest(raw,{dir=''}={}){
 if(!raw||typeof raw!=='object')return {ok:false,error:t('plugins.manifest.parse-manifest.manifest-must-json-object')};
 const id=String(raw.id||'').trim();
 if(!/^[a-z][a-z0-9-]{1,40}$/.test(id))return {ok:false,error:t('plugins.manifest.parse-manifest.invalid-plugin-id-arg1', {arg1: `${JSON.stringify(raw.id)}`})};
 const apiVersion=String(raw.apiVersion||'').trim();
 if(apiVersion!==API_VERSION)return {ok:false,error:t('plugins.manifest.parse-manifest.api-version-must-api-version', {API_VERSION: `${API_VERSION}`, arg2: `${JSON.stringify(raw.apiVersion)}`})};
 const runtime=String(raw.runtime||'node');
 if(!RUNTIMES.includes(runtime))return {ok:false,error:t('plugins.manifest.parse-manifest.runtime-must-one-arg1', {arg1: `${RUNTIMES.join(' / ')}`, runtime: `${runtime}`})};
 const kinds=Array.isArray(raw.kinds)?raw.kinds.map(String):[];
 for(const kind of kinds){
  if(!KINDS.includes(kind))return {ok:false,error:t('plugins.manifest.parse-manifest.unknown-plugin-capability-kinds', {kind: `${kind}`})};
 }
 if(!kinds.length&&runtime!=='mcp')return {ok:false,error:t('plugins.manifest.parse-manifest.kinds-must-list-least')};
 const scope=String(raw.scope||'both');
 if(!SCOPES.includes(scope))return {ok:false,error:t('plugins.manifest.parse-manifest.scope-must-one-arg1', {arg1: `${SCOPES.join(' / ')}`, scope: `${scope}`})};
 if(runtime==='process'&&!String(raw.command||'').trim())return {ok:false,error:t('plugins.manifest.parse-manifest.runtime-process-requires-command')};
 if(runtime==='mcp'&&!String(raw.command||'').trim())return {ok:false,error:t('plugins.manifest.parse-manifest.runtime-mcp-requires-command')};
 if(kinds.includes('driver')&&(runtime!=='node'||scope==='frontend')){
  return {ok:false,error:'kinds: driver requires runtime node and scope backend or both'};
 }
 const platforms=Array.isArray(raw.platforms)?raw.platforms.map(String):[];
 const config=(raw.config&&typeof raw.config==='object'&&!Array.isArray(raw.config))?raw.config:{};
 const requires=(raw.requires&&typeof raw.requires==='object'&&!Array.isArray(raw.requires))?raw.requires:{};
 return {ok:true,manifest:{
  id,
  name:String(raw.name||id),
  version:String(raw.version||'0.0.0'),
  apiVersion,
  runtime,
  entry:String(raw.entry||'index.mjs'),
  command:String(raw.command||''),
  args:Array.isArray(raw.args)?raw.args.map(String):[],
  cwd:String(raw.cwd||''),
  kinds,
  scope,
  defaultEnabled:raw.defaultEnabled!==false,
  platforms,
  description:String(raw.description||''),
  requires:{plugins:Array.isArray(requires.plugins)?requires.plugins.map(String):[],
   commands:Array.isArray(requires.commands)?requires.commands.map(String):[]},
  config,
  permissions:{env:Array.isArray(raw.permissions?.env)?raw.permissions.env.map(String):[]},
  builtin:false,
  dir,
 }};
}

/** 读目录里的清单。 */
export function loadManifestFrom(dir,{builtin=false}={}){
 const file=manifestPath(dir);
 if(!file)return {ok:false,error:t('plugins.manifest.load-manifest-from.dir-does-contain-arg2', {dir: `${dir}`, arg2: `${MANIFEST_NAMES.join(t('plugins.manifest.load-manifest-from'))}`})};
 let raw;
 try{raw=JSON.parse(stripBom(readFileSync(file,'utf8')));}
 catch(error){return {ok:false,error:t('plugins.manifest.load-manifest-from.manifest-valid-json-arg1', {arg1: `${error.message}`})};}
 const result=parseManifest(raw,{dir});
 if(builtin&&result.ok){
  const manifest=result.manifest;
  for(const field of ['name','description']){
   const key=`plugin.${manifest.id}.manifest.${field}`;
   // Only use the catalog for its bundled default; preserve custom manifests.
   if(manifest[field]===translate('en',key))manifest[field]=t(key);
  }
 }
 return result;
}

export function stripBom(text){return text.charCodeAt(0)===0xfeff?text.slice(1):text;}

/** 配置合并：清单默认值 → 用户覆盖。 */
export function mergeConfig(declared={},user={}){
 const out={};
 for(const [key,def] of Object.entries(declared||{})){
  const fallback=def&&typeof def==='object'&&'default' in def?def.default:undefined;
  out[key]=key in (user||{})?user[key]:fallback;
 }
 for(const [key,value] of Object.entries(user||{})){
  if(!(key in out))out[key]=value;
 }
 return out;
}

/** 配置合并：清单默认值 → 用户覆盖。 */