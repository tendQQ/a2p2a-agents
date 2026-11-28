import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Socket} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {createBus} from '../src/bus.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';
import {SPAWN_DEFAULTS,spawnSettings} from '../src/spawn-task.mjs';

// Only the provider I/O is stubbed in the chain tests: real DSH, tools, queues, bus and SQLite.
// Refuse sockets and require the runner to supply a fresh, isolated home before importing runtime.
const home=resolve(process.env.SHEN_HOME||'.');
assert.equal(process.env.A2P2A_HOME,undefined);
assert.match(home,/[\\/]2026-12-02-spawn-run-[^\\/]+$/);
mkdirSync(home); // deliberately refuse an existing directory
Socket.prototype.connect=function(){throw Error('spawn acceptance: sockets forbidden');};
for(const key of Object.keys(process.env))if(key.startsWith('SHEN_SPAWN_'))delete process.env[key];
assert.deepEqual(spawnSettings().limits,SPAWN_DEFAULTS);
const log=(tag,value)=>console.log(new Date().toISOString(),tag,JSON.stringify(value));
const {createKernel}=await import('../src/runtime.mjs');
process.env.SHEN_SPAWN_FIXTURE_KEY='test-only';
const model={id:'fixture',model:'fixture',api:'openai-completions',baseURL:'https://spawn-fixture.invalid/v1',apiKeyEnv:'SHEN_SPAWN_FIXTURE_KEY',reasoningEffort:'off'};
const fixtureWorkspaces=['serial','live-a','live-b','live-c'];
const seed=openKnowledge(home);
for(const id of fixtureWorkspaces){
 const path=join(home,id);
 mkdirSync(path);
 writeFileSync(join(path,'result.txt'),`fixture result for ${id}`);
 seed.addWorkspace({id,path,model:'fixture',models:['fixture']});
}
const bus=createBus(), completion=[], modelReceived=[], started=new Map(), terminal=new Map(), afterSpawn=new Map(), refusals=[];
bus.on(event=>{
 if(event.type==='task/child-done'){completion.push(event);log('LIVE_EVENT',event);}
 if(event.type==='task'&&event.status==='running')started.set(event.taskId,performance.now());
 if(event.type==='task'&&event.status!=='running')terminal.set(event.taskId,event.status);
});
const status=id=>seed.task(id)?.status;
const until=async(predicate,label)=>{
 const end=Date.now()+4000;
 while(!predicate()){
  if(Date.now()>end)throw Error('fixture timed out: '+label);
  await delay(5);
 }
};
let scenario='serial';
let sequence=0;
const calls=new Map();
const finish=summary=>['finish_task',{summary,resultPath:'result.txt'}];
const command=()=>['run_command',{command:process.platform==='win32'?'Write-Output "DEPTH=$env:DEPTH"':'echo "DEPTH=$DEPTH"'}];
const faults=[], worked=new Set();
globalThis.fetch=async(input,init)=>{
 try{
  assert.equal(typeof input==='string'?input:input.url??input.href,'https://spawn-fixture.invalid/v1/chat/completions');
  const req=init?.body?JSON.parse(init.body):await input.json();
  const msg=req.messages.find(m=>m.role==='user'&&/\[spawn-fixture:\w\]/.test(JSON.stringify(m.content)));
  const role=JSON.stringify(msg?.content||'').match(/\[spawn-fixture:(\w)\]/)?.[1];
  assert.ok(role,'fixture role missing');
  assert.equal(req.tools.some(t=>t.function?.name==='task_dispatch'),false);
  const spawn=req.tools.find(t=>t.function?.name==='spawn_task');
  assert.deepEqual(Object.keys(spawn.function.parameters.properties),['goal','workspace','model']);
  const n=calls.get(role)||0;calls.set(role,n+1);
  const tools=req.messages.filter(m=>m.role==='tool').map(m=>typeof m.content==='string'?m.content:JSON.stringify(m.content));
  const lastTool=tools.at(-1);
  let call;
  switch(role){
   case 'N':assert.equal(n,0);call=finish('ordinary task: no delegation');break;
   case 'A':case 'B':{
    const next=role==='A'?'B':'C';
    const nextId=role==='A'?2:3;
    if(n===0){
     call=['spawn_task',{goal:`[spawn-fixture:${next}]`,...(scenario==='live'?{workspace:'live-'+next.toLowerCase(),model:'fixture'}:{})}];
    }else if(n===1){
     const result=JSON.parse(lastTool);
     const childId=scenario==='serial'?nextId:nextId+3;
     assert.deepEqual(result,{taskId:childId,queued:true});
     const now=performance.now();afterSpawn.set(childId,now);
     log('CONTINUED_IMMEDIATELY',{scenario,role,childStatus:status(childId),elapsedSinceParentStartMs:Math.round(now-started.get(childId-1)),toolResult:result});
     if(scenario==='serial')assert.equal(status(childId),'pending');
     call=command();
    }else if(n===2){
     const output=JSON.parse(lastTool);
     assert.equal(output.exitCode,0);
     assert.equal(output.output.trim(),`DEPTH=${role==='A'?0:1}`);
     log('INDEPENDENT_WORK',{scenario,role,output:output.output.trim()});
     if(scenario==='live'){
      worked.add(role);
      // Test-only: synchronize mocked provider responses, after independent work already ran.
      await until(()=>completion.some(e=>e.childId===(role==='A'?5:6)),`${role} live event`);
      call=command();
     }else call=finish(`${role} finished`);
    }else{
     assert.equal(n,3);
     const received=req.messages.filter(m=>m.role==='user').flatMap(m=>Array.isArray(m.content)?m.content.map(c=>c.text):[m.content]).map(text=>{
       try{return JSON.parse(text);}catch{return null;}
      }).find(x=>x?.type==='task/child-done');
      assert.deepEqual(received,completion.find(e=>e.childId===(role==='A'?5:6)));
      assert.equal(received.note,role==='A'?'B received C and finished':'C delivered');
      modelReceived.push(received);
      log('PARENT_MODEL_RECEIVED',{role,event:received});
      call=finish(role==='A'?'A finished':'B received C and finished');
    }
    break;
   }
   case 'C':{
    if(!n)call=['spawn_task',{goal:'[spawn-fixture:D]'}];
    else if(n===1){
     assert.match(lastTool,/DEPTH=2, MAX_DEPTH=2.*DEPTH=3/);
     refusals.push(lastTool);log('DEPTH_REJECTION_RAW',lastTool);
     call=command();
    }else{
     assert.equal(n,2);
     assert.equal(JSON.parse(lastTool).output.trim(),'DEPTH=2');
     if(scenario==='live')await until(()=>worked.has('A')&&worked.has('B'),'both parents already did independent work');
     call=finish('C delivered');
    }
    break;
   }
   default:throw Error('Unexpected model request for '+role);
  }
  const id='fixture-'+(++sequence),[name,args]=call;
  const chunk=(delta,finish_reason=null)=>({id,object:'chat.completion.chunk',model:req.model,choices:[{index:0,delta,finish_reason}]});
  const chunks=[chunk({role:'assistant'}),chunk({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]}),chunk({},'tool_calls')];
  return new Response(chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
 }catch(error){faults.push(error);console.error(error.stack);throw error;}
};
const kernel=await createKernel({home,models:[model],modelRetry:{maxRetries:0},onEvent:event=>bus.emit(event)});
const dispatcher=createDispatcher({kernel,bus,knowledge:seed,home,resolveBackendModel:()=>({id:model.id,route:model.id,entry:model})});
const tools=Object.fromEntries(workspaceTools({knowledge:seed,dispatcher}).map(t=>[t.name,t.execute]));
assert.equal(tools.spawn_task,undefined);
try{
 const serial=await tools.task_dispatch({workspace:'serial',goal:'[spawn-fixture:A]'});
 log('FRONTEND_DISPATCH',serial);
 await dispatcher.waitAll();
 if(faults.length)throw faults[0];
 assert.equal(dispatcher.concurrencyLimit(),1);
 for(const id of [1,2,3])assert.equal(status(id),'done',JSON.stringify(seed.task(id)));
 assert.equal(seed.listTasks().length,3);
 assert.equal(completion.length,0,'finished serial parents must not be woken');
 assert.equal(modelReceived.length,0);
 for(const id of [2,3]){
  assert.ok(afterSpawn.get(id)<started.get(id));
  log('SERIAL_ORDER',{childId:id,parentContinuedAtMs:afterSpawn.get(id),childStartedAtMs:started.get(id),parentFinishedAt:seed.task(id-1).finished_at,childStartedAt:seed.task(id).started_at});
 }
 for(const id of [2,1]){
  const detail=await tools.task_get({id});
  assert.equal(detail.children[0].id,id+1);
  assert.equal(detail.childEvents[0].childId,id+1);
  log('LEDGER_ONLY',detail.childEvents[0]);
 }
 const listed=(await tools.task_list({})).rows.map(row=>({id:row.编号,parentId:row.parentId}));
 assert.deepEqual(listed,[{id:3,parentId:2},{id:2,parentId:1},{id:1,parentId:undefined}]);
 log('TASK_LIST_PARENT_IDS',listed);

 scenario='live';calls.clear();
 await tools.task_dispatch({workspace:'live-a',goal:'[spawn-fixture:A]'});
 await dispatcher.waitAll();
 if(faults.length)throw faults[0];
 for(const id of [4,5,6])assert.equal(status(id),'done',JSON.stringify(seed.task(id)));
 assert.deepEqual(modelReceived.map(e=>[e.childId,e.parentId]),[[6,5],[5,4]]);
 assert.equal(completion.length,2);
 assert.equal(refusals.length,2);
 assert.equal(seed.listTasks().length,6);

 const ordinary=await tools.task_dispatch({workspace:'serial',goal:'[spawn-fixture:N]'});
 await dispatcher.waitAll();
 if(faults.length)throw faults[0];
 assert.equal(terminal.get(ordinary.taskId),'done');
 const detail=await tools.task_get({id:ordinary.taskId});
 assert.deepEqual(detail.children,[]);
 assert.equal(detail.parentId,undefined);
 assert.equal(seed.listTasks().length,7);
 log('ORDINARY_TASK_UNCHANGED',{taskId:ordinary.taskId,status:detail.status,children:detail.children});
}finally{await kernel.close();}

