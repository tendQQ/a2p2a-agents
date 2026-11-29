import './host-peer-test-setup.mjs';
/**
 * B6a 回归：发送队列卡住要放行。
 *
 * 用户口径（任务书）："队首连续失败 3 次就跳过继续发后面的，并把那条标 failed
 * （现在是一条卡住后面全堵）"。
 *
 * 这里**不睡觉、不连网**：drainOutbox 的 send 回调是我们自己给的，失败/成功随便造。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {queueOutbox,drainOutbox,saveOwner,outboxPath,outboxFailedPath,outboxIdState,
 OUTBOX_MAX_ATTEMPTS}=await import('../plugins/connector-wechat/store.mjs');

const home=mkdtempSync(join(tmpdir(),'shen-b6a-'));
console.log(`临时 SHEN_HOME：${home}`);
console.log(`outbox：${outboxPath(home)}`);
saveOwner(home,'owner-1');

const fail=[];
const check=(name,fn)=>{
 try{fn();console.log(`  ✔ ${name}`);}
 catch(error){fail.push(`${name}: ${error.message}`);console.log(`  ✘ ${name}\n     ${error.message}`);}
};
const queueText=text=>queueOutbox(home,{to:'owner-1',text,id:text});
const pending=()=>{
 if(!existsSync(outboxPath(home)))return [];
 return readFileSync(outboxPath(home),'utf8').split('\n').map(line=>line.trim()).filter(Boolean)
  .map(line=>JSON.parse(line));
};

console.log(`（OUTBOX_MAX_ATTEMPTS=${OUTBOX_MAX_ATTEMPTS}）`);

// ── ① 同一条连续失败 3 次后被放弃，不再排在队列里 ────────────────────────────
queueText('bad');
let lastResult=null;
for(let round=1;round<=OUTBOX_MAX_ATTEMPTS;round+=1){
 lastResult=await drainOutbox(home,async item=>item.text==='bad'?false:true);
 console.log(`  第 ${round} 次 drain：failed=${lastResult.failed} skipped=${(lastResult.skipped||[]).length} 队列剩 ${pending().length} 条`);
}
check('连续失败 3 次后不再重排回队列（它再也不会堵住别人）',()=>{
 assert.equal(pending().length,0,`队列里还剩 ${pending().length} 条`);
});
check('放弃时把条目标成 failed（台账可查）',()=>{
 assert.equal(outboxIdState('bad'),'failed',`实际状态：${outboxIdState('bad')||'（空）'}`);
});
check('放弃时返回 skipped（调用方能据此告警，而不是静默丢）',()=>{
 assert.equal((lastResult.skipped||[]).length,1);
 assert.equal(lastResult.skipped[0].attempts,OUTBOX_MAX_ATTEMPTS);
});
check('放弃的条目落盘到 outbox-failed.ndjson（人能打开看）',()=>{
 const file=outboxFailedPath(home);
 assert.ok(existsSync(file),`没有落盘文件：${file}`);
 const rows=readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
 const row=rows.find(item=>item.text==='bad');
 assert.ok(row,'落盘记录里没有那条');
 assert.equal(row.attempts,OUTBOX_MAX_ATTEMPTS);
 assert.ok(row.at,'要带时间');
});

// ── ② 一条坏的不能挡住后面的：同一轮里后面的照发 ────────────────────────────
const home2=mkdtempSync(join(tmpdir(),'shen-b6a-2-'));
console.log(`临时 SHEN_HOME（第②组）：${home2}`);
saveOwner(home2,'owner-1');
queueOutbox(home2,{to:'owner-1',text:'bad-2',id:'bad-2'});
queueOutbox(home2,{to:'owner-1',text:'good-2a',id:'good-2a'});
queueOutbox(home2,{to:'owner-1',text:'good-2b',id:'good-2b'});
const delivered=[];
const result2=await drainOutbox(home2,async item=>{
 if(item.text==='bad-2')return false;
 delivered.push(item.text);
 return true;
});
check('同一轮 drain：坏条目后面的两条都发出去了（不用等它放弃）',()=>{
 assert.deepEqual(delivered,['good-2a','good-2b'],`实际发出：${delivered.join(',')}`);
 assert.equal(result2.sent,2);
 assert.equal(result2.failed,1);
});
check('坏条目这一轮仍在队列里（才第 1 次，给它机会）',()=>{
 const rows=pending();
 // 注意：home2 的 pending 要用 home2 的路径
 const left=readFileSync(outboxPath(home2),'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
 assert.equal(left.length,1,'只该剩那条坏的');
 assert.equal(left[0].text,'bad-2');
 void rows;
});

// ── ③ "连续"失败中间成功一次就清零 ──────────────────────────────────────────
const home3=mkdtempSync(join(tmpdir(),'shen-b6a-3-'));
console.log(`临时 SHEN_HOME（第③组）：${home3}`);
saveOwner(home3,'owner-1');
queueOutbox(home3,{to:'owner-1',text:'flaky',id:'flaky'});
await drainOutbox(home3,async()=>false);
await drainOutbox(home3,async()=>false);
const third=await drainOutbox(home3,async()=>true);     // 第 3 次成功 → 台账 sent、计数清零
queueOutbox(home3,{to:'owner-1',text:'flaky2',id:'flaky2'});
await drainOutbox(home3,async item=>item.text==='flaky2'?false:true);
check('成功一次就不再算"连续失败"（新条目从 1 开始数）',()=>{
 assert.equal(third.sent,1);
 assert.equal(outboxIdState('flaky'),'sent');
 const rows=readFileSync(outboxPath(home3),'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
 assert.equal(rows.length,1,'flaky2 只失败 1 次，应当还在队列里');
 assert.equal(rows[0].text,'flaky2');
});

// ── ④ 部分分片失败也计数（片级同样会卡） ────────────────────────────────────
const home4=mkdtempSync(join(tmpdir(),'shen-b6a-4-'));
console.log(`临时 SHEN_HOME（第④组）：${home4}`);
saveOwner(home4,'owner-1');
queueOutbox(home4,{to:'owner-1',text:'chunky',id:'chunky'});
for(let round=1;round<=OUTBOX_MAX_ATTEMPTS;round+=1){
 await drainOutbox(home4,async()=>({sent:[],failed:[{text:'chunky',error:'限流'}]}));
}
check('片级失败连续 3 次也放弃（不会把残片排回去卡一辈子）',()=>{
 const left=existsSync(outboxPath(home4))?readFileSync(outboxPath(home4),'utf8').split('\n').filter(Boolean):[];
 assert.equal(left.length,0,`队列里还剩 ${left.length} 条`);
 assert.equal(outboxIdState('chunky'),'failed');
});

// ── ⑤ 没有 id 的条目也要能计数（用指纹） ────────────────────────────────────
const home5=mkdtempSync(join(tmpdir(),'shen-b6a-5-'));
console.log(`临时 SHEN_HOME（第⑤组）：${home5}`);
saveOwner(home5,'owner-1');
queueOutbox(home5,{to:'owner-1',text:'no-id'});
for(let round=1;round<=OUTBOX_MAX_ATTEMPTS;round+=1){
 await drainOutbox(home5,async()=>false);
}
check('没有幂等 id 的条目也会放弃（按指纹计数，不按行号）',()=>{
 const left=existsSync(outboxPath(home5))?readFileSync(outboxPath(home5),'utf8').split('\n').filter(Boolean):[];
 assert.equal(left.length,0,`队列里还剩 ${left.length} 条`);
});

if(fail.length){
 console.log(`\nshen wechat outbox-skip tests: FAILED（${fail.length}）`);
 for(const row of fail)console.log('  · '+row);
 process.exit(1);
}
console.log('\nshen wechat outbox-skip tests: OK（一条卡住不再堵住整条队）');
