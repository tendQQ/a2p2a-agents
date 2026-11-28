/**
 * r33 终态修复验收：**终态不许被模型错误覆盖** + **finish_task 自己收尾** + **max-tokens 如实上报**。
 *
 * 依据（r32 调查报告，任务 #104 查实）：
 *   deliverables/r32-why-tasks-die-2026-11-14.md（superagent 工作区）
 *   · 最近 30 条任务里 6 条（#89/#91/#92/#93/#94/#95）是「报告写完、result_path 已落库、文件在磁盘」
 *     却被改成 blocked —— 死法一样：finish_task 已落 done/waiting → 内核**还要再走一步**
 *     （finish_task 不结束回合）→ 这唯一一次收尾请求挂了 → dispatch.reportModelFailure()
 *     不看状态就把终态覆盖成 blocked。
 *   · #102 的真死因是 turn/end reason.kind='max-tokens'，兜底逻辑却写成「没调 finish_task」。
 *
 * 三段验收（每段独立报 ✔ / ✘，任何一段红就 exit 1）：
 *   R1  reportModelFailure 先看库里状态：done/waiting 不覆盖（只追加备注），running 且没交付才 blocked
 *   R2  真内核 + 假 SSE：finish_task 之后**只允许 1 次** HTTP 请求（改前是 2 次）；
 *       ask→waiting 也收尾，answerTask 仍能唤醒
 *   R3  turn/end=kind:'max-tokens' → missing 说清「输出预算被思考吃光」，不许落到「没调 finish_task」
 *   R5  自动压缩默认开（用户 r33 拍板）：挂载值 auto=true；上游报上下文撑爆时压一次再重试 →
 *       任务活下来；SHEN_NO_AUTO_COMPACT=1 回到老行为（一次都救不回来）
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {taskTools} from '../src/backend.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-r33-home-'));
const wsId='r33';
const wsPath=join(home,'ws-r33');
const deliverable=join(wsPath,'deliverables','r33-交付.md');
process.env.SHEN_HOME=home;
process.env.SHEN_API_KEY='mock';
process.env.SHEN_NO_BROWSER='1';
process.env.SHEN_NO_WINDOWS_MCP='1';

const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:wsId,name:'r33 验收',path:wsPath});
mkdirSync(join(wsPath,'deliverables'),{recursive:true});
writeFileSync(deliverable,'r33 交付正文','utf8');
const bus=createBus();

const dbPath=join(home,'brain','knowledge.db');
console.log('r33 终态修复验收（R1 终态 / R2 收尾 / R3 max-tokens）');
console.log(`  SHEN_HOME=${home}`);
console.log(`  db=${dbPath}（${existsSync(dbPath)?'已建':'没建'}，${existsSync(dbPath)?'':'临时库' }）`);
console.log(`  工作区=${wsPath}`);

const taskIdOf=sessionId=>Number(String(sessionId||'').split('-').pop());
const failures=[];
async function check(name,fn){
 try{await fn();console.log(`  ✔ ${name}`);}
 catch(error){failures.push(`${name}：${error.message}`);console.log(`  ✘ ${name}：${error.message}`);}
}

/** 假内核：submit 的行为由用例自己给（模拟"finish_task 已落库之后上游挂了"）。 */
function fakeKernel(onSubmit){
 return {createAgent:async()=>{},closeAgent:async()=>{},submit:onSubmit,cancel:()=>true,steer:()=>{}}
}
const makeDispatcher=kernel=>createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});

/** 一次空响应的失败记录（#89/#92/#93/#94/#95 的形状：output 恒为 4，usage 一字不差）。 */
const emptyResponse={message:'model "gpt-6.1-sol" returned a completed response with no content',code:'EMPTY_RESPONSE'};
const timeoutFailure={message:'Request timed out.',code:'TIMEOUT'};

