import {legacyMcpNames} from '../mcp.mjs';
/**
 * 插件宿主：发现 → 校验 → 装配 → 热重载 → 摘除。
 *
 * 设计约束（都是为了"改动半径"和"能摘掉"）：
 *   · 每个插件自己一份登记表，`dispose()` 时**只摘自己的东西**，不碰别人。
 *   · 一个插件 import 失败/清单写错 → 只有它变 broken，其它照常。
 *   · 所有能进模型上下文的东西都有**预算**，超了当场拒绝注册（见 docs/PLUGIN.md §6）。
 *   · 状态分 disabled / unsupported / missing_runtime / not_configured / denied / broken / ready，
 *     缺什么就报什么，**不许假装成功**。
 */
import {parsePluginSetting,resolvePluginSettings,restrictSettings} from '../config.mjs';
import {t,registerPluginCatalog} from '../i18n.mjs';
import {channelMessage,channelStatus,connectChannel} from '../channel.mjs';
import {existsSync,mkdirSync,readdirSync,statSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadManifestFrom,mergeConfig,SCOPES} from './manifest.mjs';
import {loadState,setPluginState,pluginRow} from './store.mjs';
import {ExternalPlugin} from './external.mjs';
import {createFullApi} from './full.mjs';
import {installHostPeer} from './host-peer.mjs';
import {createDriverRegistry} from '../driver.mjs';

export const BUDGET={
 promptSection:1200,
 promptTotal:4000,
 toolDescription:300,
 toolName:/^[a-z][a-z0-9_]{2,40}$/,
};

const TOOL_EXCLUDED=['name','description','parameters','required','scope','execute','handler','tags'];

/** 找插件目录：用户目录 → 程序内置 → npm 包。同 id 用户目录优先。 */
export function discoverPlugins({root,home}){
 const found=new Map();
 const tryDir=(dir,source)=>{
  const parsed=loadManifestFrom(dir,{builtin:source==='builtin'});
  if(!parsed.ok)return parsed;
  const id=parsed.manifest.id;
  if(source==='builtin'&&found.get(id)?.source==='user')return {ok:true};
  if(found.has(id))return {ok:false,error:t('plugins.host.try-dir.duplicate-plugin-id-id', {id: `${id}`})};
  parsed.manifest.builtin=source==='builtin';
  found.set(id,{id,dir,source,manifest:parsed.manifest});
  return {ok:true};
 };
 const errors=[];
 const scanRoot=(base,source)=>{
  if(!existsSync(base))return;
  let entries=[];
  try{entries=readdirSync(base,{withFileTypes:true});}catch{return;}
  for(const entry of entries){
   if(!entry.isDirectory())continue;
   if(entry.name.startsWith('.')||['node_modules','_catalog','_disabled'].includes(entry.name))continue;
   const result=tryDir(join(base,entry.name),source);
   if(result&&!result.ok)errors.push({dir:join(base,entry.name),error:result.error});
  }
 };
 scanRoot(join(home,'plugins'),'user');
 scanRoot(join(root,'plugins'),'builtin');
 // npm: the legacy shen-plugin-* and the a2p2a-plugin-* families (optionally scoped).
 const npmPlugin=name=>/^(?:shen|a2p2a)-plugin-/.test(name);
 const parent=dirname(resolve(root));
 const siblings=basename(parent)==='node_modules'?[parent]:[];
 for(const base of new Set([join(root,'node_modules'),join(home,'node_modules'),...siblings])){
  if(!existsSync(base))continue;
  let entries=[];
  try{entries=readdirSync(base,{withFileTypes:true});}catch{continue;}
  for(const entry of entries){
   if(!entry.isDirectory())continue;
   if(npmPlugin(entry.name)){
    const result=tryDir(join(base,entry.name),'npm');
    if(result&&!result.ok)errors.push({dir:join(base,entry.name),error:result.error});
    continue;
   }
   if(!entry.name.startsWith('@'))continue;
   const scopeBase=join(base,entry.name);
   let scoped=[];
   try{scoped=readdirSync(scopeBase,{withFileTypes:true});}catch{continue;}
   for(const inner of scoped){
    if(!inner.isDirectory()||!npmPlugin(inner.name))continue;
    const result=tryDir(join(scopeBase,inner.name),'npm');
    if(result&&!result.ok)errors.push({dir:join(scopeBase,inner.name),error:result.error});
   }
  }
 }
 return {plugins:found,errors};
}

