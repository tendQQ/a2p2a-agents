import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {stopAll} from '../src/stop.mjs';

/**
 * /stop 的后半截（取消后端任务）必须真的能取消 —— 用户口径 2026-10-30：
 * "一个 /stop 杠停就可以了，其他的该打断打断。"
 *
 * 只测逻辑这一层（真实入口在 bin 的 /stop，通道里回合进行中也能打到）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-stop-'));
const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'demo',name:'演示',path:mkdtempSync(join(tmpdir(),'shen-stop-ws-'))});

const cancelledSessions=[];
const kernel={
 interrupt:sessionId=>{cancelledSessions.push(`interrupt:${sessionId}`);return true;},
 cancel:sessionId=>{cancelledSessions.push(`cancel:${sessionId}`);},
};

try{
 // ---------- ① 在跑的三种状态都要取消，完成的不动 ----------
 const running=knowledge.addTask({workspace:'demo',goal:'跑着的活',sessionId:'shen-backend-demo-1'});
 const pending=knowledge.addTask({workspace:'demo',goal:'排队的活',sessionId:''});
 const waiting=knowledge.addTask({workspace:'demo',goal:'等回答的活',sessionId:'shen-backend-demo-3'});
 const done=knowledge.addTask({workspace:'demo',goal:'做完的活',sessionId:'shen-backend-demo-4'});
 knowledge.updateTask(running.id,{status:'running'});
 knowledge.updateTask(waiting.id,{status:'waiting'});
 knowledge.updateTask(done.id,{status:'done'});

 const result=stopAll({kernel,sessionId:'front',knowledge});
 assert.equal(result.interrupted,true,'前端在跑时 /stop 要打断');
 assert.deepEqual([...result.cancelled].sort((a,b)=>a-b),[running.id,pending.id,waiting.id].sort((a,b)=>a-b),
  `在跑/排队/等回答的都要取消，实际 ${JSON.stringify(result.cancelled)}`);
 assert.equal(knowledge.task(running.id).status,'cancelled');
 assert.equal(knowledge.task(pending.id).status,'cancelled');
 assert.equal(knowledge.task(waiting.id).status,'cancelled');
 assert.equal(knowledge.task(done.id).status,'done','做完的任务不许被改');
 assert.ok(cancelledSessions.includes('interrupt:front'),'要打断当前前端会话');
 assert.ok(cancelledSessions.includes('cancel:shen-backend-demo-1'),'要真的对后端会话发起取消');
 assert.ok(cancelledSessions.includes('cancel:shen-backend-demo-3'),'等回答的会话也要取消');
 assert.ok(!cancelledSessions.includes('cancel:'),'没有 session 的任务不该拿空串去取消');
 console.log('  ① 在跑/排队/等回答 → 取消；做完的不动 ✔');

 // ---------- ② 没有在跑的东西：如实返回空，不假装干了什么 ----------
 const idle=stopAll({kernel,sessionId:'front',knowledge});
 assert.equal(idle.interrupted,true);
 assert.deepEqual(idle.cancelled,[],'没有在跑的任务就该返回空');
 console.log('  ② 没东西可停 → 返回空（不假报）✔');

 // ---------- ③ 前端本来就没在跑：interrupted 如实为 false ----------
 const quiet=stopAll({kernel:{interrupt:()=>false,cancel:()=>{}},sessionId:'front',knowledge});
 assert.equal(quiet.interrupted,false,'没在跑就别报"已打断"');
 console.log('  ③ 前端没在跑 → interrupted=false（不假报）✔');

 console.log('shen stop-command tests: OK（/stop：打断当前回合 + 取消在跑的后端任务）');
}finally{
 knowledge.close();
}
