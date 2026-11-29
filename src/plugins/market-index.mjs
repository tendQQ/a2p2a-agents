import {createHash} from 'node:crypto';
import {resolvePluginDownloadSettings} from '../config.mjs';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {t} from '../i18n.mjs';
import {atomicJson} from '../storage.mjs';
import {githubJson} from './github-json.mjs';
import {pluginId} from './remote-source.mjs';

import {readPluginArchive} from './plugin-archive.mjs';
import {codeloadURL,deadlineFor,decodeBase64,elapsed,fetchPluginBytes,indexRepo,indexBranch,indexPath,mirrorSources,parseJson,readBytes} from './plugin-fetch.mjs';
import {isComparableVersion} from './plugin-version.mjs';
export {isNewer} from './plugin-version.mjs';

export const INDEX_URL=`https://api.github.com/repos/${indexRepo}/contents/${indexPath}?ref=${indexBranch}`;
const indexArchivesLimit=32*1024*1024;
const indexLimit=256*1024;
const githubSources=[
 {via:'api',ms:5000,url:()=>INDEX_URL},
 {via:'codeload',ms:60_000,url:()=>codeloadURL(indexRepo,`refs/heads/${indexBranch}`)},
 {via:'raw',ms:3000,url:()=>`https://raw.githubusercontent.com/${indexRepo}/${indexBranch}/${indexPath}`},
];

async function requestIndex(via,url,headers,signal){
 if(via==='api'){
  const response=await githubJson(url,{headers,signal,maxBytes:indexLimit*2});
  if(response.status===200)response.data=parseJson(decodeBase64(response.data,indexLimit));
  return response;
 }
 const response=await fetchPluginBytes(url,{headers,signal});
 if(!response.ok){await response.body?.cancel();return {status:response.status};}
 let data;
 if(via==='codeload'){
  const archive=await readBytes(response,indexArchivesLimit);
  const files=await readPluginArchive(archive,{signal,only:indexPath,maxBytes:indexLimit,maxExpanded:128*1024*1024});
  const file=files.get(indexPath);
  if(!file)throw new Error(`${indexPath} is missing in archive`);
  data=file.data;
 }else data=await readBytes(response,indexLimit);
 return {status:response.status,etag:response.headers.get('etag'),data:parseJson(data)};
}
const searchURL=new URL('https://api.github.com/search/repositories');
searchURL.searchParams.set('q','org:tendQQ a2p2a-plugin-');
searchURL.searchParams.set('per_page','100');
const TTL=24*60*60*1000;
const timeLimit=5000;
const retryDelay=60_000;
const schema=1;
const maxRows=150;
const maxBytes=1024*1024;
const absent=Symbol('missing cache');
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const line=(text,max=240)=>typeof text==='string'?text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').trim().slice(0,max):'';
const repoPattern=/^tendqq\/a2p2a-plugin-([a-z][a-z0-9-]{1,40})$/i;
const repoId=repo=>typeof repo==='string'?repoPattern.exec(repo)?.[1].toLowerCase():undefined;
const etag=value=>typeof value==='string'&&value.length<=256&&/^(?:W\/)?"[\x21\x23-\x7e]*"$/.test(value)?value:null;
const iso=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));

function strings(values){
 if(!Array.isArray(values)||values.length>24||!values.every(value=>line(value,120)))throw new Error('invalid index list');
 return values.map(value=>line(value,120));
}

export function validateIndex(raw){
 if(raw?.schema!==schema||!iso(raw.updated)||!Array.isArray(raw.plugins)||raw.plugins.length>maxRows)throw new Error('invalid plugin index schema');
 const seen=new Set();
 const plugins=raw.plugins.map(row=>{
  if(!plain(row)||typeof row.id!=='string'||!pluginId.test(row.id)||repoId(row.repo)!==row.id||seen.has(row.id)||
   !line(row.name,120)||!line(row.description)||!isComparableVersion(row.version)||
   !plain(row.requires)||typeof row.notes!=='string')throw new Error('invalid or duplicate plugin index entry');
  seen.add(row.id);
  return {id:row.id,name:line(row.name,120),description:line(row.description),repo:row.repo,version:row.version,
   platforms:strings(row.platforms),requires:{commands:strings(row.requires.commands),config:strings(row.requires.config),
    packages:row.requires.packages===undefined?[]:strings(row.requires.packages)},notes:line(row.notes)};
 });
 return {schema,updated:raw.updated,plugins};
}

function readJson(file,{optional=false}={}){
 const stat=lstatSync(file,{throwIfNoEntry:false});
 if(!stat&&optional)return absent;
 if(!stat?.isFile()||stat.size>maxBytes)throw new Error('missing, unreadable or oversized index file');
 return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}

function discoveries(items){
 if(!Array.isArray(items))throw new Error('invalid repository search response');
 const found=new Map();
 for(const row of items.slice(0,100)){
  const id=repoId(row?.full_name);
  if(!id||row.fork||row.archived||row.disabled||row.private)continue;
  found.set(id,{id,repo:row.full_name,name:id,description:line(row.description),discovered:true});
 }
 return [...found.values()];
}