// ───────────────────────── R1：终态不许被模型错误回退 ─────────────────────────
await check('R1-a 已 done 且有 result_path → 收尾请求失败不改状态，只追加备注',async()=>{
 const dispatcher=makeDispatcher(fakeKernel(async(sessionId)=>{
  const id=taskIdOf(sessionId);
  // ① 模拟真内核：finish_task 已经执行成功（库里此刻就是 done + result_path）
  const [finish]=taskTools({knowledge,taskId:id,workspacePath:wsPath});
  const receipt=await finish.execute({summary:'r33 交付完成',resultPath:deliverable},{});
  assert.equal(receipt.status,'done');
  // ② 然后是那次多余的收尾请求挂了（#89 的真实形状：空响应×5 + 超时×1 也算一遍序列摘要）
  return {ok:false,failure:{...emptyResponse,attempts:2},
   failures:[{...emptyResponse},{...emptyResponse},{...timeoutFailure}],
   retries:2,
   log:[{attempt:1,maxRetries:5,label:'响应为空（截断）',delayMs:2000},
    {attempt:2,maxRetries:5,label:'响应为空（截断）',delayMs:4000}]};
 }));
 const {taskId}=dispatcher.dispatch({workspaceId:wsId,goal:'R1 已交付的任务'});
 await dispatcher.waitAll();
 const task=knowledge.task(taskId);
 assert.equal(task.status,'done',`已交付的任务不许被降级成 blocked，实际 ${task.status}`);
 assert.equal(task.result_path,deliverable,'result_path 不许被动');
 assert.equal(task.missing,'','交付完成时 missing 必须还是空');
 assert.match(task.note,/r33 交付完成/,'原来的交付备注要保住');
 assert.match(task.note,/收尾请求失败/,'错误要如实追加进备注（不许静默吞掉）');
 assert.match(task.note,/响应为空|EMPTY_RESPONSE|空响应/,'备注里要能看出是空响应');
 assert.ok(String(task.attention||'').trim(),'要写一条 attention（人一眼能看到"交付不受影响"）');
 console.log(`     → 状态=${task.status}  result_path 保留=${Boolean(task.result_path)}  attention=${String(task.attention).slice(0,40)}…`);
});

await check('R1-b waiting（ask 提问已挂起）→ 收尾失败不许把它变成 blocked',async()=>{
 const dispatcher=makeDispatcher(fakeKernel(async(sessionId)=>{
  const id=taskIdOf(sessionId);
  const [finish]=taskTools({knowledge,taskId:id,workspacePath:wsPath});
  const receipt=await finish.execute({summary:'r33 干完了大半',ask:'用 A 方案还是 B 方案？',resultPath:deliverable},{});
  assert.equal(receipt.status,'waiting');
  return {ok:false,failure:{...emptyResponse},failures:[{...emptyResponse}],retries:1,log:[]};
 }));
 const {taskId}=dispatcher.dispatch({workspaceId:wsId,goal:'R1 waiting 的任务'});
 await dispatcher.waitAll();
 const task=knowledge.task(taskId);
 assert.equal(task.status,'waiting',`waiting（在等你拍板）不许被改成 blocked，实际 ${task.status}`);
 assert.match(task.note,/问：用 A 方案还是 B 方案？/,'问题还要看得见——否则你看到的是"它问了一句然后任务失败"');
 assert.match(task.note,/收尾请求失败/);
});

await check('R1-c 确实没交付（running / 无 result_path）→ 仍然如实标 blocked',async()=>{
 const dispatcher=makeDispatcher(fakeKernel(async()=>({ok:false,failure:{...timeoutFailure},
  failures:[{...emptyResponse},{...emptyResponse},{...emptyResponse},{...emptyResponse},{...emptyResponse},{...timeoutFailure}],
  retries:5,log:[]})));
 const {taskId}=dispatcher.dispatch({workspaceId:wsId,goal:'R1 没交付的任务'});
 await dispatcher.waitAll();
 const task=knowledge.task(taskId);
 assert.equal(task.status,'blocked',`没交付就该 blocked，实际 ${task.status}`);
 console.log(`     → missing=${task.missing}`);
 assert.equal(task.missing,'模型调用失败（Empty response (truncated)×5 → Request timed out×1）：Request timed out.');
});