// Quotas and failure branches: controllable shell-free kernel facade; actual tools and ledger.
const get=(agent,name)=>agent.tools.find(t=>t.name===name);
const runFake=async({goal,visit})=>{
 const agents=new Map();
 const fake={
  async createAgent(agent){agents.set(agent.sessionId,agent);},
  async submit(id,text){await visit(agents.get(id),text);},
 };
 const d=createDispatcher({kernel:fake,bus,knowledge:seed,home,resolveBackendModel:()=>({id:'fixture'})});
 const start=d.dispatch({workspaceId:'serial',goal});
 await d.waitAll();
 assert.equal(status(start.taskId),'done',JSON.stringify(seed.task(start.taskId)));
 return start.taskId;
};
const rejected=async(p,re,label)=>{
 let reason;try{await p;}catch(e){reason=e;}
 assert.ok(reason);assert.match(reason.message,re);log(label,reason.message);
};
const quota=await runFake({goal:'quota',async visit(agent,goal){
 if(goal==='failed')throw Error('fixture: submit failed');
 const call=get(agent,'spawn_task').execute;
 if(goal==='quota'){
  await rejected(call({goal:'forged',depth:0}),/maintained internally/,'DEPTH_OVERRIDE_REJECTION');
  await rejected(call({goal:'bad target',workspace:join(home,'live-b','.shen')}),/unknown workspace ID/,'WORKSPACE_REJECTION');
  await rejected(call({goal:'bad model',model:'not-allowed'}),/not-allowed/,'MODEL_REJECTION');
  const launched=await Promise.all(['blocked','failed','cancelled','done','other'].map(goal=>call({goal})));
  const cancelled=launched[2].taskId;
  const front=workspaceTools({knowledge:seed,dispatcher:{}});
  await front.find(t=>t.name==='task_cancel').execute({id:cancelled});
  await rejected(call({goal:'rejected #6'}),/MAX_CHILDREN=5/,'CHILD_QUOTA_REJECTION_RAW');
  seed.removeTask(cancelled); // Removing its visible row must not restore quota.
  await rejected(call({goal:'still over quota'}),/MAX_CHILDREN=5/,'DELETED_CHILD_STILL_COUNTS');
 }
 await get(agent,'finish_task').execute({summary:goal==='blocked'?'missing input':'completed',...(goal==='blocked'?{missing:'fixture input absent'}:{})});
}});
const quotaEvents=seed.taskFamily(quota).childEvents;
assert.deepEqual(quotaEvents.map(e=>e.status).sort(),['blocked','cancelled','done','done','failed']);
for(const event of quotaEvents)log('FAILURE_OR_DONE_EVENT',event);