/** 把插件给的工具规范化成内核能用的 spec（含 output.render）。 */
export function normalizeTool(pluginId,decl){
 const name=String(decl?.name||'');
 if(!BUDGET.toolName.test(name))throw new Error(t('plugins.host.normalize-tool.plugin-plugin-id-has-invalid', {pluginId: `${pluginId}`, arg2: `${JSON.stringify(decl?.name)}`}));
 const description=String(decl?.description||'').trim();
 if(!description)throw new Error(t('plugins.host.normalize-tool.plugin-plugin-id-tool-name', {pluginId: `${pluginId}`, name: `${name}`}));
 if(description.length>BUDGET.toolDescription)throw new Error(t('plugins.host.normalize-tool.plugin-plugin-id-tool-name.2', {pluginId: `${pluginId}`, name: `${name}`, arg3: `${description.length}`, arg4: `${BUDGET.toolDescription}`}));
 if(typeof decl?.execute!=='function')throw new Error(t('plugins.host.normalize-tool.plugin-plugin-id-tool-name.3', {pluginId: `${pluginId}`, name: `${name}`}));
 let parameters=decl.parameters;
 if(!parameters||typeof parameters!=='object')parameters={};
 if(parameters.type!=='object'){
  const required=Array.isArray(decl.required)?decl.required.map(String):[];
  parameters={type:'object',properties:parameters,required};
 }
 if(!Array.isArray(parameters.required))parameters={...parameters,required:[]};
 const scope=SCOPES.includes(decl.scope)?decl.scope:'both';
 return {
  name,description,parameters,scope,
  output:{schema:{},render:(_args,value)=>[{type:'text',text:stringifyResult(value)}]},
  async execute(args,exec){
   // 第二个参数是**执行上下文**（side / cwd / config / home / core，以及内核给的 signal）。
   // 插件靠它知道"这一轮是前端还是后端、当前工作目录在哪"——插件是宿主级单例，
   // 但工作目录是每侧（后端还是每任务）不同的。
   try{return await decl.execute(args||{},exec||{});}
   catch(error){
    if(decl.propagateErrors===true)throw error;
    return {ok:false,error:String(error?.message||error)};
   }
  },
 };
}
export function validateCommand(decl){
 const name=String(decl?.name||'').trim();
 if(!/^[a-z][a-z0-9-]{1,30}$/.test(name))throw new Error(t('plugins.host.register-command.invalid-command-name-arg1', {arg1: `${JSON.stringify(decl?.name)}`}));
 if(typeof decl.run!=='function')throw new Error(t('plugins.host.register-command.command-name-has-no', {name: `${name}`}));
 return name;
}
export function validateChannel(decl){
 const id=String(decl?.id||'').trim();
 if(!id)throw new Error(t('plugins.host.register-channel.channel-missing-id'));
 return id;
}
function stringifyResult(value){
 if(typeof value==='string')return value;
 try{return JSON.stringify(value);}catch{return String(value);}
}