await check('R1-d 纯判定函数（历史 6 条的形态）',async()=>{
 const mod=await import('../src/dispatch.mjs');
 assert.equal(typeof mod.decideFailureOutcome,'function','dispatch 要导出幂等判定函数 decideFailureOutcome');
 const shapes=[
  ['done',deliverable,'append'],['waiting',deliverable,'append'],
  ['done','','append'],['waiting','','append'],
  ['running',deliverable,'block'],['running','','block'],['pending','','block'],
  ['cancelled','','ignore'],['failed','','ignore'],
 ];
 for(const [current,resultPath,want] of shapes){
  assert.equal(mod.decideFailureOutcome({current,resultPath}).action,want,
   `状态 ${current || '(空)'} / result_path ${resultPath?'有':'无'} 应判 ${want}`);
 }
});

// ───────────────── R3：max-tokens 当一等公民（假内核） ─────────────────
await check('R3-a 假内核回报 turnEnd=max-tokens → missing 说清输出预算',async()=>{
 const dispatcher=makeDispatcher(fakeKernel(async()=>({ok:true,turnEnd:{kind:'max-tokens'},
  usage:{input:762,output:32768,total:88000,cacheRead:87000},retries:0,log:[]})));
 const {taskId}=dispatcher.dispatch({workspaceId:wsId,goal:'R3 被截断的任务'});
 await dispatcher.waitAll();
 const task=knowledge.task(taskId);
 assert.equal(task.status,'blocked','没交付还是 blocked（不许假装 done）');
 assert.match(task.missing,/输出预算/,'missing 必须说清"单步输出预算被思考吃光"');
 assert.ok(!/没有调用 finish_task/.test(String(task.missing)),`不许落到"没调 finish_task"那句兜底话上：${task.missing}`);
 assert.match(String(task.note||''),/usage/i,'note 要追加本步 usage');
 assert.match(String(task.note||''),/maxTokens|缩小单步/,'note 要给出建议（缩小单步任务 / 提高 maxTokens）');
 console.log(`     → missing=${task.missing}`);
 console.log(`     → note=${String(task.note).split('\n').pop()}`);
});

