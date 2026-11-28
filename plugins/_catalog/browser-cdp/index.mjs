import {stat,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createConnection} from 'node:net';

const exec=promisify(execFile);
const DEADLINE=60000;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function portOpen(port){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});
  socket.setTimeout(1000);
  socket.once('connect',()=>{socket.destroy();resolve(true);});
  socket.once('timeout',()=>{socket.destroy();reject(Error('CDP port probe timed out'));});
  socket.once('error',error=>{socket.destroy();error.code==='ECONNREFUSED'?resolve(false):reject(error);});
 });
}

// No remote hosts, URL overrides, arbitrary CDP commands or browser launch/kill API.
async function json(port,route){
 const response=await fetch(`http://127.0.0.1:${port}${route}`,{signal:AbortSignal.timeout(2500),redirect:'error'});
 if(!response.ok)throw Error(`CDP HTTP ${response.status}`);
 return response.json();
}
function localSocket(url,port){
 const u=new URL(url);
 if(u.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||Number(u.port)!==port)throw Error('Nonlocal CDP endpoint rejected');
 u.hostname='127.0.0.1';return u.href;
}
export async function connect(port){
 const version=await json(port,'/json/version');
 const ws=new WebSocket(localSocket(version.webSocketDebuggerUrl,port));
 const pending=new Map(),listeners=new Set();let next=1;
 const closed=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP disconnected'));}pending.clear();for(const fn of listeners)fn({method:'disconnected'});};
 ws.addEventListener('close',closed);
 ws.addEventListener('message',event=>{
  let message;try{message=JSON.parse(event.data);}catch{return;}
  const p=pending.get(message.id);
  if(p){pending.delete(message.id);clearTimeout(p.timer);message.error?p.reject(Error(message.error.message)):p.resolve(message.result);}
  else for(const fn of listeners)fn(message);
 });
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ws.close();reject(Error('CDP connect timeout'));},5000);
  ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
  ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('CDP connect failed'));},{once:true});
 });
 return {
  on:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
  send(method,params={},sessionId){
   return new Promise((resolve,reject)=>{
    if(ws.readyState!==WebSocket.OPEN){reject(Error('CDP disconnected'));return;}
    const id=next++;const timer=setTimeout(()=>{pending.delete(id);reject(Error(`CDP timeout: ${method}`));},5000);
    pending.set(id,{resolve,reject,timer});
    try{ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));}catch(error){pending.delete(id);clearTimeout(timer);reject(error);}
   });
  },
  close(){listeners.clear();closed();ws.close();},
 };
}
function flag(command,name){
 const m=command.match(new RegExp('(?:^|\\s)(?:"--'+name+'=([^"\\r\\n]*)"|--'+name+'(?:=|\\s+)(?:"([^"]*)"|([^\\s]+)))'));
 return m?.[1]??m?.[2]??m?.[3];
}
const normal=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
async function assertOwned(cdp,port,profile){
 if(!profile||!path.isAbsolute(profile))throw Error('Set browser-cdp.config.userDataDir to our independent browser profile first');
 let args;
 try{args=(await cdp.send('Browser.getBrowserCommandLine')).arguments;}catch{}
 if(args){
  const read=name=>{const a=args.find(x=>x.startsWith(`--${name}=`)),i=args.indexOf(`--${name}`);return a?.slice(name.length+3)??(i>=0?args[i+1]:undefined);};
  if(Number(read('remote-debugging-port'))===port&&normal(read('user-data-dir')||'.')===normal(profile))return;
 }
 // B does not always launch with --enable-automation, so the CDP command can be unavailable.
 if(process.platform==='win32'){
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('msedge.exe','chrome.exe','chromium.exe') } | Select-Object -ExpandProperty CommandLine | ConvertTo-Json -Compress"],{timeout:8000,windowsHide:true,maxBuffer:2*1024*1024});
  const commands=JSON.parse(stdout||'[]');
  if([commands].flat().some(command=>typeof command==='string'&&Number(flag(command,'remote-debugging-port'))===port&&flag(command,'user-data-dir')&&normal(flag(command,'user-data-dir'))===normal(profile)))return;
 }
 throw Error('CDP browser ownership mismatch: port/profile must identify our independent instance');
}
async function page(cdp,port,tabId){
 const tabs=(await json(port,'/json/list')).filter(x=>x.type==='page');
 const tab=tabId?tabs.find(x=>x.id===tabId):tabs[0];
 if(!tab)throw Error('Page tab not found');
 const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:tab.id,flatten:true});
 return {tabId:tab.id,sessionId,send:(method,params)=>cdp.send(method,params,sessionId)};
}

