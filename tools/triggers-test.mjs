/**
 * 触发器（src/triggers.mjs）回归测试。
 *
 * 这一版专门钉住上一轮那三个问题：
 *  1. `fired` 永久集合 → 一条 trigger 一辈子只触发一次（功能形同废掉）
 *  2. origin / triggerContext 被 dispatch 静默丢掉
 *  3. knowledge.listTriggers / markFired 没落地
 *
 * 时间用「把 last_fired_at 往回拨」来造，不真等 60 秒——测试要快、要稳。
 * （真等 70 秒的那份验收是 tools/triggers-accept.mjs，人工跑、贴原始输出。）
 */
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stageOf} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createTriggers,parseTriggerSpec,matches,goalWithOrigin} from '../src/triggers.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-triggers-'));
const dbPath=join(home,'brain','knowledge.db');
console.log(`临时 SHEN_HOME：${home}`);
console.log(`实际解析出的 db 路径：${dbPath}`);

const knowledge=openKnowledge(home);
let closed=false;
const close=()=>{if(!closed){closed=true;try{knowledge.close();}catch{}rmSync(home,{recursive:true,force:true});}};
process.on('exit',close);

knowledge.addWorkspace({id:'ws',name:'测试工作区',path:join(home,'ws')});

// ── 0) spec 解析 ───────────────────────────────────────────────────────────
assert.deepEqual(parseTriggerSpec('every 30s'),{type:'interval',ms:30000});
assert.deepEqual(parseTriggerSpec('every 1m'),{type:'interval',ms:60000});
assert.deepEqual(parseTriggerSpec('every 2h'),{type:'interval',ms:7200000});
assert.deepEqual(parseTriggerSpec('*/5 * * * *'),{type:'cron',minute:null,step:5,hour:null});
assert.deepEqual(parseTriggerSpec('30 14 * * *'),{type:'cron',minute:30,step:0,hour:14});
assert.throws(()=>parseTriggerSpec('every 0m'),/不支持/);
assert.throws(()=>parseTriggerSpec('天天早上'),/不支持/);
assert.throws(()=>parseTriggerSpec(''),/不能为空/);
const fullCron=parseTriggerSpec('* 12 1 11 7');
assert.deepEqual(fullCron,{type:'cron',fields:[
 {wildcard:true,values:null},...[[12],[1],[11],[0]].map(values=>({wildcard:false,values:new Set(values)})),
]},'五段都要解析，周日 7 归一为 0');
assert.throws(()=>parseTriggerSpec('* 12 32 11 7'),{message:'不支持的触发 spec: * 12 32 11 7（日字段 值 32 越界，允许 1–31）'});
console.log('OK spec 解析');

// ── 1) 事件谓词白名单 ─────────────────────────────────────────────────────
assert.equal(matches({type:'task',status:'done'},{type:'task',status:'done'}),true);
assert.equal(matches({type:'task',status:'done'},{type:'task',status:'failed'}),false);
// 白名单：spec 里写了白名单外的键，就当没匹配（不许拿用户数据当命令）
assert.equal(matches({type:'task',evil:'rm -rf'},{type:'task',evil:'rm -rf'}),false);
assert.equal(matches(null,{type:'task'}),false);
assert.equal(matches([],{type:'task'}),false);
assert.equal(matches({},{type:'task'}),false,'空谓词不能匹配一切，否则每条事件都会派活');
assert.equal(matches({taskId:7},{taskId:'7'}),true,'数字/字符串比字面值，7 和 "7" 是同一条任务');
console.log('OK 事件谓词白名单');

