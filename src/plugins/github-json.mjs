// Shared by the plugin market and the official GitHub installer. Keep these
// requests unauthenticated and do not let a response redirect to another host.
import {fetchPluginBytes,parseJson,readBytes} from './plugin-fetch.mjs';

export async function githubJson(url,{signal,maxBytes=512*1024,headers={}}={}){
 const target=new URL(url);
 if(target.origin!=='https://api.github.com'||target.username||target.password)throw new Error('Unsupported GitHub URL');
 const response=await fetchPluginBytes(target,{signal,headers:{accept:'application/json',...headers}});
 if(!response.ok){
  await response.body?.cancel();
  return {status:response.status};
 }
 const body=await readBytes(response,maxBytes);
 let data;
 try{data=parseJson(body);}
 catch{throw new Error('Invalid GitHub JSON');}
 return {status:response.status,data,etag:response.headers.get('etag')};
}
