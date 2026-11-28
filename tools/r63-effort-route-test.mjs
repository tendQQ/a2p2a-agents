// r63：思考档位变体的兜底与「按模型分治」——5 段断言。
// 背景（真事故，生产任务 #146）：
//   进程启动时 models.json 只有 3 个模型，之后有人在**进程外**把文件换成 6 个（新增 gpt62sol），
//   内核的 baseRoutes 还是启动快照；dispatch 选模时**现读文件**拿到 entry，
//   于是 `baseRoutes.find(route===id)` 找不到基座 → `|| {}` → `models:[{id:undefined}]`，
//   dsh-llm-pi-ai 的 schema 把整块配置拒掉：
//   `invalid config: - $.providers.shen~effort~gpt62sol~off.models[0].id missing required value`
//   —— 一条坏路由 = 这个进程里所有任务都起不来。
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {createKernel,providersFor,effortMapFor,supportedEfforts}=await import('../src/runtime.mjs');

const home=mkdtempSync(join(tmpdir(),'shen-r63-'));
const tag=text=>String(text||'');

function entry(id,extra={}){
 return {id,label:id,baseURL:'http://127.0.0.1:1/v1',model:'m-'+id,apiKeyEnv:'SHEN_API_KEY',...extra};
}
const kernelOf=async(models,{liveModels=null}={})=>{
 const list=[];
 const kernel=await createKernel({models,home,persona:'',onEvent:event=>{
  if(event?.type==='warning')list.push(tag(event.message));
 },...(liveModels?{liveModels}:{})});
 return {kernel,list};
};

// ── [1] 纯函数：档位表按模型分治（登记表声明 > 兜底映射） ─────────────────────────
{
 // 没声明：兜底五个（off/minimal/low/medium/high）
 assert.deepEqual(supportedEfforts(entry('a')),['off','minimal','low','medium','high'],'没声明就用兜底映射');
 // 声明了：以声明为准，不多不少（GPT 系实测没有 none）
 const gpt=entry('g',{reasoningEfforts:{off:null,low:'low',medium:'medium',high:'high'}});
 assert.deepEqual(supportedEfforts(gpt),['off','low','medium','high'],'声明了就以声明为准');
 assert.equal(effortMapFor(gpt).minimal,undefined,'没声明的档位不许凭空出现');
 // 明说不是推理模型：一档都不支持
 assert.deepEqual(supportedEfforts(entry('x',{reasoningEfforts:false})),[],'reasoningEfforts:false = 一档都不支持');
 // 兜底映射本身（DeepSeek 那条实证：minimal→none 是真能关思考的取值）
 assert.equal(effortMapFor(entry('d')).minimal,'none','兜底映射里 minimal 的 wire 值是 none');
 console.log('[1] 档位表按模型分治：登记表声明 > 兜底映射，OK');
}

// ── [2] providersFor：结构上不许产出没有 model 的 provider ──────────────────────
{
 const skipped=[];
 const dict=providersFor([
  {route:'healthy',model:'m-1',baseURL:'http://x/v1',apiKeyEnv:'K'},
  {route:'shen~effort~ghost~off',reasoning:'off'},                 // ← 事故形状：没有 model
  {route:'',model:'m-2',baseURL:'http://x/v1',apiKeyEnv:'K'},      // ← 连路由名都没有
  null,
 ],item=>skipped.push(item?.route??'(null)'));
 assert.deepEqual(Object.keys(dict),['healthy'],'只有健康的那条能进 providers');
 for(const [route,profile] of Object.entries(dict)){
  assert.ok(String(profile.models?.[0]?.id||'').trim(),`${route} 的 models[0].id 必须非空`);
 }
 assert.equal(skipped.length,3,'三条坏的都要报给 onSkip');
 console.log('[2] providersFor 挡死空 model 的 provider（3 条坏的被剔除 + 上报），OK');
}

