import {t} from './i18n.mjs';
import {loadDsh,resolveDsh} from './dsh-loader.mjs';
import {join,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,readdirSync} from 'node:fs';
import {legacyMcpNames,loadMcpPlugin} from './mcp.mjs';
import {mcpRedactor} from './mcp-management.mjs';
import {redactMcpEvent,redactMcpChunk,McpPrivacyPersistence} from './mcp-privacy.mjs';
import {installMcpSlimmers} from './mcp-slim.mjs';
import {installModelRetry,classifyModelFailure,summarizeFailureSequence} from './model-retry.mjs';
import {CONFIG_DEFAULTS,loadConfig} from './config.mjs';

/**
 * pi-ai 的内置模型表（DSH 用的就是这一份）：model id → 真正的上下文窗口。
 *
 * ★ 为什么需要它（用户口径 2026-10-17："跟 DSH 完全对齐"）：
 *   pi-ai 只在 provider 名对得上时才查模型表；我们的路由名是用户起的（如 main），
 *   查不到就退回它自己的默认 262144 —— 而 deepseek-flash 表里是 **1000000**。
 *   以前我们还在登记表里写死 65536，等于把 1M 窗口砍成 64K，一轮截图就把上下文撑爆。
 * 做法：启动时读 pi-ai 的 data/*.json（读不到就算了，不挡启动），按 model id 取窗口；
 *   登记表里显式写了 contextWindow 的，仍然以登记表为准。
 */
let catalogWindowTable=null;
/**
 * pi-ai 模型表所在的目录（data/*.json）。
 * pi-ai 的 `exports` 不暴露 package.json，所以从它被谁引用（dsh-llm-pi-ai）往上找 node_modules，
 * 找不到就退回"从当前工作目录找"，再不行就用内置的已知值（最后兜底，保证 deepseek 系不退回 256K）。
 */
function piCatalogDir(){
 const candidates=[];
 try{
  const entry=resolveDsh('dsh-llm-pi-ai');
  let dir=dirname(entry);
  for(let depth=0;depth<8;depth+=1){
   candidates.push(join(dir,'@earendil-works','pi-ai','dist','providers','data'));
   const parent=dirname(dir);
   if(parent===dir)break;
   dir=parent;
  }
 }catch{/* 解析不到就走下面的候选 */ }
 if(!process.env.SHEN_DSH_ANCHOR)candidates.push(fileURLToPath(new URL('../vendor/kernel/node_modules/@earendil-works/pi-ai/dist/providers/data/',import.meta.url)));
 candidates.push(join(process.cwd(),'node_modules','@earendil-works','pi-ai','dist','providers','data'));
 for(const dir of candidates){
  try{if(readdirSync(dir).length)return dir;}catch{}
 }
 return '';
}
function catalogWindows(){
 if(catalogWindowTable)return catalogWindowTable;
 const table={};
 const dir=piCatalogDir();
 if(dir){
  try{
   for(const file of readdirSync(dir)){
    if(!file.endsWith('.json')||file.startsWith('.'))continue;
    let data;
    try{data=JSON.parse(readFileSync(join(dir,file),'utf8'));}catch{continue;}
    for(const group of Object.values(data||{})){
     if(!group||typeof group!=='object')continue;
     for(const [id,entry] of Object.entries(group)){
      const window=Number(entry?.contextWindow);
      if(entry&&window>0&&!table[id])table[id]=window;
     }
    }
   }
  }catch{/* 读不到：用下面的兜底 */}
 }
 // 兜底：pi-ai 表里我们产品支持的模型（读不到 data 目录时也不能退回 256K 把 1M 砍小）
 for(const [id,window] of Object.entries({['deepseek-flash']:1000000,['deepseek-v4-pro']:1000000})){
  if(!table[id])table[id]=window;
 }
 catalogWindowTable=table;
 return table;
}
/** 这个模型的真实窗口：登记表 > pi-ai 模型表 > 0（交给 pi-ai 默认）。 */
function windowOf(entry){
 const explicit=Number(entry?.contextWindow);
 if(explicit>0)return explicit;
 const model=String(entry?.model||'');
 return Number(catalogWindows()[model])||0;
}
/**
 * 思考档位路由名。**必须带命名空间**：以前是 `${id}-${effort}`，
 * 用户真有一个叫 `main-high` 的模型就撞车了（路由冲突 = 两个模型互相顶掉）。
 * 前缀 `shen~effort~` 普通模型 id 不会用；真撞上也不覆盖，加序号。
 */
export function effortRouteName(id,effort,takenRoutes=[]){
 const taken=new Set(takenRoutes);
 const base=`shen~effort~${String(id)}~${String(effort)}`.slice(0,64);
 let route=base;
 let index=1;
 while(taken.has(route))route=`${base}~${index++}`;
 return route;
}

function routeFromEntry(entry){ const contextWindow=windowOf(entry);
 return {route:entry.id,baseURL:entry.baseURL,model:entry.model,apiKeyEnv:entry.apiKeyEnv,vision:entry.vision,
  // 窗口：登记表显式写了就用它；否则用 pi-ai 模型表里的真实值（deepseek-flash = 1,000,000）；
  // 都拿不到才不传，让 pi-ai 用自己的默认 —— **绝不写死 65536**（那是自己把 1M 砍成 64K）。
  ...(contextWindow>0?{contextWindow}:{}),
  // 输出上限：登记表有值才覆盖，否则交给 pi-ai 用自己的默认（DEFAULT_MAX_TOKENS=32768）
  maxTokens:Number(entry.maxTokens)||null,
  // 每个模型可选覆盖两条超时（0 = 没填，交给 config.json 的 modelTimeouts）
  streamIdleTimeoutMs:Number(entry.streamIdleTimeoutMs)||0,timeoutMs:Number(entry.timeoutMs)||0,
  reasoning:entry.reasoningEffort||'',efforts:entry.reasoningEfforts};
}
// Capability lists describe known mappings. Explicit selections are added per
// provider below; an unknown capability never silently discards a user selection.
const LEGACY_EFFORT_MAP={off:null,minimal:'none',low:'low',medium:'medium',high:'high'};
export function effortMapFor(entry){
 const declared=entry?.reasoningEfforts;
 if(declared===false||declared===null)return {};
 if(declared&&typeof declared==='object')return {...declared};
 return {...LEGACY_EFFORT_MAP};
}
export function supportedEfforts(entry){
 return Object.keys(effortMapFor(entry));
}
/**
 * 有内容的声明表 = 我们**知道**这个模型支持哪些档位；null / 缺字段 / {} = 根本不知道。
 * ★ r88-fix2 的全部判据都在这一句里：
 *   「知道、但没这一档」→ 报错并列出可选项；「根本不知道」→ 按档位名直传（试一下）。
 */
