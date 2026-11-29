#!/usr/bin/env node
// 给 harness 自己的控制台窗口一个**唯一标题**。
// 默认叫 `Windows PowerShell` —— 和普通终端完全同名，桌面自动化按标题找窗口时会
// 找到 harness 自己，把命令打进自己的输入框，于是"自己打断自己"（用户踩过：一条 echo
// 打进输入框触发了「⏹ 打断了上一轮（新输入优先）」）。一行，这类事故绝迹。
process.title='A2P2A-CONSOLE';
import {language,normalizeLanguage,setLanguage,t} from '../src/i18n.mjs';
import {holdHome,homeSelection,runHomeCommand} from '../src/home.mjs';
import {createInterface} from 'node:readline/promises';
import {existsSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {colors,ICON,banner} from '../src/theme.mjs';
import {parsePluginSetting,showRuntimeConfig,validateConfigFile,validateConfigValue,HOME,loadConfig,saveConfig,configPath,loadConfigFile,writeConfigFile,CONFIG_DEFAULTS,initLanguage} from '../src/config.mjs';
import {loadMcpServers,mcpPath,mergeMcpServers} from '../src/mcp.mjs';
import {mcpManagement} from '../src/mcp-management.mjs';
import {ensureRegistry,loadRegistry,listModels,addModel,updateModel,removeModel,useModel,saveKey,loadKeys,applyKeys,resolveModel,rememberHome} from '../src/models.mjs';
import {loadPresets,addPreset,removePreset,ensureDefaultPresets,resolvePreset} from '../src/presets.mjs';
import {pickModelId,wizardAddModel,wizardUpdateModel} from '../src/model-wizard.mjs';
import {runSettings} from '../src/settings.mjs';
import {bindChannelIncoming,channelStatus,connectChannel} from '../src/channel.mjs';
import {buildFrontendTools} from '../src/frontend-tools.mjs';
import {openKnowledge,stablePrompt,volatileDigest,elapsedText,outputViaToolEnabled} from '../src/knowledge.mjs';
import {deliveredViaTool,deliveredSince,shouldAutoSend,needsConclusion,logConclusionGate,settleConclusionDeliveries,noteDelivered,endTurnTools} from '../src/send-tool.mjs';
// C8：三个窄入口（派单 / 取消 / 回答）—— 插件层只拿这三个，拿不到整个 knowledge
import {createNarrowEntries} from '../src/entries.mjs';
import {createKernel} from '../src/runtime.mjs';
import {resolveDsh} from '../src/dsh-loader.mjs';
import {createBus} from '../src/bus.mjs';
import {createDispatcher,pluginPromptSections} from '../src/dispatch.mjs';
import {createTriggers} from '../src/triggers.mjs';
import {createWatchdog} from '../src/watchdog.mjs';
import {runTriggerCommand} from '../src/trigger-command.mjs';
import {createEffects} from '../src/effects.mjs';
import {createPluginHost,discoverPlugins} from '../src/plugins/host.mjs';
import {loadState,setPluginState} from '../src/plugins/store.mjs';
import {runPluginInstallCommand} from '../src/plugins/install-command.mjs';
import {createPluginIndex} from '../src/plugins/market-index.mjs';
import {createPluginMarket,formatMarket,marketDescription,marketDetails} from '../src/plugins/market.mjs';
import {wipeHome,wipeSummary} from '../src/wipe.mjs';
import {stopAll} from '../src/stop.mjs';
import {armExitWatchdog} from '../src/exit-guard.mjs';

initLanguage();
const homeSelectionAtStartup=homeSelection();
const args=process.argv.slice(2);
let forcedMode;
while(args[0]==='--cli'||args[0]==='--headless'){
 const flag=args.shift();
 if(flag==='--cli')forcedMode='cli';
 else forcedMode??='channel';
}
const paint=colors();
/** 自己的 package.json（版本号给 api.core.version、--version 和横幅用）。 */
const PKG=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
/**
 * 项目根：`plugins/` 就在它下面（`bin/shen.mjs` 的上一层）。
 * 插件宿主按这个目录发现官方内置插件，所以**不能**用进程工作目录（用户可能在任何地方跑 a2p2a）。
 */
const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
// r20：来源按通道+轮号传递，叙述器签名保持原样；收尾删除。
const turnSource=new Map();
/** 插件状态的中文口径（docs/PLUGIN.md §1）：缺什么就说什么，不许假装成功。 */
const pluginStateKeys={
 ready:'cli.plugin-state-label.ready',disabled:'cli.plugin-state-label.disabled',not_configured:'cli.plugin-state-label.configured',unsupported:'cli.plugin-state-label.unsupported-platform',
 missing_runtime:'cli.plugin-state-label.missing-runtime',denied:'cli.plugin-state-label.permission-denied',broken:'cli.plugin-state-label.broken',starting:'cli.plugin-state-label.starting',unknown:'cli.plugin-state-label.unknown-state',
};
const stateLabel=state=>Object.hasOwn(pluginStateKeys,state)?t(pluginStateKeys[state]):state;
function pluginIcon(state){
 if(state==='ready')return paint.ok('●');
 if(state==='broken')return paint.bad('✖');
 if(state==='missing_runtime'||state==='denied')return paint.warn('!');
 if(state==='not_configured')return paint.warn('?');
 return paint.dim('○');
}
/** 出错路径也要收尾：插件的子进程/网页界面/通道会吊住事件循环，不摘就永远不退出。 */
let globalShutdown=null;
let rl=null;
const inputStop=new AbortController();
const market=createPluginMarket({root:ROOT,home:HOME,signal:inputStop.signal,
 index:createPluginIndex({root:ROOT,home:HOME,signal:inputStop.signal})});
const printMarket=chunk=>process.stdout.write(chunk);
async function marketCommand(rest,emit=printMarket){
 if(rest[0]==='install'){
  if(rest.length!==2)throw new Error(t('market.install-usage'));
  return market.install(rest[1],{write:line=>emit(line+'\n'),warn:line=>emit(line+'\n')});
 }
 await market.refresh();
 emit(formatMarket(market.snapshot()));
 return 0;
}
function openTerminal(){
 if(!rl&&process.stdin.isTTY)rl=createInterface({input:process.stdin,output:process.stdout});
 return rl;
}
/**
 * 管道输入：**边到边处理**。
 *
 * 原来是把 stdin 一次读完再逐行取（`for await`），于是 stdin 不关闭就一行都不处理——
 * 微信通道这种"启动之后要一直工作"的场景在管道下根本跑不起来（测试也因此够不着它）。
 * 现在用 readline 逐行推进：有行就发出去，EOF 就结束；批处理的行为不变。
 */
const pipedQueue=[];
const pipedWaiters=[];
let pipedReader=null,pipedDone=false;
function deliverPiped(line){
 if(pipedWaiters.length){pipedWaiters.shift()(line);return;}
 if(line!==null)pipedQueue.push(line);
}
function pipedInit(){
 if(pipedReader||rl)return;
 pipedReader=createInterface({input:process.stdin,crlfDelay:Infinity});
 pipedReader.on('line',line=>deliverPiped(line));
 pipedReader.on('close',()=>{pipedDone=true;deliverPiped(null);});
}
/** 去掉用户手打的一层包裹引号（"xxx" / 'xxx'），其余原样。 */
function stripQuotes(value){
 const text=String(value??'');
 const trimmed=text.trim();
 if(trimmed.length>=2&&((trimmed.startsWith('"')&&trimmed.endsWith('"'))||(trimmed.startsWith('\'')&&trimmed.endsWith('\''))))return trimmed.slice(1,-1);
 return text;
}
async function ask(question,{secret=false,signal=inputStop.signal}={}){
 if(rl){
  if(!secret)return stripQuotes(await rl.question(question,{signal}));
  // Use the same readline cursor, with its output detached until the answer is consumed.
  const output=rl.output;
  const rawForSecret=!rl.terminal&&!process.stdin.isRaw;
  process.stdout.write(question);
  rl.output=null;
  if(rawForSecret)process.stdin.setRawMode(true);
  try{return stripQuotes(await rl.question('',{signal}));}
  finally{
   if(rl.terminal&&rl.line){
    rl.write(null,{ctrl:true,name:'e'});
    rl.write(null,{ctrl:true,name:'u'});
   }
   if(rawForSecret)process.stdin.setRawMode(false);
   rl.output=output;
   process.stdout.write('\n');
  }
 }
 const answer=(await nextLine(signal))??'';
 process.stdout.write(question+'\n');
 return stripQuotes(answer);
}
/** 逐行取管道输入：和 ask() 共用一个游标，免得读串行。 */
async function nextLine(signal=inputStop.signal){
 if(rl||signal.aborted)return null;
 pipedInit();
 if(pipedQueue.length)return pipedQueue.shift();
 if(pipedDone)return null;
 return new Promise(resolve=>{
  const deliver=line=>{signal.removeEventListener('abort',abort);resolve(line);};
  const abort=()=>{
   const index=pipedWaiters.indexOf(deliver);
   if(index>=0)pipedWaiters.splice(index,1);
   deliver(null);
  };
  pipedWaiters.push(deliver);
  signal.addEventListener('abort',abort,{once:true});
 });
}
/** 能不能问用户：真终端，或者显式打开（自动化测试用）。 */
function interactive(){return Boolean(rl)||process.env.SHEN_FORCE_WIZARD==='1';}

async function testConnection({baseURL,model,apiKey}){
 const {timeoutMs}=loadConfig().modelProbe;
 try{
  const response=await fetch(`${baseURL.replace(/\/$/,'')}/chat/completions`,{
   method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${apiKey}`},
   body:JSON.stringify({model,messages:[{role:'user',content:'只回复：连接成功'}],max_tokens:16}),
   signal:AbortSignal.timeout(timeoutMs)});
  return response.ok;
 }catch{return false;}
}

// Keep /exit and /quit usable when an optional setup prompt is open.
const setupQuit=Symbol('setup quit');
const setupWaitMs=120_000;
const setupSkip=Symbol('setup skip');
async function setupAnswer(question,{skip=false,secret=false,signal}={}){
 const answer=(await ask(question,{secret,signal})).trim();
 const command=answer.toLowerCase();
 if(['q','/exit','/quit'].includes(command))throw setupQuit;
 if(skip&&command==='s')throw setupSkip;
 return answer;
}

async function setupYes(question,{defaultYes=false}={}){
 while(true){
  const answer=(await setupAnswer(question)).toLowerCase();
  if(answer==='y'||answer==='yes')return 'yes';
  if(answer==='s')return 'skip';
  if(!answer)return defaultYes?'default':'no';
  if(answer==='n'||answer==='no')return 'no';
  process.stdout.write(t('cli.setup.invalid-yes-no'));
 }
}

async function setupModelRole(role,defaultId,skipId){
 while(true){
  const {items}=listModels(HOME);
  for(const [index,{id,label,model}] of items.entries()){
   process.stdout.write(t('cli.setup.model-row',{number:index+1,id,label,model}));
  }
  const answer=(await setupAnswer(t('cli.setup.choose-model',{id:defaultId}))).toLowerCase();
  if(answer==='add'){
   try{
    await addModelInteractive({},undefined,{wizard:true,ask:(question,options)=>setupAnswer(question,{skip:true,...options})});
   }catch(error){
    if(error===setupQuit)throw error;
    if(error!==setupSkip)process.stdout.write(t('cli.main.error-arg1',{arg1:error.message}));
   }
   continue;
  }
  const id=!answer?defaultId:answer==='s'?skipId:/^[0-9]+$/.test(answer)?items[Number(answer)-1]?.id:null;
  if(!id){
   process.stdout.write(t('cli.setup.invalid-model',{count:items.length}));
   continue;
  }
  const next=useModel(HOME,id,role);
  process.stdout.write(t('cli.model-command.arg1-now-uses-arg2',{
   arg1:t(role==='backend'?'cli.model-command.backend':'cli.model-command.frontend'),arg2:next[role],
  }));
  return next[role];
 }
}

function setupPluginRows(){
 const {plugins}=discoverPlugins({root:ROOT,home:HOME});
 const {rows:available}=market.snapshot();
 const rows=new Map(available.map(row=>[row.id,{id:row.id,marketRow:row,manifest:row,installed:false}]));
 for(const [id,row] of plugins)rows.set(id,{...rows.get(id),...row,installed:true});
 return [...rows.values()].sort((a,b)=>a.id.localeCompare(b.id));
}

function setupPluginState(row,settings){
 if(!row.installed)return 'uninstalled';
 return (settings[row.id]?.enabled??row.manifest.defaultEnabled)?'enabled':'disabled';
}

function printSetupPlugin(row,state){
 const key=`cli.setup.capability.${row.id}`;
 const localized=t(key);
 process.stdout.write(t('cli.setup.plugin-row',{
  id:row.id,description:row.marketRow?`${marketDescription(row.marketRow)} ${marketDetails(row.marketRow)}`:(localized===key?(row.manifest.description||row.manifest.name):localized),
  state:t(`cli.setup.state-${state}`),
 }));
}

const setupPluginKeys={
 'web-search':{env:'SHEN_API_KEY',prompt:'cli.setup.search-key',missing:'cli.setup.search-missing'},
 'vision-gemini':{env:'SHEN_GEMINI_KEY',prompt:'cli.setup.gemini-key',missing:'cli.setup.gemini-missing'},
};
const hasSetupKey=env=>Boolean(String(process.env[env]??'').trim()||String(loadKeys(HOME)[env]??'').trim());

async function setupPluginCredential(id,{env,prompt,missing}){
 if(hasSetupKey(env)){
  process.stdout.write(t('cli.setup.key-reused',{id}));
  return '';
 }
 const signal=AbortSignal.any([inputStop.signal,AbortSignal.timeout(setupWaitMs)]);
 let key;
 try{
  key=await setupAnswer(t(prompt),{secret:true,signal,skip:true});
  if(signal.aborted)process.stdout.write(t('cli.setup.key-timeout',{id}));
 }catch(error){
  if(error===setupQuit||inputStop.signal.aborted)throw error;
  if(error!==setupSkip&&!signal.aborted)throw error;
  if(signal.aborted)process.stdout.write(t('cli.setup.key-timeout',{id}));
 }
 if(!key)return t(missing);
 saveKey(HOME,env,key);
 process.stdout.write(t('cli.setup.key-saved',{id}));
 return '';
}

async function selectSetupPlugin(row,{settings,restart,followups}){
 try{
  const state=setupPluginState(row,settings);
  if(!row.installed){
   if(!row.marketRow||await market.install(row.id,{reviewed:row.marketRow,preview:false})!==0){
    followups.set(row.id,t('cli.setup.plugin-install-failed'));
    return false;
   }
   row.installed=true;
  }
  const credential=setupPluginKeys[row.id];
  if(credential){
   try{followups.set(row.id,await setupPluginCredential(row.id,credential));}
   catch(error){
    if(error===setupQuit||inputStop.signal.aborted)throw error;
    process.stdout.write(t('cli.setup.key-error',{id:row.id}));
    followups.set(row.id,t(credential.missing));
   }
  }
  if(row.id==='desktop-win')process.stdout.write(t('cli.setup.desktop-selected'));
  if(row.id==='code-search')process.stdout.write(t('cli.setup.ripgrep'));
  if(state!=='enabled'){
   settings[row.id]=setPluginState(HOME,row.id,{enabled:true});
   restart.push(row.id);
  }
  return true;
 }catch(error){
  if(error===setupQuit||inputStop.signal.aborted)throw error;
  if(error===setupSkip)return false;
  process.stdout.write(t('cli.main.error-arg1',{arg1:error.message}));
  process.stdout.write(t('cli.setup.plugin-config-failed',{id:row.id}));
  followups.set(row.id,t('cli.setup.plugin-config-needed'));
  return false;
 }
}

async function setupChannels(rows,summary,{setUiEnabled,connectWechat,wechatConnected}){
 const ui=rows.find(row=>row.id==='ui-web');
 const wechat=rows.find(row=>row.id==='connector-wechat');
 if(ui){
  const state=setupPluginState(ui,summary.settings);
  printSetupPlugin(ui,state);
  if(!ui.installed&&ui.marketRow)printMarket(market.preview(ui.marketRow)+'\n');
  const answer=await setupYes(t(state==='enabled'?'cli.setup.ui-default-on':'cli.setup.ui-default-off'),{defaultYes:state==='enabled'});
  if(answer==='skip')return;
  // Enter preserves the existing default; only an explicit yes/no changes it.
  if(answer==='no'&&state==='enabled'){
   summary.settings[ui.id]=setPluginState(HOME,ui.id,{enabled:false});
   await setUiEnabled?.(false);
  }else if(answer==='yes'&&state!=='enabled'){
   if(await selectSetupPlugin(ui,summary))await setUiEnabled?.(true);
  }
 }
 if(!wechat)return;
 printSetupPlugin(wechat,setupPluginState(wechat,summary.settings));
 if(!wechat.installed&&wechat.marketRow)printMarket(market.preview(wechat.marketRow)+'\n');
 const answer=await setupYes(wechat.installed||wechat.marketRow?t('cli.setup.install-wechat'):t('market.wechat-unavailable'));
 if(answer==='yes'&&!wechat.installed&&!wechat.marketRow){
  process.stdout.write(t('market.not-listed',{id:wechat.id})+'\n');
  return;
 }
 if(answer!=='yes')return;
 const wasInstalled=wechat.installed;
 if(!await selectSetupPlugin(wechat,summary))return;
 if(!wasInstalled){
  summary.followups.set(wechat.id,t('cli.setup.wechat-after-restart'));
  return;
 }
 if(wechatConnected?.()){
  summary.restart=summary.restart.filter(id=>id!==wechat.id);
  return;
 }
 const login=await setupYes(t('cli.setup.connect-wechat'));
 if(login==='yes'&&rl){
  if(await connectWechat?.()){
   summary.restart=summary.restart.filter(id=>id!==wechat.id);
   return;
  }
 }else if(login==='yes')process.stdout.write(t('cli.setup.wechat-terminal-required'));
 summary.followups.set(wechat.id,t('cli.setup.wechat-login-needed'));
}

async function setupPlugins(rows,summary){
 for(const row of rows)printSetupPlugin(row,setupPluginState(row,summary.settings));
 for(const row of rows){
  if(row.marketRow&&!row.marketRow.supported)continue;
  if(!row.installed&&row.marketRow)printMarket(market.preview(row.marketRow)+'\n');
  const answer=await setupYes(row.installed?t('cli.setup.enable-plugin',{id:row.id}):t('market.confirm',{id:row.id})+' [y/N/s/q] ');
  if(answer==='skip')break;
  if(answer==='yes')await selectSetupPlugin(row,summary);
 }
}

function printSetupSummary(rows,{restart,followups}){
 const settings=loadState(HOME).plugins;
 const enabled=[],disabled=[];
 for(const row of rows)(setupPluginState(row,settings)==='enabled'?enabled:disabled).push(row.id);
 for(const id of enabled){
  const credential=setupPluginKeys[id];
  if(!followups.has(id)&&credential&&!hasSetupKey(credential.env))followups.set(id,t(credential.missing));
 }
 const names=ids=>ids.join(', ')||t('cli.plugin.none');
 process.stdout.write(t('cli.setup.plugin-summary',{
  enabled:names(enabled),disabled:names(disabled),restart:names(restart),
 }));
 for(const [id,detail] of followups)if(detail)process.stdout.write(t('cli.setup.followup',{id,detail}));
}

async function ensureConfigured({force=false,firstRun=false,connectWechat,wechatConnected,setUiEnabled}={}){
 const registry=listModels(HOME);
 const front=registry.items.find(item=>item.id===registry.frontend)||registry.items[0]||null;
 const savedKey=front&&(loadKeys(HOME)[front.apiKeyEnv]||process.env[front.apiKeyEnv]);
 const hasKey=Boolean(savedKey);
 if(!force&&hasKey)return registry;

 // 管道/CI 不读 stdin。SHEN_FORCE_WIZARD 是既有的测试入口。
 if(!interactive())throw new Error(t('cli.ensure-configured.no-usable-model-configured',{HOME}));

 if(firstRun)process.stdout.write(t('cli.ensure-configured.welcome-first-time-here'));
 else if(front&&hasKey)process.stdout.write(t('cli.ensure-configured.reconfiguring-current-model-press'));
 else if(front)process.stdout.write(t('cli.ensure-configured.current-model-arg1-has',{arg1:front.id}));
 else process.stdout.write(t('cli.ensure-configured.first-take-minute-configure'));
 process.stdout.write(t('cli.setup.controls'));

 const id=front?.id||'main';
 try{
  void market.refresh();
  const channels=setupPluginRows().filter(row=>row.id==='ui-web'||row.id==='connector-wechat');
  // Keep the optional WeChat prompt for installations already using this connector.
  // The public index has no downloadable WeChat entry.
  const channelRows=channels.some(row=>row.id==='connector-wechat')?channels:[...channels,{id:'connector-wechat',manifest:{},installed:false}];
  const isChannel=row=>row.id==='ui-web'||row.id==='connector-wechat'||row.manifest.kinds?.includes('channel');
  const summary={settings:loadState(HOME).plugins,restart:[],followups:new Map()};
  process.stdout.write(t('cli.setup.step-channels'));
  await setupChannels(channelRows,summary,{setUiEnabled,connectWechat,wechatConnected});
  process.stdout.write(t('cli.setup.step-plugins'));
  const plugins=setupPluginRows();
  await setupPlugins(plugins.filter(row=>!isChannel(row)),summary);
  printSetupSummary(plugins,summary);

  process.stdout.write(t('cli.setup.step-model'));
  const defaults=loadConfig();
  try{
   const urlDefault=front?.baseURL||defaults.baseURL;
   const nameDefault=front?.model||defaults.model;
   const baseURL=(await setupAnswer(t('cli.base-url.endpoint-url-enter-default',{arg1:urlDefault}),{skip:true}))||urlDefault;
   const modelName=(await setupAnswer(t('cli.model-name.model-name-enter-default',{arg1:nameDefault}),{skip:true}))||nameDefault;
   const keyPrompt=t(hasKey?'cli.setup.keep-key':'cli.setup.key-or-local');
   const apiKey=(await setupAnswer(keyPrompt,{skip:true,secret:true}))||savedKey;
   if(!apiKey)throw setupSkip;

   process.stdout.write(t('cli.ensure-configured.testing-connection'));
   const ok=await testConnection({baseURL,model:modelName,apiKey});
   process.stdout.write(ok?t('cli.ensure-configured.ok'):t('cli.ensure-configured.failed-settings-will-still'));
   if(front)updateModel(HOME,id,{baseURL,model:modelName});
   else addModel(HOME,{id,label:t('cli.setup.default-model-label'),baseURL,model:modelName});
   saveKey(HOME,resolveModel(HOME,id).apiKeyEnv,apiKey);
   const after=loadRegistry(HOME);
   if(!after.frontend)useModel(HOME,id,'frontend');
   if(!after.backend)useModel(HOME,id,'backend');
   if(!ok)process.stdout.write(t('cli.ensure-configured.use-model-test-diagnose'));
  }catch(error){if(error!==setupSkip)throw error;}

  // Keep the normal local CLI commands available even when no provider is configured.
  if(!ensureRegistry(HOME,{baseURL:defaults.baseURL,model:defaults.model}).items.length){
   addModel(HOME,{id,label:t('cli.setup.default-model-label'),baseURL:defaults.baseURL,model:defaults.model});
  }
  process.stdout.write(t('cli.setup.step-frontend'));
  const frontend=await setupModelRole('frontend',id,registry.frontend||id);
  process.stdout.write(t('cli.setup.step-backend'));
  await setupModelRole('backend',frontend,firstRun?frontend:(registry.backend||frontend));
  const selected=resolveModel(HOME,loadRegistry(HOME).frontend);
  if(selected&&!hasSetupKey(selected.apiKeyEnv))process.stdout.write(t('cli.setup.local-only'));
  return loadRegistry(HOME);
 }catch(error){
  if(error!==setupQuit)throw error;
  process.stdout.write(t('cli.setup.exited'));
  return null;
 }
}

/** 第一次配好之后给一段上手提示。 */
function firstRunHint(){
 process.stdout.write(t('cli.first-run-hint.getting-started'));
 process.stdout.write(t('cli.first-run-hint.start-chatting-shen-works'));
 process.stdout.write(t('cli.first-run-hint.longer-jobs-ask-shen'));
 process.stdout.write(t('cli.first-run-hint.say-remember-shen-automatically'));
 process.stdout.write(t('cli.first-run-hint.use-settings-models-reasoning'));
 process.stdout.write(t('cli.first-run-hint.run-help-see-all'));
}

/** @param write 输出口；不传就写 stdout（微信那侧会传收集器） */
// ── 配置与 MCP：**都从命令行改，不用手改文件**（用户口径：进来之后一切都能在 CLI/UI 里做）──

/** 点号路径读产品配置（`mcpSlim.enabled` 这种嵌套也能读）。 */
function configGet(object,path){
 return String(path).split('.').reduce((cursor,key)=>(cursor==null?undefined:cursor[key]),object);
}
function configSetPath(object,path,value){
 const keys=String(path).split('.');
 if(keys.some(key=>!key||['__proto__','constructor','prototype'].includes(key)))throw Error('Invalid config path');
 const clone=structuredClone(object);
 let cursor=clone;
 for(const key of keys.slice(0,-1)){
  if(typeof cursor[key]!=='object'||cursor[key]===null)cursor[key]={};
  cursor=cursor[key];
 }
 cursor[keys.at(-1)]=value;
 return clone;
}
function configUnsetPath(object,path){
 const keys=String(path).split('.');
 if(keys.some(key=>!key||['__proto__','constructor','prototype'].includes(key)))throw Error('Invalid config path');
 const clone=structuredClone(object);
 let cursor=clone;
 for(const key of keys.slice(0,-1)){
  if(typeof cursor[key]!=='object'||cursor[key]===null)return clone;
  cursor=cursor[key];
 }
 delete cursor[keys.at(-1)];
 return clone;
}
/** 值的类型推断：true/false/null/数字/JSON，其余当字符串。**不做静默猜测**，非法 JSON 直接报错。 */
function coerceConfigValue(raw){
 const text=String(raw);
 if(text==='true')return true;
 if(text==='false')return false;
 if(text==='null')return null;
 if(/^-?\d+(\.\d+)?$/.test(text))return Number(text);
 if(/^[[{]/.test(text.trim())){
  try{return JSON.parse(text);}
  catch{throw new Error(t('cli.coerce-config-value.value-number-boolean-valid', {text: `${text}`}));}
 }
 return text;
}
function configHint(write){
 write(t('cli.config-hint.endpoint-key-model-use'));
 write(t('cli.config-hint.enable-disable-configure-plugins'));
 write(t('cli.config-hint.mcp-servers-mcp-list'));
 write(t('cli.config-hint.run-workspaces-list-workspaces'));
}
/** 已知配置键的类型（写错类型要当场拒，别写进去之后静默失效）。 */
const CONFIG_TYPES={
 'mcpSlim.enabled':'boolean','mcpSlim.descriptionChars':'number','mcpSlim.propertyChars':'number',
 'mcpSlim.instructionChars':'number','language':'string','sessionId':'string',
 'accountId':'string','token':'string','search.url':'string','search.keyEnv':'string',
};
function assertConfigType(key,value){
 validateConfigValue(key,value);
 const wanted=CONFIG_TYPES[key];
 if(!wanted)return;
 const got=Array.isArray(value)?'array':value===null?'null':typeof value;
 if(got!==wanted)throw new Error(t('cli.assert-config-type.key-must-wanted-got', {key: `${key}`, wanted: `${wanted}`, got: `${got}`, arg4: `${JSON.stringify(value)}`}));
}
function showConfig(write){
 const effective={...showRuntimeConfig(),language};
 const file=loadConfigFile();
 write(t('cli.show-config.arg1-configuration-marks-values', {arg1: `${configPath()}`}));
 for(const [key,value] of Object.entries(effective).sort()){
  const written=Object.prototype.hasOwnProperty.call(file,key);
  write(`  ${written?'*':' '} ${key} = ${JSON.stringify(value)}\n`);
 }
 write(t('cli.show-config.usage-config-set-key'));
 configHint(write);
}
function runConfigCommand(args,write){
 const [sub,key,...rest]=args;
 if(!sub||sub==='list'){showConfig(write);return;}
 if(sub==='set'){
  if(!key||!rest.length)throw new Error(t('cli.run-config-command.usage-config-set-key'));
   let value=coerceConfigValue(rest.join(' '));
   if(key==='language')value=normalizeLanguage(value);
  assertConfigType(key,value);
  const next=configSetPath(loadConfigFile(),key,value);
  validateConfigFile(next);
  writeConfigFile(next);
   if(key==='language')setLanguage(value);
  write(t('cli.run-config-command.key-arg2-saved-arg3', {key: `${key}`, arg2: `${JSON.stringify(key==='language'?language:configGet(showRuntimeConfig(),key))}`, arg3: `${configPath()}`}));
  return;
 }
 if(sub==='unset'){
  if(!key)throw new Error(t('cli.run-config-command.usage-config-unset-key'));
  writeConfigFile(configUnsetPath(loadConfigFile(),key));
   if(key==='language')initLanguage();
   const now=key==='language'?language:configGet(showRuntimeConfig(),key);
  const fallback=configGet(CONFIG_DEFAULTS,key);
  write(t('cli.run-config-command.removed-file-key-effective', {key: `${key}`, arg2: `${JSON.stringify(now)}`, arg3: `${!Object.prototype.hasOwnProperty.call(loadConfigFile(),key)&&fallback!==undefined?t('cli.run-config-command.reverted-default-arg1', {arg1: `${JSON.stringify(fallback)}`}):''}`}));
  return;
 }
 throw new Error(t('cli.run-config-command.unknown-config-subcommand-sub', {sub: `${sub}`}));
}
function loadLocalMcp(write){
 try{return loadMcpServers(HOME);}
 catch(error){
  write(t('cli.mcp-servers.config-error',{message:error.code??'invalid JSON/config'})+'\n');
  return null;
 }
}
function showRegisteredMcp(servers,write,statuses=[]){
 if(!servers.length){write(t('cli.mcp-servers.empty')+'\n');return;}
 const names=servers.map(row=>`${row.serverName} (${row.transport??'stdio'})`).join(', ');
 write(t('cli.mcp-servers.registered',{count:servers.length,names})+'\n');
 for(const row of statuses)write(`  ${row.serverName} · ${row.state}${row.reason?` — ${row.reason}`:''}\n`);
}
async function runMcpCommand(args,write,kernel=null){
 const [sub,name,...rest]=args;
 const file=mcpPath(HOME);
 const manage=mcpManagement({home:HOME,kernel,source:'slash'});
 if(!sub||sub==='list'){
  const {servers}=manage.list();
  write(`${file}\n`);
  if(!servers.length)write(t('cli.run-mcp-command.no-user-mcp-servers'));
  for(const row of servers)write(`  ${row.serverName} · ${row.transport} · ${row.state} · ${row.toolCount}\n`);
  write(t('cli.run-mcp-command.usage-mcp-add-name'));
  return;
 }
 if(sub==='path'){write(`${file}\n`);return;}
 if(sub==='add'){
  if(!name)throw new Error(t('cli.run-mcp-command.usage-mcp-add-name.2'));
  const [mode,value,...tail]=rest;
  let entry;
  if(mode==='--url'){
   if(!value||tail.length)throw new Error(t('cli.run-mcp-command.provide-address-after-url'));
   entry={serverName:name,transport:'http',url:value};
  }else if(mode==='--stdio'){
   if(!value)throw new Error(t('cli.run-mcp-command.provide-command-after-stdio'));
   const args=[],env=Object.create(null);
   let cwd;
   for(let i=0;i<tail.length;i++){
    const token=tail[i];
    if(token==='--'){args.push(...tail.slice(i+1));break;}
    if(token==='--env'){
     const assignment=tail[++i]??'',eq=assignment.indexOf('=');
     if(eq<1||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(assignment.slice(0,eq)))throw Error(t('cli.run-mcp-command.bad-env'));
     env[assignment.slice(0,eq)]=assignment.slice(eq+1);
    }else if(token==='--cwd'){
     cwd=tail[++i];
     if(!cwd||cwd.startsWith('--'))throw Error(t('cli.run-mcp-command.bad-cwd'));
    }else args.push(token);
   }
   entry={serverName:name,transport:'stdio',command:value,args,env,cwd:cwd&&resolve(cwd)};
  }else throw new Error(t('cli.run-mcp-command.specify-either-stdio-url'));
  const result=await manage.add(entry);
  if(!result.stored)throw Error(result.error);
  write(t('cli.run-mcp-command.added-arg1',{arg1:result.serverName}));
  if(result.ok){
   write(t('cli.run-mcp-command.test-result',{name:result.serverName,count:result.tools.length,elapsedMs:result.elapsedMs})+'\n');
   for(const tool of result.tools)write(`  ${JSON.stringify(tool)}\n`);
  }else write(`${result.error}\n`);
  write(`${result.visibility}\n`);
  return;
 }
 if(sub==='test'){
  if(!name||rest.length)throw Error(t('cli.run-mcp-command.usage-test'));
  const result=await manage.test({serverName:name});
  if(!result.ok)throw Error(result.error);
  write(t('cli.run-mcp-command.test-result',{name:result.serverName,count:result.tools.length,elapsedMs:result.elapsedMs})+'\n');
  for(const tool of result.tools)write(`  ${JSON.stringify(tool)}\n`);
  return;
 }
 if(sub==='remove'){
  if(!name)throw Error(t('cli.run-mcp-command.usage-mcp-remove-name'));
  const result=await manage.remove({serverName:name});
  if(!result.ok)throw Error(result.error);
  write(`${result.visibility}\n`);
  return;
 }
 throw Error(t('cli.run-mcp-command.unknown-mcp-subcommand-sub',{sub}));
}

// ── 人格：官方标准人格 = 三份文档（身份与用户 / 行为规则 / 代码铁律），前两份你可改 ──
function runPersonaCommand(args,write,knowledge){
 const [sub,key,...rest]=args;
 if(!knowledge)throw new Error(t('cli.run-persona-command.knowledge-base-open'));
 const files=knowledge.personaFiles();
 if(!sub||sub==='show'){
  write(t('cli.run-persona-command.persona-files-identity-assistant'));
  for(const file of files){
   const text=knowledge.readPersona(file.name);
   write(t('cli.run-persona-command.arg1-arg2-arg3-bytes', {arg1: `${file.name}`, arg2: `${file.file}`, arg3: `${Buffer.byteLength(text)}`, text: `${text}`}));
  }
  write(t('cli.run-persona-command.edit-two-files-above'));
  write(t('cli.run-persona-command.persona-text-leads-cached'));
  return;
 }
 if(sub==='path'){
  for(const file of files)write(`${file.name}\t${file.file}\n`);
  return;
 }
 if(sub==='set'){
  if(!key||!rest.length)throw new Error(t('cli.run-persona-command.usage-persona-set-arg1', {arg1: `${files.map(f=>f.name).join('|')}`}));
  const result=knowledge.writePersona(key,rest.join(' '));
  write(t('cli.run-persona-command.wrote-arg1-arg2-bytes', {arg1: `${result.name}`, arg2: `${result.bytes}`, arg3: `${result.file}`}));
  write(t('cli.run-persona-command.edit-file-directly-multiline'));
  return;
 }
 if(sub==='reset'){
  if(!key)throw new Error(t('cli.run-persona-command.usage-persona-reset-arg1', {arg1: `${files.map(f=>f.name).join('|')}`}));
  const result=knowledge.resetPersona(key);
  write(t('cli.run-persona-command.restored-arg1-its-built', {arg1: `${result.name}`, arg2: `${result.file}`}));
  return;
 }
 throw new Error(t('cli.run-persona-command.unknown-persona-subcommand-sub', {sub: `${sub}`}));
}

function help(write){
 const emit=typeof write==='function'?write:chunk=>process.stdout.write(chunk);
 const rows=[
  ['/help',t('cli.help.help')],
  ['/settings',t('cli.help.settings')],
  ['/setup',t('cli.help.setup')],
  ['/wipe',t('cli.help.wipe')],
  ['/compact',t('cli.help.compact')],
  ['/stop',t('cli.help.stop')],
  ['/think',t('cli.help.think')],
  ['/model',t('cli.help.model')],
  ['/plugins',t('cli.help.plugins')],
  ['/config',t('cli.help.config')],
  ['/lang',t('cli.lang.help')],
  ['/home',t('cli.home.help')],
  ['/persona',t('cli.help.persona')],
  ['/mcp',t('cli.help.mcp')],
  ['/mcp-servers',t('cli.help.mcp-servers')],
  ['/tasks',t('cli.help.tasks')],
  ['/trigger',t('cli.help.trigger')],
  ['/answer',t('cli.help.answer')],
  ['/backend',t('cli.help.backend')],
  ['/workspaces',t('cli.help.workspaces')],
  ['/wechat',t('cli.help.wechat')],
  ['/memory',t('cli.help.memory')],
  ['/status',t('cli.help.status')],
  ['/new',t('cli.help.new')],
  ['/exit',t('cli.help.exit')],
 ];
 emit('\n'+t('cli.help.usage')+'\n\n'+rows.map(([a,b])=>`  ${a.padEnd(22)}${b}`).join('\n'));
 emit('\n\n'+t('cli.startup.flags')+'\n');
 emit(t('cli.help.routine-operations-run-without'));
 emit(t('cli.help.use-slash-commands-manage'));
 emit(t('cli.help.run-plugin-commands-directly'));
 emit(t('cli.help.data-home'));
 emit('\n'+t('cli.plugin.usage')+'\n');
}

/**
 * 微信里能跑哪些斜杠命令。
 *
 * 原则：**只放"输出能完整收集、且不读终端输入"的**。
 *   · 读终端输入的一律不放：那些走 ask()/菜单，而进程里的 readline 是**终端**的，
 *     从微信触发会把终端的输入吃掉、自己还挂在那儿等（最坏的一种体验）。
 *   · 输出绕过 emit 直接写 stdout 的一律不放：微信那侧只收得到 handleCommand
 *     里 emit 出来的东西（比如 `/model` 走的 modelCommand 就是直接写 stdout 的）。
 *
 * @returns 空串 = 允许；否则是把原因原样回给微信
 */
function wechatCommandRefusal(cmd,rest){
 if(cmd==='/settings'||cmd==='/设置')return t('cli.wechat-command-refusal.settings-require-keyboard-navigation');
 if(cmd==='/setup')return t('cli.wechat-command-refusal.setup-asks-interactive-questions');
 if((cmd==='/plugins'||cmd==='/插件')&&rest[0]==='install')return t('market.terminal-only');
 if(cmd==='/models'||cmd==='/model')return t('cli.wechat-command-refusal.adding-removing-updating-models');
 if(cmd==='/wechat'&&(rest[0]||'status')==='login')return t('cli.wechat-command-refusal.qr-login-opens-browser');
 if(cmd==='/exit'||cmd==='/quit')return t('cli.wechat-command-refusal.exit-available-only-terminal');
 return '';
}

/** 单条任务的详情（/tasks <编号>）。这一条**不截断**——列表才需要截断。 */
function formatTaskDetail(task){
 const lines=[
  `#${task.id}  ${task.status}`,
  t('cli.lines.workspace-arg1', {arg1: `${task.workspace}`}),
  t('cli.lines.elapsed-arg1', {arg1: `${elapsedText(task.started_at,task.finished_at)||t('cli.lines.started')}`}),
  ...(task.driver?[`Driver: ${task.driver}`,...(task.driver_preset?[`Preset: ${task.driver_preset}`]:[])]:
   [t('cli.lines.model-arg1', {arg1: `${task.model||t('cli.lines.default')}`})]),
  t('cli.lines.created-arg1-updated-arg2', {arg1: `${task.created_at}`, arg2: `${task.updated_at}`}),
 ];
 if(task.result_path)lines.push(t('cli.format-task-detail.result-location-arg1', {arg1: `${task.result_path}`}));
 if(task.missing)lines.push(t('cli.format-task-detail.still-needed-arg1', {arg1: `${task.missing}`}));
 if(task.note)lines.push(t('cli.format-task-detail.notes-arg1', {arg1: `${task.note}`}));
 lines.push('',t('cli.format-task-detail.goal'),String(task.goal||''));
 return lines.join('\n')+'\n';
}

const modelHelp=()=>t('cli.model-help.model-management-local-configuration');

function runLanguageCommand(args,write){
 if(!args.length){write(t('cli.lang.current',{language}));return;}
 if(args.length!==1)throw new Error(t('cli.lang.invalid',{value:args.join(' ')}));
 const next=normalizeLanguage(args[0]);
 writeConfigFile({...loadConfigFile(),language:next});
 setLanguage(next);
 write(t('cli.lang.changed',{language}));
}

/** 按空白切词，但引号里的整段算一个词，并且去掉引号本身。 */
function tokenize(text){
 const out=[];let current='';let quoted=false;
 for(const ch of String(text??'')){
  if(ch==='"'){quoted=!quoted;continue;}
  if(!quoted&&/\s/.test(ch)){if(current){out.push(current);current='';}continue;}
  current+=ch;
 }
 if(current)out.push(current);
 return out;
}

function parseFlags(list){
 const flags={};const rest=[];
 for(let index=0;index<list.length;index++){
  const item=list[index];
  if(item.startsWith('--')){
   const key=item.slice(2);
   const next=list[index+1];
   if(next!==undefined&&!next.startsWith('--')){flags[key]=next;index++;}
   else flags[key]=true;
  }else rest.push(item);
 }
 return {flags,rest};
}
function modelPatchFrom(flags){
 const patch={};
 if(flags.url||flags['base-url'])patch.baseURL=String(flags.url||flags['base-url']);
 if(flags.name||flags.model)patch.model=String(flags.name||flags.model);
 if(flags.label)patch.label=String(flags.label);
 if(flags.env||flags['api-key-env'])patch.apiKeyEnv=String(flags.env||flags['api-key-env']);
 if(flags.context||flags['context-window'])patch.contextWindow=Number(flags.context||flags['context-window']);
 // 输出上限：推理模型的"思考"也占这个额度，太小就会光想不说话
 if(flags.max||flags['max-tokens'])patch.maxTokens=Number(flags.max||flags['max-tokens']);
 if(flags.note||flags['备注'])patch.note=String(flags.note||flags['备注']);
 if(flags.effort||flags['思考强度'])patch.reasoningEffort=String(flags.effort||flags['思考强度']);
 return patch;
}
/** 交互式流程的统一 io：真终端走 readline，管道走共享游标。 */
function menuIo(){
 return {
  ask, print:text=>process.stdout.write(String(text)+'\n'),
  isTTY:Boolean(rl), readLine:nextLine,
  suspend:()=>rl?.pause(), restore:()=>rl?.resume(),
  prompt:()=>{try{rl?.prompt();}catch{}},
  beat:ms=>new Promise(resolve=>setTimeout(resolve,ms??0)),
 };
}

/**
 * 保险丝：菜单/长任务之后，确认输入还活着。
 * 只做恢复，不动正常状态；万一 stdin 被谁 pause 了，这里能救回来。
 */
function ensureInputAlive(){
 try{
  if(rl){
   if(process.stdin.isPaused())process.stdin.resume();
   rl.resume();
  }
 }catch{}
}

/** 从列表里挑一个：走统一的菜单组件（真终端方向键，管道输编号）。 */
async function pickModel(registry,question){
 return pickModelId({home:HOME,io:menuIo(),question});
}

/** 一步步问着加一个模型（wizard=true 才逐项问）。 */
async function addModelInteractive(patch,id,opts={}){
 const io=menuIo();
 if(opts.ask)io.ask=opts.ask;
 return wizardAddModel({home:HOME,io,patch,id,wizard:opts.wizard===true});
}

/** 一步步问着改一个模型（wizard=true 才逐项问）。 */
async function updateModelInteractive(id,patch,opts={}){
 return wizardUpdateModel({home:HOME,io:menuIo(),id,patch,wizard:opts.wizard===true});
}

async function testModel({baseURL,model,apiKey}){
 const {timeoutMs}=loadConfig().modelProbe;
 const started=Date.now();
 try{
  const response=await fetch(`${baseURL.replace(/\/$/,'')}/chat/completions`,{
   method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${apiKey}`},
   body:JSON.stringify({model,messages:[{role:'user',content:'只回复：连接成功'}],max_tokens:16}),
   signal:AbortSignal.timeout(timeoutMs)});
  const text=await response.text();
  return {ok:response.ok,status:response.status,ms:Date.now()-started,body:text.slice(0,300)};
 }catch(error){
  return {ok:false,status:0,ms:Date.now()-started,body:String(error.message||error)};
 }
}
function keyFor(id){
 const entry=resolveModel(HOME,id);
 if(!entry)throw new Error(t('cli.key-for.unknown-model-id', {id: `${id}`}));
 return {entry,apiKey:loadKeys(HOME)[entry.apiKeyEnv]||process.env[entry.apiKeyEnv]||''};
}

/** 模型管理：纯本地配置，模型挂了也能用。 */
async function modelCommand(sub,rest){
 if(!sub||sub==='list'){
  const registry=loadRegistry(HOME);
  const keys=loadKeys(HOME);
  if(!registry.items.length){process.stdout.write(t('cli.model-command.no-models-registered-add'));return;}
  process.stdout.write(t('cli.model-command.frontend-arg1-backend-arg2', {arg1: `${registry.frontend||t('cli.model-command.unset')}`, arg2: `${registry.backend||t('cli.model-command.unset')}`}));
  for(const item of registry.items){
   const mark=item.id===registry.frontend?'*':' ';
   process.stdout.write(`${mark} ${item.id.padEnd(14)} ${item.label.padEnd(12)} ${item.model.padEnd(22)} ${item.baseURL}\n`);
   process.stdout.write(t('cli.model-command.arg1-reasoning-effort-arg2', {arg1: `${' '.repeat(17)}`, arg2: `${item.reasoningEffort}`}));
   process.stdout.write(t('cli.model-command.arg1-notes-arg2', {arg1: `${' '.repeat(17)}`, arg2: `${item.note||t('cli.model-command.no-notes')}`}));
   process.stdout.write(t('cli.model-command.arg1-api-key-arg2', {arg1: `${' '.repeat(17)}`, arg2: `${keys[item.apiKeyEnv]?t('cli.model-command.configured'):t('cli.model-command.configured.2')}`, arg3: `${item.apiKeyEnv}`}));
  }
  return;
 }
 if(sub==='test'){
  const id=rest[0]||loadRegistry(HOME).frontend;
  const {entry,apiKey}=keyFor(id);
  if(!apiKey){process.stdout.write(t('cli.model-command.arg1-has-no-api', {arg1: `${id}`, arg2: `${id}`}));return;}
  process.stdout.write(t('cli.model-command.testing-id-arg2-arg3', {id: `${id}`, arg2: `${entry.model}`, arg3: `${entry.baseURL}`}));
  const result=await testModel({baseURL:entry.baseURL,model:entry.model,apiKey});
  if(result.ok)process.stdout.write(t('cli.model-command.connected-arg1-ms', {arg1: `${result.ms}`}));
  else process.stdout.write(t('cli.model-command.connection-failed-http-arg1', {arg1: `${result.status}`, arg2: `${result.ms}`, arg3: `${result.body}`}));
  return;
 }
 if(sub==='add'){
  const {flags,rest:positional}=parseFlags(rest);
  const patch=modelPatchFrom(flags);
  if(flags.key)patch.apiKey=String(flags.key);
  // 参数给全就一次加完、不再多问；缺东西才逐项问；非交互环境必须给全
  const essentialsGiven=Boolean(positional[0]&&patch.baseURL&&patch.model);
  if(!interactive()&&!essentialsGiven){
   process.stdout.write(t('cli.model-command.incomplete-arguments-prompt-input'));
   return;
  }
  await addModelInteractive(patch,positional[0],{wizard:interactive()&&!essentialsGiven});
  return;
 }
 if(sub==='update'){
  const {flags,rest:positional}=parseFlags(rest);
  const patch=modelPatchFrom(flags);
  if(flags.key)patch.apiKey=String(flags.key);
  let id=positional[0];
  const hasAnyFlag=Object.keys(flags).length>0;
  if(!id){
   if(!hasAnyFlag&&interactive()){
    id=await pickModel(loadRegistry(HOME),t('cli.model-command.which-model-should-updated'));
   }else{
    process.stdout.write(t('cli.model-command.usage-shen-model-update'));
    return;
   }
  }
  if(hasAnyFlag)await updateModelOneShot(id,patch);
  else await updateModelInteractive(id,patch,{wizard:true});
  return;
 }
 if(sub==='remove'){
  let id=rest[0];
  if(!id){
   if(!interactive()){process.stdout.write(t('cli.model-command.usage-shen-model-remove'));return;}
   id=await pickModel(loadRegistry(HOME),t('cli.model-command.which-model-should-removed'));
  }
  const registry=loadRegistry(HOME);
  if(registry.items.length<=1)throw new Error(t('cli.model-command.least-one-model-must'));
  const entry=resolveModel(HOME,id);
  const answer=interactive()?(await ask(t('cli.answer.remove-id-arg2-type', {id: `${id}`, arg2: `${entry.model}`}))).trim():'yes';
  if(answer!=='yes'){process.stdout.write(t('cli.model-command.canceled-nothing-was-deleted'));return;}
  const next=removeModel(HOME,id);
  process.stdout.write(t('cli.model-command.removed-id-remaining-arg2', {id: `${id}`, arg2: `${next.items.map(item=>item.id).join('、')}`}));
  process.stdout.write(t('cli.model-command.frontend-arg1-backend-arg2.2', {arg1: `${next.frontend}`, arg2: `${next.backend}`}));
  return;
 }
 if(sub==='use'){
  const {flags,rest:positional}=parseFlags(rest);
  let id=positional[0];
  if(!id){
   if(!interactive()){process.stdout.write(t('cli.model-command.usage-shen-model-use'));return;}
   id=await pickModel(loadRegistry(HOME),t('cli.model-command.which-model-should-used'));
  }
  let role=flags.role?String(flags.role):'';
  if(!role){
   if(interactive()){
    const answer=(await ask(t('cli.answer.which-role-frontend-backend'))).trim();
    role=answer==='2'||answer==='后端'||answer==='backend'?'backend':'frontend';
   }else role='frontend';
  }
  if(role!=='frontend'&&role!=='backend'){process.stdout.write(t('cli.model-command.role-must-frontend-backend'));return;}
  const next=useModel(HOME,id,role);
  process.stdout.write(t('cli.model-command.arg1-now-uses-arg2', {arg1: `${role==='backend'?t('cli.model-command.backend'):t('cli.model-command.frontend')}`, arg2: `${next[role]}`}));
  return;
 }
 if(sub==='list'||sub===undefined)return;
 process.stdout.write(modelHelp());
}

/** 参数给全时的直接改（命令行/脚本用），不回显密钥。 */
async function updateModelOneShot(id,patch){
 const next=updateModel(HOME,id,patch);
 const entry=next.items.find(item=>item.id===id);
 if(patch.apiKey)saveKey(HOME,entry.apiKeyEnv,String(patch.apiKey));
 process.stdout.write(t('cli.update-model-one-shot.updated-id-arg2-arg3', {id: `${id}`, arg2: `${entry.model}`, arg3: `${entry.baseURL}`}));
 process.stdout.write(t('cli.update-model-one-shot.reasoning-effort-arg1', {arg1: `${entry.reasoningEffort}`}));
 process.stdout.write(t('cli.update-model-one-shot.notes-arg1', {arg1: `${entry.note||t('cli.model-command.no-notes')}`}));
 process.stdout.write(t('cli.update-model-one-shot.api-key-arg1-environment', {arg1: `${loadKeys(HOME)[entry.apiKeyEnv]?t('cli.model-command.configured'):t('cli.model-command.configured.2')}`, arg2: `${entry.apiKeyEnv}`}));
}

/**
 * 设置界面：命令行与会话里共用。会话里传入 kernel 就能改完立刻生效。
 *
 * ★ 微信不再由核心自己实现：它是插件（connector-wechat）的一条**通道**，
 *   这里只把「通道 + 插件命令」原样转给它，核心不留第二条微信路。
 *   `plugins` 就是 main() 里 pluginBridge() 给的那个桥。
 */
async function openSettings({kernel=null,plugins=null}={}){
 const localKnowledge=openKnowledge(HOME);
 const missingChannel=()=>{throw new Error(t('cli.missing-channel.we-chat-plugin-running-check'));};
 const wechatApi=plugins?.wechat||{
  status:()=>({accountId:'',channel:false,state:'unknown',detail:t('cli.status.we-chat-plugin-running-connector')}),
  login:async()=>missingChannel(),
  on:async()=>missingChannel(),
  off:async()=>{throw new Error(t('cli.off.we-chat-channel-off'));},
  logout:async()=>missingChannel(),
 };
 try{
  await runSettings({
   home:HOME,io:menuIo(),knowledge:localKnowledge,wechat:wechatApi,probe:testModel,
   pluginsApi:plugins?{list:plugins.list,enable:plugins.enable,market}:null,
   presetsApi:{list:()=>loadPresets(HOME),add:args=>addPreset(HOME,args),remove:name=>removePreset(HOME,name)},
   onModelChange:kernel?async()=>{
    applyKeys(HOME);
    await kernel.reloadModels(loadRegistry(HOME).items);
    await kernel.onFrontendModelChange?.();
   }:async()=>{applyKeys(HOME);},
  });
 }finally{
  // 同上：设置界面这条退出路径原来也在吞错误（A3 一起改掉，只打印、不动退出码）
  try{localKnowledge.close();}
  catch(error){process.stderr.write(t('cli.open-settings.could-close-knowledge-base', {arg1: `${error.message}`}));}
 }
}

// Read the version of the kernel actually selected by the loader.
function kernelVersion(){
 for(const name of ['dsh-agent-loop','dsh-llm','dsh-session']){
  try{
   let dir=dirname(resolveDsh(name));
   for(let step=0;step<4;step++){
    try{
     const meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
     if(String(meta?.name||'').startsWith('@deepseek-ai/dsh'))return String(meta.version||'');
    }catch{}
    dir=dirname(dir);
   }
  }catch{}
 }
 return '';
}

async function main(){
 const guestHome=process.env.SHEN_GUEST_HOME;
 const friendHome=!!guestHome&&(process.platform==='win32'?resolve(HOME).toLowerCase()===resolve(guestHome).toLowerCase():resolve(HOME)===resolve(guestHome));
 if(friendHome||existsSync(join(HOME,'permissions.json'))){
  const {loadPermissionGuard}=await import('../src/permission-guard.mjs');
  const guard=loadPermissionGuard({home:HOME,requiredGuest:friendHome});
  if(guard){rl?.close();const {runGuest}=await import('./guest.mjs');return runGuest({home:HOME,args,guard});}
 }
 const raw=args[0];
 const action=raw==='--help'||raw==='-h'?'help':raw==='--version'||raw==='-V'?'version':raw;
 if(action==='help'){help();rl?.close();return;}
 if(action==='version'){
  const kernel=kernelVersion();
  process.stdout.write(t('cli.main.shen-arg1-arg2',{arg1:PKG.version,arg2:kernel?t('cli.main.kernel-kernel',{kernel}):''}));
  return;
 }
 if(action==='home'||action==='/home'){
  await runHomeCommand(homeSelectionAtStartup,args.slice(1),chunk=>process.stdout.write(chunk),{offline:true});
  return;
 }
 if(action!=='plugin'){
  holdHome(HOME);
  if(homeSelection().path!==HOME)throw new Error(t('cli.home.busy'));
 }
 if(action==='plugin'){
  const metadata=args[1]==='install'?market.snapshot().rows.find(row=>args[2]?.toLowerCase()===`github:${row.repo.toLowerCase()}`):undefined;
  process.exitCode=await runPluginInstallCommand(ROOT,args.slice(1),{home:HOME,metadata});
  return;
 }
 if(action==='config'){
  // `a2p2a config` / `a2p2a config set k v` / `a2p2a config unset k` —— 与 `/config` 同一条路
  if(args[1]){
   try{runConfigCommand(args.slice(1),chunk=>process.stdout.write(String(chunk)));}
   catch(error){process.stdout.write(t('cli.main.error-arg1', {arg1: `${error.message}`}));process.exitCode=1;}
   return;
  }
  process.stdout.write(JSON.stringify({数据目录:HOME,配置文件:configPath(),模型表:join(HOME,'models.json'),凭据:join(HOME,'credentials.json'),MCP:mcpPath(HOME),已配置密钥数:Object.keys(loadKeys(HOME)).length,前端模型:loadRegistry(HOME).frontend,后端模型:loadRegistry(HOME).backend},null,2)+'\n');
  showConfig(chunk=>process.stdout.write(String(chunk)));
  return;
 }
 const config=loadConfig();
 // ── 插件宿主的活口 ────────────────────────────────────────────────────────
 // 宿主先建、内核后建，所以 kernel/dispatcher 只能是**后填的引用**：
 // 插件在 setup() 里读到它们之前先读不到也没关系（docs/PLUGIN.md §3），
 // coreSnapshot() 里的 submit/cancel/tasks/kernel 都是"取值时才求值"的。
 let hostRef=null,kernelRef=null,dispatcherRef=null,knowledge=null,bus=null;
 // C8：三个窄入口（只建一次）。★ 声明**必须**在 main() 的开头：
 //   bootPlugins() 在 main() 中段之前就会调 coreSnapshot()，声明放到下面就是 TDZ
 //   （实测炸过：`Cannot access 'narrowEntriesRef' before initialization` → ui-web 装配不上）。
 let narrowEntriesRef=null;
 let mcpServers=[];
 // 触发系统（P0）与副作用队列（A7）：都要等内核 / 派单器 / 知识库到位才起
 let triggers=null,effects=null,watchdog=null,offWatchdogActivity=null;
 let sessionId=config.sessionId;
 const openChannels=new Map();      // 已开的插件通道（id → spec）
 const channelStarts=new Map();     // id → result, used when status() is unavailable
 const startupMessages=[];
 let mode=forcedMode, acceptingChannelInput=false, stopping=false;
 let channelsStarted=false;
 const quit=Promise.withResolvers();
 const openUis=[];                  // 已起的插件界面（spec）
 const pluginLogs=[];               // 插件装配日志（默认不打，SHEN_DEBUG=1 才刷屏）
 if(action==='persona'){
  // `a2p2a persona [show|path|set|reset]`：这条要在脑库之外跑，所以临时开一次库
  const temp=openKnowledge(HOME);
  try{runPersonaCommand(args.slice(1),chunk=>process.stdout.write(String(chunk)),temp);}
  catch(error){process.stdout.write(t('cli.main.error-arg1', {arg1: `${error.message}`}));process.exitCode=1;}
  finally{temp.close();}
  return;
 }
 if(action==='mcp-servers'){
  const write=chunk=>process.stdout.write(chunk);
  const configured=loadLocalMcp(write);
  if(configured===null)process.exitCode=1;
  else showRegisteredMcp(configured,write);
  rl?.close();
  return;
 }
 if(action==='mcp'){
  try{await runMcpCommand(args.slice(1),chunk=>process.stdout.write(String(chunk)));}
  catch(error){process.stdout.write(t('cli.main.error-arg1', {arg1: `${error.message}`}));process.exitCode=1;}
  return;
 }
 if(action==='wipe'||action==='清空'){
  // 一键清空：从零测试的根本（用户口径 2026-10-17）。
  // 非交互（脚本/管道）必须显式 --yes；交互终端里会让你输「确认清空」。
  const yes=args.slice(1).some(arg=>arg==='--yes'||arg==='-y');
  const summary=wipeSummary(HOME);
  process.stdout.write(t('cli.main.shen-wipe-all-settings', {summary: `${summary}`}));
  if(!yes){
   openTerminal();
   if(!interactive()){
    process.stdout.write(t('cli.main.confirmation-required-non-interactive'));
    process.exitCode=1;
    return;
   }
   const answer=(await ask(t('cli.answer.wipe-all-data-type'))).trim();
   if(answer!=='确认清空'){process.stdout.write(t('cli.model-command.canceled-nothing-was-deleted'));return;}
  }
  try{
   const result=wipeHome(HOME,{confirm:true});
   process.stdout.write(result.ok
    ?t('cli.main.wiped-arg1-deleted-arg2', {arg1: `${result.target}`, arg2: `${result.deleted}`})
    :t('cli.main.partial-failure-deleted-arg1', {arg1: `${result.deleted}`, arg2: `${result.failed.length}`, arg3: `${result.failed.map(row=>`  · ${row.name}：${row.error}`).join('\n')}`}));
   if(!result.ok)process.exitCode=1;
  }catch(error){
   process.stdout.write(t('cli.main.wipe-failed-arg1', {arg1: `${error.message}`}));
   process.exitCode=1;
  }
  return;
 }
 if(action==='settings'){
  openTerminal();
  if(!interactive())throw new Error(t('cli.main.settings-require-interactive-terminal'));
  ensureRegistry(HOME,{baseURL:loadConfig().baseURL,model:loadConfig().model});
  // 设置界面里的"微信"是插件的**通道**：先把宿主装配起来，桥才有得转
  try{
   await bootPlugins();
   await openSettings({plugins:pluginBridge()});
  }finally{
   await shutdownPlugins();
  }
  return;
 }
 if(action==='setup'){
  openTerminal();
  // 随时重跑引导：模型挂了、想换接口、想补密钥都能用。
  const before=listModels(HOME).items.length;
  try{
   if(await ensureConfigured({force:true,firstRun:!before,connectWechat:connectSetupWechat,wechatConnected:setupWechatConnected,setUiEnabled:setSetupUiEnabled})){
    process.stdout.write(before?t('cli.main.configuration-updated'):t('cli.main.initial-setup-complete'));
    if(!before)firstRunHint();
   }
  }finally{if(hostRef)await shutdownPlugins();}
  return;
 }
 if(action==='model'){
  if(args[1]==='--help'||args[1]==='-h'){process.stdout.write(modelHelp());return;}
  openTerminal();
  await modelCommand(args[1],args.slice(2));
  return;
 }
 if((action==='plugins'||action==='/plugins')&&['available','market','install'].includes(args[1])){
  process.exitCode=await marketCommand(args.slice(1));
  return;
 }
 if(!action||action==='new')void market.refresh();
 // 插件先装配，允许它们声明额外的 MCP；用户的 mcp.json 不依赖插件宿主。
 await bootPlugins();
 // 插件自己的命令行入口：`a2p2a plugins`、`a2p2a hello …`
 // （刻意排在 ensureConfigured 之前：模型没配好也要能诊断/开关插件）
 if(action==='plugins'){
  await pluginsCommand(args.slice(1));
  await shutdownPlugins();
  return;
 }
 const pluginCommand=hostRef.commands().find(row=>row.name===action);
 if(pluginCommand){
  await runPluginCliCommand(pluginCommand,args.slice(1));
  await shutdownPlugins();
  return;
 }
 // 名字对上了某个插件、但它没开：说清楚怎么开，别当成"问模型的一句话"
 const disabledPlugin=hostRef.list().find(row=>row.id===action&&row.state!=='ready');
 if(disabledPlugin){
  process.stdout.write(`${paint.warn(t('cli.main.action-currently-arg2', {action: `${action}`, arg2: `${stateLabel(disabledPlugin.state)}`}))}${disabledPlugin.detail?`：${disabledPlugin.detail}`:''}\n`);
  process.stdout.write(paint.dim(t('cli.main.status-shen2-plugins-show', {arg1: `${action}`, arg2: `${action}`})));
  await shutdownPlugins();
  return;
 }
 if(action==='wechat'){
  // 微信不在核心里了：它是插件（connector-wechat）。插件没启用/不存在 → 就是没有。
  // **不许**偷偷回退到旧的内置微信代码：那样就有两条真相、两个发货口。
  // 但话说清楚：现在是什么状态（还没登录）、下一步按哪个键。
  if(!hostRef.list().some(row=>row.id==='connector-wechat')){
   process.stdout.write(t('cli.plugins-command.not-installed',{id:'connector-wechat'})+'\n');
   await shutdownPlugins();
   return;
  }
  process.stdout.write(t('cli.main.we-chat-provided-by-connector'));
  process.stdout.write(paint.dim(t('cli.main.enable-shen2-plugins-enable')));
  process.stdout.write(paint.dim(t('cli.main.then-run-shen2-wechat')));
  await shutdownPlugins();
  return;
 }
 const oneShot=forcedMode!=='channel'&&args.length>0&&action!=='new';
 if(oneShot)mode='cli';
 process.on('SIGINT',requestStop);
 // 老的单模型配置先迁进登记表（老用户与老测试都不用重配）
 const hadNoModels=listModels(HOME).items.length===0;
 ensureRegistry(HOME,{baseURL:config.baseURL,model:config.model});
 const front=resolveModel(HOME,loadRegistry(HOME).frontend);
 const hasKey=Boolean(front&&(loadKeys(HOME)[front.apiKeyEnv]||process.env[front.apiKeyEnv]));
 // Only an incomplete model setup needs to know the mode before the kernel exists.
 // Probe via the same connector startup path before deciding whether a wizard may read stdin.
 if(!hasKey&&!mode){await startChannels();mode=automaticMode();}
 if(!hasKey&&mode==='cli'&&!stopping)openTerminal()?.on('SIGINT',requestStop);
 try{
  if(!stopping&&mode!=='channel'){
   const configured=await ensureConfigured({firstRun:hadNoModels,connectWechat:connectSetupWechat,wechatConnected:setupWechatConnected,setUiEnabled:setSetupUiEnabled});
   if(!configured)requestStop();
  }
 }catch(error){
  if(!stopping)throw error;
 }
 if(stopping){await shutdownPlugins();return finishShutdown();}
 // 第一套思考预设：让模型一上手就有得挑（用户之后可在 /settings 里改）
 ensureDefaultPresets(HOME);
 applyKeys(HOME);
 if(hostRef.state('web-search')==='disabled'&&loadState(HOME).plugins['web-search']?.enabled!==true&&
    Object.entries(process.env).some(([name,value])=>/^SHEN_API_KEY(?:_.+)?$/i.test(name)&&value?.trim())){
  process.stdout.write(paint.dim(t('cli.main.web-search-enable-hint')+'\n'));
 }
 rememberHome(HOME);

 const workspacesRoot=config.workspacesRoot||join(HOME,'workspaces');
 const writeMcp=chunk=>process.stdout.write(paint.dim(chunk));
 // createKernel consumes the same MCP specs as the former plugin bridge.
 mcpServers=mergeMcpServers(loadLocalMcp(writeMcp)??[],hostRef.mcpServers());
 if(mcpServers.length)showRegisteredMcp(mcpServers,writeMcp);

 const registry0=loadRegistry(HOME);
 // 用户口径：命令行不能只显示前端 —— 一眼看到前端与后端各自用哪个模型
 process.stdout.write(paint.dim(t('cli.main.frontend-model-arg1-backend', {arg1: `${registry0.frontend||t('cli.model-command.unset')}`, arg2: `${registry0.backend||t('cli.model-command.unset')}`})));
 const kernel=await createKernel({
  models:registry0.items,home:HOME,
  // ★ r63：登记表**现读**活口。进程起来之后有人在进程外改了 models.json 时，
  //   内核手里的 baseRoutes 还是启动快照；要挂思考档位变体前靠它补一次刷新。
  //   没有它就会重演任务 #146：entry 有、内核没有 → 生成没 model 的 provider → invalid config。
  liveModels:()=>loadRegistry(HOME).items,
  // ★ 人格**不**走内核这一层（这里给空）：内核的 personaPrefix 是**全局段**，
  //   前后端会共用一份 —— 后端每个工作区的人格都不一样，共用一个必然串味。
  //   人格一律由每条会话自己的段给（前端 shen:persona / 后端 shen:backend-persona），
  //   每边恰好一份、互不干扰。
  persona:'',mcpServers,onEvent:event=>{
   if(!kernelRef&&event.type==='warning'&&event.message.startsWith('mcp-client('))writeMcp(`· ${event.message}\n`);
   bus.emit(event);
  },
  // DSH handles page fetch; the plugin host handles search.
  web:{fetch:true},
  // 压力建议线：只用于提示"该 /compact 了"，不自动压（口径 2026-10-30：压缩由用户决定）。
  // SHEN_COMPACT_AT 改这条建议线（0.5 = 到一半就提醒）。
  compactAtRatio:Number(process.env.SHEN_COMPACT_AT||0.75),
  // MCP 瘦身：开关与阈值在数据目录下的 config.json 的 mcpSlim 里（docs/PLUGIN.md §8 说可以关）。
  // 不传就一直用内核默认值 —— 文档里能关、命令行却不认，那就是"两个真相"；这里接上。
  mcpSlim:config.mcpSlim});
 kernelRef=kernel;
 // MCP 瘦身的实测数字：启动时报一次（"省了多少"必须看得见，不然瘦身等于没做）
 try{
  const slim=kernel.mcpSlim?.();
  if(slim?.summary)process.stdout.write(paint.dim(`· ${slim.summary}\n`));
 }catch(error){
  process.stdout.write(paint.dim(t('cli.main.could-read-mcp-size', {arg1: `${error.message}`})));
 }
 // 前端/后端用哪个模型：都从登记表解析；指定了不存在的 id 就退回后端默认
 function resolveBackendModel(id){
  // ★ 加模型不重启（用户口径 2026-11-13）：这里**不许**用启动快照 registry0。
  //   registry0 是进程启动那一刻的登记表，之后用 model_add 加的模型它不认识，
  //   会被判成「不存在的 id」而静默回落到后端默认。
  //   loadRegistry 每次都读文件（几百字节 JSON），代价可忽略。
  //   内核侧不受影响：model_add / model_update / model_remove 已经调了 kernel.reloadModels。
  const liveRegistry=loadRegistry(HOME);
  const wanted=(id&&liveRegistry.items.some(x=>x.id===id))?id:liveRegistry.backend;
  const entry=resolveModel(HOME,wanted)||loadRegistry(HOME).items[0];
  return {id:entry.id,route:entry.id,name:entry.model,entry};
 }
 const dispatcher=createDispatcher({kernel,knowledge,bus,home:HOME,
  // r59：并行上限 / 写锁排队上限 / 补尾巴窗口，全走 config.json（默认值 = 现有行为）
  workspaceConcurrency:config.workspaceConcurrency,
  writeLockTimeoutMs:config.writeLockTimeoutMs,
  tailGraceMs:config.tailGraceMs,
  tailMaxWaitMs:config.tailMaxWaitMs,
  resolveBackendModel,
  resolvePreset:name=>resolvePreset(HOME,name),
  // 插件工具（联网/办公/读图/交付…）由宿主按后端这一侧 + 每个任务的工作目录现算
  host:hostRef,driverMcpServers:()=>mergeMcpServers(loadMcpServers(HOME),hostRef.mcpServers())});
 dispatcherRef=dispatcher;
 // 内核 / 派单器都到位了：把活口接到完整视图上（同一个 coreSnapshot，取值时才求值）
 hostRef.setCore(coreSnapshot);

 // ══════════════════════════════════════════════════════════════════════════
 // 副作用队列（A7）：**先落盘再执行**。这一版接两条路：
 //   ① notify —— 后端任务做完时叫醒前端（失败才排队重试，理由见下面 handler 的注释）
 //   ② relay  —— 把前端这一轮的转述发到通道（微信）
 // 上次进程没做完的，start() 里立刻捡起来接着做（不会因为一次崩溃把通知弄丢）。
 // ══════════════════════════════════════════════════════════════════════════
 effects=createEffects({home:HOME,...config.effects,
  log:(level,message)=>{pluginLogs.push({level,message:`副作用：${message}`});
   if(level==='warn'||level==='error')process.stdout.write(paint.warn(`· ${message}`)+'\n');},
  // handler 在各自的**使用点**注册（见下面 notify 兜底与 offWechatRelay 两处），读代码不用来回翻。
  // ★ 顺序很重要：**先装 handler 再 start()**，否则启动时 drain 到上次没做完的条目，
  //   会因为没有处理函数被标成 failed —— 明明还能做，却被判死。
  handlers:{}});

 // ══════════════════════════════════════════════════════════════════════════
 // 触发系统（P0）：到点 / 某件事发生 → 真的派一个后端任务（tasks 里多一行）。
 // 必须排在派单器之后（它要 dispatch）。定时器 unref 在 createTriggers 里做了；
 // 退出时由 shutdownPlugins 里的 triggers.stop() 停掉。
 // ══════════════════════════════════════════════════════════════════════════
 triggers=createTriggers({knowledge,bus,dispatcher,intervalMs:config.triggers.scanIntervalMs,eventDedupeMs:config.triggers.eventDedupeMs,
  onError:(error,row)=>process.stdout.write(paint.warn(t('cli.on-error.trigger-arg1-could-dispatch', {arg1: `${row?.id??'?'}`, arg2: `${error.message}`}))+'\n')});
 triggers.start();

 if(action==='new'){sessionId=`shen-${Date.now().toString(36)}`;saveConfig({sessionId});}
 // 当前前端会话的模型路由。/status 要用；"输出上限"提示也要用。
 // 注意它**不含 maxTokens**——要上限得回登记表查（以前这里写 initial.maxTokens||32768，
 // 那个字段根本不存在，于是永远显示 32768）。
 let initial=null;

 // 渲染与通道状态（提前声明：工具与命令都要用）
 let segmentOpen=false,toolOpen=false,usage=null,turnError='';
 // "最近真实活动"：给看门狗用（用户口径 2026-10-17："每10秒刷'还在跑'：改成一行状态和最近真实活动，少刷屏"）
 let lastActivityAt=0,lastActivityLabel='';
 // 后端任务做完时挂上标记；等**前端这一轮开口**时把它的正文转给通道（人话，不是系统状态串）
 let relayTurnToWechat=null,offWechatRelay=null;
// ★ r33：前端跑到第几轮 / 第几步（session 事件里的 data.turn / data.step）。
//   挂转发标记时要记下来 —— 否则"派活那一轮"的最后一句会被当成转述发出去
//   （"已经派给后端了，做完我告诉你。"），真正那句"后端做完了…"反而没人转。
//   r33 把 finish_task 改成自己收尾之后，后端完成得更早、更容易落进"前端还在干活"的
//   注入路径，这个老毛病就必然复现（tools/wechat-backend-relay-test.mjs 抓到的就是这个）。
let frontTurn=0,frontStep=0;
 // 通道轮次的序号 + 在飞计数。
 //  · 序号：新消息一来就 +1，被顶掉的旧轮次立刻闭嘴——它的监听器还挂在同一个
 //    sessionId 上，不判的话会把新一轮的话再发一遍（用户实测"中途打断发两遍"）。
 //  · 在飞计数：正在收尾的旧轮次可能还没结束，用计数而不是布尔，
 //    否则旧轮次收尾时会清掉标志，转发器就会在新轮次进行中插一嘴（又一处重复）。
 let wechatTurnSeq=0,wechatTurnsInFlight=0;
 // 任务通知去重：**同一个任务+状态只播报一次**。
 // 答完继续跑的 waiting→done 要能再报一次，所以键里带状态；同一条不会因为别的原因重复。
 const announcedTasks=new Set();

 // ══════════════════════════════════════════════════════════════════════════
 // 插件宿主接线：核心只留"没有它跑不起来"的东西，其余全在插件里
 // （工具 / 命令 / 提示词段 / 界面 / 通道 / MCP / 常驻件）。
 // ══════════════════════════════════════════════════════════════════════════

 /**
  * C8：三个窄入口。**只建一次**（插件在 setup 里抓住它之后一直用），
  * 依赖全用取值函数传：派单器 / 内核都是后面才到场的（entry 里不许把 null 焊死）。
  */
 function narrowEntries(){
  if(!narrowEntriesRef){
   narrowEntriesRef=createNarrowEntries({
    knowledge:()=>knowledge,
    dispatcher:()=>dispatcherRef,
    kernel:()=>kernelRef,
    stopAll:()=>stopAll({kernel:kernelRef,sessionId,knowledge,dispatcher:dispatcherRef}),
   });
  }
  return narrowEntriesRef;
 }

 /**
  * api.core 的**活口**：宿主先建、内核后建。
  * 取值时才读 kernel/dispatcher —— 插件在 setup() 里读不到它们没关系，
  * 工具被调用、网页界面点按钮那一刻才求值（docs/PLUGIN.md §3）。
  * 读不到就如实说，**不许假装成功**。
  */
 function coreSnapshot(){
  const entries=narrowEntries();
  const snapshot={
   home:HOME,
   version:PKG.version,
   bus,
   // ★ C8：插件层拿到的是**这三个窄对象**，不再有整个 knowledge。
   //   knowledge 里那些删条目/写人格/改技能的口子，插件本来就不该有。
   ...entries,
   models:{
    list:()=>loadRegistry(HOME).items,
    resolve:id=>resolveModel(HOME,id),
    frontend:()=>loadRegistry(HOME).frontend,
    backend:()=>loadRegistry(HOME).backend,
   },
   // 内核还没起来时说清楚"还没起来"，而不是默默什么都不做
   submit:async text=>{
    const [cmd,...rest]=tokenize(text);
    if((cmd==='/plugins'||cmd==='/插件')&&['available','market','install'].includes(rest[0])){
     if(rest[0]==='install')return {ok:false,error:t('market.terminal-only')};
     const chunks=[];
     await marketCommand(rest,chunk=>chunks.push(chunk));
     return {ok:true,command:cmd,output:chunks.join(''),language};
    }
    if(cmd==='/lang'||cmd==='/home'){
     const chunks=[];
     try{
      await localPreferenceCommand(cmd,rest,chunk=>chunks.push(chunk));
      return {ok:true,command:cmd,output:chunks.join(''),language};
     }catch(error){return {ok:false,error:error.message};}
    }
    if(!kernelRef)throw new Error(t('cli.submit.kernel-running-yet-restart'));
    return kernelRef.submit(sessionId,String(text??''));
   },
   cancel:()=>kernelRef?.interrupt(sessionId)??false,
   // tasks 只是 dispatchEntry 的老名字（网页界面还在用 core.tasks.list）：
   // 转发到同一个入口，免得同一件事有两份实现、早晚走样。
   tasks:{
    list:()=>entries.dispatchEntry.list({limit:200}),
    get:id=>entries.dispatchEntry.get(id),
    dispatch:payload=>entries.dispatchEntry.dispatch(payload),
   },
  };
  // kernel / plugins / config 是**后到场**的：用取值器，早先抓住这个对象的插件
  // （网页界面、微信通道都在 setup 里抓了 api.core）之后照样读得到。
  Object.defineProperty(snapshot,'kernel',{enumerable:true,get:()=>kernelRef});
  Object.defineProperty(snapshot,'plugins',{enumerable:true,get:()=>hostRef});
  Object.defineProperty(snapshot,'config',{enumerable:true,get:()=>loadConfig()});
  Object.defineProperty(snapshot,'session',{enumerable:true,get:()=>({id:sessionId})});
  return snapshot;
 }

 /** 在创建内核前装配宿主一次，以收集可选插件声明的 MCP 服务。 */
 async function bootPlugins(){
  if(hostRef)return hostRef;
  knowledge=openKnowledge(HOME);
// 人格修订号（C7）：内置默认变了、而用户改过 → 把"新默认比你多了什么"说出来。
// 只提示，绝不覆盖：换不换由人决定（/persona reset <段>）。
try{
 const revision=knowledge.personaRevision?.();
 if(revision?.notice)process.stdout.write(paint.dim(`${revision.notice}\n`));
}catch(error){
 process.stdout.write(paint.dim(t('cli.boot-plugins.could-read-persona-revision', {arg1: `${error.message}`})));
}
  bus=createBus();
  const host=createPluginHost({
   root:ROOT,
   home:HOME,
   core:coreSnapshot,
   // ★ 丙档（用户口径 2026-11-13）：「插件接口留着，别人自己写崩是他们的责任」。
   //   下面这两个活口**只**喂给 api.full；coreSnapshot 里仍然只有三个窄入口
   //   （tools/narrow-entries-test.mjs ③a 断言的就是这条，本轮不破它）。
   knowledge:()=>knowledge,
   listWorkspaces:()=>{
    if(!knowledge)throw new Error('Workspace listing is unavailable before the workspace store opens');
    return knowledge.listWorkspaces();
   },
   config:{path:()=>configPath(),load:loadConfig,save:saveConfig,write:writeConfigFile},   // 工具第二参数（执行上下文）：这一侧现在的工作目录在哪。
   // 后端每个任务一个工作区，所以 dispatch.mjs 会用 extra 覆盖 cwd。
   sideContext:()=>({cwd:process.cwd(),home:HOME,config:loadConfig(),core:coreSnapshot()}),
   // 插件日志：默认**静音**（用户口径："废话太多受不了"）。
   // 装配成功的那十行"已挂 N 个工具"不是给用户看的——要看明细用 /plugins，
   // 要看装配过程设 SHEN_DEBUG=1。warn/error 一律照打：那才是需要人知道的。
   log:(level,message,meta)=>{
    pluginLogs.push({level,message,...meta});
    if(process.env.SHEN_DEBUG!=='1'&&level!=='warn'&&level!=='error')return;
    process.stdout.write(paint.dim(`· ${message}\n`));
   },
   onEmit:event=>bus.emit(event),
   onIncoming:message=>handlePluginIncoming(message),
  });
  hostRef=host;
  globalShutdown=shutdownPlugins;
  try{
   await host.start();
  }catch(error){
   // 宿主自己出问题也**不许**把 shell 带走：核心继续跑，缺的那部分如实说
   process.stdout.write(`${paint.warn(t('cli.boot-plugins.plugin-host-startup-failed', {arg1: `${error.message}`}))}\n`);
  }
  // 常驻件（registerService）要真的启动——以前只有 stopServices 被调过，
  // startServices 从来没人调，等于"能登记但永远不起"（用户口径 2026-10-17：service 消费链不完整）。
  try{
   const started=await host.startServices?.();
   for(const row of started||[])if(!row.ok)process.stdout.write(paint.warn(t('cli.boot-plugins.service-arg1-did-start', {arg1: `${row.id}`, arg2: `${row.error}`})));
  }catch(error){
   process.stdout.write(paint.warn(t('cli.boot-plugins.service-startup-failed-arg1', {arg1: `${error.message}`})));
  }
  // 没装配成功的插件逐个报（状态 + 原因），而不是悄悄少几个工具
  for(const row of host.list()){
   if(row.state==='ready'||row.state==='disabled')continue;
   if(row.id==='mcp-desktop'&&process.env.SHEN_NO_WINDOWS_MCP){
    process.stdout.write(paint.dim(t('cli.boot-plugins.desktop-mcp-disabled-by')));
    continue;
   }
   process.stdout.write(`${paint.warn(t('cli.boot-plugins.plugin-arg1-could-set', {arg1: `${row.id}`, arg2: `${stateLabel(row.state)}`}))}：${row.detail}\n`);
  }
  // 每个插件的日志已经在装配时打过一行了；这里只给一句汇总，别把启动刷成瀑布
  {
   const rows0=host.list();
   const ready0=rows0.filter(row=>row.state==='ready').length;
   const closed0=rows0.filter(row=>row.state==='disabled').length;
   process.stdout.write(paint.dim(t('cli.boot-plugins.plugins-arg1-total-ready', {arg1: `${rows0.length}`, ready0: `${ready0}`, closed0: `${closed0}`})));
  }
  return host;
 }

 /** 收尾：常驻件 → 界面/通道 → 摘全部插件（内核/脑库由调用方另收）。 */
 async function shutdownPlugins(){
   watchdog?.stop();watchdog=null;
   offWatchdogActivity?.();offWatchdogActivity=null;
  // 触发器的定时器必须停：不停的话收尾期间还会再派一条活（最烦那种"退出前忽然多一个任务"）
  try{triggers?.stop();}catch{}
  triggers=null;
  // 副作用队列：只停定时器，**不删文件**——没做完的下次启动接着做
  try{effects?.stop();}catch{}
  effects=null;
  try{await hostRef?.stopServices?.();}catch(error){process.stdout.write(paint.dim(t('cli.shutdown-plugins.service-shutdown-failed-arg1', {arg1: `${error.message}`})));}
  for(const [id,spec] of [...openChannels]){
   try{await spec.stop?.();}catch(error){process.stdout.write(paint.dim(t('cli.shutdown-plugins.channel-id-shutdown-failed', {id: `${id}`, arg2: `${error.message}`})));}
  }
  openChannels.clear();
  for(const spec of [...openUis]){
   try{await spec.stop?.();}catch(error){process.stdout.write(paint.dim(t('cli.shutdown-plugins.ui-arg1-shutdown-failed', {arg1: `${spec.id}`, arg2: `${error.message}`})));}
  }
  openUis.length=0;
  try{await hostRef?.stopAll();}catch(error){process.stdout.write(paint.dim(t('cli.shutdown-plugins.plugin-shutdown-failed-arg1', {arg1: `${error.message}`})));}
  // ★ 关库失败要**说出来**（A3）：close() 里先做 WAL checkpoint，失败说明主 .db 里可能缺最近的写入
  //   （-wal 还在，数据没丢，但只拷主库会少东西）。这里只打印，**不改退出码**：收尾失败不改变
  //   这次运行本身成功还是失败（退出码语义与原来一致）。
  try{knowledge?.close();}
  catch(error){process.stderr.write(t('cli.open-settings.could-close-knowledge-base', {arg1: `${error.message}`}));}
  knowledge=null;
 }

 // ── 插件命令：`/hello 世界` 与 `a2p2a hello 世界` 是同一条路 ────────────────
 async function runPluginCliCommand(row,rest,write){
  const emit=typeof write==='function'?write:chunk=>process.stdout.write(chunk);
  const chunks=[];
  try{
   await hostRef.runCommand(row.name,{args:rest||[],write:text=>chunks.push(String(text))});
  }catch(error){
   if(typeof write==='function'){emit(t('cli.run-plugin-cli-command.plugin-command-arg1-failed', {arg1: `${row.name}`, arg2: `${error.message}`}));return;}
   process.stdout.write(`${paint.bad(t('cli.run-plugin-cli-command.plugin-command-arg1-failed.2', {arg1: `${row.name}`}))}${error.message}\n`);
   process.exitCode=1;
   return;
  }
  const text=chunks.join('');
  emit(text?(text.endsWith('\n')?text:`${text}\n`):t('cli.run-plugin-cli-command.arg1-completed-no-output', {arg1: `${row.name}`}));
 }

 // ── 通道：收到的消息跑一轮前端会话，回复走通道自己的 send（出口只有一个） ──
 async function setSetupUiEnabled(on){
  if(!hostRef)return; // Standalone setup applies on next startup.
  const open=openUis.find(spec=>spec.plugin==='ui-web');
  if(open&&!on){
   await open.stop?.();
   openUis.splice(openUis.indexOf(open),1);
  }
  await hostRef.enable('ui-web',on);
  if(on&&kernelRef)await startUis();
 }

 function setupWechatConnected(){return channelView('wechat')?.state==='ready';}

 async function connectSetupWechat(){
  const write=text=>process.stdout.write(String(text));
  let enabledHere=false;
  const deadline=AbortSignal.any([inputStop.signal,AbortSignal.timeout(setupWaitMs)]);
  const notConfirmed=Symbol('QR confirmation missing');
  try{
   await bootPlugins();
   const id='connector-wechat';
   if(!hostRef.commands().some(row=>row.name==='wechat'&&row.plugin===id)){
    enabledHere=true;
    await pluginBridge().wechat.enablePlugin();
   }
   if(hostRef.state(id)!=='ready'||!hostRef.commands().some(row=>row.name==='wechat'&&row.plugin===id)){
    throw new Error(t('cli.missing-channel.we-chat-plugin-running-check'));
   }
   const spec=hostRef.channel('wechat');
   if(!spec)throw new Error(t('cli.missing-channel.we-chat-plugin-running-check'));
   // Before the kernel subscribes, render QR events here. During /setup the existing listener does it.
   const off=kernelRef?()=>{}:bus.on(event=>{
    if(event.type==='channel-status'&&event.channel==='wechat')write(t('cli.setup.wechat-event',{detail:event.detail}));
   });
   try{
    write(t('cli.setup.wechat-wait',{seconds:setupWaitMs/1000}));
    const loginStop=new AbortController();
    const signal=AbortSignal.any([deadline,loginStop.signal]);
    const readControl=(async()=>{
     try{
      while(!signal.aborted){
       await setupAnswer(t('cli.setup.wechat-control'),{signal,skip:true});
      }
     }catch(error){
      if(!signal.aborted)loginStop.abort(error);
     }
    })();
    try{
     const result=await hostRef.runCommand('wechat',{args:['login'],write:text=>write(`${text}\n`),signal});
     signal.throwIfAborted();
     if(!result?.loggedIn)throw notConfirmed;
    }catch(error){
     signal.throwIfAborted();
     throw error;
    }finally{
     loginStop.abort();
     await readControl;
    }
    await startChannel(spec,deadline);
    if(startupChannelState(spec)!=='ready')throw new Error(t('cli.setup.wechat-not-ready'));
    write(t('cli.setup.wechat-ready'));
    return true;
   }finally{off();}
  }catch(error){
   if(error===setupQuit)throw error;
   const reason=error===setupSkip?t('cli.setup.wechat-skipped')
    :deadline.aborted?t('cli.setup.wechat-timeout')
    :error===notConfirmed?t('cli.setup.wechat-not-confirmed')
    :t('cli.setup.wechat-offline');
   write(t('cli.setup.wechat-failed',{reason}));
   return false;
  }finally{
   if(enabledHere&&kernelRef)await refreshFrontendTools(write);
  }
 }

 function channelView(id){return channelStatus(hostRef?.channel(id));}
 function activeChannel(id){
  const spec=hostRef?.channel(id);
  return spec&&(channelStatus(spec)?.open??openChannels.has(id))?spec:null;
 }
 function rebindPluginChannels(plugin){
  for(const [id,spec] of openChannels)if(!plugin||spec.plugin===plugin){openChannels.delete(id);channelStarts.delete(id);}
  for(const spec of hostRef.channels())if(!plugin||spec.plugin===plugin)bindChannelIncoming(spec,handlePluginIncoming);
 }
 function startupChannelState(spec){
  const view=channelStatus(spec);
  const started=channelStarts.get(spec.id);
  if(started?.ok===false)return view?.state==='expired'?'expired':'error';
  const state=view?.state||started?.state||'unknown';
  if(state==='expired')return state;
  if(view?.configured===false||view?.loggedIn===false||started?.loggedIn===false)return 'not_configured';
  if(state==='ready'||state==='connected'||state==='logged-in'){
   if(!openChannels.has(spec.id)||!started?.wired||view?.open===false||typeof spec.send!=='function')return 'unavailable';
   return 'ready';
  }
  return state;
 }
 function automaticMode(){
  return hostRef.channels().some(spec=>startupChannelState(spec)==='ready')?'channel':'cli';
 }
 async function startChannel(spec,signal){
  if(openChannels.has(spec.id)&&channelStatus(spec)?.open!==false)return openChannels.get(spec.id);
  const {handle:result,wired}=await connectChannel(spec,{
   core:coreSnapshot(),write:chunk=>process.stdout.write(String(chunk)),onIncoming:handlePluginIncoming,
   ...(signal?{signal}:{}),
  });
  channelStarts.set(spec.id,{...result,wired});
  if(!wired)process.stdout.write(paint.dim(t('cli.start-channel.channel-arg1-cannot-receive',{arg1:spec.id})));
  if(result?.ok===false){
   await spec.stop?.();
   throw new Error(result.error||result.detail||result.state||'Channel start failed');
  }
  openChannels.set(spec.id,spec);
  const view=channelView(spec.id);
  if(startupChannelState(spec)==='ready'){
   process.stdout.write(`${paint.ok(t('cli.start-channel.arg1-channel-arg2', {arg1: `${ICON.ok}`, arg2: `${spec.name||spec.id}`}))} ${paint.dim(view?.detail||result?.detail||t('cli.start-channel.open'))}\n`);
  }
  return spec;
 }
 async function startUis(){
  for(const spec of hostRef.uis()){
   if(stopping)break;
   if(openUis.includes(spec))continue;
   if(spec.kind==='terminal'&&mode==='channel')continue;
   try{
    const result=await spec.start({core:coreSnapshot(),write:chunk=>process.stdout.write(String(chunk))});
    openUis.push(spec);
    const line=result?.url||result?.origin||result?.detail||result?.state||t('cli.line.started');
    process.stdout.write(`${paint.ok(t('cli.start-uis-and-channels.arg1-ui-arg2', {arg1: `${ICON.ok}`, arg2: `${spec.id}`}))} ${paint.dim(`${line}${spec.description?` · ${spec.description}`:''}`)}\n`);
   }catch(error){
    process.stdout.write(`${paint.warn(t('cli.start-uis-and-channels.ui-arg1-did-start', {arg1: `${spec.id}`}))}：${error.message}\n`);
   }
  }
 }
 async function startChannels(){
  if(channelsStarted)return;
  channelsStarted=true;
  for(const spec of hostRef.channels()){
   if(stopping)break;
   const view=channelStatus(spec);
   try{
    if(view?.configured===false){
     // Users can log in and start the channel later via a plugin tool or command.
     bindChannelIncoming(spec,handlePluginIncoming);
     throw new Error(view.detail||view.state);
    }
    await startChannel(spec);
   }catch(error){
    if(view?.configured!==false)channelStarts.set(spec.id,{ok:false});
    // 没登录/没配好就是没配好：说一句，不挡核心，也不假装成功。
    // ★ 用 warn 而不是暗灰：用户报过"每次都要自己去开一次"——那种情况必须先看见**为什么没开**。
    process.stdout.write(`${paint.warn(t('cli.start-uis-and-channels.channel-arg1-off', {arg1: `${spec.id}`}))}：${error.message}\n`);
   }
  }
 }
 async function sendToChannel(spec,sender,text,opts){
  if(!text||!String(text).trim())return null;
  try{
   // opts.id = 幂等键（可选）：通道层用它挡住"同一个 id 重复入队"。
   // 老通道不认这个字段也没关系，它只是多收到一个属性。
   const result=await spec.send({to:String(sender||''),text:String(text),...(opts?.id?{id:String(opts.id)}:{})});
   if(result&&result.ok===false){
    process.stdout.write(paint.warn(t('cli.send-to-channel.channel-arg1-did-send', {arg1: `${spec.id}`}))+paint.dim(`：${result.error||result.state||t('cli.send-to-channel.unknown-reason')}\n`));
   }
   return result;
  }catch(error){
   process.stdout.write(paint.warn(t('cli.send-to-channel.channel-arg1-failed-send', {arg1: `${spec.id}`}))+`：${error.message}\n`);
   return null;
  }
 }
 /** 通道消息 → 一轮前端会话（斜杠命令照跑）。回复**只**经 spec.send，不另开出口。 */
 async function handlePluginIncoming(message){
  if(stopping)return;
  if(!acceptingChannelInput){
   if(channelsStarted&&startupMessages.length<128)startupMessages.push(message);
   return;
  }
  const id=String(message?.channel||'').trim();
  const spec=hostRef?.channel(id);
  if(!spec){
   process.stdout.write(paint.dim(t('cli.handle-plugin-incoming.received-message-arg1-but', {arg1: `${id||t('cli.handle-plugin-incoming.unknown')}`})));
   return;
  }
  const sender=String(message?.sender||'').trim();
  const attachments=Array.isArray(message?.attachments)?message.attachments:[];
  const text=String(message?.text??'').trim();
  if(!text&&!attachments.length)return;
  process.stdout.write(`\n${paint.tool(t('cli.handle-plugin-incoming.channel-arg1', {arg1: `${spec.id}`}))} ${paint.dim(`${sender||t('cli.handle-plugin-incoming.unknown-sender')}：${text.slice(0,60)}`)}\n`);
  const turnSeq=++wechatTurnSeq;
  wechatTurnsInFlight++;
  try{
   if(!attachments.length&&text.startsWith('/')){
    if(mode==='channel'&&(text==='/exit'||text==='/quit')){
     // Queue/submit the acknowledgement while the connector is still alive.
     try{await sendToChannel(spec,sender,t('cli.startup.exiting'));}
     finally{requestStop();}
     return;
    }
    const answer=await channelCommandText(text);
    if(turnSeq!==wechatTurnSeq)return;   // 被新消息顶掉的旧轮次别再发言
    await sendToChannel(spec,sender,answer);
   }else{
    // 普通消息：**边跑边发**（进展 + 最终回复），见 channelTurnNarration
    const sourceKind=String(message?.source?.kind||'user');
    turnSource.set(`${spec.id}:${turnSeq}`,sourceKind==='wechat'?'user':sourceKind);
    await channelTurnNarration(spec,sender,text,turnSeq,attachments);
   }
  }catch(error){
   process.stdout.write(paint.dim(t('cli.handle-plugin-incoming.channel-arg1-could-process', {arg1: `${spec.id}`, arg2: `${error.message}`})));
  }finally{
   turnSource.delete(`${spec.id}:${turnSeq}`);
   wechatTurnsInFlight--;
  }
 }
 /** 通道里能跑哪些斜杠命令：只放"输出能完整收集、且不读终端输入"的。 */
 async function channelCommandText(text){
  const [cmd,...rest]=tokenize(text);
  const why=wechatCommandRefusal(cmd,rest);
  if(why)return t('cli.channel-command-text.cmd-available-channel-why', {cmd: `${cmd}`, why: `${why}`});
  const chunks=[];
  try{await handleCommand(text,chunk=>chunks.push(String(chunk)));}
  catch(error){chunks.push(t('cli.channel-command-text.error-arg1', {arg1: `${error.message}`}));}
  return chunks.join('').trim()||t('cli.channel-command-text.cmd-completed-no-output', {cmd: `${cmd}`});
 }
 /**
  * 普通消息：跑一轮前端会话，**边跑边把它的叙述发到通道**，不只发最后一句。
  *
  * 用户口径（2026-10-17）："让前端在干活的时候不只要打印最终结果……像'代码写完了''测试全过'
  * 这种话也可以发到微信上。" 所以模型每一步的正文都当作"进展"发出去（段落天然是一句完整的进展），
  * 严格按产生顺序串行发送；最后一步的正文就是最终回复，不再重复发。
  */
 async function channelTurnNarration(spec,sender,text,turnSeq,attachments=[]){
  const seen=new Set();          // 同一条 assistant 消息只发一次
  let chain=Promise.resolve();   // 串行发送：微信上顺序不能乱
  /**
   * ★ r19：开关开着（outputViaTool）时，**内核自动转发正文**这条老路要让位给 send_message。
   *   两个量在函数开头算一次：
   *     toolOnly  —— 现读配置（它是逃生门：关掉就完全回到老行为）
   *     turnStart —— 本轮起点：deliveredSince(turnStart) 合计工具与叙述器成功投递
   *   为什么 turnStart 必须放这里、**不能**放进 queue：queue 每片正文都要跑一遍，
   *   放进去就每片重置成"此刻"，deliveredCount 永远是 0，闸门一次都不会挡（等于没改）。
   */
  const toolOnly=outputViaToolEnabled();
  const turnStart=Date.now();
  const sourceKind=turnSource.get(`${spec.id}:${turnSeq}`)||'unknown';
  let lastBody='';               // 本轮最后一条正文（兜底那一句要发它）
  const sentBodies=new Set();    // 叙述器这一轮真的排出去过的正文（兜底不许重发同一段）
  /**
   * ★ 根因守卫：「这一轮还算数吗」。
   *
   * 用户实测（2026-10-17）：正在回微信时被打断，微信里连收多条重复内容。
   * 根因是**同一个 sessionId 上同时挂着两个叙述器**：打断之后旧轮次的
   * `submit` 还没 settle（内核对 whenIdle 的等待会顺延到新那一轮上），
   * 于是新一轮的每条 assistant/message 被两个监听器各发一次。
   * 这里给每轮一个序号（handlePluginIncoming 里 ++wechatTurnSeq），
   * 新消息一来旧轮次立刻过期：**不再听、也不再补发已经排进队列的片**。
   */
  const current=()=>!stopping&&turnSeq===wechatTurnSeq;
  /**
   * ★ 本轮「怎么结束的」：内核 turn/end 的 reason.kind（带 sessionId，能归到这条会话）。
   *   completed / blocked / max-tokens → 正常收尾：正文照发
   *   error   → 这一轮失败了：**已产生的正文照发**，并且必须补一条「出错了」（出错不许吞回复）
   *   aborted → interrupt / cancel：未发出的片按 #7 的定义丢掉，不补发
   *
   * 为什么要看内核事件，不能只看 mailbox.error：内核这一轮的失败**不一定**抛到 submit ——
   * dsh-agent-loop 的 kick() 是 `try{while(await turn())}catch(_error){}`，错在驱动边界被吞掉，
   * 只发一条 agent/error 事件，而那条事件**不带 sessionId**，归不到某一轮；
   * 能归因的是同一条 session/event 流里的 turn/end（data.turn + reason.kind + reason.error）。
   * 所以「失败」有两个来源，两个都认：mailbox（submit 抛了）+ turn/end。
   *
   * 为什么要按 turn 号、而不是一个布尔「本轮被打断」：一条通道消息可能跑好几轮内核 turn。
   * 实测 burst：turn=1 aborted（第二条消息打断）→ turn=2 completed（真正回话的那一轮）。
   * 用布尔标记会把 turn=2 的正文当成"被打断的片"丢掉（实测一条都没发出去）。
   */
  let liveTurn=-1;        // 内核当前这一轮（turn/start 给的 data.turn）
  let abortedTurn=-2;     // 因 interrupt / cancel 结束的那一轮
  let stopError='';       // 这条通道消息期间出现过的失败（turn/end 的 reason.error.message）
  const dropped=()=>liveTurn===abortedTurn;   // 最近这一轮是被打断的
  const queue=(chunk,id,isError=false)=>{
   const body=String(chunk||'').trim();
   const bornTurn=liveTurn;   // 这一片是哪一轮内核 turn 产出的
   if(!body)return chain;
   if(!isError)lastBody=body;   // 兜底发的就是"这一轮最后一条正文"（错误行不算正文）
   // ★ r19 新闸：开关开着、且**这一轮工具已经投递过** → 内核不再自动转发正文
   //   （用户该收到的那一条由 send_message 负责）。isError 传进去：出错行照样发，不受开关影响。
   if(!shouldAutoSend({toolOnly,deliveredCount:deliveredSince(turnStart,{source:'tool'}),isError})){
    process.stdout.write(paint.dim(t('cli.queue.turn-already-used-send')));
    return chain;
   }
   // ★ 改造 D 的老闸（保留，双保险）：这段正文模型已经自己用 send_message 发走了 → 叙述器不再发第二遍。
   //   （叙述器是"边跑边说"的自动转发，用户踩过重复轰炸的坑，所以这里必须挡一道。）
   if(deliveredViaTool(spec.id,body)){
    process.stdout.write(paint.dim(t('cli.queue.already-delivered-via-send')));
    return chain;
   }
   chain=chain.then(()=>{
    // 已发出的一片保留；**还没发出去的片，打断之后就不再发了**
    if(!current())return null;
    // 被打断的那一轮：还没发出去的片不再发（#7）。归因按内核 turn 号，不按"整条通道消息"。
    if(bornTurn===abortedTurn)return null;
    return sendToChannel(spec,sender,body,id?{id}:undefined).then(result=>{
     if(result&&result.ok!==false){
      sentBodies.add(body);
      if(!isError)noteDelivered(spec.id,body,Date.now(),{source:'narration',
       receiptStatus:id=>spec.deliveryStatus?.(id),
       receiptId:result.queued===true?String(result.id||id||'unconfirmed'):''});
     }
     return result;
    });
   }).catch(()=>{});
   return chain;
  };
  const off=bus.on(event=>{
   if(!current())return;                       // 被顶掉的旧轮次不许替新轮次发言
   if(event.type!=='session'||event.sessionId!==sessionId)return;
   if(event.event?.type==='turn/start'){
    if(Number.isFinite(event.event.data?.turn))liveTurn=event.event.data.turn;
    return;
   }
   if(event.event?.type==='turn/end'){
    const reason=event.event.data?.reason||{};
    const turn=Number.isFinite(event.event.data?.turn)?event.event.data.turn:liveTurn;
    if(reason?.kind==='aborted')abortedTurn=turn;
    if(reason?.kind==='error')stopError=String(reason?.error?.message||reason?.error?.code||'').trim();
    return;
   }
   if(event.event?.type!=='assistant/message')return;
   // ★ 内核打断时会把"已流出的那半句"补成一条 interrupted:true 的 assistant/message
   //   （dsh-agent-loop：live.interruptedBlocks() → settle('assistant/message')）。
   //   那是被截断的半句话，按「未发出的片不再发送」处理：不推给用户。
   if(event.event.data?.interrupted)return;
   const parts=(event.event.data?.message?.content??[])
    .filter(block=>block.type==='text').map(block=>block.text).join('\n').trim();
   if(!parts)return;
   const messageId=String(event.event.data?.message?.id||'').trim();
   const key=messageId||`${parts.length}:${parts.slice(0,60)}`;
   if(seen.has(key))return;
   seen.add(key);
   // 片级幂等键：同一条 assistant 消息只入队一次（通道层还会按 id 再挡一道）。
   // 有 message.id（内核每条消息都发 randomUUID）就用它 —— 两个监听器看到的是同一条消息，键相同；
   // 万一事件是重放的、没有 id，兜底键要**带轮次**：宁可少挡一次重复，
   // 也不许把"下一轮又说了同样一句话"当成重复吃掉（那是用户该收到的内容）。
   void queue(parts,`${spec.id}:msg:${messageId||`t${turnSeq}:${key}`}`);
  });
  // 这一轮自己的错误：用邮箱而不是模块级的 turnError（两轮并行时会互相读串）
  const mailbox={error:''};
  try{
  const images=attachments.filter(item=>item?.kind==='image'&&!item.error);
  await turn(text,mailbox,{images,channelImages:true,isCurrent:current});
  await chain;
  /**
   * ★ r19 安全阀（这一条必须有）：开关开着、这一轮工具和叙述器均未成功投递（台账 0 条）→
   *   把最后一条正文按老路径发一次。
   *   为什么要：提示词现在要求"最终回复走 send_message"，模型忘了调、或者工具挂了，
   *   用户就会**一个字都收不到**。宁可兜一句，也不许静默。
   *   为什么还要看 sentBodies：工具一条没用过 ⇒ 上面的新闸一次都没挡过 ⇒ 正文早就逐片发出去了，
   *   这时再"兜"一遍就是**重复**（r19 治的正是重复）。只有叙述器没发成
   *   （被新消息顶掉 / 被打断 / 通道拒收）时，这条阀才真的补一下。
   */
  if(toolOnly&&current()&&!dropped()&&lastBody&&deliveredSince(turnStart)===0&&!sentBodies.has(lastBody)){
   process.stdout.write(paint.dim(t('cli.channel-turn-narration.fallback-model-did-call')));
   // 兜底也走 queue：发货口只有 sendToChannel 一个（tools/wechat-notify-test.mjs 数着它），
   // 别在这里另开一个出口——那正是"两个发货口"的老毛病。
   await queue(lastBody,`${spec.id}:fallback:${turnSeq}`);
  }
   // r21：兜底先尝试并记账，再决定是否催办，避免兜底成功后仍告警。
  // r20：只有来源=user 的主动提问才催办，系统投递轮始终放行。
  let attempts=0;
  if(sourceKind==='user'){
   while(true){
    await settleConclusionDeliveries(turnStart);
    const deliveredCount=deliveredSince(turnStart);
    const active=current()&&!dropped();
    const action=active?needsConclusion({isUserAsk:true,deliveredCount,attempts}):'ok';
    logConclusionGate(HOME,{channel:spec.id,turnSeq,sourceKind,deliveredCount,action,
     note:active?`催办 ${attempts}/2；${deliveredCount>0?'工具或叙述器已成功投递':'工具和叙述器均未成功投递'}`:'已被打断或新轮次取代，不再催办'});
    if(action==='ok')break;
    if(action==='alarm'){
     await queue(t('cli.channel-turn-narration.turn-delivered-no-content'),`${spec.id}:conclusion-alarm:${turnSeq}`,true);
     break;
    }
    attempts++;
    const nudgeMailbox={error:''};
    await turn('【系统】你还没有向用户交付结论：现在用 send_message 发一条结论（进度或结论都算交付），正文不要写散文。',nudgeMailbox,{});
    if(nudgeMailbox.error)mailbox.error=nudgeMailbox.error;
    await chain;
   }
  }else{
   logConclusionGate(HOME,{channel:spec.id,turnSeq,sourceKind,deliveredCount:deliveredSince(turnStart),action:'ok',note:'系统投递轮放行，不催办、不告警'});
  }
  const error=String(mailbox.error||'').trim()||stopError;
  if(error&&!dropped()&&current()){
   // 出错不能静默（那条会话在微信上会"什么都不回"）；isError=true → 不受 r19 开关影响，走原路
   await queue(t('cli.channel-turn-narration.turn-failed-error', {error: `${error}`}),`${spec.id}:err:${turnSeq}`,true);
  }
  }finally{off();}
  // 系统投递轮无正文可以静默；用户提问零工具投递由上面的有界催办收尾。
 }

 /**
  * 微信桥：设置界面（`/settings`、`a2p2a settings`）用它，核心自己**不**实现微信。
  * 命令走插件的 `wechat` 命令（同一个实现），通道走 host.channels() 里的那条。
  */
 function pluginBridge(){
  const missing=()=>{throw new Error(t('cli.missing-channel.we-chat-plugin-running-check'));};
  return {
   mcpServers:()=>mcpServers,
   /** 设置界面「插件」页用的名单（与 `/plugins` 同一份真相：hostRef.list()）。 */
   list:()=>(hostRef?.list?.()||[]).map(row=>({id:row.id,name:row.name,state:row.state,
    detail:row.detail||'',kinds:row.kinds||[],
    tools:(row.tools||[]).length,commands:(row.commands||[]).length})),
   /** 开关：与 `/plugins enable|disable` 同一条路。 */
   enable:async(id,on)=>{
    const state=await hostRef.enable(id,on);
    if(on&&state!=='ready')throw new Error(t('cli.enable.after-enabling-plugin-reports', {state: `${state}`}));
    return state;
   },
   wechat:{
    /** 插件起来没有：设置界面靠它决定"给你扫码"还是"给你一个启用按钮"。 */
    pluginUp:()=>hostRef?.state?.('connector-wechat')==='ready',
    /**
     * 就地启用（用户口径：一切操作都要能在界面里做完，不许让人退出去敲命令）。
     * 启用后 hostRef.commands() 立刻有 wechat，所以下面那几个动作马上可用，不用重启。
     */
    enablePlugin:async()=>{
     if(!discoverPlugins({root:ROOT,home:HOME}).plugins.has('connector-wechat'))throw new Error(t('cli.plugins-command.not-installed',{id:'connector-wechat'}));
     const state=await hostRef.enable('connector-wechat',true);
     if(state==='ready')bindChannelIncoming(hostRef.channel('wechat')||{},handlePluginIncoming);
     if(state!=='ready')throw new Error(t('cli.enable-plugin.after-enabling-plugin-reports', {state: `${state}`}));
     return state;
    },
    status:()=>{
     const view=channelView('wechat');
     const state=view?.state||'unknown';
     return {accountId:view?.label||stateLabel(state),channel:view?.open??openChannels.has('wechat'),state,
      up:hostRef?.state?.('connector-wechat')==='ready',
      detail:view?.detail||t('cli.status.no-we-chat-channel-plugin')};
    },
    login:async()=>{
     if(!hostRef.commands().some(row=>row.name==='wechat'))missing();
     const chunks=[];
     // 人点"扫码登录"＝明确要重登/换号，所以带 --new 强制拿新二维码（模型那边没有这个默认）
     await hostRef.runCommand('wechat',{args:['login','--new'],write:text=>chunks.push(String(text))});
     const output=chunks.join('').trim();
     if(output)process.stdout.write(`${output}\n`);
    },
    on:async()=>{if(!hostRef.commands().some(row=>row.name==='wechat'))missing();const spec=hostRef.channels().find(row=>row.id==='wechat');if(!spec)missing();await startChannel(spec);},
    off:async()=>{
     const spec=hostRef.channel('wechat');
     if(!spec||!(channelStatus(spec)?.open??openChannels.has('wechat')))throw new Error(t('cli.off.we-chat-channel-already-off'));
     await spec.stop?.();
     openChannels.delete('wechat');
     process.stdout.write(t('cli.off.we-chat-channel-off.2'));
    },
    logout:async()=>{
     if(!hostRef.commands().some(row=>row.name==='wechat'))missing();
     const chunks=[];
     await hostRef.runCommand('wechat',{args:['logout'],write:text=>chunks.push(String(text))});
     const output=chunks.join('').trim();
     if(output)process.stdout.write(`${output}\n`);
    },
   },
  };
 }

 // ── `/plugins`（`a2p2a plugins` 同一条路）：状态 / 开关 / 配置 / 热重载 / 诊断 ──
 async function pluginsCommand(rest,write){
  const emit=typeof write==='function'?write:chunk=>process.stdout.write(chunk);
  const sub=String(rest[0]||'').trim();
  if(['available','market','install'].includes(sub))return marketCommand(rest,emit);
  const rows=hostRef.list();
  const find=id=>{
   const row=rows.find(item=>item.id===id);
   if(!row)throw new Error(id?t('cli.plugins-command.not-installed',{id}):t('cli.find.no-id-provided'));
   return row;
  };
  const describe=row=>`${row.id}（${row.name}）${stateLabel(row.state)}${row.detail?`：${row.detail}`:''}`;
  if(!sub||sub==='list'){
   const counts={};
   for(const row of rows)counts[row.state]=(counts[row.state]||0)+1;
   const summary=Object.entries(counts).map(([state,count])=>`${stateLabel(state)} ${count}`).join(' · ');
   if(!rows.length)emit(t('cli.plugins-command.none-installed'));
   emit(t('cli.plugins-command.plugins-arg1-total-summary', {arg1: `${rows.length}`, summary: `${summary}`}));
   for(const row of rows){
    const caps=[row.kinds.join('/'),row.drivers?.length?`drivers: ${row.drivers.map(driver=>driver.id).join(', ')}`:'',row.tools.length?t('cli.caps.arg1-tools', {arg1: `${row.tools.length}`}):'',row.commands.length?t('cli.caps.arg1-commands', {arg1: `${row.commands.length}`}):''].filter(Boolean).join(' · ');
    emit(`  ${pluginIcon(row.state)} ${row.id.padEnd(18)}${`[${row.source==='builtin'?'bundled':row.source}]`.padEnd(11)}${String(row.name||'').slice(0,14).padEnd(16)}${stateLabel(row.state).padEnd(9)} v${row.version} · ${caps}\n`);
    if(row.state!=='ready'&&row.state!=='disabled'&&row.detail)emit(paint.dim(`      ${row.detail}\n`));
   }
   emit('\n'+paint.dim(t('cli.plugins-command.details-plugins-show-id')));
   emit(paint.dim(t('cli.plugins-command.hot-reload-plugins-reload'))+'\n');
   return;
  }
  if(sub==='show'){
   const row=find(rest[1]);
   // ★ 「装配状态」和「运行状态」是两件事：插件可以是 ready（装配好了），
   //   但它提供的通道可能还没配好（not_configured）。两个都报，别让人误判。
   const extra={};
   try{
    for(const spec of hostRef.channels()){
     if(spec.plugin&&spec.plugin!==row.id)continue;
     const view=channelStatus(spec);
     extra[`通道_${spec.id}`]={运行状态:view?.state||'unknown',说明:view?.detail||''};
    }
    for(const spec of hostRef.uis()){
     if(spec.plugin&&spec.plugin!==row.id)continue;
     extra[`界面_${spec.id}`]={运行状态:openUis.some(item=>item.id===spec.id)?'ready':'offline'};
    }
   }catch(error){
    extra.状态明细取不到=String(error?.message||error);
   }
   emit(JSON.stringify({
    id:row.id,名称:row.name,版本:row.version,状态:stateLabel(row.state),说明:row.detail,
    运行方式:row.runtime,能力:row.kinds,适用:row.scope,来源:row.source==='builtin'?'bundled':row.source,目录:row.dir,
    工具:row.tools,命令:row.commands,配置:row.config,...(row.drivers?{drivers:row.drivers}:{}),...extra,
   },null,2)+'\n');
   return;
  }
  if(sub==='doctor'){
   const problems=hostRef.doctor();
   if(!problems.length){emit(t('cli.plugins-command.no-issues-found-all'));return;}
   emit(t('cli.plugins-command.diagnostics-arg1-entries', {arg1: `${problems.length}`}));
   for(const row of problems){
    const mark=row.level==='error'?paint.bad('✖'):row.level==='warn'?paint.warn('!'):paint.dim('·');
    emit(`  ${mark} ${row.what}：${row.why}\n`);
    if(row.fix)emit(paint.dim(t('cli.plugins-command.what-do-arg1', {arg1: `${row.fix}`})));
   }
   emit('\n');
   return;
  }
  if(sub==='enable'||sub==='disable'){
   const row=find(rest[1]);
   const on=sub==='enable';
   const wasReady=row.state==='ready';
   const state=await hostRef.enable(row.id,on);
   if(!on||!wasReady)rebindPluginChannels(row.id);
   emit(t('cli.plugins-command.arg1-arg2-arg3', {arg1: `${row.id}`, arg2: `${on?t('cli.plugins-command.enabled'):t('cli.plugins-command.disabled')}`, arg3: `${stateLabel(state)}`}));
   const after=hostRef.list().find(item=>item.id===row.id);
   if(after?.detail)emit(paint.dim(`  ${after.detail}\n`));
   // ★ 立刻刷新前端工具（用户口径 2026-10-17："不要总让用户 /new 才获得工具"）
   await refreshFrontendTools(emit);
   return;
  }
  if(sub==='reload'){
   const id=String(rest[1]||'').trim();
   if(id)find(id);
   const result=await hostRef.reload(id||undefined);
   rebindPluginChannels(id);
   emit(id?t('cli.plugins-command.reloaded-id-arg2', {id: `${id}`, arg2: `${stateLabel(String(result))}`}):t('cli.plugins-command.reloaded-all-plugins'));
   for(const row of hostRef.list()){
    if(row.state==='ready'||row.state==='disabled')continue;
    emit(paint.warn(`  ${describe(row)}\n`));
   }
   await refreshFrontendTools(emit);
   return;
  }
  if(sub==='config'){
   const row=find(rest[1]);
   const pairs=rest.slice(2).map(text=>{
    const index=String(text).indexOf('=');
    return index<0?[String(text),'']:[String(text).slice(0,index),String(text).slice(index+1)];
   });
   if(!pairs.length){
    emit(t('cli.plugins-command.current-configuration-arg1', {arg1: `${JSON.stringify(row.config)}`}));
    emit(t('cli.plugins-command.usage-plugins-config-id'));
    return;
   }
   const declared=row.configSchema||{};
   const patch={};
   for(const [key,raw] of pairs){
    const type=String(declared[key]?.type||'');
    patch[key]=parsePluginSetting(row.id,key,raw,row.runtime)??(type==='boolean'?(raw==='true'||raw==='1'||raw==='yes')
     :(type==='number'||type==='integer')?Number(raw)
     :raw);
   }
   setPluginState(HOME,row.id,{config:patch});
   const state=await hostRef.reload(row.id);
   rebindPluginChannels(row.id);
   emit(t('cli.plugins-command.arg1-configuration-updated-arg2', {arg1: `${row.id}`, arg2: `${JSON.stringify(patch)}`, arg3: `${stateLabel(state)}`}));
   return;
  }
  emit(t('cli.plugins-command.unknown-subcommand-sub-available', {sub: `${sub}`}));
 }

 // 前端模型可以热切换：重建前端会话（历史在磁盘上，接着聊）
 async function frontendRoute(){
  const entry=resolveModel(HOME,loadRegistry(HOME).frontend)||loadRegistry(HOME).items[0];
  return {route:entry.id,name:entry.model,id:entry.id};
 }
 let frontendModelId=(await frontendRoute()).id;
 async function onFrontendModelChange(){
  await kernel.closeAgent(sessionId);
  await mountFrontendAgent({resume:true});
 }
 /**
  * 插件开关/热重载之后**立刻**刷新前端工具。
  * 用户口径（2026-10-17）："插件生效状态与安全刷新，不要总让用户 /new 才获得工具。"
  * 安全做法：正跑着的那一轮不动它（等它结束）；空闲就重挂会话（会话 id 保留，历史不丢）。
  */
 async function refreshFrontendTools(write){
  if(!kernelRef)return false; // Standalone plugin commands have no frontend session.
  try{
   const agent=kernelRef.agent(sessionId);
   if(agent&&agent.status==='running'){
    write(paint.dim(t('cli.refresh-frontend-tools.turn-still-running-tools')));
    return false;
   }
   // Release the session's write handle before resuming with the new tool list.
   if(agent)await kernelRef.closeAgent(sessionId);
   await mountFrontendAgent({resume:true});
   write(paint.dim(t('cli.refresh-frontend-tools.frontend-tools-refreshed-session')));
   return true;
  }catch(error){
   write(paint.warn(t('cli.refresh-frontend-tools.could-refresh-frontend-tools', {arg1: `${error.message}`})));
   return false;
  }
 }

 /**
  * 前端工具清单 = **核心**（basic/command/workspace/skill/note）**加上**插件工具。
  * 每次挂会话都现算：`/plugins enable` 或热重载之后，`/new` 就能把新工具带上
  * （照抄一份常驻数组的话，热重载永远只对下一次进程启动有效）。
  * 一侧一个工具名只能出现一次 —— 核心那份清单里已经不抄插件拥有的组了。
  */
 function frontendToolsNow(){
  return [
   ...buildFrontendTools({
    knowledge,cwd:process.cwd(),writeLockTimeoutMs:config.writeLockTimeoutMs,
    // 前端也能直接读已登记工作区里的产物（否则后端写了什么只能靠它回报）
    extraRoots:()=>knowledge.listWorkspaces().map(row=>row.path),
    dispatcher,workspacesRoot,
    kernel,
    home:HOME,
    onFrontendModelChange:async()=>{await onFrontendModelChange();},
    cancelTask:sessionId=>kernel.cancel(sessionId),
    presetsApi:{list:()=>loadPresets(HOME),add:args=>addPreset(HOME,args),remove:name=>removePreset(HOME,name)},
    // 改造 D：send_message 从这里问"现在有哪些通道"（活口：插件启停/热重载立刻生效）。
    channels:()=>hostRef?.channels?.()||[],
    // 话说给通道之后，终端里也留一行（不然模型只走工具时，终端像是"没说话"）
    echo:line=>process.stdout.write(`${paint.tool('→')} ${line}\n`),
   }),
   ...endTurnTools({channels:()=>hostRef?.channels?.()||[],side:'frontend',
    echo:line=>process.stdout.write(`${paint.tool('→')} ${line}\n`)}),
   ...hostRef.toolsFor('frontend'),
  ];
 }

 /**
  * 本地到底有没有这个会话的日志？
  *
  * ★ 为什么非问不可（踩过的坑，已在"首次运行"上复现）：
  *   `resume` 一个**磁盘上不存在**的会话时，内核会先跑一遍 agent setup，而那一遍
  *   注册的人格段（`deployment:persona-prefix`）落在**全局**作用域；紧接着的
  *   "新建"再注册同一个名字 → `prompt section ... is already registered`，
  *   于是第一次装好、第一次启动就直接报错退出。
  *   所以：没有日志就**不要**去 resume，直接新建。
  * 会话日志按 <数据目录>/sessions/<项目>/<会话 id>/session.*.jsonl 落盘，
  * 这里不猜目录编码，直接问内核的 sessionPersistence 服务（拿不到就照老路走）。
  */
 async function sessionLogExists(activeKernel,sessionId,cwd){
  try{
   const persistence=activeKernel.ctx?.get?.('sessionPersistence');
   if(!persistence||typeof persistence.list!=='function')return true;
   const rows=await persistence.list();
   return rows.some(row=>String(row?.header?.id||'')===sessionId&&String(row?.header?.cwd||'')===String(cwd));
  }catch{
   return true;
  }
 }

 // 挂前端会话。抽成一条路：启动、换模型、/new 都走它——
 // 三份参数各写一遍迟早走偏（/new 就是漏掉的那个：它原来只打印一句"去重启"）。
 async function mountFrontendAgent({resume}){
  const route=await frontendRoute();
  frontendModelId=route.id;
  initial=route;
  const canResume=Boolean(resume)&&await sessionLogExists(kernel,sessionId,process.cwd());
  if(resume&&!canResume)process.stdout.write(paint.dim(t('cli.mount-frontend-agent.no-local-log-exists')));
  await kernel.createAgent({
   sessionId,cwd:process.cwd(),tools:frontendToolsNow(),resume:canResume,
   route:route.route,modelName:route.name,
   sections:[
    // ★ 人格走**段落**，不走 createAgent 的 persona 参数：那个参数注册的段名是内核保留的
    //   `deployment:persona-prefix`，而这个名字已经被内核全局注册过了（当前组合下
    //   `includeHarnessIdentity` 并不能阻止它注册），于是**每次挂会话都当场报重名**
    //   （prompt section ... is already registered）。换个唯一段名，语义一样（order 0 =
    //   稳定前缀最前面），重挂会话时还能刷新。
    // 人格是**每轮现读**的：身份/纪律在文件里（数据目录下的 persona/*.md），改完下一轮就生效。
    // 用函数而不是字符串 —— 否则改了文件要 /new 或重启才生效（一版踩过）。
    {name:'shen:persona',order:0,text:()=>stablePrompt(knowledge),interpolate:false},
    // 插件提示词段（静态文字）在稳定前缀之后、易变段之前：不吃缓存，也不把前缀顶掉
    ...pluginPromptSections(hostRef,'frontend'),
    // 易变的后端任务摘要放在最后，尽量少动前面的缓存
    {name:'shen:backend-digest',order:500,text:()=>volatileDigest(knowledge),interpolate:false},
   ],
  });
  return route;
 }
 await mountFrontendAgent({resume:action!=='new'});

  // r22：先挂前端（通知一律叫醒它，r37 起没有 normal 那一档）；启动对账和运行扫描均只报不改状态。
  watchdog=createWatchdog({knowledge,...config.watchdog,
   hasSession:id=>Boolean(kernel.agent(id)),
   // r37：看门狗也不再挑等级（分级已删除）—— 一律叫醒前端，叫不叫用户由前端自己判断。
   //   ★ 这里参数名故意用 line（不是 text）：tools/wechat-notify-test.mjs 靠源码文字定位
   //     「完成播报那一处 kernel.notify(…,text)」。两处同名会把它的定位点提前到看门狗这里，断言就红了。
   notify:({text:line})=>{
    const mode=kernel.notify(sessionId,line);
    if(mode===null)throw new Error(t('cli.notify.watchdog-could-notify-frontend'));
   }});
  offWatchdogActivity=bus.on(event=>{
   try{watchdog?.recordActivity(event);}catch(error){process.stderr.write('[watchdog] 活动记录失败：'+error.message+'\n');}
  });
  watchdog.reconcile();
  watchdog.scan();
  watchdog.start();


 // ── 后端活动轨道 ────────────────────────────────────────────────────────────
 // 用户口径：**命令行不能只显示前端**。后端每个任务一条独立会话，它也在调工具、
 // 也会卡住；以前这里按前端 sessionId 早退，于是"派出去之后就什么都看不见"。
 // 现在把它显示到"看得出在干什么"为止：工具名 + 参数摘要 + 结果大小。
 // 后端正文不进终端（太长，而且结论该由前端转述；要看全文用 /tasks <编号>）。
 let showBackendLane=true;
 const backendLaneSeen=new Map();     // 会话 id → 人类可读标签（省得每行都解析）
 /** 后端会话（每个工作区一条独立会话）都要显示在终端里。 */
 function isBackendSession(id){return String(id||'').startsWith('shen-backend-');}
 function backendLabel(id){
  const cached=backendLaneSeen.get(id);
  if(cached)return cached;
  const rest=String(id||'').replace(/^shen-backend-/,'');
  const match=rest.match(/^(.*)-(\d+)$/);
  const label=match?t('cli.label.backend-arg1-arg2', {arg1: `${match[2]}`, arg2: `${match[1]}`}):t('cli.label.backend-arg1', {arg1: `${rest.slice(0,24)}`});
  backendLaneSeen.set(id,label);
  return label;
 }
 function renderBackendEvent(id,ev){
  const label=backendLabel(id);
  if(ev?.type==='tool/call'){
   const name=ev.data?.name||t('cli.name.tool');
   const preview=String(ev.data?.arguments??'').replace(/\s+/g,' ').slice(0,70);
   process.stdout.write(`${paint.tool(`⟡ ${label}`)} ${paint.dim(`${name} ${preview}`)}\n`);
   return;
  }
  if(ev?.type==='tool/result'){
   const failed=Boolean(ev.data?.message?.isError);
   const size=JSON.stringify(ev.data?.message?.content??'').length;
   process.stdout.write(`${failed?paint.bad(ICON.bad):paint.dim('·')} ${paint.dim(t('cli.render-backend-event.label-size-characters', {label: `${label}`, size: `${size}`}))}\n`);
   return;
  }
  if(ev?.type==='turn/end'&&ev.data?.reason?.kind==='max-tokens'){
   process.stdout.write(`${paint.warn(t('cli.render-backend-event.label-reached-output-limit', {label: `${label}`}))}\n`);
  }
 }

 function newSegment(){
  if(segmentOpen)return;
  process.stdout.write('\n'+paint.agent(`${ICON.agent} `));
  segmentOpen=true;
 }
 function closeSegment(){if(segmentOpen){process.stdout.write('\n');segmentOpen=false;}}
 bus.on(event=>{
  if(event.type==='error'){turnError=event.message;return;}
  if(event.type==='driver-event'){
   const progress=event.percent===undefined?'':` ${event.percent}%`;
   process.stdout.write(paint.dim(`· #${event.taskId} [${event.driver}/${event.kind}${progress}] ${event.message.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ')}`)+'\n');
   return;
  }
  if(event.type==='task'){
   const icon=event.status==='done'?paint.ok(ICON.ok):event.status==='failed'?paint.bad(ICON.bad):paint.tool('↻');
   process.stdout.write(`\n${icon} ${paint.dim(t('cli.main.backend-task-arg1-arg2', {arg1: `${event.taskId}`, arg2: `${event.status}`, arg3: `${event.driver?`（driver: ${event.driver}）`:(event.model?`（${event.model}${event.effort?` · ${event.effort}`:''}）`:'')}`}))}\n`);
   // 做完了就回来提醒：叫醒前端，让它自己转述给用户（终端和微信都会看到）
   if(event.status==='done'||event.status==='failed'||event.status==='blocked'||event.status==='waiting'){
    // 去重：**同一个任务的同一个状态只播报一次**（答完继续跑会被重新告知，不能按 taskId 一杆子去重）
    const announceKey=`${event.taskId}:${event.status}`;
    if(announcedTasks.has(announceKey)){
     process.stdout.write(paint.dim(t('cli.main.task-arg1-arg2-was', {arg1: `${event.taskId}`, arg2: `${event.status}`})));
     return;
    }
    announcedTasks.add(announceKey);
    const task=knowledge.task(event.taskId);
    // ★ 通知**不要**把整份任务书再贴一遍。
    // 用户实测：三条书的任务通知加起来上万 token，每条都把 goal 全文重发了一遍。
    // 通知只给「id + 一句话摘要 + 状态 + 结果位置」；细节用户问了再 task_get。
    const oneLine=(String(task?.note||'').split('\n')[0]||String(task?.goal||'')).trim().slice(0,80);
    const waiting=event.status==='waiting';
    const text=[`【后端任务】#${event.taskId} ${event.status} · ${task?.workspace||'?'}`,
     oneLine?`摘要：${oneLine}`:'',
     waiting?`问题：${String(task?.note||'').split('\n').find(line=>line.startsWith('问：'))?.slice(2)||'（用 task_get 看）'}`:'',
     task?.result_path&&!waiting?`结果：${task.result_path}`:'',
     task?.missing?`还差：${task.missing}`:'',
     waiting?`转述问题给用户；他答完用 task_answer(${event.taskId}, 回答)。`
      :`直接转述给用户；他问细节再 task_get(${event.taskId})。`].filter(Boolean).join('\n');
   // ★ r37：通知分级已删除（用户口径 2026-11-14：「取消叫不叫我…我只需要你醒就可以了」）。
   //   派活时不再定等级、播报时也不再读等级 —— 完成/失败/挂起**一律叫醒前端**，
   //   「要不要说、要不要打扰用户」交给前端自己判断。
   //   去重（announcedTasks）保留：它防的是**同一任务同一状态播两遍**，跟分级无关；
   //   而且去重必须排在叫醒那一行**之前**（tools/wechat-notify-test.mjs 按源码文字盯这一条）。
   let mode='';
   try{
    mode=kernel.notify(sessionId,text);
   }catch(error){
    // 叫醒失败**不许悄悄没了**（那等于后台任务做完了却没人知道）：
    // 落盘排队、退避重试；同一个 taskId+状态只排一次。
    process.stdout.write(paint.warn(t('cli.main.could-wake-frontend-arg1', {arg1: `${error.message}`}))+paint.dim(t('cli.main.retry-queued')));
    effects?.enqueue('notify',`${event.taskId}:${event.status}`,{sessionId,text});
   }
   if(mode==='woken')process.stdout.write(paint.dim(t('cli.main.frontend-was-notified-report')));
   // ★ 通道通知：**发前端这一轮的转述**，不要发系统原始状态串。
   //
   // 上一版为了"微信收得到"直接往 outbox 塞了 `【后端 #N】卡住了/已完成 + 目标 + 还差`，
   // 结果用户收到的是**内部状态串**，还跟前端刚说的"验完了这次是真的"自相矛盾 ——
   // 那是错的：出口应该是前端的转述（人话），不是系统通知。
   // 这里只挂一个标记，等前端那轮开口时把它的正文通过**通道自己的 send** 发出去
   // （发货口只有一个：核心不再自己往 outbox 推）。
   if(activeChannel('wechat'))relayTurnToWechat={taskId:event.taskId,at:Date.now()};
   // ★ r33：水印 = 挂标记那一刻前端停在哪里。只转发**之后**的正文。
   if(relayTurnToWechat){relayTurnToWechat.afterTurn=frontTurn;relayTurnToWechat.afterStep=frontStep;}
   }
   return;
  }
  // 插件通道/界面的状态上报（登录过期、发送失败…）：dim 一行，别把失败吞掉
  if(event.type==='channel-status'){
   const bad=event.state==='error'||event.state==='send_failed'||event.state==='expired';
   const mark=bad?paint.warn(t('cli.handle-plugin-incoming.channel-arg1', {arg1: `${event.channel}`})):paint.tool(t('cli.handle-plugin-incoming.channel-arg1', {arg1: `${event.channel}`}));
   process.stdout.write(`${mark} ${paint.dim(String(event.detail||event.state||''))}\n`);
   return;
  }
  if(event.type==='reminder'){process.stdout.write(`\n${paint.tool('⏰')} ${paint.dim(t('cli.main.scheduled-task-triggered-arg1', {arg1: `${event.goal}`}))}\n`);return;}
  if(event.type==='warning'){process.stdout.write(`${paint.dim(`· ${event.message}`)}\n`);return;}
  if(event.type==='stream'){
   const chunk=event.chunk;
   if(chunk.type==='text-delta'&&chunk.text){newSegment();lastActivityAt=Date.now();lastActivityLabel=t('cli.main.generating-output');process.stdout.write(paint.agent(chunk.text));}
   return;
  }
  if(event.type!=='session')return;
  if(event.sessionId===sessionId){
   const seenTurn=Number(event.event?.data?.turn);
   const seenStep=Number(event.event?.data?.step);
   if(Number.isFinite(seenTurn)&&seenTurn>frontTurn){
    frontTurn=seenTurn;
    frontStep=Number.isFinite(seenStep)?seenStep:0;
   }else if(Number.isFinite(seenTurn)&&seenTurn===frontTurn&&Number.isFinite(seenStep)&&seenStep>frontStep){
    frontStep=seenStep;
   }
  }
  // 后端会话走**自己的轨道**（它们不该混进前端这一轮的渲染里）
  if(showBackendLane&&isBackendSession(event.sessionId)){
   renderBackendEvent(event.sessionId,event.event);
   return;
  }
  const ev=event.event;
  // 不是用户开口的那一轮（后端通知唤醒、微信）要标出来，
  // 否则它和你自己那一轮看起来一模一样，像是"同一句话回了两遍"。
  if(ev.type==='user/message'){
   const kind=ev.data?.source?.kind;
   if(kind==='shen-task')process.stdout.write(`${paint.tool('↻')} ${paint.dim(t('cli.main.backend-task-completed-reporting'))}\n`);
   else if(kind&&kind!=='user'&&kind!=='wechat')process.stdout.write(`${paint.tool('↻')} ${paint.dim(t('cli.main.kind-triggered-turn', {kind: `${kind}`}))}\n`);
   return;
  }
  if(ev.type==='tool/call'){
   closeSegment();
   const name=ev.data?.name||t('cli.name.tool');
   lastActivityAt=Date.now();
   lastActivityLabel=t('cli.main.tool-name', {name: `${name}`});
   const preview=String(ev.data?.arguments||'').replace(/\s+/g,' ').slice(0,110);
   process.stdout.write(`${paint.tool(`${ICON.tool} ${name}`)} ${paint.dim(preview)}\n`);
   toolOpen=true;
  }else if(ev.type==='tool/result'){
   lastActivityAt=Date.now();
   lastActivityLabel=t('cli.main.tool-result');
   const failed=Boolean(ev.data?.message?.isError);
   const size=JSON.stringify(ev.data?.message?.content??'').length;
   process.stdout.write(`${failed?paint.bad(ICON.bad):paint.ok(ICON.ok)} ${paint.dim(t('cli.main.size-characters', {size: `${size}`}))}\n`);
   toolOpen=false;
  }else if(ev.type==='turn/end'){
   // 推理模型常见死法：思考把输出预算吃光，正文一个字都没说。
   // 必须说出来——否则用户看到的就是"它不说话了"。
   if(ev.data?.reason?.kind==='max-tokens'){
    process.stdout.write(`\n${paint.warn(t('cli.main.output-limit-reached-model'))}\n`);
    const entry=resolveModel(HOME,loadRegistry(HOME).frontend);
    process.stdout.write(paint.dim(t('cli.main.current-limit-arg1-tokens', {arg1: `${entry?.maxTokens||32768}`})));
    process.stdout.write(paint.dim(t('cli.main.think-off-leaves-reasoning')));
    process.stdout.write(paint.dim(t('cli.main.try-think-minimal-sends')));
    process.stdout.write(paint.dim(t('cli.main.switch-model-without-reasoning')));
   }
  }else if(ev.type==='assistant/message'){
   if(event.sessionId===sessionId&&ev.data?.usage)usage=ev.data.usage;
  }
 });
 /**
  * 后端任务唤醒的那一轮：把**前端自己的转述**发到通道。
  *
  * 出口只有通道自己的 `send`（与用户从微信发消息时完全同一条路）——
  * 核心不再自己往微信 outbox 里塞东西，否则就是两个发货口，重复/矛盾查不清。
  */
 offWechatRelay=bus.on(event=>{
  if(!relayTurnToWechat)return;
  if(wechatTurnsInFlight>0)return;          // 通道自己发起的那轮由它自己发，转发器让开
  const spec=activeChannel('wechat');
  if(!spec)return;
  if(event.type!=='session'||event.sessionId!==sessionId)return;
  if(event.event?.type!=='assistant/message')return;
  // 过期就不转发了，免得几轮之后忽然补发一条（会让人莫名其妙）
  if(Date.now()-relayTurnToWechat.at>config.delivery.relayExpiresMs){relayTurnToWechat=null;return;}
  const text=(event.event.data?.message?.content??[]).filter(block=>block.type==='text').map(block=>block.text).join('\n').trim();
  if(!text)return;
  const finished=relayTurnToWechat;
  // ★ r33：只转发挂标记**之后**产生的正文。同一轮同一步里剩下的输出（派活那一轮的尾巴）不算转述 ——
  //   否则标记会被它消耗掉，真正那句"后端做完了…"就没人转（注入模式下这两句在同一轮里）。
  const relayTurn=Number(event.event?.data?.turn);
  const relayStep=Number(event.event?.data?.step);
  if(Number.isFinite(relayTurn)&&Number.isFinite(finished.afterTurn)){
   const older=relayTurn<finished.afterTurn;
   const sameStep=relayTurn===finished.afterTurn&&Number.isFinite(relayStep)
    &&Number.isFinite(finished.afterStep)&&relayStep<=finished.afterStep;
   if(older||sameStep)return;
  }
  relayTurnToWechat=null;
  // ★ A7：先落盘再发。发不出去按 2s→60s 退避重试，不会因为一次抖动把这条转述弄丢。
  // 每轮 key 不一样（带时间戳）：这是"这一轮的那一次投递"，不是可去重的同一件事。
  // 注意：**这里故意不做压缩**。压缩会打掉稳定前缀、彻底吃不到缓存，
  // 而且什么时候压由用户决定（/compact）。任务报告靠"台账 + 摘要"控制体积。
  // since = 这一轮起点（后端唤醒那一刻）：转发器的 r19 闸要按它算"本轮工具投递过没有"
  //   （落盘之后 payload 会从磁盘读回来，所以起点必须一起存进去，不能赖内存变量）
  effects?.enqueue('relay',`${spec.id}:${finished?.taskId||'turn'}:${Date.now()}`,
   {channelId:spec.id,sender:'',text,taskId:finished?.taskId||0,since:Number(finished?.at)||Date.now()});
 });

 // ── 副作用队列（A7）的 handler：在各自的**使用点**注册 ────────────────────
 // ① 叫醒前端：kernel.notify 是**同步**接口，人看到的那一句（已叫醒前端）
 //   依赖它的返回值，所以正常路径同步调、不排队；只有它抛错时才落盘排队重试
 //   （那一刻没有返回值可用，排队总比丢掉强；同一个 taskId+状态只排一次，不会连环轰炸）。
 effects.handlers.notify=async payload=>{
  // r37：补发也一律叫醒（分级已删除，不再有"原定等级"这回事）。
  const mode=kernel.notify(payload.sessionId,payload.text);
  if(mode==='woken')process.stdout.write(paint.dim(t('cli.main.retry-notified-frontend-report')));
 };
 // ② 通道投递：这条没法同步确认（sendToChannel 自己就是异步的、失败也照常返回），
 //   所以走**先落盘再发**：失败按 2s→60s 退避重试，超上限留 failed，不静默丢。
 effects.handlers.relay=async payload=>{
  const spec=activeChannel(payload.channelId);
  if(!spec)throw new Error(t('cli.main.channel-arg1-off', {arg1: `${payload.channelId}`}));
  const text=String(payload.text||'');
  // ★ 改造 D 的交界：模型已经用 send_message 把**同一段正文**发走了 → 转发器不许再发第二遍。
  //   提示词现在要求"最终回复走 send_message"，而这条转发器发的正是同一段 assistant 正文；
  //   不挡，用户会在同一条通道上收到两遍一模一样的话（叙述器 channelTurnNarration 早有这道闸，
  //   转发器是漏掉的那一条）。只按"通道 + 正文"比，差一个字就不挡。
  if(deliveredViaTool(payload.channelId,text)){
   process.stdout.write(paint.dim(t('cli.main.already-delivered-via-send')));
   return;
  }
  // ★ r19：开关开着、且这一轮工具已经投递过 → 转发器闭嘴：只留一行终端提示，
  //   **不发送、不当失败**（所以不会进退避重试——那不是失败，是本轮已经有人发过话了）。
  //   为什么要在这里也管：提示词要求"最终回复走 send_message"，转发器发的正是同一段 assistant 正文。
  if(!shouldAutoSend({toolOnly:outputViaToolEnabled(),deliveredCount:deliveredSince(Number(payload?.since)||0),isError:false})){
   process.stdout.write(paint.dim(t('cli.main.turn-already-used-send')));
   return;
  }
  // 发货口只有一个：通道自己的 send（与用户从微信发消息时完全同一条路）。
  const result=await sendToChannel(spec,'',text);
  // ★ 不许假成功（用户实测 2026-10-17："后端弹出的内容微信上看不到"）：
  //   以前发失败也打"已把转述发到微信"，于是用户以为发了、其实被通道拒了。
  if(!result||result.ok===false){
   const why=result?.error||result?.state||t('cli.why.message-was-sent');
   process.stdout.write(paint.warn(t('cli.main.could-send-backend-completion'))+paint.dim(`：${why}\n`));
   process.stdout.write(paint.dim(t('cli.main.first-send-shen-we-chat')
    +t('cli.main.check-that-channel-enabled')));
   throw new Error(why);
  }
  process.stdout.write(paint.dim(t('cli.main.forwarded-frontend-update-we-chat', {arg1: `${payload.taskId?t('cli.main.task-arg1', {arg1: `${payload.taskId}`}):''}`})));
 };
 function usageLine(){
  if(!usage)return '';
  const cached=Number(usage.cacheReadTokens||0),fresh=Number(usage.inputTokens||0),out=Number(usage.outputTokens||0);
  const total=cached+fresh;
  // 输入 = 这次请求发出去的全部内容（系统提示 + 工具定义 + 历史 + 你这句话）；
  // 命中/未命中是它在这条输入上的切分，不是"你打了几个字"。
  return paint.dim(t('cli.usage-line.usage-input-total-cache', {total: `${total}`, cached: `${cached}`, fresh: `${fresh}`, arg4: `${total?((cached/total)*100).toFixed(1):'—'}`, out: `${out}`}));
 }

 const info={kernel:`${kernel.kernel} + jobs/compaction${mcpServers.length?t('cli.info.arg1-mcp-servers', {arg1: `${mcpServers.length}`}):''}`};
 // Select the mode only after connectors have attempted to connect. No readline or
 // terminal UI is created before this on a configured, ordinary startup.
 await startChannels();
 mode??=automaticMode();
 if(!stopping&&hadNoModels&&mode==='cli')firstRunHint();
 await startUis();
 if(!stopping){
  // The relay handlers and channel send endpoints are now both available.
  effects.start();
  const channels=hostRef.channels().map(spec=>{
   const state=startupChannelState(spec);
   const label={
    ready:t('theme.banner.ready'),not_configured:t('theme.banner.not-signed-in'),expired:t('cli.startup.expired'),
   }[state]??state;
   return `${spec.id} (${label})`;
  });
  process.stdout.write(banner(paint,{
   name:PKG.name,version:PKG.version,model:initial.id===initial.name?initial.id:`${initial.id} · ${initial.name}`,
   sessionId,cwd:process.cwd(),tools:frontendToolsNow().length,memory:knowledge.userMemory().length,
   channels,mode,
  })+'\n');
  if(!oneShot&&mode==='cli'&&process.stdin.isTTY&&hasKey)printMarket(formatMarket(market.snapshot()));
  acceptingChannelInput=true;
  for(const message of startupMessages.splice(0))void handlePluginIncoming(message);
 }

 function requestStop(){
  if(stopping)return;
  stopping=true;
  inputStop.abort();                 // release a pending TTY question
  pipedReader?.close();               // release a pending piped read
  if(kernelRef?.agent(sessionId)?.status==='running')kernelRef.cancel(sessionId);
  quit.resolve();
 }

 async function turn(text,sink=null,options={}){
  closeSegment();
  // 真终端里 readline 已经把输入回显在提示符后面了，这里不能再打一遍；
  // 管道/脚本里没有回显，才需要补打。
  if(!sink){
   if(rl)process.stdout.write('\n');
   else process.stdout.write(`\n${paint.user(ICON.user)} ${paint.user(text)}`);
  }
  usage=null;turnError='';
  // 所有沟通都是"新输入立刻打断上一轮"：不让它排队干等，否则看起来像死机。
  const interrupted=kernel.interrupt(sessionId);
  if(interrupted){
   closeSegment();
   process.stdout.write(`${paint.warn(t('cli.turn.interrupted-previous-turn'))} ${paint.dim(t('cli.turn.new-input-takes-priority'))}\n`);
  }
  // 看门狗：**一行状态 + 最近真实活动**，不刷屏（用户口径 2026-10-17）。
  //  · 真终端：同一行原地刷新（\r），只留最新状态；
  //  · 管道/微信（非 TTY）：每分钟才打一行，避免把日志刷满；
  //  · 安静超过 30 秒会标一句"可能卡住"，但仍然如实说到底安静了多久。
  const started=Date.now();
  lastActivityAt=started;lastActivityLabel=t('cli.turn.started');
  let statusShown=false;
  const clearStatus=()=>{
   if(!statusShown)return;
   statusShown=false;
   if(process.stdout.isTTY)process.stdout.write('\r'+' '.repeat(process.stdout.columns||80)+'\r');
  };
  const watchdog=setInterval(()=>{
   const seconds=Math.round((Date.now()-started)/1000);
   const idle=Math.max(0,Math.round((Date.now()-lastActivityAt)/1000));
   const quiet=idle>=30?t('cli.quiet.idle-idle-seconds-possibly', {idle: `${idle}`}):'';
   const line=t('cli.line.seconds-seconds-elapsed-last', {seconds: `${seconds}`, lastActivityLabel: `${lastActivityLabel}`, idle: `${idle}`, quiet: `${quiet}`});
   if(process.stdout.isTTY){process.stdout.write(`\r${paint.dim(line.slice(0,Math.max(20,(process.stdout.columns||100)-1)))}`);statusShown=true;}
   else if(seconds%60<10)process.stdout.write(`${paint.dim(line)}\n`);
  },10000);
  watchdog.unref?.();
  try{
   await kernel.submit(sessionId,text,options);
  }catch(error){
   turnError=turnError||error.message;
   // 传了邮箱就写自己的那一份（通道轮次并行时不能互相读串）
   if(sink)sink.error=turnError;
  }finally{
   clearInterval(watchdog);
   clearStatus();
  }
  closeSegment();
  if(turnError)process.stdout.write(`${paint.bad(t('cli.turn.failed-turn-error', {turnError: `${turnError}`}))}\n`);
  const line=usageLine();
  if(line)process.stdout.write(line+'\n');
 }

 // 设置界面（会话里打开：改完立刻生效）
 async function openSettingsInSession(){
  await openSettings({
   kernel:{reloadModels:kernel.reloadModels,onFrontendModelChange:async()=>{await onFrontendModelChange();}},
   // 微信是插件的通道：设置界面里的开关走插件那条路（核心不留第二条）
   plugins:pluginBridge(),
  });
 }

 /**
  * 斜杠命令。`write` 是**输出口**：终端不传，直接写 stdout；
  * 通道那侧传一个收集器，把这段文字发回去——同一个命令，两边行为一致。
  * 故意用参数而不是全局变量：终端和通道可能同时在跑命令，共用会串台。
  *
  * ★ 不认识的命令**不许**直接说"未知"：插件注册的命令（`/hello`、
  *   `/wechat`…）就在这里落下去，和 `a2p2a <名字> …` 走同一条路。
  */
 async function localPreferenceCommand(cmd,rest,write){
  if(cmd==='/lang')return runLanguageCommand(rest,write);
  return runHomeCommand(homeSelectionAtStartup,rest,write);
 }
 async function handleCommand(text,write){
  const emit=typeof write==='function'?write:chunk=>process.stdout.write(chunk);
  const [cmd,...rest]=tokenize(text);
  if(cmd==='/lang'||cmd==='/home'){
   try{await localPreferenceCommand(cmd,rest,emit);}
   catch(error){emit(t('cli.main.error-arg1',{arg1:error.message}));}
   return;
  }
  if(cmd==='/wipe'||cmd==='/清空'){
   // 一键清空（从零测试的根本，用户口径 2026-10-17）：先停插件/通道，再删整个数据目录，然后退出。
   const confirmArg=rest.join(' ').trim();
   emit(t('cli.handle-command.shen-wipe-all-settings', {arg1: `${wipeSummary(HOME)}`}));
   if(confirmArg!=='确认清空'){
    emit(t('cli.handle-command.cannot-undone-run-wipe'));
    return;
   }
   try{await shutdownPlugins?.();}catch{}
   try{
    const result=wipeHome(HOME,{confirm:true});
    emit(result.ok
     ?t('cli.handle-command.wiped-data-deleted-arg1', {arg1: `${result.deleted}`})
     :t('cli.main.partial-failure-deleted-arg1', {arg1: `${result.deleted}`, arg2: `${result.failed.length}`, arg3: `${result.failed.map(row=>`  · ${row.name}：${row.error}`).join('\n')}`}));
    emit(t('cli.handle-command.exiting'));
    setTimeout(()=>process.exit(result.ok?0:1),200);
   }catch(error){
    emit(t('cli.main.wipe-failed-arg1', {arg1: `${error.message}`}));
   }
   return;
  }
  if(cmd==='/help'){help(emit);return;}
  if(cmd==='/backend'){
   const action=String(rest[0]||'').toLowerCase();
   if(action==='on'||action==='off'){
    showBackendLane=action==='on';
    emit(t('cli.handle-command.backend-activity-display-arg1', {arg1: `${showBackendLane?t('cli.handle-command.enabled'):t('cli.plugins-command.disabled')}`}));
    return;
   }
   emit(t('cli.handle-command.backend-activity-display-arg1.2', {arg1: `${showBackendLane?t('cli.handle-command'):t('cli.handle-command.off')}`}));
   return;
  }
  if(cmd==='/persona'||cmd==='/人格'){
   try{runPersonaCommand(rest,emit,knowledge);}catch(error){emit(t('cli.main.error-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/config'||cmd==='/配置'){
   try{runConfigCommand(rest,emit);}catch(error){emit(t('cli.main.error-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/mcp-servers'){
   const statuses=kernel.mcpStatus();
   showRegisteredMcp(statuses,emit,statuses);
   return;
  }
  if(cmd==='/mcp'){
   try{await runMcpCommand(rest,emit,kernel);}catch(error){emit(t('cli.main.error-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/plugins'||cmd==='/插件'){
   try{await pluginsCommand(rest,emit);}
   catch(error){emit(`✖ ${error.message}\n`);}
   return;
  }
  if(cmd==='/status'){
   const front=resolveModel(HOME,loadRegistry(HOME).frontend);
   // 后端模型也要报（用户口径：不能只显示前端）
   const backId=loadRegistry(HOME).backend;
   const backReg=resolveModel(HOME,backId)||{id:backId};
   // 通道状态也带上（插件自己报的 status）：/status 看不到通道，还得再敲一条 /wechat status —— 不该这样
   const channels=hostRef.channels().map(spec=>({open:openChannels.has(spec.id),...channelStatus(spec),id:spec.id}));
   // 上下文压力：压不压由用户决定，所以这里必须看得见"现在多少"
   const pressure=kernel.contextPressure?.(sessionId);
   emit(JSON.stringify({前端模型:`${front?.label||''}（${front?.model||''}）`,后端模型:`${backReg?.label||backReg?.id||''}（${backReg?.model||''}）`,接口:front?.baseURL,已配置密钥数:Object.keys(loadKeys(HOME)).length,会话:sessionId,上下文:pressure?t('cli.handle-command.arg1-arg2-token-arg3', {arg1: `${pressure.used}`, arg2: `${pressure.window}`, arg3: `${(pressure.ratio*100).toFixed(0)}`, arg4: `${(pressure.threshold*100).toFixed(0)}`}):t('cli.handle-command.unavailable'),工作区:process.cwd(),数据目录:HOME,内核:info.kernel,工具数:frontendToolsNow().length,后端活动轨道:showBackendLane?'开':'关',用户记忆:knowledge.userMemory().length,知识条数:knowledge.index().length,技能数:knowledge.skills().length,工作区数:knowledge.listWorkspaces().length,通道:channels,插件:t('cli.handle-command.arg1-total-arg2-ready', {arg1: `${hostRef.list().length}`, arg2: `${hostRef.list().filter(row=>row.state==='ready').length}`}),MCP:kernel.mcpStatus().map(s=>s.serverName)},null,2)+'\n');
   return;
  }
  if(cmd==='/memory'){emit(JSON.stringify({用户记忆:knowledge.userMemory(),知识索引:knowledge.index(),技能:knowledge.skills().map(s=>({id:s.id,name:s.title,summary:s.summary,version:s.version}))},null,2)+'\n');return;}
  if(cmd==='/settings'||cmd==='/设置'){
   await openSettingsInSession();
   return;
  }
  if(cmd==='/setup'){
   // 会话里也能重跑引导：模型挂了、想换接口、想补密钥
   const before=loadRegistry(HOME).frontend;
   try{
    const configured=await ensureConfigured({force:true,connectWechat:connectSetupWechat,wechatConnected:setupWechatConnected,setUiEnabled:setSetupUiEnabled});
    applyKeys(HOME);
    await kernel.reloadModels(loadRegistry(HOME).items);
    if(loadRegistry(HOME).frontend!==before)await onFrontendModelChange();
    if(configured)emit(t('cli.handle-command.configuration-updated-applied'));
   }catch(error){emit(t('cli.handle-command.could-update-configuration-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/compact'||cmd==='/压缩'){
   // 压缩只由用户触发（用户口径 2026-10-30："什么时候压让用户来选"）。
   //   /compact        → 现在压一次（会多一次模型请求，历史中段换成摘要）
   //   /compact status → 只看压力，不动历史
   const sub=String(rest[0]||'').trim();
   const before=kernel.contextPressure?.(sessionId);
   if(sub==='status'||sub==='状态'){
    emit(before
     ?t('cli.handle-command.context-arg1-arg2-token', {arg1: `${before.used}`, arg2: `${before.window}`, arg3: `${(before.ratio*100).toFixed(0)}`, arg4: `${(before.threshold*100).toFixed(0)}`, arg5: `${before.ratio>=before.threshold?t('cli.handle-command.threshold-reached-you-can'):''}`})
     :t('cli.handle-command.kernel-does-report-context'));
    return;
   }
   try{
    const result=await kernel.compact(sessionId,'slash');
    const after=kernel.contextPressure?.(sessionId);
    if(result&&result.summarySeq!==undefined){
     const nodes=result.shadowedSeqs?.length??0;
     const saved=before&&after?`（${before.used} → ${after.used} token）`:'';
     emit(t('cli.handle-command.compacted-nodes-history-entries', {nodes: `${nodes}`, saved: `${saved}`}));
    }else emit(t('cli.handle-command.compacted-no-middle-segment'));
   }catch(error){emit(t('cli.handle-command.compaction-failed-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/think'){
   // 思考强度是模型的属性：改当前前端模型，然后热生效
   const level=(rest[0]||'').trim();
   if(!level){
    const current=resolveModel(HOME,loadRegistry(HOME).frontend);
    emit(t('cli.handle-command.current-reasoning-effort-arg1', {arg1: `${current?.reasoningEffort||'off'}`}));
    emit(t('cli.handle-command.usage-think-off-minimal'));
    emit(paint.dim(t('cli.handle-command.reasoning-off-description')));
    emit(paint.dim(t('cli.handle-command.minimal-explicitly-request-little')));
    emit(paint.dim(t('cli.handle-command.changes-current-frontend-model')));
    return;
   }
   try{
    const id=loadRegistry(HOME).frontend;
    updateModel(HOME,id,{reasoningEffort:level});
    await kernel.reloadModels(loadRegistry(HOME).items);
    await onFrontendModelChange();
    emit(t('cli.handle-command.reasoning-effort-set-level', {level: `${level}`}));
   }catch(error){emit(t('cli.handle-command.could-update-reasoning-effort', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/models'||cmd==='/model'){
   // 斜杠命令直接管模型：加、减、改、选、测，改完立刻生效
   const before=loadRegistry(HOME).frontend;
   try{
    await modelCommand(rest[0],rest.slice(1));
   }catch(error){
    // 会话里出错只提示，不能把整个终端带崩
    emit(`✖ ${error.message}\n`);
    return;
   }
   const action=rest[0];
   if(action==='add'||action==='update'||action==='remove'||action==='use'){
    try{
     await kernel.reloadModels(loadRegistry(HOME).items);
     if(loadRegistry(HOME).frontend!==before){await onFrontendModelChange();emit(t('cli.handle-command.switched-frontend-model-arg1', {arg1: `${loadRegistry(HOME).frontend}`}));}
     emit(t('cli.handle-command.applied-immediately'));
    }catch(error){
     emit(t('cli.handle-command.could-hot-reload-model', {arg1: `${error.message}`}));
     if(process.env.SHEN_DEBUG==='1'&&error.stack)emit(`${error.stack}\n`);
    }
   }
   return;
  }
  if(cmd==='/workspaces'){
   const rows=knowledge.listWorkspaces();
   emit(rows.length?JSON.stringify(rows.map(w=>({id:w.id,name:w.name,path:w.path,可用模型:knowledge.workspaceModels(w.id),默认模型:w.model||t('cli.handle-command.uses-backend-default'),...(w.driver?{driver:w.driver}:{})})),null,2):t('cli.handle-command.no-workspaces-yet-ask'));return;
  }
  if(cmd==='/answer'){
   // 回答一条 waiting 的任务：把答案提交回同一个后端会话（用户口径 2026-10-17，后端起澄清）
   const id=Number(rest[0]);
   const answer=rest.slice(1).join(' ').trim();
   if(!Number.isInteger(id)||!answer){emit(t('cli.handle-command.usage-answer-task-id'));return;}
   try{
    const result=await dispatcher.answerTask(id,answer);
    emit(t('cli.handle-command.submitted-answer-task-id', {id: `${id}`, arg2: `${result.note||t('cli.handle-command.resuming')}`}));
   }catch(error){emit(t('cli.handle-command.could-submit-answer-arg1', {arg1: `${error.message}`}));}
   return;
  }
  if(cmd==='/stop'||cmd==='/停'){
   // 一个停止口（用户口径 2026-10-30）：打断当前回合，并取消所有在跑的后端任务。
   // 逻辑在 src/stop.mjs（通道里回合进行中也能用；终端里回合进行中请按 Ctrl+C）。
   const {interrupted,cancelled}=stopAll({kernel,sessionId,knowledge,dispatcher});
   emit(`${interrupted?t('cli.handle-command.interrupted-current-turn'):t('cli.handle-command.no-turn-running')}；`
    +(cancelled.length?t('cli.handle-command.stopped-arg1-backend-tasks', {arg1: `${cancelled.length}`, arg2: `${cancelled.join('、#')}`}):t('cli.handle-command.no-backend-tasks-running'))+'。\n');
   return;
  }
  if(cmd==='/tasks'){
   // 给人翻的是**台账**（全部任务，含已完成的）——不能用"给模型看的摘要"，
   // 那份摘要是"做完就走"的（否则模型上下文被一万条任务撑爆）。
   //
   // ★ 原来这里直接把 JSON.stringify(rows,null,2) 吐出来：50 条任务带完整目标 + 备注，
   // 一屏糊脸还找不着重点（用户报的 B2）。现在默认给紧凑列表，
   // 要看某一条的全文用 `/tasks <编号>`。
   const arg=String(rest[0]||'').trim();
   if(arg&&/^\d+$/.test(arg)){
    const one=knowledge.task(Number(arg));
    if(!one){emit(t('cli.handle-command.no-task-id-arg', {arg: `${arg}`}));return;}
    emit('\n'+formatTaskDetail(one)+'\n');
    return;
   }
   const rows=knowledge.taskList?knowledge.taskList({limit:50}):[];
   if(!rows.length){emit(t('cli.handle-command.no-tasks-yet-ask'));return;}
   const clip=(text,width)=>String(text||'').replace(/\s+/g,' ').trim().slice(0,width);
   emit(t('cli.handle-command.task-log-latest-arg1', {arg1: `${rows.length}`}));
   for(const row of rows){
    // 状态 / 耗时 / 模型 / 工作区 挤一行。模型要留着——"这活是哪个模型跑的"是必看的。
    const meta=[row.状态,row.耗时,row.driver?`driver: ${row.driver}`:row.模型,row.工作区].filter(Boolean).join(' · ');
    emit(`  #${String(row.编号).padEnd(4)}${meta}${row.常驻?t('cli.handle-command.resident'):''}\n`);
    const goal=clip(row.目标,76);
    if(goal)emit(`      ${goal}${String(row.目标||'').length>76?'…':''}\n`);
    // ★ 结果位置**不截断**：路径切一半就没法用了（要复制去打开文件）
    if(row.结果位置)emit(t('cli.handle-command.result-arg1', {arg1: `${row.结果位置}`}));
    if(row.还差)emit(t('cli.handle-command.still-needed-arg1', {arg1: `${clip(row.还差,74)}`}));
   }
   emit('\n');
   return;
  }
  if(cmd==='/trigger'||cmd==='/触发器'){
   // 触发系统的方向盘：list / add every|cron|on / off / on / rm。
   // 解析、校验、报错文案、事件类型白名单全在 src/trigger-command.mjs（纯函数，能单独测）；
   // 这里只把**整行原文**交过去 —— goal 要按原文整段取，拿 tokenize 之后的碎词拼会把空格吃掉。
   // 写的是 triggers 表，正在跑的 scheduler 每秒 listTriggers 一次，所以加/停/删**立刻生效**。
   runTriggerCommand({text,knowledge,emit});
   return;
  }
  if(cmd==='/new'||cmd==='/新会话'){
   // ★ 真的开新会话，而不是让用户自己去重启。
   // 用户实测：`/new` 只打印一句"用 xxx 重启"，而他当时正因为会话起不来卡着——
   // 等于让他去重启一个起不来的东西。
   // 旧会话的**日志不删**（长期记忆、脑库、任务台账统统不动）。
   const previous=sessionId;
   await kernel.closeAgent(sessionId);
   sessionId=`shen-${Date.now().toString(36)}`;
   saveConfig({sessionId});
   // 换了会话就是换了一轮上下文：这些是上一个会话的渲染/转发状态，别带过来
   usage=null;turnError='';relayTurnToWechat=null;
   announcedTasks.clear();      // 新会话没播报过任何任务
   await mountFrontendAgent({resume:false});
   emit(t('cli.handle-command.started-new-session-session-id', {sessionId: `${sessionId}`}));
   emit(t('cli.handle-command.log-session-previous-retained', {previous: `${previous}`}));
   return;
  }
  // ★ 插件命令：`/hello 世界`、`/wechat status` ……
  //   和 `a2p2a <名字> …` 是**同一条路**（插件注册一次，两边都能用）。
  const pluginOwned=hostRef.commands().find(row=>row.name===String(cmd).replace(/^\//,''));
  if(pluginOwned){
   await runPluginCliCommand(pluginOwned,rest,emit);
   return;
  }
  if(cmd==='/wechat'){
   // 微信是插件（connector-wechat）：插件没启用就是没有这条命令。
   // **不许**偷偷回退到旧的内置微信代码 —— 那样就有两条真相、两个发货口。
   if(!hostRef.list().some(row=>row.id==='connector-wechat')){
    emit(t('cli.plugins-command.not-installed',{id:'connector-wechat'})+'\n');
    return;
   }
   emit(t('cli.main.we-chat-provided-by-connector'));
   emit(t('cli.handle-command.enable-plugins-enable-connector'));
   emit(t('cli.handle-command.then-run-wechat-login'));
   return;
  }
  emit(t('cli.handle-command.unknown-command-cmd-run', {cmd: `${cmd}`}));
 }

 if(!stopping&&mode==='channel'){
  // A pending promise by itself does not keep Node alive. Keep the process
  // resident even with no connector handles (for example --headless).
  const keepAlive=setInterval(()=>{},60_000);
  try{await quit.promise;}
  finally{clearInterval(keepAlive);}
 }else if(!stopping&&oneShot){
  await turn(args.join(' '));
 }else if(!stopping){
  const terminal=openTerminal();
  if(terminal&&!terminal.listeners('SIGINT').includes(requestStop))terminal.on('SIGINT',requestStop);
  terminal?.once('close',requestStop);
  try{
   while(!stopping){
    const raw=terminal?await terminal.question(`${paint.user(ICON.user)} `,{signal:inputStop.signal}):await nextLine();
    if(raw===null||stopping)break;
    const text=raw.trim();if(!text)continue;
    if(text==='/exit'||text==='/quit')break;
    if(text.startsWith('/'))await handleCommand(text);
    else await turn(text);
    if(!stopping)ensureInputAlive();
   }
  }catch(error){
   if(!stopping||error.name!=='AbortError')throw error;
  }finally{
   terminal?.removeListener('close',requestStop);
   terminal?.close();
   pipedReader?.close();
  }
 }
 requestStop();
 // 退出：不能因为后端卡住就永远不退。等一小会儿，然后把还没跑完的任务标清楚。
 const EXIT_WAIT_MS=15000;
 let waitTimer=null;
 const finished=await Promise.race([
  dispatcher.waitAll().then(()=>true),
  new Promise(resolve=>{waitTimer=setTimeout(()=>resolve(false),EXIT_WAIT_MS);}),
 ]);
 if(waitTimer)clearTimeout(waitTimer);
 if(!finished){
   // ★ r62：走 listActiveTasks（状态筛进 SQL）。以前 listTasks({limit:200}) 是先分页再筛，
   //   历史够 200 条时更早的活跃任务取不到 → 退出时这些任务永远停在 running。
   const stuck=knowledge.listActiveTasks({statuses:['running','pending'],limit:0});
  for(const task of stuck){
   knowledge.updateTask(task.id,{status:'blocked',missing:'进程退出时这个活还没跑完；下次继续时接着做。'});
   if(task.driver)dispatcher.abortDriverTask(task.id);
  }
  process.stdout.write(t('cli.main.arg1-unfinished-backend-tasks', {arg1: `${stuck.length}`}));
 }
 // 插件侧收尾：常驻件 → 界面/通道 → 摘所有插件（界面端口、通道长轮询都得放掉）
 await shutdownPlugins();
 try{offWechatRelay?.();}catch{}
 await kernel.close();
 await finishShutdown();

 async function finishShutdown(){
 process.off('SIGINT',requestStop);
 rl?.close();
 pipedReader?.close();
 // 关键：先让 stdout 排空再退出，否则管道下的输出会被截断
 await new Promise(resolve=>{
  if(!process.stdout.writableLength)return resolve();
  process.stdout.write('',()=>resolve());
  setTimeout(resolve,1000).unref?.();
 });
 process.exitCode=0;
 // 兜底：万一还有残留句柄（MCP 子进程、通道长轮询）不肯走，短暂等待后强制退出
 const EXIT_GRACE_MS=2000;
 // ★ 兜底等待：原来是 500ms 硬切 —— 大库 checkpoint 要上百毫秒，机器一忙就被切在前面，
 //   等于 checkpoint 白做（改进清单 #10）。现在给 2s，并且真退不掉时**先报出还挂着的
 //   句柄类型/数量**（src/exit-guard.mjs），别再让人猜是哪不放手。退出码语义一个字节不变。
 armExitWatchdog({graceMs:EXIT_GRACE_MS,code:process.exitCode??0});
 }
}
main().then(()=>rl?.close()).catch(error=>{
 process.stderr.write(t('cli.main.error-arg1', {arg1: `${error.message}`}));
 process.exitCode=1;
 // 出错路径也要收尾：插件的子进程/界面/通道会吊住事件循环，不收尾 CLI 就挂住不退出
 const finish=()=>process.exit(process.exitCode??1);
 if(!globalShutdown)return finish();
 Promise.resolve().then(()=>globalShutdown()).catch(()=>{}).then(()=>{
  // 先把 stdout 排空再退，否则管道下的错误现场会被截断
  if(!process.stdout.writableLength)return finish();
  process.stdout.write('',()=>finish());
  setTimeout(finish,1000).unref?.();
 });
});
