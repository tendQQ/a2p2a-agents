import {appendFileSync,closeSync,mkdirSync,openSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {withPathLock} from './write-lock.mjs';
import {loadMcpPlugin,loadMcpServers,mcpPath,normalizeMcpServers,saveMcpServers} from './mcp.mjs';
import {t} from './i18n.mjs';

const msg=(key,vars)=>t(`mcp.manage.${key}`,vars);
const entries=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value):[];
export function mcpRedactor(...specs){
 const variants=specs.flatMap(spec=>[...entries(spec?.env),...entries(spec?.headers)]).map(([,value])=>value)
  .filter(value=>typeof value==='string'&&value.length).flatMap(value=>[value,JSON.stringify(value).slice(1,-1),encodeURIComponent(value.toWellFormed())]);
 const pattern=variants.length?new RegExp([...new Set(variants)].sort((a,b)=>b.length-a.length)
  .map(value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g'):null;
 return value=>pattern?String(value??'').replace(pattern,'[REDACTED]'):String(value??'');
}
function endpoint(value){
 try{const url=new URL(value);return `${url.origin}${url.pathname}`;}
 catch{return value==null?null:'[invalid URL]';}
}
// Atomic replace alone does not serialize read/modify/write across CLI processes.
function mutate(home,fn){
 mkdirSync(home,{recursive:true});
 const path=join(home,'mcp.json.lock');
 let fd;
 try{fd=openSync(path,'wx',0o600);}
 catch(error){if(error.code==='EEXIST')throw Error(msg('busy',{path}));throw error;}
 try{return fn();}
 finally{try{closeSync(fd);}finally{unlinkSync(path);}}
}

/** Shared by interactive slash commands and standalone CLI. */
export function mcpManagement({home,cwd=process.cwd(),kernel=null,source='tool'}={}){
 const load=()=>{
  if(!home)throw Error(msg('no-home'));
  try{return loadMcpServers(home);}
  catch(error){throw Error(msg('read-error',{code:error.code??'invalid JSON/config',path:mcpPath(home)}));}
 };
 const save=rows=>{
  try{saveMcpServers(home,rows);}
  catch(error){throw Error(msg('save-error',{code:error.code??'invalid configuration'}));}
 };
 const audit=(action,name,spec,redact,phase)=>{
  const url=endpoint(spec?.url);
  appendFileSync(join(home,'mcp-audit.jsonl'),JSON.stringify({time:new Date().toISOString(),source,event:`mcp_${action}`,
   serverName:redact(name),command:typeof spec?.command==='string'?redact(spec.command):null,
   url:url===null?null:redact(url),envKeys:entries(spec?.env).map(([key])=>key),phase})+'\n',{mode:0o600});
 };
 const probe=async server=>(await loadMcpPlugin()).probeMcpServer(server);
 const notFound=name=>msg('not-found',{name});
 async function change(action,input){
  if(!home)return {ok:false,stored:false,error:msg('no-home')};
  return withPathLock(mcpPath(home),async()=>{
   let redact=mcpRedactor(input),server,recorded=false,stored=false,failure;
   const name=typeof input.serverName==='string'?input.serverName.trim():'';
   const add=action==='add';
   try{
    mutate(home,()=>{
     const rows=load();
     redact=mcpRedactor(input,...rows);
     if(add){
      const names=[...new Set([...rows.map(row=>row.serverName),...(kernel?.mcpStatus?.()??[]).map(row=>row.serverName)])].sort();
      if(names.includes(name)){
       failure={code:'MCP_NAME_CONFLICT',existingNames:names.map(redact),error:redact(msg('duplicate',{name,names:names.join(', ')}))};
       return;
      }
      for(const key of ['env','headers']){
       if(input[key]!==undefined&&(!input[key]||typeof input[key]!=='object'||Array.isArray(input[key])||
        entries(input[key]).some(([,value])=>typeof value!=='string')))throw Error(`${key} must be an object with string values`);
      }
      [server]=normalizeMcpServers([{...input,serverName:name,startupTimeoutMs:undefined,toolCallTimeoutMs:undefined,failOnStartupError:undefined}],{cwd});
     }else{
      server=rows.find(row=>row.serverName===name);
      if(!server){failure={error:redact(notFound(name))};return;}
     }
     // Audit before commit. If the audit sink is unwritable, don't mutate config.
     audit(action,name,server,redact,'before-write');recorded=true;
     save(add?[...rows,server]:rows.filter(row=>row!==server));stored=true;
    });
   }catch(error){failure={error:redact(error.message)};}
   if(!recorded){
    try{mkdirSync(home,{recursive:true});audit(action,name,server??input,redact,'rejected');}
    catch{return {ok:false,stored:false,error:msg('audit-error')};}
   }
   if(failure)return {ok:false,stored,...failure};
   try{
    if(!add){
     await kernel?.unmountManagedMcp?.(name);
     return {ok:true,stored:true,serverName:redact(name),visibility:msg(kernel?.unmountManagedMcp?'removed':'removed-offline')};
    }
    const result=kernel?.mountManagedMcp?await kernel.mountManagedMcp(server):await probe(server);
    if(result.state&&result.state!=='connected')throw Error(result.reason??msg('not-connected'));
    return {ok:true,stored:true,serverName:redact(name),tools:(result.tools??[]).map(redact),elapsedMs:result.elapsedMs,
     visibility:msg(kernel?.mountManagedMcp?'visible':'next-start')};
   }catch(error){
    return {ok:false,stored:true,serverName:redact(name),error:redact(error.message),
     ...(add?{tools:[],visibility:msg('unavailable')}:{})};
   }
  });
 }
 return {
  list(){
   const byName=new Map((kernel?.mcpStatus?.()??[]).map(row=>[row.serverName,row]));
   return {servers:load().map(row=>{
    const live=byName.get(row.serverName);
    return {serverName:row.serverName,transport:row.transport,state:live?.state??'configured',toolCount:live?.toolCount??0};
   })};
  },
  add:input=>change('add',input??{}),remove:input=>change('remove',input??{}),
  async test({serverName}={}){
   const rows=load(),server=rows.find(row=>row.serverName===serverName),redact=mcpRedactor(...rows);
   if(!server)return {ok:false,error:redact(notFound(serverName))};
   try{
    const result=await probe(server);
    return {ok:true,serverName:redact(serverName),tools:result.tools.map(redact),elapsedMs:result.elapsedMs};
   }catch(error){return {ok:false,error:redact(error.message)};}
  },
 };
}
