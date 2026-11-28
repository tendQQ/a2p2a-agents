/**
 * 自我修理（模型调用失败分级重试）验收。
 *
 * 口径来自用户 2026-11-13 的原话，逐条对着断言：
 *   1) 必定失败（500）→ 重试 3 次、间隔 2s/4s/8s、最后标 blocked、错误进备注
 *   2) 401          → **不重试**，直接报错
 *   3) 429          → 按 10s/30s/60s 退避
 *   4) 正常请求（DeepSeek 官方）→ 没被这层影响，一次成功
 *
 * 跑法（每段独立起进程，输出干净好贴）：
 *   node tools/model-retry-accept.mjs pure    # 退避表/分级（纯函数）
 *   node tools/model-retry-accept.mjs 500     # 真跑假上游 500
 *   node tools/model-retry-accept.mjs 401     # 真跑假上游 401
 *   node tools/model-retry-accept.mjs 429     # 真跑假上游 429（要等 ~100 秒）
 *   node tools/model-retry-accept.mjs real    # 真跑 DeepSeek 官方
 *
 * ⚠ 全程用临时 SHEN_HOME / 临时工作区，不碰生产数据。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {classifyModelFailure,retryDelay,MODEL_RETRY_SCHEDULES,MODEL_RETRY_MAX} from '../src/model-retry.mjs';

const section=String(process.argv[2]||'pure');
const say=(...rest)=>console.log(...rest);

/** 假上游：按 mode 决定回什么，并记下每次请求的时刻（用来量真实退避间隔）。 */
function fakeUpstream(){
 let mode='ok';
 const hits=[];
 const server=createServer(async(request,response)=>{
  let body='';
  for await(const chunk of request)body+=chunk;
  const at=Date.now();
  const json=(status,payload)=>{
   hits.push({at,status});
   response.writeHead(status,{'content-type':'application/json'});
   response.end(JSON.stringify(payload));
  };
  if(mode==='500')return json(500,{error:{message:'Internal Server Error (500) —— 这条服务端永远是坏的',type:'server_error'}});
  if(mode==='401')return json(401,{error:{message:'Unauthorized (401): invalid api key',type:'authentication_error'}});
  if(mode==='429')return json(429,{error:{message:'429 Too Many Requests: rate limit exceeded',type:'rate_limit_error'}});
  hits.push({at,status:200});
  const send=payload=>response.write('data: '+JSON.stringify(payload)+'\n\n');
  response.writeHead(200,{'content-type':'text/event-stream'});
  send({id:'mock',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'链路正常'},finish_reason:null}]});
  send({id:'mock',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:4}});
  response.end('data: [DONE]\n\n');
 });
 return {server,mode:m=>{mode=m;},hits,reset:()=>hits.splice(0,hits.length)};
}

/** 两两间隔（秒，保留 1 位），用来跟退避表对账。 */
function gaps(hits){
 const out=[];
 for(let i=1;i<hits.length;i++)out.push(Math.round((hits[i].at-hits[i-1].at)/100)/10);
 return out;
}

function assertGaps(actual,expected,toleranceMs=1200){
 assert.equal(actual.length,expected.length,`重试次数不对：间隔是 ${JSON.stringify(actual)}`);
 for(let i=0;i<expected.length;i++){
  const want=expected[i]/1000;
  const got=actual[i];
  assert.ok(got>=want-0.1&&got<=want+toleranceMs/1000,
   `第 ${i+1} 次退避不对：期望约 ${want} 秒，实测 ${got} 秒（全表 ${JSON.stringify(actual)}）`);
 }
}

async function bootFake(){
 const fake=fakeUpstream();
 await new Promise(resolve=>fake.server.listen(0,'127.0.0.1',resolve));
 const home=mkdtempSync(join(tmpdir(),'shen-r8-home-'));
 const wsRoot=mkdtempSync(join(tmpdir(),'shen-r8-ws-'));
 const workspacePath=join(wsRoot,'demo');
 mkdirSync(join(workspacePath,'deliverables'),{recursive:true});
 writeFileSync(join(workspacePath,'deliverables','占位.md'),'占位');
 const knowledge=openKnowledge(home);
 knowledge.addWorkspace({id:'demo',name:'演示',path:workspacePath});
 const bus=createBus();
 const events=[];
 bus.on(event=>events.push(event));
 // 单模型兼容模式：路由名固定是 shen，dispatch 的 pickModel 默认也落到 shen。
 // （多模型模式下 dispatch 要传 resolveBackendModel 才找得到路由，那是另一件事，别混进来测。）
 process.env.SHEN_TEST_KEY='mock-only';
 const kernel=await createKernel({
  model:'mock',
  baseURL:`http://127.0.0.1:${fake.server.address().port}/v1`,
  apiKeyEnv:'SHEN_TEST_KEY',
  home:undefined,web:false,mcpServers:[],
  onEvent:event=>bus.emit(event),
 });
 const dispatcher=createDispatcher({kernel,knowledge,bus});
 const taskEvents=()=>events.filter(event=>event.type==='task');
 return {fake,knowledge,bus,kernel,dispatcher,workspacePath,home,events,taskEvents};
}