// ── 2) interval：刚注册不该立刻炸，满一个周期才触发 ────────────────────────
const dispatched=[];
// 这个 dispatcher 是**替身**，但按真 dispatch 的契约做两件事：记账 + 真的插一行 tasks。
// 为什么替身：真 dispatch 要起内核会话（要模型/密钥），单测里跑不动；
// 「真 dispatch 也照样多出一行」由 tools/triggers-accept.mjs 用真 createDispatcher 证明。
const dispatcher={dispatch:payload=>{
 const task=knowledge.addTask({workspace:payload.workspaceId,goal:payload.goal,origin:payload.origin});
 dispatched.push({payload,taskId:task.id});
 return {taskId:task.id};
}};
const bus=createBus();
const errors=[];
const triggers=createTriggers({knowledge,bus,dispatcher,intervalMs:60_000,onError:error=>errors.push(error)});
// 把"上次触发"往回拨 ms 毫秒（走真实 API，不碰内部私有）
const firedAgo=(id,ms)=>knowledge.markFired(id,new Date(Date.now()-ms).toISOString());

const cronRow=knowledge.addTrigger({kind:'cron',spec:'every 1m',goal:'巡检一遍队列',workspace:'ws'});
assert.equal(triggers.tick().length,0,'刚注册（created_at=现在）不该立刻触发');
assert.equal(dispatched.length,0);

firedAgo(cronRow.id,61_000);          // 上一个周期已经过去了 → 到点
const first=triggers.tick();
assert.equal(first.length,1,'满一个周期后必须真的触发一次');
assert.equal(dispatched.length,1);
assert.ok(Number.isInteger(first[0].taskId)&&first[0].taskId>0,'触发派活必须返回真任务 id');

// ── 3) 时间窗去重：同一分钟内再 tick 不许重复派活 ─────────────────────────
assert.equal(triggers.tick().length,0,'上一发还不到一个周期，再 tick 不许重复');
assert.equal(dispatched.length,1);
const afterFirst=knowledge.listTriggers({kind:'cron'})[0];
assert.ok(afterFirst.last_fired_at,'markFired 必须落库（listTriggers/markFired 已实现）');

// ── 4) ★ 问题 1：把 last_fired_at 再拨回 61 秒前，必须能**再触发** ────────
firedAgo(cronRow.id,61_000);
const second=triggers.tick();
assert.equal(second.length,1,'上一版的永久 fired Set 会让这里返回 0 —— 那就是"一辈子只触发一次"的 bug');
assert.equal(dispatched.length,2,'每满一个周期就该派一次活，不是只派一次');
console.log('OK interval 触发 + 时间窗去重 + 不会再变成"一辈子一次"');

// ── 5) 问题 2：origin 拼进 goal，同时落 tasks.origin ──────────────────────
const goal=dispatched[0].payload.goal;
assert.ok(goal.startsWith('巡检一遍队列'),'原目标必须原样保留在最前面');
assert.match(goal,/\[由触发器 \d+（cron：every 1m）于 .+ 自动派发\]/,'goal 里必须有触发标记');
assert.equal(dispatched[0].payload.origin,`trigger:${cronRow.id}`,'dispatch 现在接收 origin');
const newest=knowledge.taskList({workspace:'ws',limit:1})[0];
assert.ok(newest,'触发器派活必须真的在 tasks 表里多出一行');
assert.equal(knowledge.task(newest.编号).origin,`trigger:${cronRow.id}`,'tasks.origin 必须记下是谁派的');
console.log('OK origin 不再被静默丢掉（goal 标记 + tasks.origin 双份留痕）');
assert.equal(goalWithOrigin({id:9,kind:'event',spec:'{}',goal:'x'},'2026-11-01T00:00:00.000Z'),
 'x\n\n[由触发器 9（event：{}）于 2026-11-01T00:00:00.000Z 自动派发]');

// ── 6) cron 五段：同一分钟内 tick 两次只派一次 ─────────────────────────────
const cronAt=new Date(2026,10,1,9,30,3);   // 09:30:03
const minuteRow=knowledge.addTrigger({kind:'cron',spec:'30 9 * * *',goal:'每天九点半',workspace:'ws'});
const fixed=createTriggers({knowledge,bus,dispatcher,intervalMs:60_000,clock:()=>cronAt});
assert.equal(fixed.tick().length,1,'09:30 该触发');
assert.equal(fixed.tick().length,0,'同一分钟再 tick 不许重复触发');
const fixed2=createTriggers({knowledge,bus,dispatcher,intervalMs:60_000,clock:()=>new Date(2026,10,1,9,31,0)});
assert.equal(fixed2.tick().length,0,'09:31 不该触发 09:30 的那条');
knowledge.updateTrigger(minuteRow.id,{enabled:false});   // 别影响后面的事件测试
console.log('OK cron 五段 + 同一分钟去重');