// ───────────────── R2：真内核 + 假 SSE（HTTP 请求计数） ─────────────────
let reply='finish';           // finish | ask | length | plan | plain
let requests=0;
let phaseRequests=0;          // 本阶段已经发了几次请求（第 2 次起改答"没活可干"）
let plan=[];                  // R5 溢出场景的分步剧本（read / overflow / finish）
let summaryRequests=0;        // 压缩器"摘要请求"真的发生了几次
const newPhase=()=>{phaseRequests=0;};
// 压缩器的摘要请求长这样：正文里带 COMPACTION_INSTRUCTION 那句固定话术
const isSummaryRequest=body=>/compaction engine for this AI coding assistant/i.test(body);
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 requests+=1;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 const summarySeen=isSummaryRequest(body);
 const toolCall=(args)=>send({id:'b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'c1',type:'function',
  function:{name:'finish_task',arguments:JSON.stringify(args)}}]},finish_reason:null}]});
 // ★ 只有**本阶段第一次**请求答 finish_task；之后的请求一律答"没活可干"。
 //   改前（finish_task 不结束回合）内核会再发一次 —— 那次正是 6 条任务的死因；
 //   而且必须让它正常收场，否则探针自己会无限循环（踩过：跑满 300 秒被掐）。
 const first=phaseRequests++===0;
 if(summarySeen){
  // R5：摘要请求要单独答（答成工具调用的话压缩器永远拿不到摘要）
  summaryRequests+=1;
  send({id:'b',choices:[{index:0,delta:{role:'assistant',
   content:'<compacted-summary>它读过 big.txt，正文是一段填充文本，没有别的结论。</compacted-summary>'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:500,completion_tokens:20}});
 }else if(reply==='plan'){
  const step=plan.shift()||'plain';
  if(step==='read'){
   send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'我先看看这个文件。'+'记录：'.repeat(600)},finish_reason:null}]});
   send({id:'b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'c'+requests,type:'function',
    function:{name:'read',arguments:JSON.stringify({path:join(home,'ws-r5','big.txt')})}}]},finish_reason:null}]});
   send({id:'b',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:100,completion_tokens:10}});
  }else if(step==='overflow'){
   // 真死因的样子：上游说"我答完了"，可 input 已经超过窗口
   // （pi-ai 的 isContextOverflow 用例 2 → CONTEXT_WINDOW_EXCEEDED；#91 就是这个死法）
   send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'我把上下文塞满了。'},finish_reason:null}]});
   send({id:'b',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:250000,completion_tokens:8}});
  }else if(step==='finish'){
   toolCall({summary:'r5 溢出恢复后交付',resultPath:deliverable});
   send({id:'b',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:120,completion_tokens:10}});
  }else{
   send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'没事可干。'},finish_reason:null}]});
   send({id:'b',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:80,completion_tokens:5}});
  }
 }else if((reply==='finish'||reply==='ask')&&first){
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'交付完了。'},finish_reason:null}]});
  toolCall(reply==='ask'
   ?{summary:'r33 收尾一半',ask:'用 A 方案还是 B 方案？',resultPath:deliverable}
   :{summary:'r33 交付完成',resultPath:deliverable});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:100,completion_tokens:10}});
 }else if(reply==='length'&&first){
  // 真死因的样子：#102 第 17 步 —— 正文只有一句，finish_reason 是 length
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'开始写引擎。'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'length'}],usage:{prompt_tokens:762,completion_tokens:32768}});
 }else{
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'后端完成了但没有调用收尾工具。'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:8}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));

const {createKernel}=await import('../src/runtime.mjs');
const kernel=await createKernel({model:'mock',baseURL:`http://127.0.0.1:${server.address().port}/v1`,
 apiKeyEnv:'SHEN_API_KEY',home,persona:stablePrompt(knowledge),onEvent:event=>bus.emit(event)});
// 真内核只有一条路由 shen（createKernel 单模型模式），假内核那套用不上这里
const live=createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'shen',name:'mock',id:wanted||'mock'}),resolvePreset:()=>null});
const sessionLog=[];
bus.on(event=>{if(event.type==='session')sessionLog.push({sessionId:event.sessionId,type:event.event?.type,
 name:event.event?.data?.call?.name,reason:event.event?.data?.reason?.kind});});