export function declaresEffortTable(declared){
 return Boolean(declared)&&typeof declared==='object'&&!Array.isArray(declared)
  &&Object.keys(declared).length>0;
}

/**
 * 两条超时的唯一合并点：登记表（models.json 每个模型）> config.json 的 modelTimeouts > 代码里的 DEFAULTS。
 * ★ 为什么要有这一步（用户口径 2026-11-13）：dsh-llm-pi-ai 的 provider profile 里本来就有
 *   streamIdleTimeoutMs（默认 300000）和 timeoutMs（不传就吃 openai SDK 默认 600000），
 *   但深2 这一侧从来没传过 —— 等于全吃内核默认、用户改不动。
 *   schema（dsh-llm-pi-ai 的 Config.providers[*]）是**透传**的，所以只要在 providersFor 里带上就行。
 * ★ config.json 的**部分覆盖**也认：只写 streamIdleTimeoutMs 不会把 timeoutMs 弄丢；
 *   配置读不到、读坏了就退回代码里的 DEFAULTS —— 不能因为一条超时配置把内核起不来。
 * 拿不到正数就不传（让内核用它自己的默认），不做「传 0」这种会被 schema 拒绝的事。
 */
function configTimeouts(){
 const base=(CONFIG_DEFAULTS&&CONFIG_DEFAULTS.modelTimeouts)||{};
 try{
  const fromFile=loadConfig()?.modelTimeouts;
  return fromFile&&typeof fromFile==='object'?{...base,...fromFile}:{...base};
 }catch{return {...base};}
}
export function timeoutsFor(route={}){
 const defaults=configTimeouts();
 const pick=(value,fallback)=>(Number(value)>0?Number(value):(Number(fallback)>0?Number(fallback):0));
 const streamIdleTimeoutMs=pick(route.streamIdleTimeoutMs,defaults.streamIdleTimeoutMs);
 const timeoutMs=pick(route.timeoutMs,defaults.timeoutMs);
 return {...streamIdleTimeoutMs>0?{streamIdleTimeoutMs}:{},...timeoutMs>0?{timeoutMs}:{}};
}
export function providersFor(routes,onSkip=null){
 const providers={};
 for(const r of routes){
  // ★ r63：**结构上**不许产出没有 model 的 provider。
  //   事故现场（生产任务 #146）：思考档位变体按 id 去 baseRoutes 反查基座，找不到就退成 {}，
  //   于是 `models:[{id:undefined}]`，dsh-llm-pi-ai 的 schema 把整块配置拒掉：
  //   `invalid config: - $.providers.shen~effort~gpt62sol~off.models[0].id missing required value`
  //   —— 一条坏路由 = 这个进程里**所有**任务都起不来。所以在这里直接挡死，谁也别想交上来。
  if(!r||!String(r.route||'').trim()||!String(r.model||'').trim()){
   if(typeof onSkip==='function')onSkip(r||{});
   continue;
  }
  const efforts=effortMapFor({reasoningEfforts:r.efforts});
  const selected=String(r.reasoning||'').trim();
  if(selected&&selected!=='off'){
   if(r.efforts===false)throw new Error(t('runtime.providers-for.model-arg1-arg2-does', {arg1: `${r.route}`, arg2: `${r.model}`, selected: `${selected}`}));
   // ★ r88-fix2：把「显式档位」和「声明表校验」两种语义并到一起，三种情况各走各的：
   //   · 声明表存在、选的档位**不在**表里 → 拒绝，并把可选项全列出来（r63 的口径：
   //     "我知道你的能力、你没这一档" 不许静默降级、也不许瞎发一个上游必拒的值）。
   //   · 声明表存在、档位在表里 → 用表里的映射（如 minimal→none）；没有映射就按名直传。
   //   · 未声明（null / 缺字段 / {}）→ 按名直传（r88-fix 的新能力："我根本不知道"，试一下）。
   if(declaresEffortTable(r.efforts)&&!Object.hasOwn(efforts,selected)){
    throw new Error(t('runtime.providers-for.model-arg1-arg2-does.2', {arg1: `${r.route}`, arg2: `${r.model}`, selected: `${selected}`})
     +t('runtime.providers-for.level-declared-capabilities-available', {arg1: `${Object.keys(efforts).join(' / ')}`}));
   }
   // Preserve declared wire mappings; otherwise send the explicit level by name.
   if(!r.efforts||!Object.hasOwn(efforts,selected)||efforts[selected]==null)efforts[selected]=selected;
   if(!Object.hasOwn(efforts,'off'))efforts.off=null;
  }
  // pi-ai represents off-only models with false, not a map containing just off.
  const capability=Object.keys(efforts).some(level=>level!=='off')?efforts:false;
  providers[r.route]={api:'openai-completions',apiKeyEnv:r.apiKeyEnv,baseURL:r.baseURL,

   models:[{id:r.model,contextWindow:r.contextWindow,
     ...(typeof r.vision==='boolean'?{input:r.vision?['text','image']:['text']}:{}),
    // 关键：模型必须声明支持哪些思考档位，否则适配器会直接拒：
    //   does not support reasoning effort "high"
    ...(r.efforts!==undefined||r.reasoning?{reasoningEfforts:capability}:{})}],
   // 登记表没写上限就不传：让 pi-ai 用它原版的 DEFAULT_MAX_TOKENS（32768），
   // 不要拿我们自己的数字把上游默认覆盖掉。
   // 两条超时（登记表覆盖 > config.json 默认）：不从这里带上，内核就永远用 300000/600000。
   ...timeoutsFor(r),
   ...(Number(r.maxTokens)>0?{defaultMaxTokens:Number(r.maxTokens)}:{}),
   ...r.reasoning?{reasoning:r.reasoning}:{}};
 }
 return providers;
}

/**
 * 一个进程一个内核（Cordis 上下文），前端与所有后端共享它。
 * 支持登记多个模型：每个模型一条 provider 路由（路由名 = 模型 id）。
 * 传 `models` 用多模型；传 `model`+`baseURL` 走单模型兼容模式（路由名 shen）。
 */
