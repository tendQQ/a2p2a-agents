/**
 * `/trigger` 斜杠命令（src/trigger-command.mjs）回归测试。
 *
 * 这一层钉的是**入口**，不是触发引擎本身（引擎由 tools/triggers-test.mjs 钉）：
 *   ① 解析严：工作区不存在 / spec 非法 / 事件类型不认识 → 明确报错**并给出正确写法**，
 *      不许静默失败（静默失败 = 到点了没派活，还不知道为啥）
 *   ② 目标带空格要按**原文整段**取（连续空格也不能被压掉，引号不能被吃掉）
 *   ③ 命令写的必须是**真行**：写完让真 createTriggers 去 tick，tasks 表要真的多一行
 *      —— 命令层自己造个假存储最容易"测试全绿、功能不通"
 *
 * 不真等 60 秒（那份是 tools/trigger-command-accept.mjs，起真 CLI、真等 70 秒）。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {createTriggers,matches} from '../src/triggers.mjs';
import {createBus} from '../src/bus.mjs';
import {runTriggerCommand,parseTriggerArgs,eventNameOfSpec,EVENT_TYPES} from '../src/trigger-command.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-triggercmd-'));
const dbPath=join(home,'brain','knowledge.db');
console.log(`临时 SHEN_HOME：${home}`);
console.log(`实际解析出的 db 路径：${dbPath}`);
console.log('');

const knowledge=openKnowledge(home);
let closed=false;
const close=()=>{if(!closed){closed=true;try{knowledge.close();}catch{}rmSync(home,{recursive:true,force:true});}};
process.on('exit',close);

knowledge.addWorkspace({id:'accept',name:'验收工作区',path:join(home,'workspaces','accept')});

/** 跑一条命令，收下它打印的每个片段（`emit` 就是命令唯一的输出口）。 */
function call(text){
 const chunks=[];
 const result=runTriggerCommand({text,knowledge,emit:chunk=>chunks.push(String(chunk))});
 return {...result,output:chunks.join('')};
}

// ── 0) 纯解析：不带参数就是帮助，子命令不认识要报错 ────────────────────────
assert.equal(parseTriggerArgs('/trigger').action,'help');
assert.equal(parseTriggerArgs('/trigger help').action,'help');
assert.deepEqual(parseTriggerArgs('/trigger list'),{action:'list'});
assert.deepEqual(parseTriggerArgs('/trigger rm 12'),{action:'remove',id:12});
assert.deepEqual(parseTriggerArgs('/trigger off 12'),{action:'disable',id:12});
assert.deepEqual(parseTriggerArgs('/trigger on 12'),{action:'enable',id:12});
assert.throws(()=>parseTriggerArgs('/trigger nonsense'),/不认识/);
assert.throws(()=>parseTriggerArgs('/trigger rm abc'),/要跟触发器 id/);
assert.throws(()=>parseTriggerArgs('/trigger add every 1m accept'),/缺少目标/);
assert.throws(()=>parseTriggerArgs('/trigger add every 1m'),/缺少工作区/);
assert.throws(()=>parseTriggerArgs('/trigger add cron 0 9 * accept 目标'),/用引号把整段包起来/,'没引号时少写一段会把工作区吃成第 5 段，报错要点明');
console.log('OK 纯解析（help / list / rm / off / on / 各种缺参数的报错）');

// ── 1) 空表 list：不能只打印一个空行，要告诉人怎么加第一条 ─────────────────
const emptyList=call('/trigger list');
assert.equal(emptyList.ok,true);
assert.match(emptyList.output,/还没有触发器/);
assert.match(emptyList.output,/\/trigger add every 30m/,'空表要给出能直接抄的一条例子');
assert.match(emptyList.output,/task\.done/,'事件类型要在 list 里列出来');
console.log('OK 空表 /trigger list（含事件类型清单）');