export function createPluginHost({root,home,core=()=>({}),sideContext=()=>({}),log=()=>{},onEmit=()=>{},onIncoming=()=>{},
 // 丙档（用户口径 2026-11-13）：api.full 要的两个活口。**都只用于 api.full**，
 // 不进 coreSnapshot —— 窄的仍然窄（tools/narrow-entries-test.mjs ③a 照样绿）。
 knowledge=()=>null,config=null,listWorkspaces=null,allowPlugin=null,restrictPluginConfig=null,guest=false}={}){
 // coreFn 可变：宿主先建，kernel 后建，插件在调用时才能拿到 kernel（见 api.core 的 getter）。
 let coreFn=core;
 const state=loadState(home);
 const plugins=new Map();      // id → runtime record
 const skipped=[];             // 清单写坏 / 目录有问题的
 const tools=new Map();        // 工具名 → {spec, plugin}
 const commands=new Map();     // 命令名 → {spec, plugin}
 const sections=[];            // 提示词段
 const uis=new Map();
 const channels=new Map();
 const services=new Map();
 const mcpServers=new Map();
 const emittedByPlugin=new WeakSet();
 const taskStatuses=new Set(['pending','running','waiting','done','blocked','failed','cancelled']);
 const drivers=createDriverRegistry();
 /** 工具工厂：按 (side, cwd) 现算工具清单——工作目录是每侧不同的，插件不能写死在 setup 里。 */
 const factories=new Map();    // pluginId → {fn, cache:Map} 
 const startedAt=new Date().toISOString();

 function registerToolRecord(pluginId,normalized){ tools.set(normalized.name,{spec:normalized,plugin:pluginId}); }
 function unregisterTool(name){tools.delete(name);}

 function buildApi(record){
  const pluginId=record.manifest.id;
  const owned={tools:[],commands:[],sections:[],uis:[],channels:[],services:[],mcp:[]};
  const api={
   id:pluginId,
   manifest:record.manifest,
   config:record.config,
   dir:record.manifest.dir,
   dataDir:pluginDataDir(home,pluginId),
   // ★ 必须是**惰性**的：宿主在 kernel 之前就建好了（因为 kernel 需要插件报上来的
   //   MCP 服务器），而插件在 setup 之后才拿到 kernel。写成 core() 当场求值的话，
   //   插件永远看不到 kernel / models / submit 这些后到场的东西。
   core:null,
   log:(level,message,fields)=>log(level||'info',`[${pluginId}] ${message}`,
    {pluginId,...(fields===undefined?{}:{fields})}),
   readPluginConfig:()=>pluginRow(home,pluginId)?.config||{},
   writePluginConfig(patch){
    if(!patch||typeof patch!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(patch)))
     throw new TypeError('Plugin config patch must be an object');
    const normalized=JSON.parse(JSON.stringify(patch));
    for(const [key,value] of Object.entries(normalized))parsePluginSetting(pluginId,key,JSON.stringify(value),record.manifest.runtime);
    const row=pluginRow(home,pluginId);
    return setPluginState(home,pluginId,{enabled:row?.enabled??record.manifest.defaultEnabled,config:normalized}).config;
   },
   listWorkspaces(){
    if(!listWorkspaces)throw new Error('Workspace listing is unavailable in this host');
    return structuredClone(listWorkspaces());
   },

   registerTool(decl){
    const spec=normalizeTool(pluginId,decl);
    if(tools.has(spec.name))throw new Error(t('plugins.host.register-tool.tool-name-conflict-arg1', {arg1: `${spec.name}`, arg2: `${tools.get(spec.name).plugin}`}));
    registerToolRecord(pluginId,spec);
    owned.tools.push(spec.name);
    return spec;
   },
   registerTools(list){return (list||[]).map(decl=>api.registerTool(decl));},

   /**
    * 登记"工具工厂"：`fn({side, cwd, config, core}) → [decl, …]`。
    * 用途：一个插件同时服务前端和后端，而**两边的工作目录不同**（后端是它自己的工作区，
    * 甚至每个任务都不一样）。写死在 setup 里就会让后端把文件落到启动目录——踩过的坑。
    * 宿主按 (side,cwd) 缓存工厂结果，调用时再把执行上下文注入进去。
    */
   registerToolFactory(fn){
    if(typeof fn!=='function')throw new Error(t('plugins.host.register-tool-factory.register-tool-factory-requires-function'));
    factories.set(pluginId,{fn,cache:new Map()});
    return pluginId;
   },

   registerCommand(decl){
    const name=validateCommand(decl);
    if(commands.has(name))throw new Error(t('plugins.host.register-command.command-name-conflict-name', {name: `${name}`}));
    commands.set(name,{spec:{name,description:String(decl.description||''),usage:String(decl.usage||''),run:decl.run},plugin:pluginId});
    owned.commands.push(name);
    return name;
   },

   registerPromptSection(decl){
    const text=String(decl?.text||'').trim();
    if(!text)throw new Error(t('plugins.host.register-prompt-section.prompt-section-empty'));
    if(text.length>BUDGET.promptSection){
     throw new Error(t('plugins.host.register-prompt-section.plugin-plugin-id-has-prompt', {pluginId: `${pluginId}`, arg2: `${text.length}`, arg3: `${BUDGET.promptSection}`}));
    }
    const pluginTotal=owned.sections.reduce((sum,name)=>sum+(sections.find(row=>row.id===name)?.text.length||0),0);
    if(pluginTotal+text.length>BUDGET.promptTotal){
     throw new Error(t('plugins.host.register-prompt-section.plugin-plugin-id-exceeds-its', {pluginId: `${pluginId}`, arg2: `${BUDGET.promptTotal}`}));
    }
    const scope=SCOPES.includes(decl.scope)?decl.scope:'both';
    const id=`${pluginId}#${owned.sections.length}`;
    const row={id,plugin:pluginId,scope,order:Number(decl.order)||50,text};
    sections.push(row);
    owned.sections.push(id);
    return id;
   },

   registerUi(decl){
    const id=String(decl?.id||pluginId);
    if(typeof decl.start!=='function')throw new Error(t('plugins.host.register-ui.ui-id-has-no', {id: `${id}`}));
    uis.set(id,{spec:{id,kind:String(decl.kind||'terminal'),description:String(decl.description||''),start:decl.start,stop:decl.stop},plugin:pluginId});
    owned.uis.push(id);
    return id;
   },

   registerChannel(decl){
    const id=validateChannel(decl);
    if(channels.has(id))throw new Error(t('plugins.host.register-channel.channel-id-conflict-id', {id: `${id}`}));
    channels.set(id,{id,source:decl,plugin:pluginId});
    owned.channels.push(id);
    return id;
   },

   registerService(decl){
    const id=String(decl?.id||pluginId);
    if(typeof decl.start!=='function')throw new Error(t('plugins.host.register-service.service-id-has-no', {id: `${id}`}));
    services.set(id,{spec:{id,description:String(decl.description||''),start:decl.start,stop:decl.stop},plugin:pluginId});
    owned.services.push(id);
    return id;
   },

   registerMcpServer(decl){
    const serverName=String(decl?.serverName||decl?.id||'').trim();
    if(!serverName)throw new Error(t('plugins.host.register-mcp-server.mcp-server-missing-server-name'));
    const transport=String(decl?.transport||'stdio');
    if(transport==='stdio'&&!String(decl?.command||'').trim())throw new Error(t('plugins.host.register-mcp-server.mcp-server-server-name-missing', {serverName: `${serverName}`}));
    if(transport!=='stdio'&&!String(decl?.url||'').trim())throw new Error(t('plugins.host.register-mcp-server.mcp-server-server-name-uses', {serverName: `${serverName}`, transport: `${transport}`}));
    // 把内核真正需要的字段**原样**带过去（cwd / 超时 / 启动失败策略），不许中途丢掉。
    const spec={serverName,transport};
    Object.defineProperty(spec,legacyMcpNames,{value:true});
    if(decl.command)spec.command=decl.command;
    if(Array.isArray(decl.args))spec.args=decl.args;
    if(decl.env)spec.env=decl.env;
    if(decl.cwd)spec.cwd=decl.cwd;
    if(decl.url)spec.url=decl.url;
    if(decl.headers)spec.headers=decl.headers;
    if(decl.toolCallTimeoutMs)spec.toolCallTimeoutMs=Number(decl.toolCallTimeoutMs);
    if(decl.failOnStartupError!==undefined)spec.failOnStartupError=Boolean(decl.failOnStartupError);
    if(decl.source)spec.source=decl.source;
    mcpServers.set(serverName,{spec,plugin:pluginId});
    owned.mcp.push(serverName);
    return serverName;
   },

   on(type,fn){
    if(typeof type==='function'&&fn===undefined)return record.bus.on(type);
    return record.bus.on(event=>{if(event?.type===type)fn(event);});
   },
   emit(event){emitPluginEvent(event);},
  };
  // api.core 是**取值时才求值**的活口：kernel/models/submit 都是宿主之后才有的东西。
  Object.defineProperty(api,'home',{value:home});
  Object.defineProperty(api,'core',{enumerable:true,configurable:true,get:()=>coreFn()||{}});
  // ★ 丙档（用户口径 2026-11-13：「插件接口留着，别人自己写崩是他们的责任」）：
  //   api.full 给到整份脑库 / 改配置 / 改人格 / 装卸插件 / 跑 shell / 任意路径。
  //   为什么用 getter：knowledge 和内核都是**后到场**的，setup() 里读到的是活口；
  //   为什么缓存在 record 上：一个插件只建一份，enable/disable 时随 record 一起换掉。
  Object.defineProperty(api,'full',{
   enumerable:true,configurable:true,
   get(){
    if(!record.fullApi){
     record.fullApi=createFullApi({
      pluginId,home,
      core:()=>coreFn()||{},
      knowledge,
      configProvider:config,
      log,
      // ④ 装卸别的插件：这里用的是宿主自己的那条路（enable/reload/list 就在本闭包里），
      //    所以插件调 api.full.plugins.disable('x') 与 `shen2 plugins disable x` 是同一条实现。
      plugins:{
       list:()=>list(),
       state:id=>plugins.get(String(id))?.state||'unknown',
       enable:(id,on=true)=>enable(String(id),on!==false),
       disable:id=>enable(String(id),false),
       reload:id=>reload(id?String(id):undefined),
       me:()=>({id:pluginId,state:record.state,dir:record.dir}),
      },
     });
    }
    return record.fullApi;
   },
  });
  record.owned=owned;
  // 插件订阅的是**内核总线**：它能看到任务、压缩、错误这些事件，也能发自己的事件。
  record.bus=(coreFn()&&coreFn().bus)||{on:()=>()=>{}};
  return api;
 }

 // `emit` shares the core bus; do not echo plugin-originated messages back to worker processes.
 function emitPluginEvent(event){
  if(event&&typeof event==='object')emittedByPlugin.add(event);
  onEmit(event);
 }

 function detachEvents(record){
  record.offEvents?.();
  record.offEvents=null;
 }

 async function setupRecord(record){
  const api=buildApi(record);
  record.api=api;
  const {manifest}=record;
  if(manifest.runtime==='mcp'){
   api.registerMcpServer({serverName:manifest.id,command:manifest.command,args:manifest.args,env:manifest.env||{}});
   record.state='ready';
   record.detail=t('plugins.host.setup-record.mcp-server-registered-kernel');
   return;
  }
  if(manifest.runtime==='process'){
   const external=new ExternalPlugin({
    manifest,config:record.externalConfig,home,
    readyTimeoutMs:record.config.readyTimeoutMs,callTimeoutMs:record.config.callTimeoutMs,
    log,
    onEmit:emitPluginEvent,
    onIncoming:message=>onIncoming(message),
    onStatus:({state,detail})=>{detachEvents(record);record.state=state;record.detail=detail;},
   });
   record.external=external;
   await external.start();
   for(const decl of external.tools){
    if(tools.has(decl.name)){log('warn',`[${manifest.id}] Tool name conflict; skipped: ${decl.name}`);continue;}
    registerToolRecord(manifest.id,{
     name:decl.name,description:decl.description,
     parameters:normalizeExternalParameters(decl.parameters,decl.required),
     scope:decl.scope,
     output:{schema:{},render:(_a,value)=>[{type:'text',text:stringifyResult(value)}]},
     async execute(args){
      const result=await external.callTool(decl.handler||decl.name,args||{});
      return result;
     },
    });
    record.owned.tools.push(decl.name);
   }
   for(const command of external.commands){
    commands.set(command.name,{spec:{...command,run:({args,write})=>external.callCommand(command.name,args||[]).then(result=>{if(result!==undefined&&result!==null)write(stringifyResult(result));})},plugin:manifest.id,external:true});
    record.owned.commands.push(command.name);
   }
   record.state='ready';
   record.detail=t('plugins.host.setup-record.external-process-pid-arg1', {arg1: `${external.child?.pid??'?'}`});
   if(manifest.kinds.includes('events'))record.offEvents=record.bus.on(event=>{
    // v1 is an opt-in task status feed, not the raw bus (which can contain prompts and tool arguments).
    if(event?.type!=='task'||emittedByPlugin.has(event))return;
    const {taskId,status}=event;
    if(!Number.isSafeInteger(taskId)||taskId<1||!taskStatuses.has(status))return;
    external.notify({type:'task',taskId,status});
   });
   return;
  }
  // runtime: node —— 在**本进程内** import
  const entry=join(manifest.dir,manifest.entry||'index.mjs');
  if(!existsSync(entry))throw new Error(t('plugins.host.setup-record.entry-file-found-arg1', {arg1: `${manifest.entry}`}));
  const stamp=statSync(entry).mtimeMs;
  const url=`${pathToFileURL(entry).href}?t=${stamp}`;
  installHostPeer();
  const copy=join(record.dir,'copy.mjs');
  if(existsSync(copy)){
   const {default:catalog}=await import(`${pathToFileURL(copy).href}?t=${statSync(copy).mtimeMs}`);
   record.disposeCatalog=registerPluginCatalog(manifest.id,catalog);
  }
  const mod=await import(url);
  const plugin=mod.default||mod;
  const setup=typeof plugin?.setup==='function'?plugin.setup:(typeof mod.setup==='function'?mod.setup:null);
  const isDriver=manifest.kinds.includes('driver');
  if(isDriver)drivers.register(mod.default,record.id);
  if(!setup&&!isDriver)throw new Error(t('plugins.host.setup-record.entry-file-does-export'));
  const dispose=await setup?.(api);
  record.dispose=typeof dispose==='function'?dispose:typeof plugin?.dispose==='function'?plugin.dispose.bind(plugin):null;
  record.state='ready';
  record.detail=t('plugins.host.setup-record.process');
 }

 function normalizeExternalParameters(parameters,required){
  if(!parameters||typeof parameters!=='object')return {type:'object',properties:{},required:[]};
  if(parameters.type==='object'){
   return {type:'object',properties:parameters.properties||{},required:Array.isArray(parameters.required)?parameters.required:(required||[])};
  }
  return {type:'object',properties:parameters,required:Array.isArray(required)?required:[]};
 }

 function unregister(record){
  detachEvents(record);
  drivers.unregister(record.id);
  record.disposeCatalog?.();
  record.disposeCatalog=null;
  for(const name of record.owned?.tools||[])unregisterTool(name);
  for(const name of record.owned?.commands||[])commands.delete(name);
  for(const id of record.owned?.sections||[]){
   const index=sections.findIndex(row=>row.id===id);
   if(index>=0)sections.splice(index,1);
  }
  for(const id of record.owned?.uis||[])uis.delete(id);
  for(const id of record.owned?.channels||[])channels.delete(id);
  for(const id of record.owned?.services||[])services.delete(id);
  for(const name of record.owned?.mcp||[])mcpServers.delete(name);
  factories.delete(record.manifest.id);
  // 丙档接口跟着 record 一起换：disable/reload 之后不许还拿着旧的脑库/旧配置。
  record.fullApi=null;
  record.owned={tools:[],commands:[],sections:[],uis:[],channels:[],services:[],mcp:[]};
 }

 async function disposeRecord(record){
  detachEvents(record);
  drivers.unregister(record.id);
  try{
   if(record.external)await record.external.stop();
   else if(typeof record.dispose==='function')await record.dispose();
  }catch(error){log('warn',`[${record.manifest.id}] Shutdown failed: ${error.message}`);}
  unregister(record);
 }

 async function startAll(){
  await discoverInto();
  for(const [id,record] of [...plugins]){
   if(record.state==='starting')await setUpRecordFor(id,record);
  }
  return list();
 }

 /**
  * 扫一遍目录，把**没见过的**插件收进登记表（状态记 starting = 待装配）。
  * 单独拎出来是为了 `enable()`：宿主起来之后**随时可能新插一个插件**进来，
  * 那时候登记表里还没有它——原来 enable 直接返回 needs-restart，等于"插了也不认"。
  */
 async function discoverInto(){
  const {plugins:candidates,errors}=discoverPlugins({root,home});
  for(const error of errors)skipped.push({...error,source:'discover'});
  const added=[];
  for(const [id,candidate] of candidates){
   if(plugins.has(id)||(allowPlugin&&!allowPlugin(candidate)))continue;
   const row=pluginRow(home,id)||{};
   const pluginConfig=mergeConfig(candidate.manifest.config,row.config);
   const record={...candidate,config:restrictPluginConfig?restrictPluginConfig(id,pluginConfig):pluginConfig,
    state:'starting',detail:'',owned:{tools:[],commands:[],sections:[],uis:[],channels:[],services:[],mcp:[]}};
   plugins.set(id,record);
   added.push(id);
  }
  return added;
 }

 /** 装配一个已登记的插件：enabled / 平台 / 依赖 三道判定 + 装配。 */
 async function setUpRecordFor(id,record){
  const {manifest}=record;
  const row=pluginRow(home,id);
  const enabled=row?.enabled!==undefined?row.enabled:manifest.defaultEnabled;
  if(!enabled){record.state='disabled';record.detail=t('plugins.host.set-up-record-for.disabled-plugins-json');return record.state;}
  if(manifest.platforms.length&&!manifest.platforms.includes(process.platform)){
   record.state='unsupported';
   record.detail=t('plugins.host.set-up-record-for.only-supported-arg1', {arg1: `${manifest.platforms.join('/')}`});
   return record.state;
  }
  const missing=(manifest.requires.plugins||[]).filter(dep=>!plugins.has(dep));
  if(missing.length){record.state='missing_runtime';record.detail=t('plugins.host.set-up-record-for.missing-plugin-dependencies-arg1', {arg1: `${missing.join('、')}`});return record.state;}
  try{
   const pluginConfig=resolvePluginSettings({home,id,runtime:manifest.runtime,
    declared:mergeConfig(manifest.config),user:row?.config||{},guest});
   record.config=restrictPluginConfig?restrictSettings(pluginConfig,settings=>restrictPluginConfig(id,settings)):pluginConfig;
   if(manifest.runtime==='process'){
    const childConfig=mergeConfig(manifest.config,row?.config);
    record.externalConfig=restrictPluginConfig?restrictPluginConfig(id,childConfig):childConfig;
   }
   mkdirSync(pluginDataDir(home,id),{recursive:true});
   await setupRecord(record);
  }catch(error){
   record.state='broken';
   record.detail=String(error?.message||error);
   unregister(record);
  }
  return record.state;
 }

 /** 只给某一侧的插件工具（scope 过滤 + 执行上下文注入 + 工厂产出）。 */
 function toolsFor(scope,extra={},executionCapabilities={}){
  const context={...sideContext(scope),...extra,side:scope==='both'?'frontend':scope};
  const out=[];
  for(const [,row] of tools){
   const rowScope=row.spec.scope||'both';
   if(scope&&scope!=='both'&&rowScope!=='both'&&rowScope!==scope)continue;
   const {scope:_ignored,execute,...rest}=row.spec;
   out.push({...rest,execute:(args,exec)=>execute(args,{
    ...context,
    config:plugins.get(row.plugin)?.config||{},
    ...exec,
    ...executionCapabilities,
    side:context.side,
   })});
  }
  for(const [pluginId,entry] of factories){
   const key=`${scope}|${context.cwd||''}|${context.workspace||''}`;
   let produced=entry.cache.get(key);
   if(!produced){
    try{
     produced=(entry.fn({...context,config:plugins.get(pluginId)?.config||{},core:coreFn()})||[]).map(decl=>({decl,spec:normalizeTool(pluginId,decl)}));
    }catch(error){
     log('warn',`[${pluginId}] Tool factory failed; skipped this turn: ${error.message}`);
     produced=[];
    }
    entry.cache.set(key,produced);
    // 工厂产出的工具名也要进账本：不然 `shen2 plugins` 会显示"这个插件没有工具"（漏报）。
    const record=plugins.get(pluginId);
    if(record){
     record.factoryTools=record.factoryTools||new Set();
     for(const {spec} of produced)record.factoryTools.add(spec.name);
    }
   }
   for(const {spec} of produced){
    const rowScope=spec.scope||'both';
    if(scope&&scope!=='both'&&rowScope!=='both'&&rowScope!==scope)continue;
    const {scope:_ignored,execute,...rest}=spec;
    out.push({...rest,execute:(args,exec)=>execute(args,{...context,config:plugins.get(pluginId)?.config||{},...exec,...executionCapabilities,side:context.side})});
   }
  }
  return out;
 }

 function promptSectionsFor(scope){
  return sections
   .filter(row=>!scope||scope==='both'||row.scope==='both'||row.scope===scope)
   .sort((a,b)=>a.order-b.order)
   .map(row=>({plugin:row.plugin,scope:row.scope,order:row.order,text:row.text}));
 }

 function list(){
  return [...plugins.values()].map(record=>({
   id:record.id,
   name:record.manifest.name,
   version:record.manifest.version,
   runtime:record.manifest.runtime,
   kinds:record.manifest.kinds,
   scope:record.manifest.scope,
   source:record.source,
   dir:record.dir,
   state:record.state,
   detail:record.detail,
   description:record.manifest.description,
   tools:[...new Set([...(record.owned?.tools||[]),...(record.factoryTools||[])])],
   commands:record.owned?.commands||[],
   ...(record.manifest.kinds.includes('driver')?{drivers:record.state==='ready'?drivers.list(record.id):[]}:{}),
   config:record.config,
   configSchema:record.manifest.config,
  })).sort((a,b)=>a.id.localeCompare(b.id));
 }

 function find(id){
  const record=plugins.get(id);
  if(!record)throw new Error(t('plugins.host.find.unknown-plugin-id', {id: `${id}`}));
  return record;
 }

 async function reload(id){
  if(id){
   const record=find(id);
   await disposeRecord(record);
   const manifest=loadManifestFrom(record.dir,{builtin:record.source==='builtin'});
   if(manifest.ok)record.manifest=manifest.manifest;
   const config=mergeConfig(record.manifest.config,(pluginRow(home,id)||{}).config||{});
   record.config=restrictPluginConfig?restrictPluginConfig(id,config):config;
   return setUpRecordFor(id,record);
  }
  const ids=[...plugins.keys()];
  for(const pluginId of ids)await reload(pluginId);
  return 'ok';
 }

 async function enable(id,on=true){
  // 宿主起来之后新插进来的插件，登记表里还没有它 —— 先扫一遍再说话。
  if(!plugins.has(id))await discoverInto();
  const record=plugins.get(id);
  if(!record)throw new Error(t('plugins.host.enable.unknown-plugin-id-directory', {id: `${id}`}));
  setPluginState(home,id,{enabled:Boolean(on)});
  if(!on){await disposeRecord(record);record.state='disabled';record.detail=t('plugins.host.enable.disabled');return 'disabled';}
  if(record.state==='ready'){record.detail=t('plugins.host.enable.already-enabled');return 'ready';}
  return setUpRecordFor(id,record);
 }

 async function stopAll(){
  for(const record of [...plugins.values()]){
   if(record.state==='ready')await disposeRecord(record);
  }
 }

 async function startServices(scope){
  const rows=[];
  for(const [id,row] of services){
   const record=plugins.get(row.plugin);
   if(scope&&record?.manifest.scope&&record.manifest.scope!=='both'&&record.manifest.scope!==scope)continue;
   try{await row.spec.start();rows.push({id,ok:true});}
   catch(error){rows.push({id,ok:false,error:String(error?.message||error)});}
  }
  return rows;
 }

 async function stopServices(){
  for(const [id,row] of services){
   try{await row.spec.stop?.();}catch(error){log('warn',`Service ${id} shutdown failed: ${error.message}`);}
  }
 }

 async function startChannels({onIncoming=()=>{},write=()=>{},shouldStart=()=>true}={}){
  const rows=[];
  for(const row of channels.values()){
   const spec=channelSpec(row);
   const {id,plugin}=spec;
   try{
    if(!shouldStart(spec,channelStatus(spec)))continue;
    const {handle,wired}=await connectChannel(spec,{write,onIncoming,core:coreFn()});
    if(!wired)log('warn',`[${plugin}] Channel ${id} has no inbound callback.`);
    rows.push({id,plugin,ok:true,wired,handle});
   }catch(error){
    rows.push({id,plugin,ok:false,error:String(error?.message||error)});
   }
  }
  return rows;
 }

 function channelSpec(row){
  if(!row)return null;
  const {id,source,plugin}=row;
  return {...source,id,name:String(source.name||id),description:String(source.description||''),plugin};
 }

 /** 外部世界把消息投给某个通道的 onIncoming（插件在 registerChannel 里给了回调时用）。 */
 function deliverIncoming(id,message){
  const row=channels.get(id);
  if(!row)throw new Error(t('plugins.host.deliver-incoming.unknown-channel-id', {id: `${id}`}));
  if(typeof row.source.onIncoming!=='function')return null;
  return row.source.onIncoming(channelMessage(id,message));
 }

 async function stopChannels(){
  for(const [id,row] of channels){
   try{await row.source.stop?.({});}catch(error){log('warn',`Channel ${id} shutdown failed: ${error.message}`);}
  }
 }

 function doctor(){
  const problems=[];
  for(const error of skipped)problems.push({level:'error',what:error.dir,why:error.error,fix:t('plugins.host.doctor.fix-manifest-remove-plugin')});
  for(const row of list()){
   if(row.state==='broken')problems.push({level:'error',what:row.id,why:row.detail,fix:t('plugins.host.doctor.shen2-plugins-reload-arg1', {arg1: `${row.id}`, arg2: `${row.id}`})});
   if(row.state==='missing_runtime')problems.push({level:'warn',what:row.id,why:row.detail,fix:t('plugins.host.doctor.install-external-runtime-disable')});
   if(row.state==='unsupported')problems.push({level:'info',what:row.id,why:row.detail,fix:t('plugins.host.doctor.plugin-unavailable-your-platform')});
  }
  return problems;
 }

 return {
  root,home,startedAt,
  /** kernel 建好之后把活口接上：插件从此能拿到 kernel / models / submit。 */
  setCore(next){coreFn=next;},
  core:()=>coreFn()||{},
  start:startAll,
  list,doctor,find,
  state:id=>plugins.get(id)?.state||'unknown',
  toolsFor,promptSectionsFor,
  driver:id=>drivers.get(id,plugin=>plugins.get(plugin)?.state==='ready'),
  commands:()=>[...commands.entries()].map(([name,row])=>({name,...row.spec,plugin:row.plugin})),
  runCommand:(name,payload)=>{const row=commands.get(name);if(!row)throw new Error(t('plugins.host.run-command.unknown-command-name', {name: `${name}`}));return row.spec.run(payload);},
  uis:()=>[...uis.values()].map(row=>({...row.spec,plugin:row.plugin})),
  channels:()=>[...channels.values()].map(channelSpec),
  channel:id=>channelSpec(channels.get(id)),
  startChannels,stopChannels,deliverIncoming,
  services:()=>[...services.values()].map(row=>({...row.spec,plugin:row.plugin})),
  startServices,stopServices,
  mcpServers:()=>[...mcpServers.values()].map(row=>row.spec),
  reload,enable,stopAll,
  pluginsFor:kind=>list().filter(row=>row.kinds.includes(kind)),
 };
}

export function pluginDataDir(home,id){return join(home,'plugin-data',id);}
export {SCOPES};