export function createPluginIndex({root,home,signal,offline=process.env.A2P2A_PLUGIN_INDEX_OFFLINE==='1',
 warn=message=>console.error(message),log=message=>console.error(message),debug=process.env.SHEN_DEBUG==='1'?message=>console.error(message):()=>{}}){
 const cachePath=join(home,'plugin-index-cache.json');
 let builtin=null,cache=null,pending=null,loaded=false,retryAfter=0;
 let retryPlan;
 function sourcePlan(){
  const settings=resolvePluginDownloadSettings(home,warn);
  const mirrors=mirrorSources(settings,indexRepo,indexPath);
  const candidates=settings.mirrorFirst?[...mirrors,...githubSources]:[...githubSources,...mirrors];
  return {sources:candidates,plan:createHash('sha256').update(JSON.stringify(settings)).digest('hex')};
 }
 const warned=new Set();
 function warning(source,reason){
  if(warned.has(source))return;
  warned.add(source);
  warn(t('market.warning',{source,reason}));
 }
 function readLocal(){
  if(loaded)return;
  loaded=true;
  try{builtin=validateIndex(readJson(join(root,'plugins','index.json')));}
  catch{warning('plugins/index.json','invalid or missing JSON');}
  try{
   const raw=readJson(cachePath,{optional:true});
   if(raw===absent)return;
   if(raw.schema!==schema||!Number.isSafeInteger(raw.fetchedAt)||raw.fetchedAt<0||raw.fetchedAt>Date.now()+timeLimit)throw new Error('invalid cache timestamp');
   cache={schema,fetchedAt:raw.fetchedAt,etag:etag(raw.etag),validator:raw.validator,plan:raw.plan,index:raw.index===null?null:validateIndex(raw.index),discovered:discoveries(
    Array.isArray(raw.discovered)?raw.discovered.map(row=>({full_name:row?.repo,description:row?.description})):[])};
  }catch{warning('plugin-index-cache.json','invalid or unreadable JSON');}
 }
 function snapshot(){
  readLocal();
  const indexed=new Map(builtin?.plugins.map(row=>[row.id,row]));
  for(const row of cache?.index?.plugins??[])indexed.set(row.id,row);
  const listed=[...indexed.values()].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const found=(cache?.discovered??[]).filter(row=>!indexed.has(row.id));
  return {listed,found,source:cache?.index?'cache':'builtin'};
 }
 function refresh(){
  readLocal();
  if(offline||signal?.aborted)return Promise.resolve();
  if(pending)return pending;
  const {sources,plan}=sourcePlan();
  if(cache&&(cache.plan===plan||(cache.plan===undefined&&!sources.some(source=>source.via==='mirror')))&&Date.now()-cache.fetchedAt<TTL){debug(`Plugin index: TTL hit at ${cachePath}; no HTTP requests`);return Promise.resolve();}
  if(retryPlan===plan&&Date.now()<retryAfter)return Promise.resolve();
  pending=update(sources,plan).finally(()=>{pending=null;});
  return pending;
 }
 async function update(sources,plan){
  let nextIndex=cache?.index??null,nextEtag=cache?.etag??null,validator=cache?.validator,found=cache?.discovered??[];
  let indexOK=false,searchOK=false;
  const indexTask=async()=>{
   let reason;
   for(const source of sources){
    if(signal?.aborted)return;
    const start=performance.now();
    const deadline=deadlineFor(signal,source.ms??5000);
    try{
     const url=source.url();
     const key=createHash('sha256').update(`${source.via} ${url}`).digest('hex');
     const conditional=validator===key&&nextIndex?nextEtag:null;
     debug(`Plugin index request: via=${source.via}${source.label??''}${conditional?` If-None-Match: ${conditional}`:''}`);
     const response=await requestIndex(source.via,url,conditional?{'if-none-match':conditional}:{},deadline.signal);
     if(response.status===200){nextIndex=validateIndex(response.data);nextEtag=etag(response.etag);}
     else if(response.status!==304||!conditional)throw new Error(`HTTP ${response.status}`);
     validator=key;
     indexOK=true;
     log(`Plugin index: via=${source.via}${source.label??''} elapsed=${elapsed(start)}ms result=ok HTTP ${response.status}, ETag: ${nextEtag??'—'}, updated=${nextIndex.updated} entries=${nextIndex.plugins.length}`);
     return;
    }catch(error){
     reason=signal?.aborted?'aborted':deadline.reason(error);
     log(`Plugin index: via=${source.via}${source.label??''} elapsed=${elapsed(start)}ms result=failed reason=${reason}`);
    }
   }
   if(!signal?.aborted){
    log(`Plugin index: via=${nextIndex?'cache':'builtin'} result=fallback`);
    warning('remote',`${reason}; ${nextIndex?'using cached index':'using built-in index'}`);
   }
  };
  const searchTask=async()=>{
   const deadline=deadlineFor(signal,timeLimit);
   try{
    debug(`GET ${searchURL}`);
    const response=await githubJson(searchURL,{signal:deadline.signal,maxBytes:1024*1024});
    if(response.status!==200)throw new Error(`HTTP ${response.status}`);
    found=discoveries(response.data?.items);
    searchOK=true;
   }catch(error){if(!signal?.aborted)warning('GitHub search',deadline.reason(error));}
  };
  await Promise.all([indexTask(),searchTask()]);
  if(signal?.aborted)return;
  if(!indexOK){retryAfter=Date.now()+retryDelay;retryPlan=plan;}
  if(!indexOK&&!searchOK)return;
  // Retain a stale index if refresh fails, without extending its freshness.
  cache={schema,fetchedAt:indexOK?Date.now():cache?.fetchedAt??0,etag:nextEtag,validator,plan:indexOK?plan:cache?.plan,index:nextIndex,discovered:found};
  try{atomicJson(cachePath,cache);debug(`Plugin index: saved ${cachePath}`);}
  catch{warning('plugin-index-cache.json','could not save cache');}
 }
 return {snapshot,refresh};
}
