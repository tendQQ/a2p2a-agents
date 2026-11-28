import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {assessTask,createWatchdog,STALL_MINUTES,WATCHDOG_INTERVAL_MS} from '../src/watchdog.mjs';
const home=process.env.SHEN_HOME||mkdtempSync(join(tmpdir(),'shen-r22-unit-'));
console.log(`SHEN_HOME=${home}\nDB=${join(home,'brain','knowledge.db')}\nSTALL_MINUTES=${STALL_MINUTES} INTERVAL_MS=${WATCHDOG_INTERVAL_MS}`);
const knowledge=openKnowledge(home),db=knowledge.db,now=Date.now(),old=new Date(now-40*60_000).toISOString(),recent=new Date(now-1000).toISOString();
let fails=0;const test=(name,fn)=>{try{fn();console.log('PASS '+name);}catch(e){fails++;console.error('FAIL '+name+'\n'+e.stack);}};
const task=knowledge.addTask({workspace:'r22-unit',goal:'零事件测试'});
db.prepare("UPDATE tasks SET status='running',touched_at=?,updated_at=?,created_at=?,started_at=?,session_id='r22-session' WHERE id=?").run(old,old,old,old,task.id);
const sent=[],logs=[];let tick,unref=0,cleared=0;
const dog=createWatchdog({knowledge,notify:x=>sent.push(x),hasSession:()=>false,now:()=>now,log:x=>logs.push(x),
 setIntervalFn:(fn,ms)=>{assert.equal(ms,60_000);tick=fn;return {unref:()=>unref++};},clearIntervalFn:()=>cleared++});
try{
 test('① running 且零事件40分钟 → stalled',()=>{assert.equal(assessTask(knowledge.task(task.id),{now}).stalled,true);});
 test('② running 刚有事件 → 不判',()=>{assert.equal(assessTask({...knowledge.task(task.id),touched_at:recent},{now}).stalled,false);});
 test('③ 非running → 不判',()=>{for(const status of ['pending','done','blocked','waiting','cancelled','failed'])assert.equal(assessTask({...knowledge.task(task.id),status},{now}).stalled,false);});
 test('④ 同一任务只报一次（含重建看门狗）',()=>{
  dog.scan();dog.scan();assert.equal(sent.length,1);assert.equal(sent[0].level,'normal');
  const second=createWatchdog({knowledge,notify:x=>sent.push(x),now:()=>now,log:()=>{}});second.scan();second.stop();assert.equal(sent.length,1);
 });
 test('⑤ 启动孤儿对账只报不改，status保持running',()=>{
  const before=knowledge.task(task.id);const rows=dog.reconcile();assert.equal(rows[0].orphan,true);assert.deepEqual(knowledge.task(task.id),before);
  assert.equal(before.status,'running');assert.equal(before.touched_at,old);assert.equal(before.updated_at,old);assert.match(before.attention,/最后事件时间 .*已静默 40 分钟/);
  assert.match(logs.join('\n'),/对账：1 个 running 任务，其中 1 个疑似孤儿/);
 });
 test('活会话不判孤儿，但长静默仍须提示疑似卡死',()=>{const x=assessTask(knowledge.task(task.id),{now,sessionAlive:true});assert.equal(x.stalled,true);assert.equal(x.orphan,false);});
 test('边界20分钟、坏时间、未来时间',()=>{
  const base={id:99,status:'running',touched_at:new Date(now-20*60_000).toISOString()};assert.equal(assessTask(base,{now}).stalled,false);
  assert.equal(assessTask({...base,touched_at:'bad'},{now}).stalled,false);assert.equal(assessTask({...base,touched_at:new Date(now+1000).toISOString()},{now}).stalled,false);
 });
 test('真实session事件刷新touched_at；其他会话不影响',()=>{
  dog.recordActivity({type:'session',sessionId:'other'});assert.equal(knowledge.task(task.id).touched_at,old);
  dog.recordActivity({type:'session',sessionId:'r22-session',event:{type:'tool/result'}});assert.equal(assessTask(knowledge.task(task.id),{now}).stalled,false);
 });
 test('三档复用既有设置和override，不改status',()=>{
  for(const level of ['silent','urgent']){const t=knowledge.addTask({workspace:'r22-unit',goal:level});db.prepare("UPDATE tasks SET status='running',touched_at=?,updated_at=?,created_at=? WHERE id=?").run(old,old,old,t.id);knowledge.setNotificationLevel(t.id,level,{override:true});dog.scan();assert.equal(sent.at(-1).level,level);assert.equal(knowledge.task(t.id).status,'running');}
 });
 test('定时器60秒/unref/stop，退出后不扫',()=>{dog.start();dog.start();assert.equal(unref,1);tick();dog.stop();assert.equal(cleared,1);assert.deepEqual(dog.scan(),[]);});
 test('扫描全部running，不受列表50条限制；追加诊断保留原attention',()=>{
  const t=knowledge.addTask({workspace:'r22-unit',goal:'old hidden',attention:'原有人工说明'});db.prepare("UPDATE tasks SET status='running',touched_at=?,updated_at=?,created_at=? WHERE id=?").run(old,old,old,t.id);
  for(let i=0;i<55;i++)knowledge.addTask({workspace:'r22-unit',goal:'new done '+i});
  const all=createWatchdog({knowledge,notify:x=>sent.push(x),now:()=>now,log:()=>{}});all.scan();all.stop();
  assert.ok(sent.some(x=>x.taskId===t.id));assert.match(knowledge.task(t.id).attention,/^原有人工说明\n\[r22-watchdog\]/);assert.equal(knowledge.task(t.id).status,'running');
 });
 console.log(`watchdog-test: ${fails?'FAIL':'OK'} failures=${fails}`);process.exitCode=fails?1:0;
}finally{dog.stop();knowledge.close();}