async function teardown(ctx){
 // 顺序：先停接客 → 再收内核 → 最后关库。中间留一点时间给 undici 的连接回收和 SQLite 的
 // pending 回调落地；反过来（先收内核再关 server）实测会撞 libuv 的
 // `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`（收尾竞态，不影响验收结论，
 // 但会把 exit code 弄成 1，分不清是功能坏了还是收尾抖了）。
 try{ctx.fake.server.closeAllConnections?.();}catch{}
 await new Promise(resolve=>{try{ctx.fake.server.close(()=>resolve());}catch{resolve();}});
 await new Promise(resolve=>setTimeout(resolve,150));
 try{await ctx.kernel.close();}catch{}
 await new Promise(resolve=>setTimeout(resolve,150));
 try{ctx.knowledge.close();}catch{}
}

const scheduleOf=failure=>{
 const used=[];
 for(let attempt=1;attempt<=MODEL_RETRY_MAX;attempt++)used.push(retryDelay(classifyModelFailure(failure),attempt,{failure}));
 return used;
};

try{
 if(section==='pure'){
  say('== 分级重试：退避表与错误分类（纯函数） ==');
  say('network 表（网络/超时/5xx）：',JSON.stringify(MODEL_RETRY_SCHEDULES.network));
  say('rate 表（429 限流）：',JSON.stringify(MODEL_RETRY_SCHEDULES.rate));

  const cases=[
   ['500 服务端错误',{code:'SERVER',message:'Internal Server Error (500)'}],
   ['请求超时',{code:'TIMEOUT',message:'pi-ai stream idle timeout after 300000ms'}],
   ['流中断',{code:'TRANSPORT',message:'stream ended before message_stop'}],
   ['空响应（截断）',{code:'EMPTY_RESPONSE',message:'model returned a completed response with no content'}],
   ['429 限流',{code:'RATE_LIMIT',message:'429 Too Many Requests'}],
   ['401 鉴权',{code:'AUTH',message:'Unauthorized (401): invalid api key'}],
   ['400 请求错',{code:'INVALID_REQUEST',message:'400 invalid request'}],
   ['额度用完',{code:'QUOTA_EXCEEDED',message:'insufficient balance'}],
   ['没码，正文 500',{code:'UNKNOWN',message:'HTTP 500 from upstream'}],
   ['没码，正文 429',{message:'rate limit exceeded, please retry later'}],
   ['没码，正文 401',{code:'PI_AI_ERROR',message:'401 Unauthorized'}],
   ['没码，正文超时',{code:'PI_AI_ERROR',message:'request timed out'}],
  ];
  for(const [name,failure] of cases){
   const info=classifyModelFailure(failure);
   say(`  ${name.padEnd(14,'　')} → retryable=${String(info.retryable).padEnd(5)} family=${info.family.padEnd(7)} 退避=${JSON.stringify(info.retryable?scheduleOf(failure):'不重试')}  label=${info.label}`);
  }
  // 断言就是口径：网络档 2/4/8，限流档 10/30/60，4xx 一律不重试
  assert.deepEqual(scheduleOf({code:'SERVER'}),[2000,4000,8000]);
  assert.deepEqual(scheduleOf({code:'TIMEOUT'}),[2000,4000,8000]);
  assert.deepEqual(scheduleOf({code:'TRANSPORT'}),[2000,4000,8000]);
  assert.deepEqual(scheduleOf({code:'EMPTY_RESPONSE'}),[2000,4000,8000]);
  assert.deepEqual(scheduleOf({code:'RATE_LIMIT'}),[10000,30000,60000]);
  assert.deepEqual(scheduleOf({message:'HTTP 429 too many requests'}),[10000,30000,60000]);
  assert.deepEqual(scheduleOf({message:'upstream returned 503'}),[2000,4000,8000]);
  assert.equal(classifyModelFailure({code:'AUTH'}).retryable,false);
  assert.equal(classifyModelFailure({code:'INVALID_REQUEST'}).retryable,false);
  assert.equal(classifyModelFailure({code:'QUOTA_EXCEEDED'}).retryable,false);
  assert.equal(classifyModelFailure({message:'404 Not Found'}).retryable,false);
  assert.equal(MODEL_RETRY_MAX,3);
  say('\n纯函数口径全部对上：网络档 2/4/8、限流档 10/30/60、4xx 不重试、上限 3 次');
  process.exit(0);
 }

 if(section==='500'){
  say('== 验收 1：假上游永远 500 → 重试 3 次、间隔 2/4/8、最后 blocked、错误进备注 ==');
  const ctx=await bootFake();
  try{
   ctx.fake.mode('500');
   // A. 内核层：直接看 submit 的回报
   process.env.SHEN_TEST_KEY='mock-only';
   await ctx.kernel.createAgent({sessionId:'shen-only-500',cwd:ctx.workspacePath});
   const outcome=await ctx.kernel.submit('shen-only-500','说句话');
   say('\n[内核层] submit 回报：',JSON.stringify({ok:outcome.ok,failure:outcome.failure,retries:outcome.retries}));
   say('[内核层] 上游实际收到',ctx.fake.hits.length,'次请求，状态码',JSON.stringify(ctx.fake.hits.map(h=>h.status)));
   const measured=gaps(ctx.fake.hits);
   say('[内核层] 实测间隔（秒）：',JSON.stringify(measured));
   assert.equal(outcome.ok,false,'失败必须如实回报，不许当成功');
   assert.equal(outcome.retries,3,'应当重试 3 次');
   assert.equal(ctx.fake.hits.length,4,'1 次原始 + 3 次重试 = 4 次请求');
   assertGaps(measured,[2000,4000,8000]);
   assert.match(outcome.failure.message,/500/,'失败原因要带上游正文');
   say('[内核层] 实测退避符合 2s/4s/8s ✔');

   // B. 任务层：真的走 dispatch，看任务落成什么状态
   ctx.fake.reset();
   const dispatched=ctx.dispatcher.dispatch({workspaceId:'demo',goal:'写一份一定会失败的报告'});
   await ctx.dispatcher.waitAll();
   const task=ctx.knowledge.task(dispatched.taskId);
   say('\n[任务层] 任务 #%d 状态：%s',task.id,task.status);
   say('[任务层] missing：',task.missing);
   say('[任务层] note：\n'+String(task.note||'').split('\n').map(line=>'    '+line).join('\n'));
   const taskEvent=ctx.taskEvents().filter(event=>event.taskId===task.id).pop();
   say('[任务层] 发给前端的事件：',JSON.stringify(taskEvent));
   assert.equal(task.status,'blocked','重试耗尽必须标 blocked（不是 failed）');
   assert.match(task.missing,/模型调用失败/,'missing 要说清是模型调用失败');
   assert.match(task.note,/最后错误/,'完整错误必须进备注');
   assert.match(task.note,/第 1\/3 次/,'重试记录要留在备注里');
   assert.equal(taskEvent?.status,'blocked','必须发事件给前端');
   assert.equal(taskEvent?.retries,3);
   say('\n验收 1：全部通过 ✔');
  }finally{await teardown(ctx);}
  process.exit(0);
 }

 if(section==='401'){
  say('== 验收 2：假上游永远 401 → 不重试，直接报错 ==');
  const ctx=await bootFake();
  try{
   ctx.fake.mode('401');
   process.env.SHEN_TEST_KEY='mock-only';
   await ctx.kernel.createAgent({sessionId:'shen-only-401',cwd:ctx.workspacePath});
   const outcome=await ctx.kernel.submit('shen-only-401','说句话');
   say('\n[内核层] submit 回报：',JSON.stringify({ok:outcome.ok,failure:outcome.failure,retries:outcome.retries}));
   say('[内核层] 上游实际收到',ctx.fake.hits.length,'次请求，状态码',JSON.stringify(ctx.fake.hits.map(h=>h.status)),'（不重试就该只有 1 次）');
   assert.equal(outcome.ok,false);
   assert.equal(outcome.retries,0,'401 不许重试');
   assert.equal(ctx.fake.hits.length,1,'401 只该打一次上游');
   assert.equal(classifyModelFailure(outcome.failure).retryable,false);

   ctx.fake.reset();
   const dispatched=ctx.dispatcher.dispatch({workspaceId:'demo',goal:'用坏密钥干活'});
   await ctx.dispatcher.waitAll();
   const task=ctx.knowledge.task(dispatched.taskId);
   say('\n[任务层] 任务 #%d 状态：%s',task.id,task.status);
   say('[任务层] missing：',task.missing);
   say('[任务层] note：\n'+String(task.note||'').split('\n').map(line=>'    '+line).join('\n'));
   assert.equal(task.status,'blocked');
   assert.match(task.note,/一次都没重试/,'备注要说清"这条失败不满足重试条件"');
   assert.match(task.note,/最后错误（AUTH）/,'要带错误码');
   say('\n验收 2：全部通过 ✔');
  }finally{await teardown(ctx);}
  process.exit(0);
 }

 if(section==='429'){
  say('== 验收 3：假上游永远 429 → 按 10s/30s/60s 退避（要等约 100 秒） ==');
  const ctx=await bootFake();
  try{
   ctx.fake.mode('429');
   process.env.SHEN_TEST_KEY='mock-only';
   await ctx.kernel.createAgent({sessionId:'shen-only-429',cwd:ctx.workspacePath});
   const started=Date.now();
   const outcome=await ctx.kernel.submit('shen-only-429','说句话');
   const measured=gaps(ctx.fake.hits);
   say('\n[内核层] submit 回报：',JSON.stringify({ok:outcome.ok,failure:outcome.failure,retries:outcome.retries}));
   say('[内核层] 上游实际收到',ctx.fake.hits.length,'次请求，状态码',JSON.stringify(ctx.fake.hits.map(h=>h.status)));
   say('[内核层] 实测间隔（秒）：',JSON.stringify(measured),`· 全程 ${Math.round((Date.now()-started)/1000)} 秒`);
   assert.equal(outcome.retries,3);
   assert.equal(ctx.fake.hits.length,4);
   assertGaps(measured,[10000,30000,60000],2000);
   assert.equal(classifyModelFailure(outcome.failure).family,'rate');
   say('[内核层] 实测退避符合 10s/30s/60s ✔');

   ctx.fake.reset();
   const dispatched=ctx.dispatcher.dispatch({workspaceId:'demo',goal:'撞限流也要有交代'});
   await ctx.dispatcher.waitAll();
   const task=ctx.knowledge.task(dispatched.taskId);
   say('\n[任务层] 任务 #%d 状态：%s',task.id,task.status);
   say('[任务层] missing：',task.missing);
   say('[任务层] note：\n'+String(task.note||'').split('\n').map(line=>'    '+line).join('\n'));
   assert.equal(task.status,'blocked');
   assert.match(task.missing,/429 限流/);
   say('\n验收 3：全部通过 ✔');
  }finally{await teardown(ctx);}
  process.exit(0);
 }

 if(section==='real'){
  say('== 验收 4：正常请求（DeepSeek 官方 api.deepseek.com）→ 没被重试层影响 ==');
  const home=mkdtempSync(join(tmpdir(),'shen-r8-real-'));
  const printed=[];
  const original=process.stdout.write.bind(process.stdout);
  process.stdout.write=(chunk,...rest)=>{
   if(/第 \d+ 次重试/.test(String(chunk)))printed.push(String(chunk).trim());
   return original(chunk,...rest);
  };
  const kernel=await createKernel({
   models:[{id:'main',label:'DeepSeek 官方',baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash',apiKeyEnv:'SHEN_API_KEY'}],
   home:undefined,web:false,mcpServers:[],
   onEvent:()=>{},
  });
  try{
   await kernel.createAgent({sessionId:'shen-real-check',cwd:home});
   const started=Date.now();
   const outcome=await kernel.submit('shen-real-check','只回四个字：链路正常');
   process.stdout.write=original;
   const answer=(()=>{
    try{
     const agent=kernel.agent('shen-real-check');
     const events=agent?.session?.events;
     if(!Array.isArray(events))return '';
     const last=[...events].reverse().find(event=>event.type==='assistant/message');
     return (last?.data?.message?.content??[]).filter(block=>block.type==='text').map(block=>block.text).join('\n');
    }catch{return '';}
   })();
   say('\n[真跑] submit 回报：',JSON.stringify({ok:outcome.ok,failure:outcome.failure,retries:outcome.retries}));
   say('[真跑] 耗时：',Math.round((Date.now()-started)/100)/10,'秒');
   say('[真跑] 模型回答：',answer||'（没取到正文，但不影响"一次成功"这条判定）');
   say('[真跑] 期间打过的重试行：',printed.length?JSON.stringify(printed):'（一条都没有）');
   assert.equal(outcome.ok,true,'正常请求必须一次成功');
   assert.equal(outcome.retries,0,'正常请求不许触发重试');
   assert.equal(printed.length,0,'正常请求不该出现任何重试行');
   say('\n验收 4：全部通过 ✔');
  }finally{
   process.stdout.write=original;
   await kernel.close();
  }
  process.exit(0);
 }

 say('用法：node tools/model-retry-accept.mjs [pure|500|401|429|real]');
}catch(error){
 console.error('\n验收失败：',error?.message||error);
 console.error(error?.stack||'');
 process.exit(1);
}