export async function createKernel({models,model,baseURL,apiKeyEnv='SHEN_API_KEY',home,persona='你是深。',mcpServers=[],web,browser,compactAtRatio=0.75,mcpSlim,permissionGuard=null,guestModelKeys=null,liveModels=null,modelRetry:retryOptions,onEvent=()=>{}}={}){

 if(permissionGuard?.role==='guest'){web=null;mcpServers=[];}
 let routes;
 if(Array.isArray(models)&&models.length)routes=models.map(routeFromEntry);
 else{
  if(!model||!baseURL)throw new Error(t('runtime.create-kernel.configure-model-name-endpoint'));
  // 单模型兼容模式：同样不写死窗口/输出上限，交给 pi-ai 的模型表（与 DSH 一致）
  routes=[{route:'shen',baseURL,model,apiKeyEnv}];
 }
 const defaultRoute=routes[0];
 const {Context}=await loadDsh('cordis');
 const ctx=new Context();
 const fibers=[];
 let piFiber=null;
 const notify=event=>{try{onEvent(event);}catch{}};
 try{
  if(permissionGuard?.role==='guest'&&guestModelKeys){
   // Resolve only this guest's configured credentials; do not populate process.env.
   const {DSH_LAUNCH_ENVIRONMENT_KEY,createLaunchEnvironmentSnapshot}=await loadDsh('dsh-launch-environment');
   ctx.provide(DSH_LAUNCH_ENVIRONMENT_KEY,createLaunchEnvironmentSnapshot([{source:'process',values:guestModelKeys}]));
  }
  for(const name of ['cordis-plugin-timer','dsh-llm','dsh-session','dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-agent','dsh-agent-loop']){
   const mod=await loadDsh(name);
   fibers.push(ctx.plugin(mod.default||mod,name==='dsh-system-prompt'
    ?{includeHarnessIdentity:false,includeRuntimeContext:false,personaPrefix:persona}
    :name==='dsh-agent-loop'?{agents:[]}:{}));
  }
  // ★ 自我修理：模型调用失败的分级重试（见 src/model-retry.mjs）。
  //   挂点用内核自己的 agent/request-error waterfall —— 重试在**同一个打开的轮次里**重跑那一步，
  //   不会重复提交用户消息。内核自带的 dsh-llm-retry 只有一个 provider 一条指数曲线，
  //   表达不了用户要的两档（2/4/8 与 10/30/60），所以这里只复用挂点、分级自己做。
  //   必须在 dsh-agent-loop 之后挂（事件由它声明）。
  const modelRetry=installModelRetry(ctx,{
   ...loadConfig(home).modelRetry,
   ...(retryOptions||{}),
   onRetry:info=>{
    notify({type:'model-retry',...info});
    retryOptions?.onRetry?.(info);
   },
   onGiveUp:info=>{
    notify({type:'model-retry-given-up',...info});
    retryOptions?.onGiveUp?.(info);
   },
  });
  fibers.push(modelRetry.fiber);
  await modelRetry.fiber;
  // DSH provides page fetch only; search is owned by the plugin host.
  if(web&&web.fetch!==false){
   try{
    const webService=await loadDsh('dsh-web');
    fibers.push(ctx.plugin(webService.default||webService));
   }catch(error){notify({type:'warning',message:`Web service unavailable: ${error.message}`});}
   if(web.fetch!==false){
    try{
     const fetcher=await loadDsh('dsh-web-fetch-http');
     fibers.push(ctx.plugin(fetcher.default||fetcher,web.fetchConfig||{}));
    }catch(error){notify({type:'warning',message:`Web fetch unavailable: ${error.message}`});}
   }
   try{
    const webTools=await loadDsh('dsh-tool-web');
    fibers.push(ctx.plugin(webTools.default||webTools,{fetch:true,...(web.toolConfig||{}),search:false}));
   }catch(error){notify({type:'warning',message:`Web tools unavailable: ${error.message}`});}
  }

  if(home){
   const persistence=await loadDsh('dsh-session-persistence-jsonl');
   fibers.push(ctx.plugin(McpPrivacyPersistence(persistence.default||persistence),{root:join(home,'sessions'),compression:'none'}));
  }
  let attachmentStore=null;
  if(home){
   try{
    const attachment=await loadDsh('dsh-attachment-local');
    attachmentStore=ctx.plugin(attachment.default||attachment,{dshHome:home});
    await attachmentStore;
   }catch(error){notify({type:'warning',message:`Image attachments unavailable: ${error.message}`});}
  }
  for(const name of ['dsh-jobs-local','dsh-token-meter']){
   try{const mod=await loadDsh(name);fibers.push(ctx.plugin(mod.default||mod));}
   catch(error){notify({type:'warning',message:`${name} not loaded: ${error.message}`});}
  }
  // 最小 logger：很多 DSH 插件用 ctx.logger.warn 报告"我出错了但继续跑"。
  // 没有 logger，这些错误就**彻底消失**——我们查压缩查了半天就是这个原因。
  try{
   const loggerPlugin={
    name:'shen-logger',
    apply(loggerCtx){
     const make=level=>(...args)=>{
      const text=args.map(value=>typeof value==='string'?value:(()=>{try{return JSON.stringify(value);}catch{return String(value);}})()).join(' ');
      notify({type:'log',level,message:text});
     };
     loggerCtx.provide?.('logger',{info:make('info'),warn:make('warn'),error:make('error'),debug:make('debug')});
    },
   };
   fibers.push(ctx.plugin(loggerPlugin));
  }catch(error){notify({type:'warning',message:`Logger unavailable: ${error.message}`});}

  /**
   * r33/R5：自动压缩必须**看得见**（否则等于黑箱）。
   *
   * ★ 注册顺序有讲究，必须在 dsh-compaction-basic **之前**：溢出那一刻，插件自己的
   *   `agent/request-error` 处理完直接返回 {kind:'retry'}，**不会再往下走 chain**，
   *   排在它后面的监听器永远看不到那次失败 ⇒ 触发原因就无从判断。
   * 记的东西：会话 id（前后端一眼分得开）、触发原因（阈值 / 溢出恢复）、压缩前后估算 token 与条数。
   */
  const compactTrace=new Map();
  const overflowSessions=new Set();
  const measureNow=session=>{
   try{
    const meter=ctx.get('tokenMeter');
    const measured=meter?.measure(session);
    return {tokens:Number(measured?.totalTokens)||0,nodes:Array.isArray(measured?.nodes)?measured.nodes.length:0};
   }catch{return {tokens:0,nodes:0};}
  };
  try{
   ctx.on('agent/request-error',(payload,next)=>{
    if(String(payload?.failure?.code||'')==='CONTEXT_WINDOW_EXCEEDED'){
     const sessionId=String(payload?.agent?.session?.id||'');
     if(sessionId)overflowSessions.add(sessionId);
    }
    return next();
   });
   ctx.on('session/event',(session,event)=>{
    const sessionId=String(session?.id||'');
    if(!sessionId)return;
    if(event?.type==='compaction/start'){
     const trigger=overflowSessions.delete(sessionId)?'溢出恢复':'阈值';
     compactTrace.set(sessionId,{trigger,before:measureNow(session)});
     return;
    }
    if(event?.type!=='compaction/end')return;
    const trace=compactTrace.get(sessionId);
    compactTrace.delete(sessionId);
    const before=trace?.before||{tokens:0,nodes:0};
    const after=measureNow(session);
    const failed=Boolean(event?.data?.error);
    const trigger=trace?.trigger||'阈值';
    // 终端一行（bin/shen.mjs 的 warning 渲染器）+ 一条给前端/看板的 bus 事件
    notify({type:'warning',message:`Automatic compaction (${trigger}）${failed?"failed":"complete"}: session ${sessionId}; estimated ${before.tokens} → ${after.tokens} token（${before.nodes} → ${after.nodes} entries)`});
    notify({type:'compaction',sessionId,trigger,failed,before,after,
     savedTokens:Math.max(0,before.tokens-after.tokens)});
   });
  }catch(error){notify({type:'warning',message:`Compaction monitoring unavailable: ${error.message}`});}

  // 压缩：**默认自动**（用户 r33 拍板：开自动压缩）。
  // ★ 以前是 `{auto:false}`：连插件自带的"溢出后压缩重试"也一起关掉了（那段恢复只在
  //   `if (this.config.auto)` 里注册），于是后端任务一撞 CONTEXT_WINDOW_EXCEEDED 就是
  //   结构性死刑（#91 正是这样死的），而 /compact 只作用于用户**当前那个**会话，
  //   没人能压后端任务那个会话。现在默认开：每步前按压力压（阈值 0.8）+ 上游报溢出时压一次再重试。
  // 后退开关：SHEN_NO_AUTO_COMPACT=1（= 回到 r33 以前：只能手动 /compact）。
  // 注：插件**没有**"只给后端会话开"的口子（配置项里没有按 session/agent 过滤），
  //   所以这是全局开关 —— 前端那一轮也会自动压缩；不想这样就设 SHEN_NO_AUTO_COMPACT=1。
  // tool-result-pruner / dsh-command-compact 照旧：压缩时先削超大工具结果，手动 /compact 仍然可用。
  const autoCompaction=!['1','true','yes','on'].includes(String(process.env.SHEN_NO_AUTO_COMPACT??'').trim().toLowerCase());
  try{const mod=await loadDsh('dsh-compaction-basic');fibers.push(ctx.plugin(mod.default||mod,{auto:autoCompaction}));}
  catch(error){notify({type:'warning',message:`dsh-compaction-basic unavailable: ${error.message}`});}
  for(const name of ['dsh-compaction-tool-result-pruner','dsh-command-compact']){
   try{const mod=await loadDsh(name);fibers.push(ctx.plugin(mod.default||mod));}
   catch(error){notify({type:'warning',message:`${name} not loaded: ${error.message}`});}
  }
  const pi=await loadDsh('dsh-llm-pi-ai');
  // 窗口表：路由 → contextWindow（自动压缩没了，但压力提示还要用）
  const windows=new Map((models||[]).map(item=>[item.id,windowOf(item)]));
  // 建议线：只用于**提示**"该 /compact 了"，绝不自己压。
  // 压缩什么时候做由用户决定（口径 2026-10-30）；SHEN_COMPACT_AT 改的是这条提示线。
  const adviseCompactAt=Number.isFinite(Number(compactAtRatio))?Number(compactAtRatio):0.75;
  let baseRoutes=routes;
 // 真正交给适配器的那份 providers（route → profile）：kernel.modelTimeouts() 读它，
 // 验收时才能贴出「实际生效的值」，而不是贴源码。
 let appliedProviders={};
  // 思考档位变体：key `${id}::${effort}` → {route, base:{route,model}}
  // ★ r63：以前 value 只是一个路由名，基座靠 `baseRoutes.find(item=>item.route===id)` 反查，
  //   反查不到就 `|| {}` —— 生成一条没有 model 的 provider（生产任务 #146 就是这么死的）。
  //   现在两头都堵：变体里**存下基座快照**（诊断用、也证明当时是谁），routeSet 里**跳过**坏变体。
  const variants=new Map();
  const warnedRoutes=new Set();
  const warnRouteOnce=(key,message)=>{
   if(warnedRoutes.has(key))return;
   warnedRoutes.add(key);
   notify({type:'warning',message});
  };
  const routeSet=()=>{
   const all=[...baseRoutes];
   const available=baseRoutes.map(item=>item.route).join(' / ')||t('runtime.available.none');
   for(const [key,variant] of variants){
    const [id,effort]=key.split('::');
    const base=baseRoutes.find(item=>item.route===id);
    // ★ 兜底（必须）：基座找不到 / 没有 model 名时**不生成这条变体**，只记一条 warning。
    //   绝不许"少一条路由"变成"一条空 model 的 provider"。
    if(!base||!String(base.model||'').trim()){
     warnRouteOnce(key,`Reasoning effort "${id} / ${effort}" could not be added: the base model is missing from the kernel routing table`
      +` (loaded: ${available}). This variant was skipped to avoid a provider with no model. `
      +"If the requested effort is needed for this task, Shen reports an error instead of silently falling back.");
     continue;
    }
    all.push({...base,route:variant.route,reasoning:effort});
   }
   return all;
  };

  /**
   * 思考档位路由名（带命名空间，见模块顶部 effortRouteName）：
   * 传当前基础路由当"已占用"，撞上就加序号，绝不覆盖用户的模型。
   */
  function effortRouteNameFor(id,effort){
   return effortRouteName(id,effort,baseRoutes.map(item=>item.route));
  }
  /** 一条路由的实际窗口：显式值 > pi-ai 模型表 > 0。 */
  function routeWindow(route){
   const explicit=Number(route?.contextWindow);
   if(explicit>0)return explicit;
   return Number(catalogWindows()[String(route?.model||'')])||0;
  }
  /**
   * 窗口表按**当前所有路由**建（含思考档位变体）——以前只按基础模型 id 建，
   * 于是档位路由查不到窗口 → 压力提示与压缩判断直接失效（用户实测：撑爆上下文）。
   * 每次 mountModels（含热加载）都重建，窗口不会停在旧值。
   */
  function rebuildWindows(){
   windows.clear();
   for(const route of routeSet())windows.set(route.route,routeWindow(route));
  }
  async function mountModels(next){
   baseRoutes=next;
   rebuildWindows();
   if(piFiber){try{await piFiber.dispose();}catch{}piFiber=null;}
   // routeSet 已经过滤过坏变体；providersFor 里还有一道同样的闸（双保险，绝不放坏配置进内核）。
   const providerDict=providersFor(routeSet(),skipped=>{
    warnRouteOnce(`skip:${skipped?.route||''}`,
     `Route "${skipped?.route||'?'}" has no model name and was excluded from providers because otherwise the kernel would reject the entire configuration and no tasks could start.`);
   });
   appliedProviders=providerDict;
   piFiber=ctx.plugin(pi,{providers:providerDict});
   await piFiber;
  }
  await mountModels(routes);
  /**
   * 基座在哪？找不到就按**现读的登记表**补一次热加载（r63 的根因修在这里）。
   *
   * ★ 为什么内核会没有它（用户环境实测时间线）：进程 10:01 启动时 models.json 只有 3 个模型
   *   （main/gpt61/astra），12:07 有人在**进程外**把文件换成 6 个（新增 gpt62sol），
   *   这一进程的 baseRoutes 还是启动快照；而 dispatch 的 resolveBackendModel 每次都**现读文件**。
   *   于是"entry 有、baseRoutes 没有"→ 变体反查基座失败 → 空 provider（任务 #146 的 invalid config）。
   *   修法：要挂档位变体之前，先用 liveModels() 现读一次把 baseRoutes 刷新，再判有没有。
   */
  async function ensureBaseRoute(entry){
   const id=String(entry?.id||'');
   const found=()=>{
    const base=baseRoutes.find(item=>item.route===id);
    return base&&String(base.model||'').trim()?base:null;
   };
   const current=found();
   if(current)return current;
   if(typeof liveModels!=='function')return null; // 没有现读钩子（单测/老调用）：交给调用方明确报错
   try{
    const next=liveModels();
    if(!Array.isArray(next)||!next.length)return null;
    const fresh=next.map(routeFromEntry);
    if(!fresh.some(item=>item.route===id))return null; // 登记表里真没有 → 不做无意义的热加载
    notify({type:'warning',message:`Model "${id}" is missing from the kernel routing table. The kernel uses a startup snapshot; re-reading the current registry and hot-reloading the kernel.`});
    await mountModels(fresh);
   }catch(error){
    notify({type:'warning',message:`Could not refresh the model registry (model "${id}」）：${error.message}`});
    return null;
   }
   return found();
  }
  /**
   * 同一个模型换不同思考强度：挂一条变体路由，互不影响。
   * ★ r63「失败要响」：模型不支持这一档、或者基座根本不在内核里，都**明确抛错**，
   *   绝不静默退回默认档 —— 那等于用户以为开了深思，其实没开
   *   （以前 minimal 对 GPT 系就是这种假开关：真发出去的是被 400 拒掉的 'none'）。
   */
  async function ensureEffort(entry,effort){
   const id=String(entry?.id||'');
   const selected=String(effort||entry.reasoningEffort||'off').trim();
   if(selected!=='off'&&entry.reasoningEfforts===false){
    throw new Error(t('runtime.providers-for.model-arg1-arg2-does', {arg1: `${entry.label||id}`, arg2: `${entry.model||id}`, selected: `${selected}`}));
   }
   if(!effort||effort===(entry.reasoningEffort||'')){
    // ★ r63 顺带补的同类病：**不带档位**时也要确认基座在内核里。
    //   以前那条路直接 return entry.id —— 内核是旧快照时这条路由根本不存在，
    //   createAgent 不校验路由名（实测：照收），要等真发请求才炸成"没有这个 provider"，
    //   报错点离病根十万八千里。这里改成：先按现读登记表补热加载，补不上就**留一条 warning**。
    //   （不抛错：老调用方/单测会传内核里没有的 modelEntry，抛错会改掉既有语义。）
    if(!(await ensureBaseRoute(entry))){
     notify({type:'warning',message:t('runtime.ensure-effort.model-id-kernel-routing', {id: `${id}`})
      +t('runtime.ensure-effort.arg1-session-uses-entry', {arg1: `${baseRoutes.map(item=>item.route).join(' / ')||t('runtime.available.none')}`})
      +t('runtime.ensure-effort.will-report-missing-provider')});
    }
    return id;
   }

   // ★ r88-fix2：同一个判据在**前面**再判一次，理由不只是报错好听：
   //   providersFor 是在 mountModels() 里跑的，而 variants.set 在那之前就已经登记了 ——
   //   等到那时才炸，routeSet() 里会留一条半成品档位路由（r63 明确要求"报错时不许留半成品"）。
   //   只有"显式选了、模型又声明过能力表、表里没有这一档"才走这里；
   //   未声明能力（null / 缺字段 / {}）的模型照旧按名直传。
   if(declaresEffortTable(entry?.reasoningEfforts)&&!Object.hasOwn(entry.reasoningEfforts,selected)){
    throw new Error(t('runtime.providers-for.model-arg1-arg2-does.2', {arg1: `${entry.label||id}`, arg2: `${entry.model||id}`, selected: `${selected}`})
     +t('runtime.providers-for.level-declared-capabilities-available', {arg1: `${Object.keys(entry.reasoningEfforts).join(' / ')}`})
     +t('runtime.ensure-effort.passing-effort-through-by'));
   }
   const key=`${id}::${effort}`;
   const base=await ensureBaseRoute(entry);
   if(!base){
    throw new Error(t('runtime.ensure-effort.model-id-kernel-routing', {id: `${id}`})
     +t('runtime.ensure-effort.arg1-so-reasoning-effort', {arg1: `${baseRoutes.map(item=>item.route).join(' / ')||t('runtime.available.none')}`, effort: `${effort}`})
     +t('runtime.ensure-effort.model-registered-but-loaded'));
   }
   const existing=variants.get(key);
   if(!existing||existing.base?.model!==base.model){
    variants.set(key,{route:effortRouteNameFor(id,effort),base:{route:base.route,model:base.model}});
    await mountModels(baseRoutes);
   }
   return variants.get(key).route;
  }

  // ★ MCP 瘦身必须赶在服务器 mount **之前**装上：
  //   内置桌面 MCP 的 32 个工具原样挂上是 ~116K 字符（≈29K token）/ 每次请求，
  //   它的 server instructions 还有 5.3K 字符直接进系统提示词。
  //   投影只改"描述有多长"，参数名/类型/必填/枚举一个不动（见 src/mcp-slim.mjs）。
  const slimmer=installMcpSlimmers(ctx,{
   enabled:mcpSlim?.enabled!==false,
   descriptionChars:Number(mcpSlim?.descriptionChars)||120,
   propertyChars:Number(mcpSlim?.propertyChars)||40,
   instructionChars:Number.isFinite(Number(mcpSlim?.instructionChars))?Number(mcpSlim.instructionChars):300,
   // ★ 用户口径（2026-11-01）：单个工具的 schema ≤3000 字节，砍掉的部分靠 mcp_tool_detail 按需查。
   //   home 决定完整版落盘在哪（<home>/mcp-full/），trimFile 决定"模型的裁减判断"从哪读。
   home,
   trimFile:String(mcpSlim?.trimFile||''),
   maxToolBytes:Number(mcpSlim?.maxToolBytes)||3000,
   onNote:message=>notify({type:'warning',message}),
  });
  const mcpStates=new Map(), mcpConnections=new Map(), mcpFibers=new Map();
  const reservedToolNames=new Set(), mcpNameClaims=new Map();
  async function mountMcp(server,{managed=false}={}){
   const {serverName:name}=server;
   const transport=server.transport==='http'?'streamable-http':server.transport??'stdio';
   const redact=mcpRedactor(server);
   const started=performance.now();
   const report=status=>{
    if(status.reason)status={...status,reason:redact(status.reason)};
    mcpStates.set(name,{serverName:name,transport,...status});
    if(status.state==='connected')notify({type:'warning',message:t('runtime.mcp.connected',{name:redact(name)})});
   };
   report({state:'connecting'});
   try{
    const {mcpBridge}=await loadMcpPlugin();
    const fiber=ctx.plugin(mcpBridge({report,reserved:reservedToolNames,claims:mcpNameClaims,
     log:text=>{const message=redact(text);notify({type:'log',level:'warn',message});notify({type:'warning',message});},
     onConnection:connection=>mcpConnections.set(name,connection)}),{...server,transport,legacyNames:!!server[legacyMcpNames],forceDiscovery:managed});
    fibers.push(fiber);
    mcpFibers.set(name,fiber);
    await fiber;
   }catch(error){
    const message=redact(error.message);
    report({state:'unavailable',reason:message});
    notify({type:'warning',message:t('runtime.mcp.not-loaded',{name:redact(name),message})});
   }
   return {...mcpStates.get(name),tools:mcpConnections.get(name)?.toolNames()??[],elapsedMs:Math.round(performance.now()-started)};
  }
  async function unmountMcp(name){
   const fiber=mcpFibers.get(name);
   if(fiber){
    await fiber.dispose();
    mcpFibers.delete(name);
    const index=fibers.indexOf(fiber);
    if(index>=0)fibers.splice(index,1);
   }
   mcpConnections.delete(name);
   mcpStates.delete(name);
   for(const [toolName,owner] of mcpNameClaims)if(owner.startsWith(name+'\0'))mcpNameClaims.delete(toolName);
  }
  // Mount compatibility adapters first so external aliases cannot take their names.
  for(const server of [...mcpServers].sort((a,b)=>Number(!!b[legacyMcpNames])-Number(!!a[legacyMcpNames])))await mountMcp(server);
  await new Promise(resolve=>setImmediate(resolve));
  const {PERSONA_PREFIX_SECTION}=await loadDsh('dsh-system-prompt');
  const llm=await loadDsh('dsh-llm');
  ctx.on('agent/assistant-stream',({frame})=>{
   if(frame.type==='chunk')notify({type:'stream',chunk:redactMcpChunk(frame)});
  });
  ctx.on('session/event',(session,event)=>notify({type:'session',sessionId:session?.id,event:redactMcpEvent(event)}));
  ctx.on('agent/error',payload=>notify({type:'error',message:payload?.error?.message||String(payload?.error||t('runtime.create-kernel.unknown-error')),code:payload?.error?.code}));

     const imageType=path=>({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif'})[extname(String(path||'')).toLowerCase()]||'';
   const userMessage=async(text,images=[],source={kind:'user'})=>{
    const content=[{type:'text',text:String(text??'')}];
    for(const image of Array.isArray(images)?images:[]){
     const file=String(image?.path||image?.file||'').trim();
     const mediaType=String(image?.mediaType||imageType(file));
     if(!file||!mediaType)throw new Error(t('runtime.user-message.cannot-attach-image-path'));
     if(!attachmentStore)throw new Error(t('runtime.user-message.cannot-attach-image-dsh'));
     const ref=await ctx.attachments.saveImage({data:readFileSync(file),mediaType,name:String(image?.name||'').trim()||undefined});
     content.push({type:'image',attachment:ref});
    }
    return llm.createUserMessage({content,source});
   };
   const agents=new Map();
  async function createAgent({sessionId,cwd=process.cwd(),persona:override,tools=[],sections=[],resume=false,meta={},route,modelName,modelEntry,effort,guestToolContext}={}){
   if(permissionGuard)cwd=permissionGuard.scoped(cwd);
   let finalRoute=route||defaultRoute.route;
   let finalModel=modelName||defaultRoute.model;
   if(modelEntry){
    finalRoute=await ensureEffort(modelEntry,effort);
    finalModel=modelEntry.model;
   }
   // DSH scope-local tools shadow globals. Reserve their original names and
   // move only an external MCP alias when a new agent would shadow it.
   const count=reservedToolNames.size;
   for(const tool of tools)reservedToolNames.add(tool.name);
   if(reservedToolNames.size!==count)for(const connection of mcpConnections.values())connection.avoidConflicts();
   const setup=agentCtx=>{
    if(override)agentCtx.systemPrompt.section({name:PERSONA_PREFIX_SECTION,order:0,text:override});
    for(const section of sections)agentCtx.systemPrompt.section(section);
    for(const tool of tools){
     const admitted=permissionGuard?permissionGuard.guardTool(tool,{cwd,...guestToolContext}):tool;
     if(admitted)agentCtx.tools.register(admitted);
    }
   };
   const agentOptions={provider:finalRoute,model:finalModel};
   let handle=null;
   let resumeError=null;
   if(resume){
    try{handle=await ctx.agents.resume({resumeSessionId:sessionId,agentOptions,setup,meta:{cwd,...meta}});}
    catch(error){resumeError=error;handle=null;}
    // resume 也可能"既没抛错也没恢复成"（返回空），一样要算失败，不然会被误当成"没这个会话"
    if(!handle&&!resumeError)resumeError=new Error(t('runtime.create-agent.resume-returned-no-agent'));
   }
   if(!handle){
    try{
     handle=await ctx.agents.create({sessionId,meta:{cwd,...meta},agentOptions,setup});
    }catch(error){
     // ★ 不要把 resume 的真实错误吞掉。
     // 踩过的坑：用户启动时只看到一句 `session "shen-xxx" already exists`，
     // 完全查不出原因——因为 resume 失败被 catch 掉了，接着 create 撞上
     // 「磁盘上已经有这个日志」，而**那句"已存在"只是第二现场**。
     if(resumeError){
      const why=String(resumeError?.message||resumeError);
      const also=String(error?.message||error);
      throw new Error(
       t('runtime.create-agent.could-resume-session-session-id', {sessionId: `${sessionId}`, why: `${why}`})+
       t('runtime.create-agent.creating-fresh-session-also', {also: `${also}`})+
       t('runtime.create-agent.use-shen-new-add')+
       t('runtime.create-agent.old-session-logs-still'),
      );
     }
     throw error;
    }
   }
   agents.set(sessionId,handle);
   return handle;
  }
  let closed=false;
  return {
   kernel:'@deepseek-ai/dsh-agent-loop',
   ctx,
   createAgent,
   /** 自我修理：某个会话用掉了几次自动重试（0 = 一次没触发，说明链路是干净的）。 */
   modelRetryStats:sessionId=>modelRetry.stats(sessionId),
   /** 这次失败该不该重试（纯函数，给 dispatch 写备注用）。 */
   classifyModelFailure,
   /** MCP 瘦身的实测数字（工具 schema + server instructions 的省下量）。 */
   mcpStatus:()=>[...mcpStates.values()].map(status=>({...status,toolCount:mcpConnections.get(status.serverName)?.toolNames().length??0})),
   ...(permissionGuard?.role==='guest'?{}:{
    mountManagedMcp:server=>mountMcp(server,{managed:true}),
    unmountManagedMcp:unmountMcp,
   }),
   mcpSlim:()=>({...slimmer.stats,saved:slimmer.stats.before-slimmer.stats.after,summary:slimmer.summary()}),
   /**
    * 这次真正交给适配器的**路由清单**（含思考档位变体）。
    * 验收用：每一条都必须有 model（r63 的事故就是这里出现了一条 model 为空的变体）。
    */
   routes:()=>routeSet().map(route=>({route:String(route.route||''),model:String(route.model||''),reasoning:String(route.reasoning||'')})),
   /** 这次真正交给模型适配器的两条超时（route → {streamIdleTimeoutMs,timeoutMs}）。 */
   modelTimeouts:()=>Object.fromEntries(Object.entries(appliedProviders).map(([route,profile])=>[route,{
    streamIdleTimeoutMs:Number(profile?.streamIdleTimeoutMs)||0,
    timeoutMs:Number(profile?.timeoutMs)||0,
   }])),
   /** 有没有挂上真正的搜索提供方；没有就用免密钥兜底。 */
   /** 联网是否可用。 */
   hasWeb:()=>Boolean(web)&&web.fetch!==false,
   /** 热切换登记表里的模型：换掉适配器路由，不用重启进程。 */
   async reloadModels(next){await mountModels(next.map(routeFromEntry));},
           createUserMessage:(text,images=[])=>userMessage(text,images),
  /**
   * 提交一轮，**如实回报这一轮怎么结束的**。
   *
   * ★ 为什么必须回报（2026-11-13 实测）：内核的 `whenIdle()` **永远不会因为模型调用失败而 reject**
   *   —— dsh-agent-loop 的 kick() 是 `try{while(await turn())}catch{}`，错误在内部就被吞掉了，
   *   失败只以两个东西的形式存在：
   *     · `agent/error` 事件（没有 sessionId，分不清是哪条会话）
   *     · 会话里一条 `turn/end`，reason = {kind:'error', error:{message,code}} ← **这个消息全**
   *   以前 dispatch 只 await submit()，于是模型挂了照样往下跑，任务最后被标成
   *   「后端没有调用 finish_task」——把「API 断了」说成「模型没交作业」，用户看到的 note 全空。
   *   所以这里订阅本会话的 turn/end，把最后一次错误带回去，交给 dispatch 分级上报。
   *
   * ★ r33 补两条（都是"如实上报"的一部分）：
   *   · `turnEnd`：这一轮到底怎么结束的（completed / max-tokens / error / aborted）。
   *     以前只认 error，于是 `max-tokens`（思维链吃光单步输出预算）被当成"正常结束"，
   *     dispatch 兜底写成「没调 finish_task」——#102 的真死因就这么被盖住了。
   *   · `failures` / `sequence`：**整个失败序列**，不再只留最后一个（#94 的 5 次空响应被吞）。
   *   @returns {ok:boolean, failure?:{message,code,attempts}, failures:Array, sequence:string,
   *             turnEnd:{kind:string}|null, usage:object|null, retries:number, log:Array}
   */
   async submit(sessionId,text,options={}){
    const handle=agents.get(sessionId);
    if(!handle)throw new Error(t('runtime.submit.unknown-session-session-id', {sessionId: `${sessionId}`}));
    let images=options?.images||[];
    if(permissionGuard&&images.length)throw Error(t('runtime.submit.guest-sessions-do-currently'));
    if(images.length&&options?.channelImages){
     // 本地 OCR 已移除：模型改多模态后直接吃图。当前模型不支持视觉时明确告知，不静默丢图。
     const selected=routeSet().find(r=>r.route===handle.agent.options?.provider&&r.model===handle.agent.options?.model);
     if(!selected)throw new Error(t('runtime.submit.could-determine-current-model'));
     if(selected.vision!==true){
      text=`${text}\n\n[${images.length} image(s) attached but the current model does not support vision; they were not sent.]`;
      images=[];
     }
    }
    const failures=[];
    let turnEnd=null;      // r33/R3：这一轮怎么结束的（最后一次 turn/end 的 kind）
    let lastUsage=null;    // r33/R3：最后一条 assistant/message 的用量（max-tokens 时要如实说出来）
    const offTurn=ctx.on('session/event',(session,event)=>{
     if(session?.id!==sessionId)return;
     if(event?.type==='assistant/message'&&event.data?.usage)lastUsage=event.data.usage;
     if(event?.type!=='turn/end')return;
     const reason=event.data?.reason;
     turnEnd=reason?.kind?{kind:String(reason.kind)}:null;
     if(reason?.kind!=='error')return;
     const error=reason.error||{};
     failures.push({message:String(error.message||'').trim()||t('runtime.off-turn.upstream-provider-did-supply'),code:String(error.code||'UNKNOWN')});
    });
    try{
     // 不自动压缩：什么时候压由用户敲 /compact 决定（口径 2026-10-30）。
     const message=await userMessage(text,images,{kind:'user'});
     if(options.channelImages&&options.images?.length&&options.isCurrent&&!options.isCurrent())return {ok:true,turnEnd:{kind:'aborted'}};
     handle.agent.followup(message);
     await handle.agent.whenIdle();
    }finally{
     offTurn();
    }
    const retry=modelRetry.stats(sessionId);
    const last=failures.length?failures[failures.length-1]:null;
    if(last)return {ok:false,failure:{...last,attempts:failures.length},
     // r33/R1：整个序列一起回去（以前只给最后一个 → #94 的 5 次空响应没人看得见）
     failures,sequence:summarizeFailureSequence(failures),
     turnEnd,usage:lastUsage,retries:retry.attempt,log:retry.log};
    return {ok:true,retries:retry.attempt,log:retry.log,turnEnd,usage:lastUsage};
   },
   /** 运行中补指令：复用 DSH next-step 收件箱；不撤销任何文件。
    * cancel 必须保留已排队输入，再 steer，DSH 才会在 abort 收尾后唤醒新轮。
    * 同步入队避免调用方在 await 消息构造期间遇到任务已结束的竞态。
    */
   steer(sessionId,text,{interrupt=false}={}){
    const handle=agents.get(sessionId);
    if(!handle)throw new Error(t('runtime.submit.unknown-session-session-id', {sessionId: `${sessionId}`}));
    const message=llm.createUserMessage({content:[{type:'text',text:String(text)}],source:{kind:'user'}});
    const interrupted=interrupt&&handle.agent.status==='running';
    if(interrupted)handle.agent.cancel({kind:'user'},{keepInbox:true});
    handle.agent.steer(message);
    return {queued:true,interrupted};
   },
   // Unlike steer/followup, inject never wakes an idle session or interrupts an active step.
   injectTaskEvent(sessionId,event){
    const agent=agents.get(sessionId)?.agent;
    if(agent?.status!=='running')return false;
    const message=llm.createUserMessage({content:[{type:'text',text:JSON.stringify(event)}],source:{kind:'shen-task'}});
    agent.inject(message);
    return true;
   },
   /** 强制打断：所有沟通都是"新输入立刻打断上一轮"。 */
   interrupt(sessionId){
    const handle=agents.get(sessionId);
    if(!handle)return false;
    if(handle.agent.status!=='running')return false;
    handle.agent.cancel({kind:'user'});
    return true;
   },
   /** 压缩（只走这条路：用户敲 /compact）。 */
   async compact(sessionId,reason='manual'){
    const handle=agents.get(sessionId);
    if(!handle)throw new Error(t('runtime.submit.unknown-session-session-id', {sessionId: `${sessionId}`}));
    const compaction=ctx.get('compaction');
    if(!compaction)throw new Error(t('runtime.compact.compaction-service-dsh-compaction'));
    return compaction.compactNow(handle.agent,new AbortController().signal,`shen-${reason}-${Date.now()}`);
   },
   /** 只看当前上下文压力，不压缩。ratio ≥ threshold 就是"建议用户 /compact"的线。 */
   contextPressure(sessionId){
    const handle=agents.get(sessionId);
    if(!handle)return null;
    const meter=ctx.get('tokenMeter');
    if(!meter)return null;
    try{
     const used=Number(meter.measure(handle.agent.session)?.totalTokens)||0;
     const routed=handle.agent.session.requestHeader?.()?.config;
     const window=Number(windows.get(routed?.provider)||windows.get(handle.agent.options?.provider)||0);
     return {used,window,ratio:window?used/window:0,threshold:adviseCompactAt};
    }catch{return null;}
   },
   cancel(sessionId){agents.get(sessionId)?.agent.cancel({kind:'user'});},
   agent(sessionId){return agents.get(sessionId)?.agent;},
   /**
    * 后端做完回来提醒前端。
    *
    * ★ r37：**通知分级已删除**（用户口径 2026-11-14：「取消叫不叫我，所有的东西它都需要唤醒你，
    *   然后再由你决定去叫不叫我，而不是程序决定的。我只需要你醒就可以了。」）
    *   所以不再分 silent / normal / urgent，**一律立刻唤醒**：followup 把那一轮叫起来。
    *   前端正在跑的时候也一样排队（当前这轮一结束就开下一轮），不再有"只塞进上下文不打断"那一档。
    *   「要说什么、要不要打扰用户」由**前端自己**判断 —— 程序无权替它把这些压掉。
    * ★ 老调用传的 {level:…} 仍然收下，但**完全忽略**（不校验、不报错）：兼容 r22–r35 的调用点。
    * 返回 'woken'（已叫醒）| null（会话不存在，前端没在跑）。
    * 叫醒本身抛错不吞：由调用方落盘排队重试（effects 兜底，见 bin/shen.mjs）。
    */
   notify(sessionId,text,options={}){
    void options; // 分级已删除（用户口径 2026-11-14）：{level} 一律忽略
    const handle=agents.get(sessionId);
    if(!handle)return null;
    const message=llm.createUserMessage({content:[{type:'text',text:String(text)}],source:{kind:'shen-task'}});
    handle.agent.followup(message);
    return 'woken';
   },
   async closeAgent(sessionId){
    const handle=agents.get(sessionId);
    if(!handle)return;agents.delete(sessionId);
    try{await handle.dispose();}catch{}
    // 会话真的收掉了才清重试计数（任务中途被 answerTask 叫醒时**不能**清：
    // 用户口径是「同一个任务的重试次数累计，不是每轮清零」）。
    try{modelRetry.forget(sessionId);}catch{}
   },
   async close(){
    if(closed)return;closed=true;
    for(const handle of [...agents.values()]){try{await handle.dispose();}catch{}}
    agents.clear();
    if(piFiber){try{await piFiber.dispose();}catch{}piFiber=null;}
    for(const fiber of fibers.toReversed()){try{await fiber.dispose();}catch{}}
   },
  };
 }catch(error){
  for(const fiber of fibers.toReversed()){try{await fiber.dispose();}catch{}}
  throw error;
 }
}

/** 前端会话的便捷包装（保留原有调用方式）。 */
export async function createRuntime(options={}){
 const kernel=await createKernel({...options,persona:options.prompt});
 const sessionId=options.sessionId||'shen-main';
 const handle=await kernel.createAgent({sessionId,cwd:options.cwd,persona:options.prompt,tools:options.tools||[],resume:options.resume});
 return {
  kernel:kernel.kernel,
  sessionId,
  ctx:kernel.ctx,
  get agent(){return handle.agent;},
  submit:text=>kernel.submit(sessionId,text),
  cancel:()=>kernel.cancel(sessionId),
  kernelApi:kernel,
  close:()=>kernel.close(),
 };
}
