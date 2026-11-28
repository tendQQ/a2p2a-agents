/**
 * 取消竞态：**"后端会话正在创建"这段窗口里点取消**，任务不许继续跑。
 *
 * 用户口径（2026-10-17，另一模型指出）："创建后端会话期间取消任务，任务仍可能继续执行"。
 * 根因：旧 task_cancel 靠 `task.session_id` 去 cancel；会话还在创建时 session_id 是空的，
 * 取消落空，接着 submit 照样把任务跑到底。
 * 现在 dispatch 在 创建前 / 创建后 / 提交前 各查一次状态，已取消就收拾会话、**绝不提交**。
 */
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createDispatcher} from '../src/dispatch.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-cancel-race-'));
const wsRoot=join(home,'ws');
const knowledge=openKnowledge(home);
const bus=createBus();
knowledge.addWorkspace({id:'p',name:'项目',path:wsRoot});

const calls=[];
let releaseCreate=()=>{};
const createGate=new Promise(resolve=>{releaseCreate=resolve;});
const kernel={
 createAgent:async()=>{calls.push('create');await createGate;},
 closeAgent:async()=>{calls.push('close');},
 submit:async()=>{calls.push('submit');},
 cancel:()=>{calls.push('cancel');return true;},
};
const dispatcher=createDispatcher({
 kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),
 resolvePreset:()=>null,
});
const dispatched=dispatcher.dispatch({workspaceId:'p',goal:'会一直跑的任务'});

// 等它进到"正在创建会话"
await new Promise(resolve=>setTimeout(resolve,80));
assert.ok(calls.includes('create'),`应当已经进入创建阶段，实际 ${calls.join(',')}`);
assert.ok(['pending','running'].includes(knowledge.task(dispatched.taskId).status),
 `创建会话期间任务还没开始跑（pending/running），实际 ${knowledge.task(dispatched.taskId).status}`);

// 模拟 task_cancel：此时 session_id 还是空的（旧实现对这种取消无能为力）
knowledge.updateTask(dispatched.taskId,{status:'cancelled',missing:'被用户取消'});
releaseCreate();
await dispatcher.waitAll();

const task=knowledge.task(dispatched.taskId);
assert.equal(task.status,'cancelled',`取消后状态必须保持 cancelled，实际 ${task.status}`);
assert.ok(!calls.includes('submit'),`会话创建期间被取消：**绝不能提交任务**，实际调用 ${calls.join(',')}`);
assert.ok(calls.includes('close'),`要把刚建好的会话收掉，实际 ${calls.join(',')}`);
knowledge.close();
console.log('shen cancel race tests: OK（创建会话期间取消 → 不提交、会话被收掉）');