try{
 await check('R2-a finish_task 之后只允许 1 次 HTTP 请求（收尾回合必须自己关掉）',async()=>{
  reply='finish';newPhase();
  const before=requests;
  const {taskId}=live.dispatch({workspaceId:wsId,goal:'R2 收尾探针'});
  const sessionId=`shen-backend-${wsId}-${taskId}`;
  await live.waitAll();
  const used=requests-before;
  const task=knowledge.task(taskId);
  assert.equal(task.status,'done',`探针任务应当交付成功，实际 ${task.status}：${task.missing}`);
  assert.equal(used,1,`调 finish_task 之后不许再发请求（改前是 2 次），实际 ${used} 次`);
  // 更直接的证据：会话日志里 finish_task 的 tool/result 之后不许再出现 step/start
  const mine=sessionLog.filter(row=>row.sessionId===sessionId);
  const atResult=mine.findIndex(row=>row.type==='tool/result');
  assert.ok(atResult>=0,'会话日志里必须有 tool/result');
  const after=mine.slice(atResult+1).filter(row=>row.type==='step/start');
  assert.equal(after.length,0,`finish_task 之后又开了 ${after.length} 步（那一步正是 6 条任务的死因）`);
  const end=mine.filter(row=>row.type==='turn/end').pop();
  assert.equal(end?.reason,'completed','turn/end 应当是 completed');
  console.log(`     → HTTP 请求 ${used} 次（改前 2 次）；finish_task 之后 step/start ${after.length} 个；turn/end=${end?.reason}`);
 });

 await check('R2-b ask→waiting 也收尾，answerTask 仍能把同一会话叫醒',async()=>{
  reply='ask';newPhase();
  const before=requests;
  const {taskId}=live.dispatch({workspaceId:wsId,goal:'R2 提问探针'});
  await live.waitAll();
  const asked=knowledge.task(taskId);
  assert.equal(asked.status,'waiting',`提问后应当 waiting，实际 ${asked.status}：${asked.missing}`);
  assert.equal(requests-before,1,`提问后也要收尾（改前是 2 次），实际 ${requests-before} 次`);
  reply='finish';newPhase();
  const beforeAnswer=requests;
  await live.answerTask(taskId,'用 A 方案');
  await live.waitAll();
  const done=knowledge.task(taskId);
  assert.equal(done.status,'done',`回答后要能继续跑完，实际 ${done.status}：${done.missing}`);
  assert.equal(requests-beforeAnswer,1,`回答后一次请求就该收尾，实际 ${requests-beforeAnswer} 次`);
  console.log(`     → waiting 用时 ${beforeAnswer-before} 次请求；回答后被唤醒并 done 用 ${requests-beforeAnswer} 次`);
 });

 await check('R3-b 真内核 max-tokens（finish_reason=length）→ missing 说清输出预算',async()=>{
  reply='length';newPhase();
  const {taskId}=live.dispatch({workspaceId:wsId,goal:'R3 真内核截断探针'});
  await live.waitAll();
  const task=knowledge.task(taskId);
  assert.equal(task.status,'blocked',`被截断且没交付 → blocked，实际 ${task.status}`);
  assert.match(task.missing,/输出预算/,'missing 必须说清"单步输出预算被思考吃光"');
  assert.ok(!/没有调用 finish_task/.test(String(task.missing)),`不许再叫"没调 finish_task"：${task.missing}`);
  console.log(`     → missing=${task.missing}`);
 });

 // ───────────── R5：自动压缩默认开 + 溢出恢复真的能救（用户 r33 拍板） ─────────────
 const WINDOW=200000;
 const wsR5=join(home,'ws-r5');
 mkdirSync(wsR5,{recursive:true});
 writeFileSync(join(wsR5,'big.txt'),'这是一段用来撑上下文的历史正文。'.repeat(1200),'utf8');

 /** 跑一遍"上下文撑爆"场景：先两轮读文件攒历史，再让上游报溢出，最后交付。 */
 async function runOverflowScenario({noAuto}){
  if(noAuto)process.env.SHEN_NO_AUTO_COMPACT='1';else delete process.env.SHEN_NO_AUTO_COMPACT;
  const scenarioHome=mkdtempSync(join(tmpdir(),'shen-r33-r5-'));
  const events=[];
  const {basicTools}=await import('../src/basic-tools.mjs');
  const task5=knowledge.addTask({workspace:wsId,goal:'R5 溢出恢复探针'});
  const kernel5=await createKernel({
   models:[{id:'m',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'x',
    apiKeyEnv:'SHEN_API_KEY',contextWindow:WINDOW,maxTokens:4096}],
   home:scenarioHome,persona:'你是深。',onEvent:event=>events.push(event)});
  try{
   const mounted=kernel5.ctx.get('compaction');
   const sessionId=`r5-${noAuto?'off':'on'}`;
   const tools=[...basicTools({cwd:wsR5,knowledge}),
    ...taskTools({knowledge,taskId:task5.id,workspacePath:wsR5})];
   await kernel5.createAgent({sessionId,cwd:wsR5,route:'m',modelName:'x',tools});
   reply='plan';plan=['read','read','overflow','finish'];newPhase();
   const before=requests;summaryRequests=0;
   const outcome=await kernel5.submit(sessionId,'r5 溢出恢复探针');
   const used=requests-before;
   const compactionEvents=events.filter(event=>event.type==='compaction');
   const sessionCompaction=events.filter(event=>event.type==='session'&&event.sessionId===sessionId)
    .map(event=>event.event?.type).filter(type=>String(type||'').startsWith('compaction/'));
   return {outcome,used,compactionEvents,sessionCompaction,auto:mounted?.config?.auto,
    thresholdRatio:mounted?.config?.thresholdRatio,headroom:mounted?.config?.headroomTokens,
    summaries:summaryRequests};
  }finally{
   await kernel5.close();
  }
 }

 await check('R5-a 自动压缩默认开（挂载值 auto=true，能看到阈值/headroom）',async()=>{
  const on=await runOverflowScenario({noAuto:false});
  assert.equal(on.auto,true,'dsh-compaction-basic 必须以 auto:true 挂（用户 r33 拍板：开自动压缩）');
  console.log(`     → ctx.get('compaction').config：auto=${on.auto} thresholdRatio=${on.thresholdRatio} headroomTokens=${on.headroom}`);
 });

 await check('R5-b SHEN_NO_AUTO_COMPACT=1 → 回到老行为：上下文撑爆就是死',async()=>{
  const off=await runOverflowScenario({noAuto:true});
  assert.equal(off.auto,false,'后退开关要真的关掉自动压缩');
  assert.equal(off.outcome.ok,false,'关掉自动压缩后，上下文撑爆必须照旧直接失败');
  assert.equal(off.outcome.failure?.code,'CONTEXT_WINDOW_EXCEEDED',`失败码要对：${off.outcome.failure?.code}`);
  assert.equal(off.summaries,0,'关着的时候一次摘要请求都不该发');
  assert.equal(off.compactionEvents.length,0,'关着的时候不该有任何压缩');
  console.log(`     → ok=false 失败码=${off.outcome.failure?.code} 摘要请求=${off.summaries} 压缩事件=${off.compactionEvents.length}（改前就是这个样子）`);
 });

 await check('R5-c 开着自动压缩 → 溢出时压一次再重试，任务活下来',async()=>{
  const on=await runOverflowScenario({noAuto:false});
  assert.equal(on.outcome.ok,true,`溢出应当被压缩救回来，实际失败：${on.outcome.failure?.code} ${on.outcome.failure?.message||''}`);
  assert.equal(on.outcome.turnEnd?.kind,'completed','救回来之后这一轮应当正常结束');
  assert.ok(on.summaries>=1,'必须真的调了一次摘要');
  assert.ok(on.sessionCompaction.includes('compaction/start')&&on.sessionCompaction.includes('compaction/end'),
   `会话里要有压缩的开始/结束：${JSON.stringify(on.sessionCompaction)}`);
  const event=on.compactionEvents[0];
  assert.ok(event,'必须发一条 compaction bus 事件（否则等于黑箱）');
  assert.equal(event.failed,false,'这次压缩应当成功');
  assert.equal(event.trigger,'溢出恢复','触发原因要写清是"溢出恢复"');
  assert.equal(event.sessionId,'r5-on','事件里要带会话 id（前端/后端一眼分得开）');
  assert.ok(event.after.tokens<event.before.tokens,`压缩后 token 要降：${event.before.tokens} → ${event.after.tokens}`);
  console.log(`     → ok=true turnEnd=${on.outcome.turnEnd.kind} 摘要请求=${on.summaries} 次；压缩 ${event.before.tokens} → ${event.after.tokens} token（${event.before.nodes} → ${event.after.nodes} 条），触发=${event.trigger}`);
 });
}finally{
 await kernel.close();
 await new Promise(r=>server.close(r));
}

knowledge.close();
if(failures.length){
 console.log(`\nr33 终态修复：${failures.length} 项失败`);
 for(const line of failures)console.log(`  ✘ ${line}`);
 process.exitCode=1;
}else{
 console.log('\nshen r33 terminal-state tests: OK（R1 终态不被覆盖 / R2 finish_task 自己收尾 / R3 max-tokens 如实上报）');
}
