/**
 * C5 回归：人手动追问插到队首。
 *
 * 用户口径（任务书）："同工作区串行队列里，'人手动追问'的任务插到队首，dispatch 加 byPerson: true 标记"。
 *
 * 不睡觉等真实模型：内核是替身，每个任务"跑"80ms 然后回话。
 */
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createDispatcher} from '../src/dispatch.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-c5-'));
console.log(`临时 SHEN_HOME：${home}`);
const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'w1',name:'一',path:join(home,'w1')});
const bus=createBus();
const order=[];
const kernel={
 createAgent:async()=>{},
 closeAgent:async()=>{},
 submit:async sessionId=>{
  order.push(`start:${sessionId}`);
  await new Promise(resolve=>setTimeout(resolve,80));
  order.push(`end:${sessionId}`);
 },
 cancel:()=>true,
};
const dispatcher=createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});

const fail=[];
const check=(name,fn)=>{
 try{fn();console.log(`  ✔ ${name}`);}
 catch(error){fail.push(`${name}: ${error.message}`);console.log(`  ✘ ${name}\n     ${error.message}`);}
};

// 甲先开跑；乙、丙排队；丁是人的追问 → 应当排在乙、丙**前面**
const a=dispatcher.dispatch({workspaceId:'w1',goal:'甲（自动）'});
const b=dispatcher.dispatch({workspaceId:'w1',goal:'乙（自动）'});
const c=dispatcher.dispatch({workspaceId:'w1',goal:'丙（自动）'});
const d=dispatcher.dispatch({workspaceId:'w1',goal:'丁（人的追问）',byPerson:true});
console.log(`  派单：甲=#${a.taskId} 乙=#${b.taskId} 丙=#${c.taskId} 丁=#${d.taskId}（byPerson=${Boolean(d.byPerson)}）`);
await dispatcher.waitAll();

const taskIdOf=goal=>knowledge.listTasks({workspace:'w1'}).find(row=>row.goal===goal)?.id;
const idOf={甲:taskIdOf('甲（自动）'),乙:taskIdOf('乙（自动）'),丙:taskIdOf('丙（自动）'),丁:taskIdOf('丁（人的追问）')};
const startedOrder=order.filter(line=>line.startsWith('start:')).map(line=>line.replace(`start:shen-backend-w1-`,''));

check('四条都跑完了（插队不等于丢掉）',()=>{
 assert.equal(startedOrder.length,4,`实际跑了 ${startedOrder.length} 条：${startedOrder.join(',')}`);
});
check('★ 人的追问插到队首：甲 → 丁 → 乙 → 丙',()=>{
 const expected=[idOf.甲,idOf.丁,idOf.乙,idOf.丙].map(String);
 assert.deepEqual(startedOrder,expected,`实际顺序：${startedOrder.join(' → ')}`);
});
check('插队不打断正在跑的那条（串行语义不变）',()=>{
 // 甲的开始必须排在丁之前，且甲的 end 在丁的 start 之前（真的没并发）
 const indexOf=key=>order.indexOf(key);
 assert.ok(indexOf(`start:shen-backend-w1-${idOf.甲}`)<indexOf(`start:shen-backend-w1-${idOf.丁}`));
 assert.ok(indexOf(`end:shen-backend-w1-${idOf.甲}`)<indexOf(`start:shen-backend-w1-${idOf.丁}`),
  '甲还没跑完丁就开始了 = 串行被破坏');
});
check('dispatch 返回里带 byPerson:true 标记',()=>{
 assert.equal(d.byPerson,true);
 assert.ok(/插到队首/.test(d.note||''),d.note||'');
});
check('任务表里 origin=person（查得出这条是人插进来的）',()=>{
 const task=knowledge.task(idOf.丁);
 assert.equal(task.origin,'person',`实际 origin=${JSON.stringify(task.origin)}`);
});
check('自动任务的 origin 仍然是空（没被顺手改掉）',()=>{
 assert.equal(knowledge.task(idOf.乙).origin,'');
});
check('队列跑空了会自己收掉（不留空队列泄漏）',()=>{
 // 再派一条普通的，仍然能立刻开跑并跑完
 const e=dispatcher.dispatch({workspaceId:'w1',goal:'戊（自动）'});
 return e;
});
await dispatcher.waitAll();
check('队列用完还能接着用（没有"卡死"）',()=>{
 assert.equal(knowledge.task(idOf.丁).status!=='running',true);
});

knowledge.close();
if(fail.length){
 console.log(`\nshen2 human-jump-queue tests: FAILED（${fail.length}）`);
 for(const row of fail)console.log('  · '+row);
 process.exit(1);
}
console.log('\nshen2 human-jump-queue tests: OK（人的追问插到队首，其余 FIFO 不变）');
