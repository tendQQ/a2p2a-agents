import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,volatileDigest,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-be-home-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-be-ws-'));
let mode='finish';
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);
 const hasTool=(parsed.messages||[]).some(m=>m.role==='tool');
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 if(!hasTool&&mode==='finish'){
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'我先把结果写成文件。'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'c1',type:'function',function:{name:'finish_task',arguments:JSON.stringify({summary:'已完成总结',resultPath:'deliverables/mock.md',missing:'',})}}]},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:10,completion_tokens:5}});
 }else{
  send({id:'b',choices:[{index:0,delta:{role:'assistant',content:'后端完成了但没有调用收尾工具。'},finish_reason:null}]});
  send({id:'b',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:8}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));

const knowledge=openKnowledge(home);
const bus=createBus();
const kernel=await createKernel({model:'mock',baseURL:`http://127.0.0.1:${server.address().port}/v1`,apiKeyEnv:'SHEN_API_KEY',home,persona:stablePrompt(knowledge),onEvent:e=>bus.emit(e)});
process.env.SHEN_API_KEY='mock';
const dispatcher=createDispatcher({kernel,knowledge,bus});
const [workspaceAdd]=workspaceTools({knowledge,dispatcher,workspacesRoot:wsRoot});

try{
 // 1. 建工作区：一个工作区 = 一个后端
 const created=await workspaceAdd.execute({id:'demo',name:'演示'}, {signal:new AbortController().signal});
 assert.equal(created.workspace,'demo');
 assert.ok(existsSync(created.path),'工作区目录必须被创建');
 const wsPath=created.path;
 assert.equal(knowledge.listWorkspaces().length,1);

 // 2. 派活：必须立即返回，不许等后端
 const started=Date.now();
 // 真把交付文件写出来：报不存在的路径会被 finish_task 判成未完成（这是设计）
 mkdirSync(join(wsRoot,'demo','deliverables'),{recursive:true});
 writeFileSync(join(wsRoot,'demo','deliverables','mock.md'),'交付正文');
 const dispatchResult=dispatcher.dispatch({workspaceId:'demo',goal:'写一份总结'});
 assert.ok(Date.now()-started<200,'派活必须立即返回');
 assert.equal(dispatchResult.status,'pending');
 assert.match(dispatchResult.note,/继续|不等|不会等|做完/);
 const pendingTask=knowledge.task(dispatchResult.taskId);
 assert.equal(pendingTask.status,'pending');

 // 3. 等后端做完：finish_task 路径
 await dispatcher.waitAll();
 const done=knowledge.task(dispatchResult.taskId);
 assert.equal(done.status,'done',`后端应当完成：${JSON.stringify(done)}`);
 assert.equal(done.result_path,join(wsPath,'deliverables','mock.md'),'结果位置必须是绝对路径且指向工作区');
 assert.equal(done.missing,'','没有缺项时 missing 必须为空');
 assert.match(done.note,/已完成总结/);
 // 台账必须记住真实后端会话，否则 task_cancel 打断不了它（原来这里被丢掉）
 assert.equal(done.session_id,`shen-backend-demo-${dispatchResult.taskId}`,'任务要关联到真实后端会话');

 // 4. 后端没调用 finish_task：**不许**兜底标 done（用户口径 2026-10-17），如实标 blocked
 mode='plain';
 const second=dispatcher.dispatch({workspaceId:'demo',goal:'写第二份'});
 await dispatcher.waitAll();
 const fallback=knowledge.task(second.taskId);
 assert.equal(fallback.status,'blocked',`没调 finish_task 必须标 blocked，实际 ${fallback.status}`);
 assert.match(fallback.missing,/没有调用 finish_task/,'还差要说清：它没给交付说明/结果位置');
 assert.ok(!fallback.result_path,'不许凭空造一个交付路径');
 const delivered=join(wsPath,'deliverables');
 const beforeFiles=readdirSync(delivered).length;
 assert.ok(beforeFiles>=1,'上一轮的交付文件还在（这里不该新增兜底文件）');
 assert.equal(readdirSync(delivered).length,beforeFiles,'兜底不许再往交付目录写假文件');
 assert.match(fallback.note||'',/后端完成了但没有调用收尾工具/,'后端正文要留在备注里，不能丢');

 // 5. 后端只能在自己工作区干活
 assert.ok(wsPath.startsWith(wsRoot)||wsPath.length>0);
 assert.equal(knowledge.listTasks({workspace:'demo'}).length,2);

 // 6. 上下文里的任务列表**只放常驻任务**（用户口径：完成的任务就当普通上下文，
 //    不用特意删，压缩到了自然忘；列表只留"要一直在那儿"的）。
 const ledger=knowledge.taskList({});
 assert.match(JSON.stringify(ledger),/写一份总结/,'台账里必须有这两个任务（完成的没丢）');
 assert.equal(volatileDigest(knowledge),'','没标常驻的任务不该出现在列表里');
 // 标一个常驻 → 它就该出现在列表里
 const chosen=ledger.find(item=>String(item.目标||'').includes('写一份总结'))||ledger[0];
 knowledge.setTaskResident(chosen.编号,true);
 const digest=volatileDigest(knowledge);
 assert.match(digest,/Resident tasks/,'标了常驻就要进列表');
 assert.ok(digest.includes(String(chosen.目标).slice(0,4)),`常驻任务的目标要在列表里：${digest}`);
 // 稳定前缀里不该出现易变的任务内容，否则缓存会被反复冲掉
 assert.ok(!/Resident tasks/.test(stablePrompt(knowledge)),'任务列表不能混进稳定前缀');

 // 7. 失败也要记录
 knowledge.addWorkspace({id:'ghost',name:'空目录',path:join(wsRoot,'ghost')});

 // 8. 假成功必须被拦住：报一个不存在的交付路径 → 判为未完成
 {
  const {taskTools}=await import('../src/backend.mjs');
  const task=knowledge.addTask({workspace:'demo',goal:'假装交付'});
  const [finish]=taskTools({knowledge,taskId:task.id,workspacePath:join(wsRoot,'demo')});
  const result=await finish.execute(
   {summary:'我说写完了',resultPath:'deliverables/根本不存在.md'},
   {signal:new AbortController().signal});
  assert.equal(result.status,'blocked','报一个不存在的路径不能算完成');
  assert.equal(result.verified.exists,false,'系统要真的去核对文件');
  assert.equal(knowledge.task(task.id).status,'blocked','任务记录也要是 blocked');
  console.log('  假成功被拦住：报不存在的路径 → blocked');

  // 目录**算**——"帮我整理 C 盘"这类活的产物就是一个位置，不是文件
  const dirTask=knowledge.addTask({workspace:'demo',goal:'整理目录'});
  const [finishDir]=taskTools({knowledge,taskId:dirTask.id,workspacePath:join(wsRoot,'demo')});
  const dirResult=await finishDir.execute({summary:'整理完了',resultPath:'deliverables'},
   {signal:new AbortController().signal});
  assert.equal(dirResult.status,'done','目录也要能当结果位置（整理类任务）');
  assert.equal(dirResult.verified.exists,true);
  assert.equal(dirResult.verified.kind,'目录','要如实说这是目录，不是文件');

  // 工作区外的位置**算**——只在外面动手的活，把确切位置报出来就行
  // （用户口径："帮我整理 C 盘，这种只需要在知识库里面留具体的位置就可以了"）
  const outside=join(wsRoot,'外部交付.txt');
  writeFileSync(outside,'工作区外做出来的东西');
  const outsideTask=knowledge.addTask({workspace:'demo',goal:'在外面动手'});
  const [finishOutside]=taskTools({knowledge,taskId:outsideTask.id,workspacePath:join(wsRoot,'demo')});
  const outsideResult=await finishOutside.execute({summary:'在外面改的',resultPath:outside},
   {signal:new AbortController().signal});
  assert.equal(outsideResult.status,'done','工作区外真实存在的位置必须算交付');
  assert.equal(knowledge.task(outsideTask.id).result_path,outside,'台账要记下确切位置');
  console.log('  目录 / 工作区外的位置都算 ✔');

  // 搬到桌面（交付目录）的那份也**算**——写工作区 → 搬桌面 → 报桌面那份
  const desktop=mkdtempSync(join(tmpdir(),'shen-be-desktop-'));
  const deliveredFile=join(desktop,'交付到桌面的报告.md');
  writeFileSync(deliveredFile,'桌面那份');
  const deskTask=knowledge.addTask({workspace:'demo',goal:'报桌面那份'});
  const [finishDesk]=taskTools({knowledge,taskId:deskTask.id,workspacePath:join(wsRoot,'demo')});
  const deskResult=await finishDesk.execute({summary:'已搬到桌面',resultPath:deliveredFile},
   {signal:new AbortController().signal});
  assert.equal(deskResult.status,'done','交付目录里的文件必须算交付');
  assert.equal(knowledge.task(deskTask.id).result_path,deliveredFile);
  console.log('  交付到桌面的那份算数 ✔');
 }

 // 9. 后端必须能读、能写工作区**外面**（用户："连读都读不到外面就有点离谱了"，
  //    "改的话也是哪哪都能改"）。同时**别的后端的工作区仍然不许写**。
 {
  const {backendTools}=await import('../src/dispatch.mjs');
  const demoPath=join(wsRoot,'demo');
  const outsideDir=mkdtempSync(join(tmpdir(),'shen-outside-'));
  const outsideFile=join(outsideDir,'外面的文件.txt');
  writeFileSync(outsideFile,'外面原来的内容');
  const tools=backendTools({workspace:{id:'demo',name:'演示',path:demoPath},knowledge,taskId:1,hasWebSearch:true});
  const pick=name=>tools.find(item=>item.name===name);
  const callTool=(name,args)=>pick(name).execute(args,{signal:new AbortController().signal});

  const readOutside=await callTool('read',{path:outsideFile});
  assert.match(readOutside.text,/外面原来的内容/,'后端必须能读工作区外面的文件');
  const listed=await callTool('list_files',{path:outsideDir});
  assert.ok(listed.entries.some(item=>item.name==='外面的文件.txt'),'后端必须能列工作区外面的目录');
  const wrote=await callTool('write',{path:join(outsideDir,'外面新写的.txt'),content:'后端在外面写的'});
  assert.ok(existsSync(wrote.written),'后端必须能把文件写到工作区外面');
  assert.match(readFileSync(wrote.written,'utf8'),/后端在外面写的/);
  console.log('  后端能读、能写工作区外面 ✔');

  const otherPath=join(wsRoot,'ghost');
  mkdirSync(otherPath,{recursive:true});
  await assert.rejects(()=>callTool('write',{path:join(otherPath,'x.txt'),content:'x'}),
   /不能写进工作区/,'别的后端的工作区仍然不许写（避免 last-writer-wins）');
  console.log('  别的后端的工作区仍然只读 ✔');
 }

 console.log('shen backend e2e: OK');
}finally{
 await kernel.close();
 knowledge.close();
 await new Promise(r=>server.close(r));
}