let cleanup=async()=>{};
export default {
 async setup(api){
  const connections=new Set();let active=null,last=null,disposed=false,busy=false;
  async function stopJob(job,result){
   if(job.finishing)return job.finishing;
   job.finishing=(async()=>{
    clearTimeout(job.timer);job.off();
    try{await job.cdp.send('Browser.setDownloadBehavior',{behavior:'default',eventsEnabled:false});}catch{}
    job.cdp.close();connections.delete(job.cdp);
    if(active===job)active=null;
    last=result;job.resolve(result);return result;
   })();return job.finishing;
  }
  async function arm(cdp,target,directory,signal){
   const {frameTree}=await target.send('Page.getFrameTree');const frames=new Set();
   const add=tree=>{frames.add(tree.frame.id);for(const child of tree.childFrames||[])add(child);};add(frameTree);
   let resolve;const done=new Promise(r=>{resolve=r;});
   const job={cdp,directory,tabId:target.tabId,resolve,done,guid:null};active=job;last=null;
   const abort=()=>void stopJob(job,{ok:false,state:'aborted',directory});
   const off=cdp.on(event=>{
    if(event.method==='disconnected'){void stopJob(job,{ok:false,state:'disconnected',directory});return;}
    const p=event.params||{};
    if(event.method==='Browser.downloadWillBegin'&&frames.has(p.frameId)&&!job.guid){job.guid=p.guid;job.suggestedFilename=p.suggestedFilename;}
    if(event.method==='Browser.downloadProgress'&&p.guid===job.guid){
     job.receivedBytes=p.receivedBytes;job.totalBytes=p.totalBytes;
     if(p.state==='canceled')void stopJob(job,{ok:false,state:'canceled',directory,guid:job.guid});
     if(p.state==='completed')void (async()=>{
      // allowAndName makes the exact disk filename deterministic, including collisions.
      const file=path.join(directory,job.guid);
      try{let disk;for(let i=0;i<20;i++){try{disk=await stat(file);break;}catch{await pause(50);}}
       if(!disk?.isFile()||disk.size!==p.receivedBytes)throw Error('Completed download size does not match disk');
       await stopJob(job,{ok:true,state:'completed',directory,path:file,guid:job.guid,suggestedFilename:job.suggestedFilename,size:disk.size});
      }catch(error){await stopJob(job,{ok:false,state:'failed',directory,error:error.message});}
     })();
    }
   });
   job.off=()=>{off();signal?.removeEventListener('abort',abort);};
   job.timer=setTimeout(()=>void stopJob(job,{ok:false,state:'timeout',directory,guid:job.guid}),DEADLINE);job.timer.unref?.();
   signal?.addEventListener('abort',abort,{once:true});
   try{await cdp.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:directory,eventsEnabled:true});}
   catch(error){await stopJob(job,{ok:false,state:'failed',directory,error:error.message});throw error;}
   if(signal?.aborted)abort();
   return job;
  }
  api.registerTool({
   name:'browser_cdp',
   description:'Own CDP only: upload path to selector; download path/selector or poll; close browser. Config port/profile.',
   scope:'frontend',
   parameters:{type:'object',properties:{action:{type:'string',enum:['upload','download','close']},selector:{type:'string'},path:{type:'string'},tabId:{type:'string'}},required:['action']},
   async execute(args,ctx){
    if(disposed)return {ok:false,error:'Plugin disposed'};
    if(!['upload','download','close'].includes(args.action))return {ok:false,error:'Unknown action'};
    if(args.action==='download'&&!args.selector&&!args.path){
     return active?{ok:true,state:active.guid?'inProgress':'armed',directory:active.directory,tabId:active.tabId,guid:active.guid,receivedBytes:active.receivedBytes??0,totalBytes:active.totalBytes??0}:last||{ok:false,state:'idle'};
    }
    if(busy)return {ok:false,error:'CDP operation in progress'};
    busy=true;let cdp,retained=false;
    try{
     const port=Number(api.config.port);
     if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid configured CDP port');
     ctx?.signal?.throwIfAborted();
     cdp=await connect(port);connections.add(cdp);
     await assertOwned(cdp,port,api.config.userDataDir);
     if(args.action==='close'){
      if(active)await stopJob(active,{ok:false,state:'closed',directory:active.directory});
      // A disconnect alone is not proof of closure. Confirm that the HTTP port disappears.
      let closeError;try{await cdp.send('Browser.close');}catch(error){closeError=error;}
      for(let i=0;i<50;i++){
       if(!await portOpen(port))return {ok:true,closed:true,port};
       await pause(100);
      }
      throw closeError||Error('Browser close did not remove the CDP endpoint');
     }
     const target=await page(cdp,port,args.tabId);
     const cwd=ctx?.cwd||process.cwd();
     if(args.action==='upload'){
      if(!args.path||!args.selector)throw Error('upload requires path and selector');
      const file=path.resolve(cwd,args.path),disk=await stat(file);
      if(!disk.isFile())throw Error('Upload path must be a disk file');
      const {root}=await target.send('DOM.getDocument');
      const {nodeId}=await target.send('DOM.querySelector',{nodeId:root.nodeId,selector:args.selector});
      if(!nodeId)throw Error('File input selector not found');
      await target.send('DOM.setFileInputFiles',{nodeId,files:[file]});
      return {ok:true,tabId:target.tabId,path:file,name:path.basename(file),size:disk.size};
     }
     if(active)throw Error('A download is already armed; poll without path/selector until it finishes (60s deadline)');
     if(!args.path)throw Error('download requires a destination directory');
     const directory=path.resolve(cwd,args.path);await mkdir(directory,{recursive:true});
     const job=await arm(cdp,target,directory,ctx?.signal);retained=true;
     if(args.selector){
      try{
       const result=await target.send('Runtime.evaluate',{expression:`(()=>{const e=document.querySelector(${JSON.stringify(args.selector)});if(!e)throw Error('Download selector not found');e.click();})()`,returnByValue:true});
       if(result.exceptionDetails)throw Error(result.exceptionDetails.text||'Download click failed');
      }catch(error){await stopJob(job,{ok:false,state:'failed',directory,error:error.message});throw error;}
      return await job.done;
     }
     return {ok:true,state:'armed',directory,tabId:target.tabId,expiresInMs:DEADLINE,filename:'guid',next:'Trigger download with B, then poll action=download without path/selector'};
    }catch(error){return {ok:false,error:error.message};}
    finally{busy=false;if(cdp&&!retained){cdp.close();connections.delete(cdp);}}
   },
  });
  cleanup=async()=>{disposed=true;if(active)await stopJob(active,{ok:false,state:'disposed',directory:active.directory});for(const cdp of connections)cdp.close();connections.clear();};
 },
 async dispose(){await cleanup();},
};