// With the default limits, five branches can queue 14 grandchildren, not 15 (root counts).
let treeRejections=0;
const fullTree=await runFake({goal:'wide-root',async visit(agent,goal){
 const call=get(agent,'spawn_task').execute;
 if(goal==='wide-root'){
  for(let i=1;i<=5;i++)await call({goal:'wide-branch-'+i});
 }else if(goal.startsWith('wide-branch-')){
  for(let i=1;i<=3;i++){
   if(goal==='wide-branch-5'&&i===3){
    await rejected(call({goal:'too large'}),/MAX_TREE=20/,'DEFAULT_TREE_QUOTA_REJECTION_RAW');
    treeRejections++;
   }else await call({goal:'wide-leaf'});
  }
 }
 await get(agent,'finish_task').execute({summary:goal});
}});
const branches=seed.taskFamily(fullTree).children;
assert.equal(treeRejections,1);
assert.deepEqual(branches.map(b=>seed.taskFamily(b.id).children.length),[3,3,3,3,2]);

process.env.SHEN_SPAWN_MAX_TREE='3';
process.env.SHEN_SPAWN_MAX_DEPTH='3';
process.env.SHEN_SPAWN_MAX_CHILDREN='8';
assert.deepEqual(spawnSettings().limits,{MAX_DEPTH:3,MAX_CHILDREN:8,MAX_TREE:3});
const tree=await runFake({goal:'tree',async visit(agent,goal){
 const call=get(agent,'spawn_task').execute;
 if(goal==='tree')await call({goal:'tree/child'});
 if(goal==='tree/child')await call({goal:'tree/grandchild'});
 if(goal==='tree/grandchild')await rejected(call({goal:'fourth'}),/MAX_TREE=3/,'TREE_QUOTA_OVERRIDE_REJECTION_RAW');
 await get(agent,'finish_task').execute({summary:goal});
}});
assert.equal(seed.taskFamily(tree).children.length,1);
assert.equal(seed.taskFamily(seed.taskFamily(tree).children[0].id).children.length,1);
process.env.SHEN_SPAWN_MAX_TREE='20';
process.env.SHEN_SPAWN_MAX_CHILDREN='1';
process.env.SHEN_SPAWN_MAX_DEPTH='1';
await runFake({goal:'limits',async visit(agent,goal){
 const call=get(agent,'spawn_task').execute;
 if(goal==='limits'){
  await call({goal:'limits/child'});
  await rejected(call({goal:'second'}),/MAX_CHILDREN=1/,'CHILD_QUOTA_OVERRIDE_REJECTION_RAW');
 }else await rejected(call({goal:'grandchild'}),/DEPTH=1, MAX_DEPTH=1/,'DEPTH_OVERRIDE_LIMIT_RAW');
 await get(agent,'finish_task').execute({summary:goal});
}});
seed.close();
const reopened=openKnowledge(home);
try{assert.deepEqual(reopened.taskFamily(quota).childEvents,quotaEvents);log('REOPENED_LEDGER',{parentId:quota,count:quotaEvents.length});}
finally{reopened.close();}
console.log('spawn-task acceptance: OK');
