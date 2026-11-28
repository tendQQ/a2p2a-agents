import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,volatileDigest} from '../src/knowledge.mjs';

/**
 * 回归：**任务列表只放常驻任务**（用户的设计）。
 *
 * 用户原话大意：
 *   · 完成的任务就当普通上下文，跟他说的话一样直接进上下文栏，**不用特意去删**——
 *     压缩一到就逐渐忘掉了；
 *   · 任务列表里**只放常驻任务**；
 *   · 常驻 = 用户说它常驻，或模型判断它常驻；
 *   · **同一个任务短时间内改了很多次 → 自动升为常驻**（那说明它在被持续跟进）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-digest-'));
const knowledge=openKnowledge(home);
const add=(goal,{status='pending',resident=false}={})=>{
 const task=knowledge.addTask({workspace:'backend',goal,resident});
 if(status!=='pending')knowledge.updateTask(task.id,{status});
 return task;
};

// 普通完成的活：不进列表（它就是普通上下文）
add('做完就走',{status:'done'});
// 没做完的：**也不进列表**（用户口径：列表只放常驻）
add('正在跑的活');
// 用户说常驻的
add('用户点名常驻',{status:'done',resident:true});

const digest=knowledge.taskDigest();
const goals=digest.map(item=>item.目标);
assert.deepEqual(goals,['用户点名常驻'],`列表里只该有常驻任务，实际：${goals.join('、')}`);
assert.ok(!goals.includes('做完就走'),'完成的普通任务不该占列表位置');
assert.ok(!goals.includes('正在跑的活'),'没标常驻的也不该进列表（用户口径：只放常驻）');
console.log(`  任务列表：${digest.map(t=>`#${t.编号}${t.目标}`).join(' / ')}`);

// 台账（给人看的）必须还有全部任务
const ledger=knowledge.taskList({});
assert.ok(ledger.some(item=>item.目标==='做完就走'),'完成的活必须还能从台账查到');
assert.ok(ledger.some(item=>item.目标==='正在跑的活'));
console.log(`  台账仍有 ${ledger.length} 条（完成的没丢）✔`);

// 只看常驻
assert.deepEqual(knowledge.taskList({resident:true}).map(item=>item.目标),['用户点名常驻'],'只看常驻');
console.log('  只看常驻 ✔');

// 用户/模型标记与取消
const target=ledger.find(item=>item.目标==='正在跑的活');
assert.equal(knowledge.setTaskResident(target.编号,true).changed,true,'要能标常驻');
assert.ok(knowledge.taskDigest().some(item=>item.目标==='正在跑的活'),'标了就要进列表');
assert.equal(knowledge.setTaskResident(target.编号,false).changed,true,'要能取消');
assert.ok(!knowledge.taskDigest().some(item=>item.目标==='正在跑的活'),'取消了就要出列表');
console.log('  标记 / 取消常驻 ✔');

// ★ 反复改动 → 自动常驻（用户："我同时对这一个任务改了多次，短时间就要成为一次常驻"）
const busy=add('被反复改的活');
assert.equal(knowledge.task(busy.id).resident,0,'刚建不该是常驻');
knowledge.updateTask(busy.id,{note:'第一次改'});
assert.equal(knowledge.task(busy.id).resident,0,'改一次还不算');
knowledge.updateTask(busy.id,{note:'第二次改'});
assert.equal(knowledge.task(busy.id).resident,0,'改两次还不算');
knowledge.updateTask(busy.id,{note:'第三次改'});
assert.equal(knowledge.task(busy.id).resident,1,'**一小时内改到第 3 次要自动升为常驻**');
assert.ok(knowledge.taskDigest().some(item=>item.目标==='被反复改的活'),'自动常驻后要出现在列表里');
console.log(`  反复改 3 次 → 自动常驻 ✔（touches=${knowledge.task(busy.id).touches}）`);

// 隔很久的改动不该算作"反复"
const old=add('很久以前的改法');
knowledge.db.prepare('UPDATE tasks SET touched_at=?,touches=1 WHERE id=?')
 .run(new Date(Date.now()-7200000).toISOString(),old.id);
knowledge.updateTask(old.id,{note:'两小时后再改'});
knowledge.updateTask(old.id,{note:'再改'});
assert.equal(knowledge.task(old.id).resident,0,'隔了两小时的改动不该算反复（计数要重置）');
console.log('  隔久了的改动不算"反复"（计数会重置）✔');

// 摘要文本要说清规则
const text=volatileDigest(knowledge);
assert.match(text,/常驻/,'摘要要说明这是常驻任务');
assert.ok(!/需长期跟进/.test(text),'旧说法不该再出现');
console.log('  摘要文案已改为「常驻任务」✔');

// 一万个任务：普通完成的再多，列表也不变大
for(let index=0;index<500;index++)add(`批量完成的活 ${index}`,{status:'done'});
assert.ok(knowledge.taskDigest().every(item=>!item.目标.startsWith('批量完成的活')),'500 条完成的都不该进列表');
assert.ok(knowledge.taskDigest().length<=20,'列表必须有界');
console.log(`  500 条完成的任务：列表仍然 ${knowledge.taskDigest().length} 条（有界）✔`);

// 自动压缩：用户 r33 **拍板默认开**（后端任务一撞上下文撑爆就是结构性死刑，#91 就是这么死的）。
// shen 这一侧仍然**不许**自己写一套压缩（只让内核 dsh-compaction-basic 自己压：自己再压一遍会破缓存、
// 还会变成两套账）。手动 /compact 照旧可用；想回到"只能手动"就设 SHEN_NO_AUTO_COMPACT=1（后退开关）。
const bin=readFileSync(join(process.cwd(),'bin','shen.mjs'),'utf8');
const runtime=readFileSync(join(process.cwd(),'src','runtime.mjs'),'utf8');
assert.ok(!/compactIfNeeded\(/.test(bin),'任务收尾压缩必须删掉（破缓存）');
assert.ok(!/compactIfNeeded\(/.test(runtime),'shen 这一侧不许自己调压缩：压缩只由内核的 auto 逻辑做');
assert.ok(/auto:autoCompaction/.test(runtime),'DSH 压缩器必须以 auto 挂载（默认开，r33 用户拍板）');
assert.ok(/SHEN_NO_AUTO_COMPACT/.test(runtime),'必须留 SHEN_NO_AUTO_COMPACT 后退开关（想回到只能手动就靠它）');
console.log('  自动压缩默认开（r33 用户拍板），SHEN_NO_AUTO_COMPACT=1 可退回只手动 ✔');

knowledge.close();
console.log('shen task-digest tests: OK（列表只放常驻；完成的就是普通上下文，靠压缩遗忘）');
