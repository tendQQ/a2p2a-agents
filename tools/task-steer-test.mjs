import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {createBus} from '../src/bus.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-r14-'));
process.env.SHEN_HOME=home;process.env.SHEN_R14_KEY='mock-local';
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){const end=Date.now()+15000;while(!fn()){if(Date.now()>end)throw Error('timeout '+label);await sleep(10);}}
const requests=[],gates=new Map(),ends=[];
function reply(res,{text='继续',finish,ask}={}){
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=delta=>res.write('data: '+JSON.stringify({id:'r14',choices:[{index:0,delta,finish_reason:null}]})+'\n\n');
 send({role:'assistant',content:text});
 if(finish)send({tool_calls:[{index:0,id:'finish-'+requests.length,type:'function',function:{name:'finish_task',arguments:JSON.stringify({summary:text,...(ask?{ask}: {})})}}]});
 res.write('data: '+JSON.stringify({id:'r14',choices:[{index:0,delta:{},finish_reason:finish?'tool_calls':'stop'}]})+'\n\n');res.end('data: [DONE]\n\n');
}
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const data=JSON.parse(body);requests.push(data);
 const user=data.messages.filter(m=>m.role==='user').map(m=>typeof m.content==='string'?m.content:JSON.stringify(m.content));
 const first=user[0]||'',last=user.at(-1)||'';
 if((first==='RUN_NORMAL'||first==='RUN_INTERRUPT'||first==='QUEUE_HOLD'||first==='CANCEL_HOLD')&&user.length===1&&!data.messages.some(m=>m.role==='tool')){gates.set(first,res);return;}
 if(first==='WAITING'&&user.length===1&&!data.messages.some(m=>m.role==='tool')){reply(res,{text:'需要选择',finish:true,ask:'选择哪个？'});return;}
 if(first==='RUN_INTERRUPT'&&last==='改走新路线，保留已写文件'&&!data.messages.some(m=>m.role==='tool')){gates.set('AFTER_INTERRUPT',res);return;}
 if(data.messages.some(m=>m.role==='tool')&&data.messages.at(-1).role==='tool'){reply(res,{text:'收尾'});return;}
 console.log('模型实际收到 user='+JSON.stringify(user));
 reply(res,{text:'已收到：'+last,finish:true});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const knowledge=openKnowledge(home),bus=createBus();
