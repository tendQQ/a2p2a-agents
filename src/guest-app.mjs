import {configDefaults,loadConfig} from './config.mjs';
import {t} from './i18n.mjs';
import {mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createBus} from './bus.mjs';
import {openKnowledge,budgetPromptRows} from './knowledge.mjs';
import {createKernel} from './runtime.mjs';
import {createDispatcher} from './dispatch.mjs';
import {createPluginHost} from './plugins/host.mjs';
import {buildFrontendTools} from './frontend-tools.mjs';
import {loadRegistry} from './models.mjs';
import {webPageTools} from './web-tools.mjs';

const PREF='助手使用偏好';
export function guestPrompt(knowledge,backend=false){
 const memory=knowledge.userMemory();
 const prefs=memory.find(row=>row.title===PREF);
 const rows=memory.filter(row=>row.title!==PREF).map(row=>`${row.title}：${row.summary}`);
 const preference=prefs?`已记住的助手使用偏好：${prefs.summary}`:'';
 const budget=knowledge.contextLimits?.memoryMaxBytes;
 const memoryRows=budget?[budgetPromptRows([...(preference?[preference]:[]),...rows],budget)]:rows;
 return [backend?'':knowledge.readPersona('identity'),knowledge.readPersona('discipline'),
  budget?'':preference,
  backend?'你是本任务的执行助手。结果走 finish_task；需要询问用户时用 finish_task.ask。':'你是此实例的对话助手。直接用正文回答当前会话。仅在用户明确要求经微信外发时使用微信工具。',
  '文件和派活只在已授权根目录内。命令工具不是通用脚本解释器。非微信外发只能登记待审，不要通过搜索或抓取尝试外发。',
  ...memoryRows,
 ].filter(Boolean).join('\n\n');
}

export function guestWebTools(home){
 const tools=webPageTools({guestPublicGet:true,home}).filter(tool=>tool.name!=='web_open');
 const fetcher=tools.find(tool=>tool.name==='web_fetch_follow');
 return [...tools,{...fetcher,name:'web_fetch',description:'Fetch a page using public HTTP(S) GET with each destination checked.'}];
}

const guestSearchSettingKeys=Object.keys(configDefaults('web-search'));

export function createGuestPluginHost({root,home,guard,core=()=>({home}),onEvent=()=>{}}){
 return createPluginHost({root,home,guest:true,core,sideContext:()=>({cwd:guard.roots[0],home}),
  allowPlugin:guard.mayLoadPlugin,
  restrictPluginConfig:(id,options)=>id==='ui-web'?{...options,host:'127.0.0.1'}:
   id==='web-search'?{...Object.fromEntries(guestSearchSettingKeys.map(key=>[key,options[key]])),guestPublicGet:true}:
   {...options,home,baseURL:'',insecure:false},
  onEmit:onEvent,log:(level,text)=>{if(level==='warn'||level==='error')onEvent({type:'warning',message:text});}});
}

