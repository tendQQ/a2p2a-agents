/**
 * 副作用队列（src/effects.mjs，A7）测试。
 *
 * 钉住四件事：
 *  1. **先落盘再执行**（处理函数执行那一刻，队列文件里已经有它了）
 *  2. 同 kind+key 只做一次（重复入队不重复执行）
 *  3. 失败退避 2000 → 4000 → … 封顶 60000，超上限标 failed 并留 last_error
 *  4. 进程重启后扫未完成的继续做（同一个文件，新的实例）
 */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEffects} from '../src/effects.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-effects-'));
const queueFile=join(home,'effects.json');
console.log(`临时 SHEN_HOME：${home}`);
console.log(`队列文件：${queueFile}`);
const cleanup=()=>rmSync(home,{recursive:true,force:true});
process.on('exit',cleanup);

const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
const onDisk=()=>JSON.parse(readFileSync(queueFile,'utf8'));
const logs=[];

// ── 1) 先落盘再执行 ────────────────────────────────────────────────────────
let sawOnDisk=false;
const fx=createEffects({home,log:(level,message)=>logs.push(`${level}:${message}`),handlers:{
 // 处理函数被调用时，磁盘上必须已经有这条记录（否则"先落盘"就是空话）
 ping:async payload=>{
  const items=onDisk().items;
  sawOnDisk=items.some(row=>row.id==='ping:abc'&&row.status==='pending');
  assert.equal(payload.n,1);
 },
}});
fx.enqueue('ping','abc',{n:1});
await tick();
assert.equal(sawOnDisk,true,'处理函数执行时，队列文件里必须已经有这条记录');
assert.equal(fx.list()[0].status,'done','成功后标 done');
console.log('OK 先落盘再执行');

// ── 2) 同 kind+key 只做一次 ───────────────────────────────────────────────
let calls=0;
const fx2=createEffects({home:mkdtempSync(join(tmpdir(),'shen-effects2-')),handlers:{once:async()=>{calls+=1;}}});
const firstEnqueue=fx2.enqueue('once','k',{});
const secondEnqueue=fx2.enqueue('once','k',{});
await tick();
assert.equal(firstEnqueue.status,'pending');
assert.ok(secondEnqueue.skipped,'同 kind+key 第二次入队必须被挡（当时还 pending → 已经排队）');
assert.equal(calls,1,'处理函数只能执行一次');
assert.equal(fx2.enqueue('once','k',{}).status,'done','事后重复入队也只是"已经做过"');
console.log('OK 同 kind+key 只做一次');

// ── 3) 失败退避：2000 → 4000 → … ──────────────────────────────────────────
let attempts=0;
const fx3=createEffects({home:mkdtempSync(join(tmpdir(),'shen-effects3-')),
 maxAttempts:4,log:(level,message)=>logs.push(`${level}:${message}`),
 handlers:{flaky:async()=>{attempts+=1;throw new Error(`第 ${attempts} 次失败`);}}});
assert.equal(fx3.delayFor(1),2000);
assert.equal(fx3.delayFor(2),4000);
assert.equal(fx3.delayFor(3),8000);
assert.equal(fx3.delayFor(10),60000,'退避必须封顶 60000，不能无限翻倍');
fx3.enqueue('flaky','k',{});
await tick();
{
 const row=fx3.list()[0];
 assert.equal(row.status,'pending');
 assert.equal(row.attempts,1);
 assert.match(row.last_error,/第 1 次失败/);
 assert.ok(row.next_at-Date.now()>0,'还没到点之前不许立刻重试');
 assert.equal(attempts,1);
 // 把 next_at 拨到已到期，模拟"退避时间到了" → 第二次尝试
 row.next_at=0;fx3.save();
 await fx3.run('flaky:k');
 assert.equal(attempts,2);
 assert.equal(fx3.list()[0].attempts,2);
}
// 一直失败到上限 → failed，且留原因
{
 const row=fx3.list()[0];
 row.next_at=0;fx3.save();
 await fx3.run('flaky:k');   // 第 3 次
 row.next_at=0;fx3.save();
 const last=await fx3.run('flaky:k');   // 第 4 次 → 超上限
 assert.equal(last.status,'failed');
 const done=fx3.list()[0];
 assert.equal(done.status,'failed');
 assert.match(done.last_error,/第 4 次失败/,'失败原因必须留在账上，不许静默丢');
 assert.ok(done.finished_at);
 // failed 的不再自动重试
 row.next_at=0;fx3.save();
 assert.equal((await fx3.drain()).length,0,'failed 的不该再被 drain 捡起来');
}
console.log('OK 失败退避 2000→4000→…封顶 60000，超上限标 failed');

// ── 4) 没注册处理函数 → failed（不许假装做了） ────────────────────────────
const fx4=createEffects({home:mkdtempSync(join(tmpdir(),'shen-effects4-')),handlers:{}});
fx4.enqueue('nobody','k',{});
await tick();
assert.equal(fx4.list()[0].status,'failed');
assert.match(fx4.list()[0].last_error,/没有注册 nobody/);
console.log('OK 没有处理函数 → failed 并说清原因');

// ── 5) 重启后接着做：同一个文件 + 新实例 ──────────────────────────────────
const resumeHome=mkdtempSync(join(tmpdir(),'shen-effects5-'));
const resumeFile=join(resumeHome,'effects.json');
const dying=createEffects({home:resumeHome,maxAttempts:5,handlers:{deliver:async()=>{throw new Error('进程要挂了');}}});
dying.enqueue('deliver','msg-1',{text:'给用户的转述'});
await tick();
assert.equal(dying.list()[0].attempts,1,'崩之前至少留了一次失败记录');
// 模拟重启：新实例读同一个文件，这次处理函数是好的
let delivered=null;
const revived=createEffects({home:resumeHome,handlers:{deliver:async payload=>{delivered=payload.text;}}});
revived.list()[0].next_at=0;   // 就当退避时间已经过去了
revived.save();
const drained=await revived.drain();
assert.equal(drained.length,1,'重启后必须把没做完的捡起来');
assert.equal(delivered,'给用户的转述','内容一字节都不能丢');
assert.equal(revived.list()[0].status,'done');
assert.equal(JSON.parse(readFileSync(resumeFile,'utf8')).items[0].status,'done','做完要落盘，不能只在内存里');
console.log('OK 重启后扫未完成的继续做');

// ── 6) start/stop 的定时器不许把进程吊住 ──────────────────────────────────
{
 const fx6=createEffects({home:mkdtempSync(join(tmpdir(),'shen-effects6-')),handlers:{noop:async()=>{}}});
 fx6.start({intervalMs:50});
 assert.ok(fx6.stats().pending===0);
 fx6.enqueue('noop','a',{});
 await tick();
 assert.equal(fx6.list()[0].status,'done','start() 之后入队要自己做掉');
 fx6.stop();
}
console.log('OK start/stop');

assert.ok(logs.length>0,'失败必须被 log 出来，不许静默');
console.log(`effects test: OK（共 ${logs.length} 条队列日志）`);
cleanup();
