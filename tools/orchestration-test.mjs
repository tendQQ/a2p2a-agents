import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt,backendStablePrompt,volatileDigest} from '../src/knowledge.mjs';
import {addModel,useModel,saveKey,loadRegistry,resolveModel,applyKeys} from '../src/models.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {createPluginHost} from '../src/plugins/host.mjs';
import {fileURLToPath} from 'node:url';
import {skillTools} from '../src/learning-tools.mjs';

/**
 * 统筹：技能进缓存前缀、后端也吃缓存、后端能联网调研、前端只能“看”后端技能。
 */
const home=mkdtempSync(join(tmpdir(),'shen-orch-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-orch-ws-'));

// 假搜索服务（离线可测）
const fakeSearch=createServer((req,res)=>{
 const q=new URL(req.url,'http://x').searchParams.get('q')||'';
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
 res.end(`<a class="result__a" href="https://example.net/${encodeURIComponent(q)}">结果 ${q}</a>`);
});
await new Promise(r=>fakeSearch.listen(0,'127.0.0.1',r));

// 假模型：记录每次请求的 system 提示，用来验前缀稳定性
const systems=[];
const model=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const parsed=JSON.parse(body);
 const system=(parsed.messages||[]).find(m=>m.role==='system'||m.role==='developer');
 const systemText=Array.isArray(system?.content)
  ?system.content.map(block=>block.text||'').join('\n')
  :String(system?.content??'');
 systems.push(systemText);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 const hasTool=(parsed.messages||[]).some(m=>m.role==='tool');
 if(!hasTool&&JSON.stringify(parsed).includes('You are the backend of')){
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'我去查资料。'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'t1',type:'function',function:{name:'finish_task',arguments:JSON.stringify({summary:'查完了',resultPath:'deliverables/调研.md',missing:''})}}]},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:10,completion_tokens:3}});
 }else{
  send({id:'b2',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
  send({id:'b2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:2}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>model.listen(0,'127.0.0.1',r));

const knowledge=openKnowledge(home);
const host=createPluginHost({root:fileURLToPath(new URL('../',import.meta.url)),home});
try{
 // ---------- 1. 技能**不进前缀**（连索引也不进），前缀只留一行指路 ----------
 knowledge.skillWrite({name:'PowerShell 中文',summary:'改中文源码时用',body:'不要用 PowerShell 改中文源码；改用 Node 读写。'});
 const front=stablePrompt(knowledge);
 assert.match(front,/Skills: call skill_list for the index, skill_get <id> for the body\./,'前缀要有技能指路');
 assert.ok(!/PowerShell 中文/.test(front),'技能索引也不进前缀（用 skill_list 取）');
 assert.ok(!/不要用 PowerShell 改中文源码/.test(front),'技能正文不许进前缀（按需 skill_get）');
 // 前缀必须逐字稳定
 assert.equal(stablePrompt(knowledge),front,'前缀必须逐字一致（缓存命中前提）');
 // 易变内容不能混进前缀
 assert.ok(!/Resident tasks/.test(front),'易变的任务列表不能进前缀');

 // ---------- 2. 后端人格稳定 + 技能**不进前缀** + 项目必读不进前缀 ----------
 const workspace=knowledge.addWorkspace({id:'proj',name:'项目',path:wsRoot});
 knowledge.writeNote(wsRoot,'这个项目的地基是 X，别动 Y。');
 const back1=backendStablePrompt({workspace,knowledge});
 assert.match(back1,/Skills: call skill_list/,'后端前缀里也要有技能指路（技能本身用工具取）');
 assert.ok(!/PowerShell 中文/.test(back1),'技能不进前缀，后端的也是（skill_list 取）');
 assert.ok(!/本次任务目标|本次目标/.test(back1),'目标不能写进人格（那样每次都变）');
 assert.ok(!/别动 Y/.test(back1),'项目必读不能进缓存前缀（后端改它会作废缓存）');
 assert.equal(backendStablePrompt({workspace,knowledge}),back1,'后端人格必须逐字稳定');

 // 后端写技能要记来源，前端才能“看后端有哪些技能”
 const [backSkillWrite]=skillTools({knowledge,workspaceId:'proj'});
 await backSkillWrite.execute({name:'后端专属手法',summary:'调研用',body:'约束：先批量搜再读全文。'},{signal:new AbortController().signal});
 const frontSkillList=skillTools({knowledge}).find(item=>item.name==='skill_list');
 const listed=await frontSkillList.execute({workspace:'proj'},{signal:new AbortController().signal});
 assert.equal(listed.length,1,'前端要能按工作区看后端技能');
 assert.equal(listed[0].来自工作区,'proj');
 assert.match(listed[0].name,/后端专属手法/);

 // ---------- 3. 后端能联网调研：单搜 + 批量搜 ----------
 addModel(home,{id:'main',baseURL:`http://127.0.0.1:${model.address().port}/v1`,model:'m1'});
 saveKey(home,resolveModel(home,'main').apiKeyEnv,'sk-orch-12345678');
 useModel(home,'main','frontend');useModel(home,'main','backend');
 applyKeys(home);
 const registry=loadRegistry(home);
 const bus=createBus();
 const kernel=await createKernel({models:registry.items,home,persona:stablePrompt(knowledge),onEvent:()=>{}});
 function resolveBackendModel(id){
  const entry=resolveModel(home,id||loadRegistry(home).backend)||loadRegistry(home).items[0];
  return {id:entry.id,route:entry.id,name:entry.model,entry};
 }
 process.env.SHEN_API_KEY='';
 process.env.SHEN_SEARCH_URL=`http://127.0.0.1:${fakeSearch.address().port}/?q={query}`;
 await host.start();
 assert.equal(host.state('web-search'),'disabled');
 assert.equal(await host.enable('web-search',true),'ready');
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,resolveBackendModel,
  resolvePreset:()=>null,host});

 // 后端工具里必须有搜索与批量搜索
 {
  const t=host.toolsFor('backend');
  const names=t.map(item=>item.name);
  assert.ok(names.includes('web_search')&&names.includes('web_search_batch'),`后端要有单搜与批量搜：${names}`);
  // 前端只用单搜（不给批量）
  const frontToolNames=host.toolsFor('frontend').map(item=>item.name);
  assert.ok(!frontToolNames.includes('web_search_batch'),'批量搜索是调研能力，不给前端');

  const batch=t.find(item=>item.name==='web_search_batch');
  const batched=await batch.execute({queries:['方向A','方向B','方向C'],perQuery:2},{signal:new AbortController().signal});
  assert.equal(batched.count,3,'三组要各搜一次');
  assert.ok(batched.results.every(item=>item.results.length>=1),'每组都要有结果');
  await assert.rejects(()=>batch.execute({queries:[]},{signal:new AbortController().signal}),/至少要给一组/);
  await assert.rejects(()=>batch.execute({queries:new Array(20).fill('x')},{signal:new AbortController().signal}),/最多 12 组/);
 }

 // 真的派一个调研任务：后端应该能跑完并交付
 systems.length=0;
 // 真把它报的那个文件写出来：报一个不存在的路径会被 finish_task 判成未完成——这是设计
 mkdirSync(join(wsRoot,'deliverables'),{recursive:true});
 writeFileSync(join(wsRoot,'deliverables','调研.md'),'调研结果正文');
 const task=dispatcher.dispatch({workspaceId:'proj',goal:'调研一下 A 和 B'});
 await dispatcher.waitAll();
 const done=knowledge.task(task.taskId);
 assert.equal(done.status,'done',`调研任务要能做完：${JSON.stringify(done)}`);
 assert.match(done.result_path,/deliverables/);

 // ---------- 4. 同工作区派两次：前缀逐字一致；中途改必读也不能动前缀 ----------
 const before=systems.length;
 dispatcher.dispatch({workspaceId:'proj',goal:'第二个任务'});
 await dispatcher.waitAll();
 const firstRound=systems.slice(before).filter(text=>text.includes('You are the backend of'));
 // 中途改项目必读（后端会这么干），再派一次
 knowledge.writeNote(wsRoot,'这个项目的地基是 X，别动 Y。另外新的坑：Z 要小心。');
 const before2=systems.length;
 dispatcher.dispatch({workspaceId:'proj',goal:'第三个任务'});
 await dispatcher.waitAll();
 const secondRound=systems.slice(before2).filter(text=>text.includes('You are the backend of'));
 assert.ok(firstRound.length>0&&secondRound.length>0,'两次都要抓到后端请求');
 const prefix=backendStablePrompt({workspace,knowledge});
 // 两轮的“最长共同前缀”必须覆盖整个稳定前缀：说明变化只发生在必读那一段之后
 const a=firstRound[0],b=secondRound[0];
 let common=0;
 while(common<Math.min(a.length,b.length)&&a[common]===b[common])common++;
 assert.ok(common>=prefix.length,`稳定前缀必须逐字保留（共同前缀 ${common} < 前缀 ${prefix.length}）`);
 assert.ok(a.includes('别动 Y')&&!a.includes('Z 要小心'),'第一轮只有旧的必读');
 assert.ok(b.includes('Z 要小心'),'必读改了要立刻生效（动态段每次重读）');

 await kernel.close();
 console.log('shen orchestration tests: OK');
}finally{
 await host.stopAll();
 knowledge.close();
 await new Promise(r=>model.close(r));
 await new Promise(r=>fakeSearch.close(r));
}
void volatileDigest;