export async function createGuestApp({root,home,guard,config={},onEvent=()=>{}}={}){
 if(!existsSync(join(home,'persona','identity.md')))throw Error(t('guest-app.create-guest-app.missing-guest-persona-file', {arg1: `${join(home,'persona','identity.md')}`}));
 const cwd=guard.roots[0];
 const workspacesRoot=guard.scoped(join(cwd,'workspaces'));
 mkdirSync(workspacesRoot,{recursive:true});
 const models=loadRegistry(home);
 if(!models.items.length)throw Error(t('guest-app.create-guest-app.guest-models-json-has'));
 if(models.items.some(row=>!/^SHEN_FRIEND_KEY_[A-Z0-9_]+$/.test(row.apiKeyEnv)))throw Error(t('guest-app.create-guest-app.guest-models-require-separate'));
 const configured=config.modelKeys;
 const modelKeys=Object.create(null);
 const missingKey=entry=>t('guest-app.missing-key.no-api-key-configured', {arg1: `${join(home,'config.json')}`, arg2: `${entry.apiKeyEnv}`});
 for(const entry of models.items){
  const value=configured&&Object.hasOwn(configured,entry.apiKeyEnv)?configured[entry.apiKeyEnv]:null;
  if(typeof value==='string'&&value.trim())modelKeys[entry.apiKeyEnv]=value.trim();
 }
 const sessionId=String(config.sessionId||'shen-friend-main');
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId))throw Error(t('guest-app.create-guest-app.invalid-guest-session-id'));
 const front=models.items.find(row=>row.id===models.frontend)||models.items[0];
 const back=models.items.find(row=>row.id===models.backend)||front;
 const submissionWarning=()=>modelKeys[front.apiKeyEnv]?'':missingKey(front);
 const bus=createBus();
 const knowledge=openKnowledge(home,{guest:true});
 const callWorkspaces=()=>knowledge.listWorkspaces().filter(row=>{try{guard.scoped(row.path);return true;}catch{return false;}});
 let kernel,host,ui,wx,dispatcher,closing;
 const stop=()=>closing??=(async()=>{
  try{await host?.stopAll();}finally{try{await kernel?.close();}finally{knowledge.close();}}
 })();
 try{
  const listTasks=(args={})=>knowledge.listTasks({...args}).filter(row=>callWorkspaces().some(w=>w.id===row.workspace));
  let serial=Promise.resolve();
  const submit=(text,{sender}={})=>{
   if(!String(text||'').trim())return Promise.resolve();
   const run=async()=>{
    const warning=submissionWarning();
    if(warning)throw Object.assign(new Error(warning),{code:'SHEN_GUEST_MODEL_KEY_MISSING'});
    const replies=[];
    const off=sender?bus.on(event=>{
     if(event.type==='session'&&event.sessionId===sessionId&&event.event.type==='assistant/message'){
      replies.push(...(event.event.data?.message?.content||[]).filter(item=>item.type==='text').map(item=>item.text));
     }
    }):()=>{};
    try{
     const result=await kernel.submit(sessionId,String(text));
     if(!result?.ok)throw Error(result?.failure?.message||t('guest-app.run.model-request-failed'));
     return sender?replies.join('\n').trim():result;
    }finally{off();}
   };
   const turn=serial.then(run);
   serial=turn.catch(()=>{});
   return turn;
  };
  const core={home,sessionId,bus,submit,submissionWarning,uiTitle:t('guest-app.core.assistant-web-interface'),cancel:()=>kernel?.cancel(sessionId),
   models:{list:()=>models.items,frontend:()=>front,backend:()=>back},
   plugins:{list:()=>host?.list()||[]},dispatchEntry:{list:listTasks,workspaces:callWorkspaces}};
  host=createGuestPluginHost({root,home,guard,core:()=>core,onEvent:event=>{bus.emit(event);if(event.type==='warning')onEvent(event);}});
  await host.start();
  kernel=await createKernel({home,models:models.items,persona:'',permissionGuard:guard,guestModelKeys:modelKeys,
   onEvent:event=>{bus.emit(event);onEvent(event);}});
  dispatcher=createDispatcher({kernel,knowledge,bus,home,host,permissionGuard:guard,
   guestPrompt:()=>guestPrompt(knowledge,true),guestWebTools:()=>guestWebTools(home),
   resolveBackendModel:wanted=>{
    const id=wanted||back.id;
    const entry=models.items.find(row=>row.id===id);
    if(!entry)throw Error(t('guest-app.resolve-backend-model.guest-model-found-id', {id: `${id}`}));
    if(!modelKeys[entry.apiKeyEnv])throw Error(missingKey(entry));
    return {id,entry,route:entry.id,name:entry.model};
   }});
  const tools=[...buildFrontendTools({cwd,knowledge,dispatcher,workspacesRoot,home,kernel,
    writeLockTimeoutMs:loadConfig(home).writeLockTimeoutMs,extraRoots:()=>callWorkspaces().map(row=>row.path),cancelTask:id=>kernel.cancel(id),channels:()=>host.channels()})
    .filter(tool=>!tool.name.startsWith('web_')),
   ...guestWebTools(home), ...host.toolsFor('frontend'),...guard.tools()];
  const persistence=join(home,'sessions');
  mkdirSync(persistence,{recursive:true});
  const stored=await kernel.ctx.get('sessionPersistence').list();
  const resume=stored.some(row=>row.header.id===sessionId);
  await kernel.createAgent({sessionId,cwd,tools,resume,modelEntry:front,guestToolContext:{knowledge,workspacesRoot},sections:[{name:'shen:guest-prefs',order:0,interpolate:false,text:()=>guestPrompt(knowledge)}]});
  await kernel.ctx.get('sessions').flush(kernel.agent(sessionId).session);
  return {core,kernel,knowledge,host,dispatcher,sessionId,stop,
   async start({web=true,wechat=true}={}){
    for(const entry of new Map([front,back].map(row=>[row.apiKeyEnv,row])).values()){
     if(!modelKeys[entry.apiKeyEnv])onEvent({type:'warning',message:missingKey(entry)});
    }
    const uiSpec=host.uis().find(row=>row.id==='ui-web');
    if(web){if(!uiSpec)throw Error(t('guest-app.start.guest-web-interface-enabled'));ui=await uiSpec.start();}
    if(wechat){
     wx=(await host.startChannels({shouldStart:(spec,status)=>guard.mayStartChannel(spec.id)&&status?.configured!==false,onIncoming:message=>{
      const sender=String(message.from||message.sender||message.to||'');
      if(sender)return submit(message.text,{sender});
     }})).find(row=>row.id==='wechat');
     if(wx&&!wx.ok)onEvent({type:'warning',message:t('guest-app.start.guest-we-chat-did-start', {arg1: `${wx.error}`})});
    }
    return {ui,wx};
   }};
 }catch(error){await stop();throw error;}
}
