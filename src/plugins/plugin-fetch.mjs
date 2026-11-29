import {performance} from 'node:perf_hooks';

export const indexRepo='tendQQ/a2p2a-agents';
export const indexBranch='main';
export const indexPath='plugins/index.json';
export const elapsed=start=>Math.round(performance.now()-start);
export const requestReason=error=>String(error?.message==='fetch failed'
 ?`network unavailable (${error.cause?.code||'fetch failed'})`:error?.message||'request failed')
 .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').slice(0,360);

export function deadlineFor(signal,ms){
 const timeout=AbortSignal.timeout(ms);
 return {signal:signal?AbortSignal.any([signal,timeout]):timeout,
  reason:error=>timeout.aborted?`timeout after ${ms} ms`:requestReason(error)};
}

export function mirrorBase(template,repo){
 const [owner,name]=repo.split('/');
 const target=new URL(template.replaceAll('{owner}',encodeURIComponent(owner)).replaceAll('{repo}',encodeURIComponent(name)));
 const loopback=['127.0.0.1','localhost','[::1]'].includes(target.hostname);
 if((target.protocol!=='https:'&&!(target.protocol==='http:'&&loopback))||
  target.username||target.password||target.search||target.hash||/[{}]/.test(decodeURI(target.href)))throw new Error('Invalid plugin mirror URL');
 return target.href.replace(/\/+$/,'');
}

export function mirrorSources({pluginMirrors},repo,suffix){
 return pluginMirrors.map((template,i)=>({via:'mirror',label:` mirror=${i+1}`,url:()=>`${mirrorBase(template,repo)}/${suffix}`}));
}

export function codeloadURL(repo,ref){return `https://codeload.github.com/${repo}/tar.gz/${ref}`;}

export function fetchPluginBytes(url,{signal,headers={}}={}){
 return fetch(url,{signal,redirect:'error',headers:{'user-agent':'a2p2a-agents',...headers}});
}

export async function readBytes(response,maxBytes){
 if(!response.body)return Buffer.alloc(0);
 const reader=response.body.getReader();
 const chunks=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>maxBytes)throw new Error('Response exceeds size limit');
   chunks.push(value);
  }
 }finally{
  await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
 return Buffer.concat(chunks,size);
}

export function parseJson(data){
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
}

export function decodeBase64(data,maxBytes){
 const content=data?.encoding==='base64'&&typeof data.content==='string'?data.content.replace(/\r?\n/g,''):null;
 if(content===null||content.length>4*Math.ceil(maxBytes/3))throw new Error('Invalid base64 response');
 const bytes=Buffer.from(content,'base64');
 if(bytes.length>maxBytes||bytes.toString('base64')!==content)throw new Error('Invalid base64 response');
 return bytes;
}