// ── 7) 事件触发：任务 done 时派活，重复 emit 不重复派 ──────────────────────
knowledge.markFired(cronRow.id,new Date().toISOString());  // 让 cron 那条处于"刚触发过"
const eventRow=knowledge.addTrigger({kind:'event',spec:JSON.stringify({type:'task',status:'done'}),goal:'任务完成后的收尾',workspace:'ws'});
const before=dispatched.length;
triggers.start();       // 事件走 bus；start 也会立刻 tick 一次（cron 那条刚触发过，不该再派）
assert.equal(dispatched.length,before,'start 的第一发不许绕过时间窗重复派活');
bus.emit({type:'task',taskId:77,status:'running',workspace:'ws'});
assert.equal(dispatched.length,before,'status=running 不匹配谓词');
bus.emit({type:'task',taskId:77,status:'done',workspace:'ws'});
assert.equal(dispatched.length,before+1,'任务 done 必须触发一次');
assert.match(dispatched[before].payload.goal,/任务完成后的收尾[\s\S]*由触发器/);
bus.emit({type:'task',taskId:77,status:'done',workspace:'ws'});
assert.equal(dispatched.length,before+1,'同一任务的同一状态重复 emit 不许重复派活');
bus.emit({type:'task',taskId:78,status:'done',workspace:'ws'});
assert.equal(dispatched.length,before+2,'另一条任务的 done 是另一个事件，要触发');
console.log('OK 事件触发 + 重复 emit 去重');

// ── 8) 关掉的 trigger 不派活 ───────────────────────────────────────────────
knowledge.updateTrigger(eventRow.id,{enabled:false});
const beforeOff=dispatched.length;
bus.emit({type:'task',taskId:79,status:'done',workspace:'ws'});
assert.equal(dispatched.length,beforeOff,'enabled=0 的 trigger 不许派活');
triggers.stop();
console.log('OK enabled=0 不派活');

// ── 9) 派活失败不许把进程带崩，也不许假装成功 ──────────────────────────────
const boom=createTriggers({knowledge,bus,dispatcher:{dispatch:()=>{throw new Error('工作区没了');}},intervalMs:60_000,onError:error=>errors.push(error)});
const badRow=knowledge.addTrigger({kind:'cron',spec:'every 1m',goal:'会失败的一条',workspace:'ws'});
firedAgo(badRow.id,61_000);
assert.equal(boom.tick().length,0,'派活失败不能算触发成功');
assert.equal(errors.length,1);
assert.match(errors[0].message,/工作区没了/);
console.log('OK 派活失败如实上报');

// ── 10) stageOf：纯函数，不改 status 列 ────────────────────────────────────
assert.equal(stageOf({status:'pending'}),'pending');
assert.equal(stageOf({status:'running',started_at:'t'}),'running');
assert.equal(stageOf({status:'running',started_at:'t',finished_at:'t2'}),'done','跑完但状态没落 done 也算 done 阶段');
assert.equal(stageOf({status:'blocked',missing:'还差文档'}),'blocked');
assert.equal(stageOf({status:'waiting',note:'问：...'}),'waiting');
assert.equal(stageOf({status:'pending',result_path:'x/y.md'}),'delivered');
assert.equal(stageOf({status:'cancelled'}),'cancelled');
{
 const before=knowledge.task(newest.编号);
 const stage=stageOf(before);
 assert.equal(knowledge.task(newest.编号).status,before.status,'stageOf 绝不能改 status 列');
 assert.ok(typeof stage==='string');
}
console.log('OK stageOf 纯函数派生，不动 status');

console.log(`triggers test: OK（派活 ${dispatched.length} 次）`);
close();