// ── [3] 兜底：基座消失的变体 → 跳过 + warning，绝不生成坏 provider ────────────────
{
 const {kernel,list}=await kernelOf([entry('a'),entry('b')]);
 await kernel.createAgent({sessionId:'s1',cwd:home,modelEntry:entry('a'),effort:'high',tools:[]});
 const withVariant=kernel.routes();
 assert.ok(withVariant.some(route=>route.reasoning==='high'),'变体应先挂上');
 // 模拟"模型被移出登记表 / 热加载后只剩 b"：变体还在 variants 里，但基座没了
 await kernel.reloadModels([entry('b')]);
 const routes=kernel.routes();
 assert.equal(routes.filter(route=>route.reasoning==='high').length,0,'基座没了 → 变体必须被跳过');
 for(const route of routes)assert.ok(route.model,'每条路由都得有 model：'+JSON.stringify(route));
 assert.equal(list.filter(text=>text.startsWith('Reasoning effort ')).length,1);
 const warn=list.find(text=>text.startsWith('Reasoning effort '));
 console.log(warn);
 assert.equal(warn,'Reasoning effort "a / high" could not be added: the base model is missing from the kernel routing table (loaded: b). This variant was skipped to avoid a provider with no model. If the requested effort is needed for this task, Shen reports an error instead of silently falling back.');
 // 再挂一次同一个档位（调用方明确要）→ 必须明确报错，不许静默退成默认档
 await assert.rejects(
  ()=>kernel.createAgent({sessionId:'s2',cwd:home,modelEntry:entry('a'),effort:'high',tools:[]}),
  /不在内核当前的路由表里/,'按 id 找不到基座时必须明确报错');
 await kernel.close();
 console.log('[3] 基座消失 → 跳过 + warning + 明确报错，没有空 model 的 provider，OK');
}

// ── [4] 根因修：内核是旧快照，但登记表（liveModels）里有 → 自动热加载后能挂上 ──────
{
 const {kernel,list}=await kernelOf([entry('a')],{liveModels:()=>[entry('a'),entry('ghost')]});
 await kernel.createAgent({sessionId:'s1',cwd:home,modelEntry:entry('ghost'),effort:'off',tools:[]});
 const routes=kernel.routes();
 const variant=routes.find(route=>route.reasoning==='off');
 assert.ok(variant,'内核旧快照 + 登记表有 → 应当自动热加载后挂上变体');
 assert.equal(variant.model,'m-ghost','变体的 model 必须来自那个模型自己，不是空');
 const reloaded='Model "ghost" is missing from the kernel routing table. The kernel uses a startup snapshot; re-reading the current registry and hot-reloading the kernel.';
 assert.equal(list.filter(text=>text===reloaded).length,1,'要留下一次热加载痕迹');
 // 反向：登记表里也没有这个 id → 不许瞎热加载，直接明确报错
 const second=await kernelOf([entry('a')],{liveModels:()=>[entry('a')]});
 await assert.rejects(
  ()=>second.kernel.createAgent({sessionId:'s3',cwd:home,modelEntry:entry('nope'),effort:'high',tools:[]}),
  /不在内核当前的路由表里/);
 await assert.ok(!second.list.some(text=>/hot-reloading the kernel|Could not refresh the model registry/.test(text)),'登记表里没有就别做无意义的热加载');
 await kernel.close();
 await second.kernel.close();
 console.log('[4] 内核旧快照 → 按登记表补一次热加载能挂上变体（#146 的真修法），OK');
}

// ── [5] 不支持档位要响：说不清就不许"假装开了" ─────────────────────────────────
{
 const gpt=entry('g',{reasoningEfforts:{off:null,low:'low',medium:'medium',high:'high'}});
 const {kernel}=await kernelOf([gpt]);
 await assert.rejects(
  ()=>kernel.createAgent({sessionId:'s1',cwd:home,modelEntry:gpt,effort:'minimal',tools:[]}),
  (error)=>/不支持思考档位「minimal」/.test(error.message)
   &&/可选：off \/ low \/ medium \/ high/.test(error.message),
  '声明里没有的档位必须明确报错并列出可选项');
 assert.equal(kernel.routes().filter(route=>route.reasoning).length,0,'报错时不许留下半成品 provider');
 // 支持的档位照旧能挂
 await kernel.createAgent({sessionId:'s2',cwd:home,modelEntry:gpt,effort:'high',tools:[]});
 assert.equal(kernel.routes().find(route=>route.reasoning==='high')?.model,'m-g','支持的档位要能挂上');
 await kernel.close();
 console.log('[5] 不支持的档位明确报错（带可选列表），不静默降级，OK');
}

console.log('\nr63 effort-route tests: OK（5 段全过）');