const ws=join(home,'workspace');mkdirSync(ws);knowledge.addWorkspace({id:'p',path:ws,name:'测试'});
let kernel;
try{
 kernel=await createKernel({model:'mock',baseURL:`http://127.0.0.1:${server.address().port}/v1`,apiKeyEnv:'SHEN_R14_KEY',home,onEvent:e=>{
  if(e.type==='session'){bus.emit(e);if(e.event.type==='turn/end')ends.push(e);}
 }});
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,resolveBackendModel:()=>({route:'shen',name:'mock',id:'mock'})});
 const tools=workspaceTools({knowledge,dispatcher,workspacesRoot:ws,cancelTask:s=>kernel.cancel(s)});
 const call=(name,args)=>tools.find(t=>t.name===name).execute(args,{});
 const dispatch=goal=>call('task_dispatch',{workspace:'p',goal});
 const seen=(text)=>requests.filter(r=>JSON.stringify(r.messages).includes(text));
 // 1: 正在生成时补充；让当前生成正常结束，下一请求必须含新输入。
 const normal=await dispatch('RUN_NORMAL');await until(()=>gates.has('RUN_NORMAL'),'normal request');
 const before=requests.length;
 console.log('1 steer='+JSON.stringify(await call('task_steer',{id:normal.taskId,text:'重点补充：请检查边界条件'})));
 assert.equal(requests.length,before,'非 interrupt 不得另开并发请求');
 reply(gates.get('RUN_NORMAL'),{text:'原步骤结束'});await dispatcher.waitAll();
 assert.equal(knowledge.task(normal.taskId).status,'done');assert.ok(seen('重点补充：请检查边界条件').length);
 console.log('1 PASS 下一轮真实请求包含补充');
 // 2: 请求挂住，interrupt 必须触发 aborted 并自动重启；后续请求仍挂住以观测 running。
 const interrupted=await dispatch('RUN_INTERRUPT');await until(()=>gates.has('RUN_INTERRUPT'),'interrupt request');
 const sid=knowledge.task(interrupted.taskId).session_id;
 const marker=join(ws,'已写文件.txt');writeFileSync(marker,'保留原有内容');
 console.log('2 steer='+JSON.stringify(await call('task_steer',{id:interrupted.taskId,text:'改走新路线，保留已写文件',interrupt:true})));
 await until(()=>gates.has('AFTER_INTERRUPT'),'new request after abort');
 const abort=ends.find(e=>e.sessionId===sid&&e.event.data.reason.kind==='aborted');assert.ok(abort);
 assert.equal(knowledge.task(interrupted.taskId).status,'running');
 const received=requests.at(-1).messages.filter(m=>m.role==='user');console.log('2 turn/end='+JSON.stringify(abort.event.data)+' status='+knowledge.task(interrupted.taskId).status+' 收到='+JSON.stringify(received));
 reply(gates.get('AFTER_INTERRUPT'),{text:'新路线完成',finish:true});await dispatcher.waitAll();
 assert.equal(knowledge.task(interrupted.taskId).status,'done');assert.equal(readFileSync(marker,'utf8'),'保留原有内容');console.log('2 PASS 文件保留，任务 done');
 // 3: 真正的同工作区排队 pending，以及条数上限。
 const hold=await dispatch('QUEUE_HOLD');await until(()=>gates.has('QUEUE_HOLD'),'queue hold');
 const pending=await dispatch('PENDING_INITIAL');
 assert.equal(knowledge.task(pending.taskId).status,'pending');
 await call('task_steer',{id:pending.taskId,text:'第一轮必须看到这个补充'});
 assert.match(knowledge.task(pending.taskId).goal,/第一轮必须看到这个补充/);
 console.log('3 goal='+JSON.stringify(knowledge.task(pending.taskId).goal));
 for(let i=1;i<20;i++)await call('task_steer',{id:pending.taskId,text:'补充编号'+i});
 await assert.rejects(()=>call('task_steer',{id:pending.taskId,text:'第21条'}),e=>{console.log('6 条数错误原文：'+e.message);return /20 条/.test(e.message);});
 await assert.rejects(()=>call('task_steer',{id:pending.taskId,text:'长'.repeat(4001)}),e=>{console.log('6 长度错误原文：'+e.message);return /4000 字/.test(e.message);});
 reply(gates.get('QUEUE_HOLD'),{text:'队首完成',finish:true});await dispatcher.waitAll();
 const firstPending=requests.find(r=>JSON.stringify(r.messages).includes('PENDING_INITIAL'));
 assert.ok(JSON.stringify(firstPending.messages).includes('第一轮必须看到这个补充'));assert.equal(knowledge.task(pending.taskId).status,'done');console.log('3 PASS 第一轮请求已验证；6 PASS 两项上限');
 // 4: 真 finish_task.ask -> waiting，观察 submit 路径和 session id。
 const waiting=await dispatch('WAITING');await dispatcher.waitAll();assert.equal(knowledge.task(waiting.taskId).status,'waiting');
 let submissions=[];const submit=kernel.submit;kernel.submit=(...a)=>{submissions.push(a);return submit(...a);};
 const waitSid=knowledge.task(waiting.taskId).session_id;
 const resumed=await call('task_steer',{id:waiting.taskId,text:'选择 A'});console.log('4 steer='+JSON.stringify(resumed));
 assert.equal(resumed.via,'answerTask');await dispatcher.waitAll();assert.equal(submissions[0][0],waitSid);assert.equal(submissions[0][1],'选择 A');assert.equal(knowledge.task(waiting.taskId).status,'done');kernel.submit=submit;
 console.log('4 PASS answerTask -> submit 同一会话='+waitSid);
 // 5: 每个终态拒绝。
 for(const status of ['done','failed','cancelled','blocked']){
  const task=knowledge.addTask({workspace:'p',goal:'terminal-'+status});knowledge.updateTask(task.id,{status});
  await assert.rejects(()=>call('task_steer',{id:task.id,text:'不能再改'}),e=>{console.log('5 错误原文：'+e.message);return e.message.includes(status)&&e.message.includes('已结束');});
 }
 // 7: 现有 task_answer、task_cancel 走真实工具；finish_task 已在上述真实请求使用。
 const ask=await dispatch('WAITING');await dispatcher.waitAll();
 await call('task_answer',{id:ask.taskId,answer:'原有 answer 入口'});await dispatcher.waitAll();assert.equal(knowledge.task(ask.taskId).status,'done');
 const cancel=await dispatch('CANCEL_HOLD');await until(()=>gates.has('CANCEL_HOLD'),'cancel');
 await call('task_cancel',{id:cancel.taskId});await dispatcher.waitAll();assert.equal(knowledge.task(cancel.taskId).status,'cancelled');
 console.log('7 PASS task_cancel=cancelled / task_answer=done / finish_task ask=waiting, summary=done');
 console.log('task-steer acceptance: ALL PASS');
}finally{
 if(kernel)await kernel.close();knowledge.close();for(const res of gates.values())res.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));
}
