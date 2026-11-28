import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {addModel,useModel,saveKey,loadRegistry,resolveModel,applyKeys} from '../src/models.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

/**
 * 端到端：**task_cancel 要真的把后端正在跑的命令杀掉**。
 *
 * 这是 cancel-kill-test 的上一层——那个测的是"工具观测 signal"，
 * 这个测的是**整条链路**：
 *
 *   task_cancel 工具
 *     → cancelTask(session_id)
 *     → kernel.cancel(sessionId)
 *     → DSH 把 exec.signal abort 掉
 *     → run_command 杀掉整棵进程树并结算
 *     → 任务收尾（DSH 的取消要等工具停稳）
 *
 * 用假模型让后端真的去跑一条**会一直写文件的循环命令**，
 * 然后从外面点取消，看那个文件是不是立刻停止增长。
 * 文件还在长 = 取消没生效（用户报的就是这个）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-cancel-e2e-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-cancel-e2e-ws-'));
const marker=join(wsRoot,'命令还在跑.txt');
const loop=`for($i=0;$i -lt 400;$i++){ Add-Content -LiteralPath '${marker}' -Value $i; Start-Sleep -Milliseconds 300 }`;

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/**
 * 读标记文件的行数。
 * ★ 必须容忍瞬时 EBUSY：写方（pwsh 的 Add-Content）正在追加时，Windows 会把文件锁住，
 * `readFileSync` 直接抛 —— 第一版就是这么随机挂的（跑整套时才复现，单跑不一定）。
 * 一直读不到就返回 -1，让断言以"读不到"暴露，而不是伪装成 0。
 */
async function countLines(){
 for(let attempt=0;attempt<50;attempt++){
  try{
   if(!existsSync(marker))return 0;
   return readFileSync(marker,'utf8').split('\n').filter(line=>line.trim()).length;
  }catch{await sleep(20);}
 }
 return -1;
}
const withTimeout=(promise,ms,label)=>Promise.race([
 promise,
 new Promise((_resolve,reject)=>setTimeout(()=>reject(new Error(`${label}：${ms}ms 内没收尾`)),ms)),
]);
async function waitFor(check,timeoutMs,label){
 const end=Date.now()+timeoutMs;
 for(;;){
  // ★ 必须 await：check 可能是 async 的（比如读文件要重试 EBUSY），
  // 不 await 的话拿到的是 Promise（恒真）→ 立刻返回，后面全在抢跑。
  if(await check())return;
  if(Date.now()>end)throw new Error(`${label}（等了 ${timeoutMs}ms）`);
  await sleep(200);
 }
}