// ── 2) add every：成功要**立刻打印新 id** ───────────────────────────────────
const addEvery=call('/trigger add every 1m accept 测试触发');
assert.equal(addEvery.ok,true,addEvery.output);
assert.equal(addEvery.id,1);
assert.match(addEvery.output,/✔ 已加触发器 #1/);
assert.match(addEvery.output,/每 1 分钟一次/);
const row1=knowledge.listTriggers().find(row=>row.id===1);
assert.equal(row1.kind,'cron');
assert.equal(row1.spec,'every 1m','spec 要落成 parseTriggerSpec 认的写法');
assert.equal(row1.workspace,'accept');
assert.equal(row1.goal,'测试触发');
assert.equal(Number(row1.enabled),1);
console.log('OK add every 1m → #1（kind/spec/workspace/goal/enabled 都落对了）');

// ── 3) list 能看到刚加的那条（id / 类型 / 规则 / 工作区 / 启用 / 上次触发）───
const list1=call('/trigger list');
for(const piece of ['共 1 条','#1','cron','every 1m','工作区：accept','启用','上次触发：（还没触发过）']){
 assert.ok(list1.output.includes(piece),`/trigger list 少了「${piece}」：\n${list1.output}`);
}
console.log('OK list 显示 #1 的全部字段');

// ── 4) 目标带空格：按原文整段取，连续空格也不许被吃掉 ──────────────────────
const addSpace=call('/trigger add every 30m accept 巡检：把 队列里 积压的单子 过一遍');
assert.equal(addSpace.ok,true,addSpace.output);
assert.equal(knowledge.listTriggers().find(row=>row.id===addSpace.id).goal,'巡检：把 队列里 积压的单子 过一遍');
const addDouble=call('/trigger add every 30m accept 两个  空格');
assert.equal(knowledge.listTriggers().find(row=>row.id===addDouble.id).goal,'两个  空格','连续空格必须原样保留');
const addQuotedGoal=call('/trigger add every 30m accept "整段都算目标 包括 空格"');
assert.equal(knowledge.listTriggers().find(row=>row.id===addQuotedGoal.id).goal,'整段都算目标 包括 空格','整段加引号时引号本身不算目标');
console.log('OK goal 按原文整段取（含连续空格 / 整段引号）');

// ── 5) cron：引号写法与不引号写法都得认 ────────────────────────────────────
const addCronQuoted=call('/trigger add cron "0 9 * * *" accept 每天九点巡检');
assert.equal(addCronQuoted.ok,true,addCronQuoted.output);
assert.equal(knowledge.listTriggers().find(row=>row.id===addCronQuoted.id).spec,'0 9 * * *');
const addCronBare=call('/trigger add cron */5 * * * * accept 每五分钟巡检');
assert.equal(addCronBare.ok,true,addCronBare.output);
assert.equal(knowledge.listTriggers().find(row=>row.id===addCronBare.id).spec,'*/5 * * * *');
console.log('OK cron 五段（引号 / 不引号两种写法）');

// ── 6) 事件：名字必须是真事件的，spec 落成谓词 JSON ────────────────────────
const addEvent=call('/trigger add on task.done accept 任务完成后的收尾');
assert.equal(addEvent.ok,true,addEvent.output);
const eventRow=knowledge.listTriggers().find(row=>row.id===addEvent.id);
assert.equal(eventRow.kind,'event');
assert.deepEqual(JSON.parse(eventRow.spec),{type:'task',status:'done'});
// 落下去的谓词必须**真能匹配** bus 上的那条事件（不然这条触发器永远不触发）
assert.equal(matches(JSON.parse(eventRow.spec),{type:'task',taskId:9,status:'done',workspace:'accept'}),true);
assert.equal(matches(JSON.parse(eventRow.spec),{type:'task',taskId:9,status:'running',workspace:'accept'}),false);
const addChannel=call('/trigger add on channel-status.expired accept 微信掉线了就查一下');
assert.equal(addChannel.ok,true,addChannel.output);
const channelRow=knowledge.listTriggers().find(row=>row.id===addChannel.id);
assert.deepEqual(JSON.parse(channelRow.spec),{type:'channel-status',state:'expired'});
assert.equal(matches(JSON.parse(channelRow.spec),{type:'channel-status',channel:'wechat',state:'expired'}),true,
 '通道状态谓词必须能匹配 connector-wechat 真 emit 的那条事件');
assert.equal(matches(JSON.parse(channelRow.spec),{type:'channel-status',channel:'wechat',state:'ready'}),false);
assert.equal(eventNameOfSpec(channelRow.spec),'channel-status.expired','list 里要能把谓词翻回人看得懂的事件名');
assert.ok(EVENT_TYPES.length>=20);
console.log('OK 事件类型（task.done / channel-status.expired）落到谓词并能真匹配');

// ── 7) 三个错误分支：报错原文 + 正确用法 ───────────────────────────────────
const badWs=call('/trigger add every 1m 不存在的工作区 目标');
assert.equal(badWs.ok,false);
assert.match(badWs.output,/✖ 工作区「不存在的工作区」不存在/);
assert.match(badWs.output,/现有工作区：accept/,'报错要列出真有哪些工作区');
assert.match(badWs.output,/用法：\/trigger add every 30m <工作区> <目标…>/);
console.log('OK 错误分支①工作区不存在：\n'+badWs.output.trimEnd());

const badSpec=call('/trigger add every 0m accept 目标');
assert.equal(badSpec.ok,false);
assert.match(badSpec.output,/不支持/);
assert.match(badSpec.output,/能用的写法：every 30s/);
console.log('OK 错误分支②spec 乱写：\n'+badSpec.output.trimEnd());

const badCron=call('/trigger add cron "天天早上" accept 目标');
assert.equal(badCron.ok,false);
assert.match(badCron.output,/不支持/);
console.log('OK 错误分支②-2cron 乱写：\n'+badCron.output.trimEnd());

const badEvent=call('/trigger add on task.bogus accept 目标');
assert.equal(badEvent.ok,false);
assert.match(badEvent.output,/没有「task\.bogus」这个事件类型/);
assert.match(badEvent.output,/可用事件类型/,'不认识事件类型时要把能用的列出来');
assert.match(badEvent.output,/task\.done/);
console.log('OK 错误分支③事件类型不存在：\n'+badEvent.output.trimEnd());

assert.equal(knowledge.listTriggers().length,8,'错误分支一条都不许写进表（前面成功能add的 8 条要留着）');

// ── 8) off / on / rm ──────────────────────────────────────────────────────
const off=call('/trigger off 1');
assert.equal(off.ok,true,off.output);
assert.match(off.output,/✔ 触发器 #1 已停用/);
assert.equal(Number(knowledge.listTriggers().find(row=>row.id===1).enabled),0);
const on=call('/trigger on 1');
assert.match(on.output,/✔ 触发器 #1 已启用/);
assert.equal(Number(knowledge.listTriggers().find(row=>row.id===1).enabled),1);
const rm=call('/trigger rm 1');
assert.equal(rm.ok,true,rm.output);
assert.match(rm.output,/✔ 已删除触发器 #1/);
assert.equal(knowledge.listTriggers().some(row=>row.id===1),false);
const rmAgain=call('/trigger rm 1');
assert.equal(rmAgain.ok,false);
assert.match(rmAgain.output,/没有触发器 #1/);
console.log('OK off / on / rm（含删不存在的那条要报错）');

// ── 9) ★ 命令写的是真行：让真 createTriggers 去 tick，tasks 真多一行 ───────
const addLive=call('/trigger add every 30s accept 命令行加的：巡检一遍队列');
const dispatched=[];
const dispatcher={dispatch:payload=>{
 const task=knowledge.addTask({workspace:payload.workspaceId,goal:payload.goal,origin:payload.origin});
 dispatched.push({payload,taskId:task.id});
 return {taskId:task.id};
}};
const triggers=createTriggers({knowledge,bus:createBus(),dispatcher,intervalMs:1000});
// 把"上次触发"往回拨 31 秒（走真实 API），证明这条行是引擎认的真行
knowledge.markFired(addLive.id,new Date(Date.now()-31_000).toISOString());
const fired=triggers.tick();
// ★ 这里以前是 `assert.equal(fired.length,1)`，是**时间相关的 flaky**：
//   本测试前面 add 过一条 `cron */5 * * * *`（第 6 条），而 triggers.mjs 的 dueIn() 对 cron
//   的判据就是"当前分钟 % 5 === 0 且这一分钟还没触发过" —— 于是 tick() 只要落在
//   5 的倍数那一分钟，就会多触发一条，断言当场变 2。实测：00:17 绿、00:30 红（代码未变）。
//   正确的口径是"**命令行加的这一条**必须被真引擎认出来"，而不是"这次 tick 只能有 1 条"：
//   别的行该触发就让它触发（那正是引擎在正常工作）。
const mine=fired.filter(row=>row.triggerId===addLive.id);
assert.equal(mine.length,1,`/trigger add 写下的那条必须被真调度器触发（这次 tick 触发的是 ${JSON.stringify(fired.map(row=>row.triggerId))}，里面没有/多于一个 #${addLive.id}）`);
const hit=dispatched.find(row=>row.taskId===mine[0].taskId);
assert.ok(hit,`引擎报了触发，但 dispatcher 没收到对应任务：${JSON.stringify(mine)}`);
assert.equal(hit.payload.workspaceId,'accept');
assert.match(hit.payload.goal,/命令行加的：巡检一遍队列[\s\S]*由触发器/);
assert.equal(knowledge.task(mine[0].taskId).origin,`trigger:${addLive.id}`);
// 顺手钉住"这次 tick 里每一条触发都能在表里找到对应行"（引擎不许凭空造触发）
for(const row of fired){
 assert.ok(knowledge.listTriggers().some(item=>item.id===row.triggerId),`触发了不存在的 trigger #${row.triggerId}`);
}
triggers.stop();
console.log(`OK 命令行加的那条被真引擎触发，tasks 多出 #${mine[0].taskId}（origin=trigger:${addLive.id}）；这次 tick 共触发 ${fired.length} 条`);

console.log('');
console.log(`trigger-command test: OK（命令层写的行能被真调度器用，错误分支都有原文报错）`);
close();