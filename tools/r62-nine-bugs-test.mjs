/**
 * r62：修 9 条已核验 bug 的回归测试（每条都是"改前能复现、改后必须过"）。
 *
 * 依据：deliverables/2026-11-20-r61-review-verify.md（11 条 = 真 10 + 部分真 1 + 假 0）。
 * 这份测试**不许**为了迁就实现而放宽断言：每条都按"用户的损失"来判，而不是按"函数返回值"。
 *
 * 跑法：node tools/r62-nine-bugs-test.mjs
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,statSync,rmSync,appendFileSync,existsSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {basicTools} from '../src/basic-tools.mjs';
import {taskTools} from '../src/backend.mjs';
import {stopAll} from '../src/stop.mjs';
import {createEffects} from '../src/effects.mjs';
import {createTriggers} from '../src/triggers.mjs';
import {ExternalPlugin} from '../src/plugins/external.mjs';
import {fingerprint,lookup,resetVersionRegistry} from '../src/version-guard.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-r62-'));
// ExternalPlugin.waitReady 的轮询定时器是 unref 的（库有意不吊住进程）；测试进程要自己拿住句柄，
// 否则子进程一退出 node 就空转退出，await start() 永远不 settle。
const keeper=setInterval(()=>{},1000);
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const finishOf=(knowledge,taskId,workspacePath)=>taskTools({knowledge,taskId,workspacePath})
 .find(tool=>tool.name==='finish_task');

// ════════════════════════════════════════════════════════════════════════════
// 1. 大文件读写指纹一致 + 拿不到正文时不许说"直接写就行"
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[1] 大文件指纹（version-guard / basic-tools）\n');
{
 resetVersionRegistry();
 const knowledge=openKnowledge(join(home,'k1'));
 const dir=join(home,'big');mkdirSync(dir,{recursive:true});
 const exec={agent:{session:{id:'r62-bigfile'}}};
 const tools=basicTools({cwd:home,knowledge,readAnywhere:true,writeAnywhere:true});
 const read=tools.find(t=>t.name==='read'),write=tools.find(t=>t.name==='write');
 const MiB=1024*1024;

 // 1a 恰好 8 MiB：走"整份读进内存"那条路，读后必须能直接写
 const exact=join(dir,'exact-8mib.txt');
 writeFileSync(exact,'a'.repeat(8*MiB),'utf8');
 await read.execute({path:exact},exec);
 const w1=await write.execute({path:exact,content:'EXACT-OK'},exec);
 check('恰好 8 MiB：读后直接写成功（不再被 stat 指纹误判成 stale）',
  Boolean(w1.written)&&!w1.refused,JSON.stringify(w1).slice(0,240));

 // 1b 8 MiB + 1：走**流式**哈希那条路；读登记的指纹必须和写前算的一样
 const over=join(dir,'over-8mib.txt');
 writeFileSync(over,'b'.repeat(8*MiB+1),'utf8');
 await read.execute({path:over},exec);
 const entry=lookup(over,{session:'r62-bigfile'});
 const current=await fingerprint(over);
 check('8 MiB+1：read 登记的指纹 = 写前算的指纹（同一种指纹，都是全文件 SHA-256）',
  Boolean(entry)&&entry.hash===current.hash&&current.mode==='hash-stream',
  JSON.stringify({read:entry?.hash?.slice(0,16),write:current.hash.slice(0,16),mode:current.mode}));
 const w2=await write.execute({path:over,content:'OVER-OK'},exec);
 check('8 MiB+1：读后直接写成功（改前这里必被判 stale）',Boolean(w2.written)&&!w2.refused,
  JSON.stringify(w2).slice(0,240));

 // 1c 真被外部改过（还是大文件）：拒写 + contentAvailable:false + 不许给 latest + 基线不许动
 const changed=join(dir,'changed-8mib.txt');
 writeFileSync(changed,'c'.repeat(8*MiB+1),'utf8');
 await read.execute({path:changed},exec);
 appendFileSync(changed,'外部追加的一小段','utf8');     // 别的程序改的
 const sizeChanged=statSync(changed).size;
 const s1=await write.execute({path:changed,content:'MODEL-WRITE-1'},exec);
 check('大文件被外部改过：拒写（written:false / stale-content-returned）',
  s1.written===false&&s1.refused==='stale-content-returned',JSON.stringify(s1).slice(0,240));
 check('且明确 contentAvailable:false，并且**没有** latest 字段（不给假正文）',
  s1.contentAvailable===false&&!('latest' in s1),JSON.stringify(Object.keys(s1)));
 check('提示要求"必须重新读取"，不再出现"直接写就行"',
  /必须重新读取/.test(s1.next||'')&&!/直接写就行/.test(s1.next||''),s1.next);
 const s2=await write.execute({path:changed,content:'MODEL-WRITE-2'},exec);
 check('★ 会话基线没被挪动：第二次写仍被拒、文件大小一个字节都没变（改前这里会整文件覆盖）',
  s2.written===false&&statSync(changed).size===sizeChanged,
  JSON.stringify({written:s2.written,sizeNow:statSync(changed).size,sizeBefore:sizeChanged}));

 // 1d 对照：小文件冲突仍然交回**完整正文**，并把基线挪到最新版（老语义不能丢）
 const small=join(dir,'small.txt');
 writeFileSync(small,'abc','utf8');
 await read.execute({path:small},exec);
 writeFileSync(small,'ABCD','utf8');                    // 外部改
 const t1=await write.execute({path:small,content:'MINE'},exec);
 check('小文件冲突：交回完整正文（contentAvailable:true + latest=ABCD）',
  t1.contentAvailable===true&&t1.latest==='ABCD',JSON.stringify(t1).slice(0,240));
 const t2=await write.execute({path:small,content:'MINE'},exec);
 check('小文件：基线已挪到最新版，第二次写放行（老语义不变）',Boolean(t2.written)&&t2.written===small,
  JSON.stringify(t2).slice(0,200));
 knowledge.close();
}

// ════════════════════════════════════════════════════════════════════════════
// 2. 外部插件坏形状 JSON 不许打崩宿主
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[2] 外部插件协议边界（plugins/external.mjs）\n');
{
 const mk=(args,onStatus=()=>{})=>new ExternalPlugin({
  manifest:{id:'r62-bad',command:process.execPath,args,dir:home,scope:'both',permissions:{}},
  config:{},home,log:()=>{},onStatus});

 const cases=[
  ['null 载荷','process.stdout.write("null\\n")',/非 null 的 JSON 对象/],
  ['空对象 {}','process.stdout.write(JSON.stringify({})+"\\n")',/缺少 type/],
  ['{"type":"ready","tools":{}}','process.stdout.write(JSON.stringify({type:"ready",tools:{}})+"\\n")',
   /ready\.tools 必须是数组/],
  ['超长无换行缓冲','process.stdout.write("x".repeat(1500000))',/还没换行/],
 ];
 for(const [label,script,pattern] of cases){
  const statuses=[];
  const plugin=mk(['-e',script],state=>statuses.push(state));
  let startError=null;
  await plugin.start().catch(error=>{startError=error;});
  await sleep(150);
  check(`喂 ${label} → 插件自己变 broken（宿主活着）`,
   plugin.status==='broken'&&Boolean(plugin.lastError),`status=${plugin.status} lastError=${plugin.lastError}`);
  check(`喂 ${label} → 原因是"协议错误"且说得清是哪一种`,
   /协议错误/.test(plugin.lastError||'')&&pattern.test(plugin.lastError||''),plugin.lastError);
  check(`喂 ${label} → 状态回调报过 broken / start() 如实失败（不假装成功）`,
   statuses.some(s=>s.state==='broken')||Boolean(startError),
   JSON.stringify({statuses,startError:startError?.message}));
  try{await plugin.stop();}catch{}
 }

 // 正例 + 在飞请求：ready 之后来一行 null，在飞的请求必须被**立刻拒掉**（不是挂到 300 秒）
 const held=`
const readline=require('readline');
const rl=readline.createInterface({input:process.stdin});
rl.on('line',line=>{
 let msg=null;try{msg=JSON.parse(line);}catch{return;}
 if(msg.type==='init')process.stdout.write(JSON.stringify({type:'ready',tools:[{name:'hold',description:'hold'}]})+'\\n');
});
`;
 const stateEvents=[];
 const good=mk(['-e',held],state=>stateEvents.push(state));
 await good.start();
 check('正常 ready 仍然能起来（没把好插件一起打死）',good.status==='ready'&&good.tools.length===1,
  `status=${good.status} tools=${good.tools.length}`);
 const inflight=good.callTool('hold',{});
 let inflightError=null;
 inflight.catch(error=>{inflightError=error;});
 good.feed('null\n');
 await sleep(80);
 check('ready 之后来坏消息 → 在飞的请求被拒（failAll）',Boolean(inflightError),
  String(inflightError?.message||'（还挂着）'));
 check('ready 之后来坏消息 → 插件标 broken 并回调 broken',
  good.status==='broken'&&stateEvents.some(s=>s.state==='broken'),good.lastError);
 try{await good.stop();}catch{}
}

// ════════════════════════════════════════════════════════════════════════════
// 3. 通道事件去重必须含 channel / state
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[3] 触发器事件指纹（triggers.mjs）\n');
{
 const fired=[];
 const listeners=new Set();
 const bus={on(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  emit(event){for(const fn of [...listeners])fn(event);}};
 const channelRow={id:1,kind:'event',enabled:1,workspace:'ws',
  spec:JSON.stringify({type:'channel-status'}),model:'',last_fired_at:''};
 const taskRow={id:2,kind:'event',enabled:1,workspace:'ws',
  spec:JSON.stringify({type:'task',status:'done'}),model:'',last_fired_at:''};
 const knowledge={
  listTriggers:({kind}={})=>(kind==='event'?[channelRow,taskRow]:[]),
  markFired(){},
 };
 const dispatcher={dispatch(payload){fired.push(payload);return {taskId:fired.length};}};
 const triggers=createTriggers({knowledge,bus,dispatcher,intervalMs:999999});
 triggers.start();
 // 4 个不同的通道事件（同一分钟内）：ready / expired / 另一通道 ready / send_failed
 bus.emit({type:'channel-status',channel:'wechat',state:'ready'});
 bus.emit({type:'channel-status',channel:'wechat',state:'expired'});
 bus.emit({type:'channel-status',channel:'qq',state:'ready'});
 bus.emit({type:'channel-status',channel:'wechat',state:'send_failed'});
 check('一分钟内 4 个不同通道事件必须派活 4 次（ready → expired 尤其不能挤掉）',fired.length===4,
  `实际派活 ${fired.length} 次（改前是 1 次，实测那 4 个只派了 1 次）`);
 // 完全相同的一条事件在窗口内还是要去重（别把去重整没了）
 bus.emit({type:'channel-status',channel:'wechat',state:'ready'});
 check('同一条事件重复 emit 仍然去重（窗口内不再派）',fired.length===4,`实际 ${fired.length}`);
 // 任务事件没有 channel/state：指纹与以前一致
 bus.emit({type:'task',taskId:77,status:'done'});
 bus.emit({type:'task',taskId:77,status:'done'});
 check('任务事件：同一任务同一状态重复 emit 只派一次',fired.length===5,`实际 ${fired.length}`);
 triggers.stop();
}

// ════════════════════════════════════════════════════════════════════════════
// 4. 取消后不许再提交回答
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[4] 取消后仍提交回答（dispatch.answerTask）\n');
{
 const k=openKnowledge(join(home,'k4'));
 const ws=join(home,'w4');
 k.addWorkspace({id:'w4',name:'四',path:ws});
 const bus=createBus();
 const submits=[];
 let release=()=>{};const gate=new Promise(resolve=>{release=resolve;});
 let taskId=0;
 const kernel={
  createAgent:async()=>{},
  closeAgent:async()=>{},
  cancel:()=>true,
  submit:async(sessionId,text)=>{
   submits.push({sessionId,text});
   if(text==='占住队列'){await gate;return {};}
   const finish=finishOf(k,taskId,ws);
   if(text==='要继续做的活'){await finish.execute({summary:'得问一句',ask:'继续还是停？'},{});return {};}
   await finish.execute({summary:'做完了'},{});return {};
  },
 };
 const dispatcher=createDispatcher({kernel,knowledge:k,bus,home,
  resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});
 const first=dispatcher.dispatch({workspaceId:'w4',goal:'要继续做的活'});
 taskId=first.taskId;
 await dispatcher.waitAll();
 check('先挂成 waiting（后端起澄清）',k.task(taskId).status==='waiting',k.task(taskId).status);
 const blocker=dispatcher.dispatch({workspaceId:'w4',goal:'占住队列'});
 await sleep(30);
 const answered=await dispatcher.answerTask(taskId,'继续');
 check('回答后立刻是 running 且排进队列',answered.status==='running',answered.status);
 const beforeCancel=submits.length;
 k.updateTask(taskId,{status:'cancelled',missing:'被用户取消'});
 release();                                     // 放行前一个活 → 轮到"回答"这一轮
 await dispatcher.waitAll();
 const afterCancel=submits.length;
 check('★ 取消后那一条回答**一次都没提交**（红线：取消后不再派发）',afterCancel===beforeCancel,
  `取消后又提交了 ${afterCancel-beforeCancel} 次：${JSON.stringify(submits.slice(beforeCancel))}`);
 check('取消后状态稳稳是 cancelled（没被回答那轮盖回去）',k.task(taskId).status==='cancelled',k.task(taskId).status);
 check('前一个活被放行后自己跑完了（队列没卡死）',
  ['blocked','waiting','done'].includes(k.task(blocker.taskId).status),k.task(blocker.taskId).status);
 k.close();
}

// ════════════════════════════════════════════════════════════════════════════
// 5. 回答竞态：旧轮收尾不许改新轮状态
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[5] 回答竞态 / 轮次隔离（dispatch 的 generation）\n');
{
 const k=openKnowledge(join(home,'k5'));
 const ws=join(home,'w5');
 k.addWorkspace({id:'w5',name:'五',path:ws});
 const bus=createBus();
 const events=[];
 bus.on(event=>{if(event.type==='task')events.push(`${event.taskId}:${event.status}`);});
 let taskId=0;
 let agentBusy=false;
 const submits=[];
 const runningAtResume=[];
 let dispatcher=null;
 const kernel={
  createAgent:async()=>{},
  closeAgent:async()=>{},
  agent:()=>({status:agentBusy?'running':'idle'}),
  cancel:()=>true,
  submit:async(sessionId,text)=>{
   submits.push(text);
   const finish=finishOf(k,taskId,ws);
   if(text==='第一轮'){
    await finish.execute({summary:'问一句',ask:'继续吗？'},{});
    agentBusy=true;                       // 旧轮"尾轮还在跑" → 卡在 settleTail 里
    return {};
   }
   runningAtResume.push(dispatcher.runningCount());
   await finish.execute({summary:'第二轮做完了'},{});
   return {};
  },
 };
 dispatcher=createDispatcher({kernel,knowledge:k,bus,home,tailGraceMs:40,tailMaxWaitMs:4000,
  resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});
 const dispatched=dispatcher.dispatch({workspaceId:'w5',goal:'第一轮'});
 taskId=dispatched.taskId;
 await sleep(150);                                  // 等它挂成 waiting，旧轮进 settleTail
 check('第一轮跑完挂成 waiting',k.task(taskId).status==='waiting',k.task(taskId).status);
 await dispatcher.answerTask(taskId,'继续');         // 新轮开张（旧轮还卡在 settleTail 里）
 agentBusy=false;                                   // 放行旧轮收尾
 await dispatcher.waitAll();
 const finalStatus=k.task(taskId).status;
 check('最终状态是 done（旧轮没把新一轮标成 blocked）',finalStatus==='done',finalStatus);
 check('★ 事件里没有假的 blocked（改前实测序列 running, running, blocked, done）',
  !events.includes(`${taskId}:blocked`),events.join(' → '));
 check('★ 新轮跑起来时 running 表里正好 1 条（旧轮 finally 没删掉新轮的登记）',
  runningAtResume.length===1&&runningAtResume[0]===1,JSON.stringify(runningAtResume));
 check('全部跑完之后 running 表是空的（没有泄漏）',dispatcher.runningCount()===0,dispatcher.runningCount());
 check('答案确实提交了（新轮真的在跑，不是靠"什么都不动"蒙混）',submits.includes('继续'),JSON.stringify(submits));
 k.close();
}

// ════════════════════════════════════════════════════════════════════════════
// 6. 全停不许只查最新 200 条
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[6] /stop 全停与 200 条死角（stop.mjs / knowledge.listActiveTasks）\n');
{
 const k=openKnowledge(join(home,'k6'));
 k.addWorkspace({id:'w6',name:'六',path:join(home,'w6')});
 // 先造那条活跃的老任务（id 最小），再灌 200 条"已完成"把它挤出最新 200 条
 const old=k.addTask({workspace:'w6',goal:'很早以前就在跑的活',sessionId:'shen-backend-w6-old'});
 k.updateTask(old.id,{status:'running'});
 for(let i=0;i<200;i++){
  const row=k.addTask({workspace:'w6',goal:`历史任务 ${i}`});
  k.updateTask(row.id,{status:'done'});
 }
 const visibleToOldQuery=k.listTasks({limit:200}).some(row=>row.id===old.id);
 check('（前提）旧写法 listTasks({limit:200}) 确实看不到那条老活跃任务',visibleToOldQuery===false,
  `可见=${visibleToOldQuery}`);
 const cancelledSessions=[];
 const result=stopAll({knowledge:k,sessionId:'front',
  kernel:{interrupt:()=>true,cancel:sessionId=>cancelledSessions.push(sessionId)}});
 check('★ 201 条里那条更早的 running 必须被停掉',result.cancelled.includes(old.id),
  `停掉 ${JSON.stringify(result.cancelled)}`);
 check('它的后端会话真的收到了 cancel',cancelledSessions.includes('shen-backend-w6-old'),
  JSON.stringify(cancelledSessions));
 check('它现在状态是 cancelled',k.task(old.id).status==='cancelled',k.task(old.id).status);
 check('已完成的 200 条一个都没被碰',
  k.listTasks({limit:200}).filter(row=>row.status==='done').length===200,
  String(k.listTasks({limit:200}).filter(row=>row.status==='done').length));
 k.close();
}

// ════════════════════════════════════════════════════════════════════════════
// 7. pickModel 在 try 外 → 任务永久 pending
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[7] 选模失败不许把任务留在 pending（dispatch.runTask）\n');
{
 const k=openKnowledge(join(home,'k7'));
 k.addWorkspace({id:'w7',name:'七',path:join(home,'w7')});
 k.setWorkspaceModels('w7',['m1']);
 const bus=createBus();
 let release=()=>{};const gate=new Promise(resolve=>{release=resolve;});
 const kernel={
  createAgent:async()=>{},closeAgent:async()=>{},cancel:()=>true,
  submit:async(sessionId,text)=>{if(text==='占住队列')await gate;return {};},
 };
 const dispatcher=createDispatcher({kernel,knowledge:k,bus,home,
  resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});
 dispatcher.dispatch({workspaceId:'w7',goal:'占住队列'});
 const queued=dispatcher.dispatch({workspaceId:'w7',goal:'模型后来被禁',modelId:'m1'});
 k.setWorkspaceModels('w7',['m2']);        // 入队之后才改允许模型 → 选模会抛
 release();
 await dispatcher.waitAll();
 const row=k.task(queued.taskId);
 check('任务落成明确的失败态（不是永远 pending）',row.status==='failed',row.status);
 check('失败原因写清是被允许模型挡住的（不是无声吞）',
  /只允许用这些模型|派活失败/.test(row.missing||''),row.missing);
 k.close();
}

// ════════════════════════════════════════════════════════════════════════════
// 8. 坏 effects.json 不许被静默覆盖
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[8] 副作用队列坏了不许当空队列（effects.mjs）\n');
{
 const dir=join(home,'fx');
 mkdirSync(dir,{recursive:true});
 const file=join(dir,'effects.json');
 const brokenBody='{ "version": 1, "items": [ {"id":"notify:a"  <-- 这里坏了';
 writeFileSync(file,brokenBody,'utf8');
 const logs=[];
 const queue=createEffects({home:dir,file,log:(level,message)=>logs.push(`${level}:${message}`),
  handlers:{notify:async()=>{}}});
 check('解析错误 → 记 loadError（不是当成"首次启动空队列"）',Boolean(queue.loadError()),queue.loadError());
 check('并且报了一条 error 级日志（人看得见）',logs.some(line=>line.startsWith('error:')),JSON.stringify(logs));
 const enqueued=queue.enqueue('notify','a',{text:'新的一条'});
 check('入队被拒绝（status:blocked），不是"悄悄咽下去"',enqueued.status==='blocked'&&enqueued.blocked===true,
  JSON.stringify(enqueued));
 check('★ 原文件一个字节都没变（改前这里会被覆盖成只有新项）',
  readFileSync(file,'utf8')===brokenBody,readFileSync(file,'utf8').slice(0,60));
 let saveThrew=false;
 try{queue.save();}catch{saveThrew=true;}
 check('save() 直接报错（暂停写入，而不是覆盖原件）',saveThrew);
 const recovered=queue.recover();
 check('恢复入口：坏文件被改名备份，不是被删掉',
  recovered.recovered===true&&existsSync(recovered.backup)&&readFileSync(recovered.backup,'utf8')===brokenBody,
  JSON.stringify(recovered));
 check('恢复后队列从空开始并且能正常写',queue.blocked()===false&&existsSync(file)&&
  JSON.parse(readFileSync(file,'utf8')).items.length===0);
 const after=queue.enqueue('notify','b',{text:'恢复后的新一条'});
 check('恢复之后入队恢复正常',after.status==='pending',JSON.stringify(after));
 await sleep(40);
 queue.stop();

 // 结构错（是合法 JSON 但形状不对）同样不许当空队列
 const dir2=join(home,'fx2');mkdirSync(dir2,{recursive:true});
 const file2=join(dir2,'effects.json');
 writeFileSync(file2,'{"version":1,"items":{"a":1}}','utf8');
 const q2=createEffects({home:dir2,file:file2,handlers:{}});
 check('结构错（items 不是数组）也算"坏"，不许当空队列',q2.blocked()===true&&/结构不对/.test(q2.loadError()),
  q2.loadError());
 check('结构错时原文件也没被改',readFileSync(file2,'utf8')==='{"version":1,"items":{"a":1}}');
 q2.stop();

 // 对照：文件不存在（ENOENT）仍然算"首次启动、空队列"
 const freshDir=join(home,'fx-fresh');
 const freshQueue=createEffects({home:freshDir,file:join(freshDir,'effects.json'),handlers:{}});
 check('ENOENT 仍然算空队列（不能把正常首启也判成坏）',freshQueue.blocked()===false,freshQueue.loadError());
 freshQueue.stop();
}

// ════════════════════════════════════════════════════════════════════════════
// 9. 微信游标：方案 b —— 保留 at-most-once，把"不丢不重"改成诚实的描述
// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n[9] 微信游标语义的文案（channel-kit / wechat / wechat-store）\n');
{
 const readSrc=rel=>readFileSync(new URL(`../${rel==='channel-kit.mjs'?'src':'plugins/connector-wechat'}/${rel}`,import.meta.url),'utf8');
 const ck=readSrc('channel-kit.mjs'),wx=readSrc('protocol.mjs'),store=readSrc('store.mjs');
  // 这句谎话的具体做法：**凡是提到"不丢不重"的行，都必须同时把它标成"以前的/假的/不再"**
  // （诚实的注释会引述旧说法，所以不能简单断言"全文不出现这个字符串"）。
  const claimLines=(text)=>text.split(/\r?\n/).filter(line=>line.includes('不丢不重'));
  const badClaim=(rel)=>claimLines(readSrc(rel))
   .filter(line=>!/以前|不再|假的|已改掉|别再说|不是/.test(line));
  const offenders=[...badClaim('channel-kit.mjs'),...badClaim('protocol.mjs'),...badClaim('store.mjs')];
  check('源码里不再**声称**"不丢不重"（提到它的行都带"以前/不再/假的"标记）',
   offenders.length===0,JSON.stringify(offenders));
 check('channel-kit 明写 at-most-once 与可丢失窗口',
  /at-most-once/.test(ck)&&/可丢失窗口/.test(ck)&&/永久丢了/.test(ck));
 check('wechat 的 ack 注释不再宣称"不丢不重"',/at-most-once/.test(wx)&&/会丢/.test(wx));
 check('wechat-store 的 sync.json 注释也如实说是 at-most-once',/at-most-once/.test(store));
}

// ════════════════════════════════════════════════════════════════════════════
process.stdout.write('\n');
clearInterval(keeper);
rmSync(home,{recursive:true,force:true});
if(fail.length){
 process.stdout.write(`shen2 r62 nine-bugs tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('shen2 r62 nine-bugs tests: OK（9 条全修：大文件指纹 / 插件协议边界 / 事件指纹 / 取消后不提交 / 轮次隔离 / 全停全量 / 选模失败落库 / 坏队列不覆盖 / 游标文案诚实）\n');