// 假模型：后端第一轮就调 run_command 跑那条循环命令
// 带 HANG_THIS_TURN 的请求故意**不回话**，用来模拟"模型卡住时被取消"
const hanging=[];
const model=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 if(body.includes('HANG_THIS_TURN')){hanging.push(res);return;}
 const parsed=JSON.parse(body);
 const hasToolResult=(parsed.messages||[]).some(message=>message.role==='tool');
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=event=>res.write('data: '+JSON.stringify(event)+'\n\n');
 if(!hasToolResult){
  send({id:'b1',choices:[{index:0,delta:{role:'assistant',content:'开始跑长命令。'},finish_reason:null}]});
  send({id:'b1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'bt1',type:'function',
   function:{name:'run_command',arguments:JSON.stringify({command:loop})}}]},finish_reason:null}]});
  send({id:'b1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:20,completion_tokens:5}});
 }else{
  send({id:'b2',choices:[{index:0,delta:{role:'assistant',content:'跑完了。'},finish_reason:null}]});
  send({id:'b2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:2}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));

process.env.SHEN_HOME=home;
const knowledge=openKnowledge(home);
let kernel=null;
let sessionId='';
let taskId=null;
try{
 knowledge.addWorkspace({id:'proj',name:'项目',path:wsRoot});
 addModel(home,{id:'main',baseURL:`http://127.0.0.1:${model.address().port}/v1`,model:'mock'});
 saveKey(home,resolveModel(home,'main').apiKeyEnv,'sk-cancel-12345678');
 useModel(home,'main','frontend');useModel(home,'main','backend');
 applyKeys(home);

 const registry=loadRegistry(home);
 const bus=createBus();
 kernel=await createKernel({models:registry.items,home,persona:stablePrompt(knowledge),onEvent:()=>{}});
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,
  resolveBackendModel:id=>{
   const entry=resolveModel(home,id||loadRegistry(home).backend)||loadRegistry(home).items[0];
   return {id:entry.id,route:entry.id,name:entry.model,entry};
  },
  resolvePreset:()=>null,hasWebSearch:false});

 // task_cancel 走的取消回调，跟 bin/shen.mjs 里给的一模一样
 const [taskCancel]=workspaceTools({knowledge,dispatcher,workspacesRoot:wsRoot,
  cancelTask:sid=>kernel.cancel(sid)}).filter(item=>item.name==='task_cancel');

 const dispatched=dispatcher.dispatch({workspaceId:'proj',goal:'跑一条会一直写文件的长命令'});
 taskId=dispatched.taskId;
 sessionId=`shen-backend-proj-${taskId}`;

 // 1. 后端真的跑起来了（文件在长）
 await waitFor(async()=>await countLines()>0,30_000,'后端的长命令要真的跑起来');
 assert.equal(knowledge.task(taskId).status,'running','这时候任务应该是在跑');
 console.log(`  后端真的在跑：命令已经写了 ${await countLines()} 行 ✔`);

 // 2. 从外面点取消（走真的 task_cancel 工具）
 const cancelled=await taskCancel.execute({id:taskId},{signal:new AbortController().signal});
 assert.equal(cancelled.status,'cancelled','task_cancel 要立刻把任务标成 cancelled');
 assert.equal(knowledge.task(taskId).status,'cancelled');

 // 3. 取消要"停稳"：DSH 会等工具收尾，不能永远挂着
 await withTimeout(dispatcher.waitAll(),20_000,'取消之后后端任务收尾');

 // 4. 命令真死了：行数不再增长
 await sleep(400);
 const atCancel=await countLines();
 await sleep(2_500);
 const later=await countLines();
 assert.ok(atCancel>0,`读不到标记文件（${atCancel}）——测试自身出问题了，不是取消没生效`);
 assert.equal(later,atCancel,
  `取消后命令还在写文件（${atCancel} → ${later} 行）——task_cancel 没真的杀掉进程树`);
 console.log(`  点取消后：${atCancel} 行 → 2.5 秒后还是 ${later} 行，命令真的死了 ✔`);

 // 5. 任务不能被收尾逻辑覆盖回别的状态
 assert.equal(knowledge.task(taskId).status,'cancelled',
  '取消后状态必须还是 cancelled，不能被 runTask 的收尾覆盖成 done/failed');
 console.log('  取消后的状态没有被收尾逻辑覆盖 ✔');

 // 6. 取消发生在"模型还没回话"时：状态不能被收尾逻辑覆盖成 failed
 //    （这条原来是没测到的竞态：HTTP 请求被 abort → 适配器抛错 →
 //      runTask 的 catch 会把已经 cancelled 的任务改成 failed）
 const hung=dispatcher.dispatch({workspaceId:'proj',goal:'HANG_THIS_TURN 这个任务挂住别回话'});
 await waitFor(()=>hanging.length>0,20_000,'假模型要收到那条会挂住的请求');
 await taskCancel.execute({id:hung.taskId},{signal:new AbortController().signal});
 await withTimeout(dispatcher.waitAll(),20_000,'挂住的任务取消后要收尾');
 assert.equal(knowledge.task(hung.taskId).status,'cancelled',
  '取消就是取消：模型卡住时被取消，状态不能被收尾逻辑覆盖成 failed');
 console.log('  模型卡住时取消：状态仍然是 cancelled（没被覆盖）✔');

 console.log('shen cancel e2e: OK（task_cancel 真的杀掉了后端在跑的命令）');
}finally{
 // 兜底：万一上面断言失败在半路，别把 pwsh 循环留成孤儿
 try{if(sessionId&&kernel)kernel.cancel(sessionId);}catch{}
 for(const res of hanging){try{res.end();}catch{}try{res.destroy?.();}catch{}}
 await sleep(500);
 if(kernel)await kernel.close().catch(()=>{});
 knowledge.close();
 await new Promise(resolve=>model.close(resolve));
}
