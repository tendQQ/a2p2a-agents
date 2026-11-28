/**
 * 14 的回归：**后端可以提问，答案回到同一个会话继续跑**。
 *
 * 用户口径（2026-10-17，另一模型指出"后端永远不能提问：允许通过前端发起必要澄清，随后原任务继续"）：
 *   · backend 的 finish_task 填 `ask` → 任务状态 `waiting`（既不是 done 也不是 blocked）
 *   · 问题要能被用户看见（存在备注里，带「问：」前缀）
 *   · 用户回答 → dispatch.answerTask 把答案提交回**同一个后端会话** → 任务继续；不用重新派活
 *   · 继续跑完再调 finish_task（这次不带 ask）→ done
 */
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {taskTools} from '../src/backend.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-task-ask-'));
const wsPath=join(home,'ws');
const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'p',name:'项目',path:wsPath});
const bus=createBus();

const submits=[];
let taskId=0;
const kernel={
 createAgent:async({sessionId})=>{submits.push({sessionId});},
 closeAgent:async()=>{},
 submit:async(sessionId,text)=>{
  submits.push({sessionId,text});
  // 模拟后端：第一次收到任务 → 提问挂起；收到答案 → 收尾 done
  const tools=taskTools({knowledge,taskId,workspacePath:wsPath});
  const finish=tools.find(tool=>tool.name==='finish_task');
  if(text==='继续做吧'){
   await finish.execute({summary:'还差最后一步，需要你选方案',ask:'用 A 方案还是 B 方案？'},{});
  }else{
   await finish.execute({summary:'按 A 方案做完了'},{});
  }
 },
 cancel:()=>true,
};
const dispatcher=createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});

const dispatched=dispatcher.dispatch({workspaceId:'p',goal:'继续做吧'});
taskId=dispatched.taskId;
await dispatcher.waitAll();

const waiting=knowledge.task(taskId);
assert.equal(waiting.status,'waiting',`后端提问后任务必须是 waiting，实际 ${waiting.status}`);
assert.match(waiting.note,/问：用 A 方案还是 B 方案？/,'问题要能被用户看见');
assert.equal(waiting.missing,'','waiting 不是受阻：missing 要保持空');
console.log('  ✔ 后端提问 → 任务 waiting，问题在备注里，不是 done/blocked');

// 回答 → 同一个会话继续
const sessionBefore=waiting.session_id;
const resumed=await dispatcher.answerTask(taskId,'用 A 方案');
assert.equal(resumed.status,'running','回答后立即进入 running');
await dispatcher.waitAll();
const done=knowledge.task(taskId);
assert.equal(done.status,'done',`回答后继续跑完应当是 done，实际 ${done.status}`);
const answeredSubmit=submits.find(item=>item.text==='用 A 方案');
assert.ok(answeredSubmit,`答案要提交给后端，实际 ${JSON.stringify(submits)}`);
assert.equal(answeredSubmit.sessionId,sessionBefore,'必须回到**同一个会话**，不许另起一个');
console.log('  ✔ 回答 → 提交回同一会话 → 继续跑完 done');

// 不在 waiting 的任务不能回答（不许乱塞）
await assert.rejects(()=>dispatcher.answerTask(taskId,'再答一次'),/不在等待回答|不能|没有/,
 `已完成的任务不该还能回答，实际：${JSON.stringify(knowledge.task(taskId))}`);

knowledge.close();
console.log('shen task-ask tests: OK（后端起澄清 → waiting → 同一会话继续 → done）');
