import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {openKnowledge} from '../src/knowledge.mjs';
import {addModel,useModel,saveKey} from '../src/models.mjs';
import {createPluginHost} from '../src/plugins/host.mjs';
import {parseManifest} from '../src/plugins/manifest.mjs';
import {createBus} from '../src/bus.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';
import {createCancelEntry} from '../src/entries.mjs';
import {stopAll} from '../src/stop.mjs';
import {childEnv} from './_test-env.mjs';

const root=join(import.meta.dirname,'..');
const run=mkdtempSync(join(process.env.DRIVER_TEST_ROOT||tmpdir(),'2026-11-28-driver-run-'));
const home=join(run,'home'),ws=join(run,'workspace');
const asJson=(path,value)=>writeFileSync(path,JSON.stringify(value));
mkdirSync(home,{recursive:true});
mkdirSync(join(ws,'deliverables'),{recursive:true});
mkdirSync(join(ws,'.shen'),{recursive:true});
writeFileSync(join(ws,'materials.md'),'fixture material');
writeFileSync(join(ws,'deliverables','native.md'),'DSH fixture deliverable');
const projectNote='Fixture: project note is passed verbatim.\n';
writeFileSync(join(ws,'.shen','must-remember.md'),projectNote);
const localMcp=[{serverName:'workspace-only',transport:'stdio',command:'must-not-be-spawned',cwd:'mcp-cwd'},
 {serverName:'shared',transport:'streamable-http',url:'http://workspace.invalid'}];
asJson(join(ws,'.shen','mcp.json'),localMcp);
console.log('Fixture:',run);

// Exercise the real interactive CLI and real DSH kernel, without a socket or a provider key.
// The fetch stub refuses every URL outside the single fixture endpoint.
const preload=join(run,'offline-model.mjs');
writeFileSync(preload,`import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
import {Socket} from 'node:net';
Socket.prototype.connect=function(){throw new Error('Network access disabled in driver acceptance');};
const trace=process.env.TEST_TRACE;
const log=row=>appendFileSync(trace,JSON.stringify(row)+'\\n');
globalThis.fetch=async (input,init)=>{
 const url=typeof input==='string'?input:input.url??input.href;
 assert.equal(url,'https://fixture.invalid/v1/chat/completions','Unexpected fetch endpoint');
 const req=init?.body?JSON.parse(init.body):await input.json();
 const tools=(req.tools||[]).map(tool=>tool.function?.name);
 const msg=(req.messages||[]).findLast(row=>row.role==='user');
 const user=JSON.stringify(msg?.content||'');
 const last=req.messages.at(-1);
 const isBackend=tools.includes('finish_task');
 const echo=user.includes('dispatch echo fixture'),native=user.includes('dispatch native fixture');
 let call=null;
 if(last.role==='user'&&isBackend)call={name:'finish_task',args:{summary:'DSH finished via finish_task',resultPath:'deliverables/native.md'}};
 else if(last.role==='user'&&!isBackend&&(echo||native))call={name:'task_dispatch',args:echo
  ?{workspace:'demo',goal:'Echo fixture goal',driver:'echo',preset:'third-party/default',attachments:['materials.md']}
  :{workspace:'demo',goal:'Native fixture goal'}};
 log({model:req.model,side:isBackend?'backend':'frontend',call});
 const chunks=[];
 const push=(delta,finish_reason=null)=>chunks.push({id:'fixture-chat',object:'chat.completion.chunk',model:req.model,
  choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:12,completion_tokens:3,total_tokens:15}}:{})});
 push({role:'assistant'});
 if(call){push({tool_calls:[{index:0,id:'fixture-call',type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}]});push({},'tool_calls');}
 else{push({content:'Fixture acknowledgement.'});push({},'stop');}
 return new Response(chunks.map(value=>'data: '+JSON.stringify(value)+'\\n\\n').join('')+'data: [DONE]\\n\\n',
  {headers:{'content-type':'text/event-stream'}});
};`);
const trace=join(run,'model-requests.jsonl');
const eventTrace=join(run,'driver-events.jsonl');
const tap=join(home,'plugins','event-tap');
mkdirSync(tap,{recursive:true});
asJson(join(tap,'shen-plugin.json'),{id:'event-tap',apiVersion:'1',kinds:['events'],runtime:'node'});
writeFileSync(join(tap,'index.mjs'),`import {appendFileSync} from 'node:fs';
export default {setup(api){return api.core.bus.on(event=>event.type==='driver-event'&&appendFileSync(${JSON.stringify(eventTrace)},JSON.stringify(event)+'\\n'));}};`);
for(const [id,model,role] of [['front','front-fixture','frontend'],['back','back-fixture','backend']]){
 const modelRow=addModel(home,{id,model,baseURL:'https://fixture.invalid/v1'}).items.find(item=>item.id===id);
 saveKey(home,modelRow.apiKeyEnv,'fixture-only');
 useModel(home,id,role);
}
const seed=openKnowledge(home);
seed.addWorkspace({id:'demo',path:ws});
// Capture every actual SQL state change in this isolated test, with no dispatch stubs.
const {DatabaseSync}=await import('node:sqlite');
const db=new DatabaseSync(join(home,'brain','knowledge.db'));
try{
 db.exec(`CREATE TABLE driver_test_states(seq INTEGER PRIMARY KEY, task INTEGER, status TEXT);
  CREATE TRIGGER driver_test_insert AFTER INSERT ON tasks BEGIN
   INSERT INTO driver_test_states(task,status) VALUES(NEW.id,NEW.status); END;
  CREATE TRIGGER driver_test_update AFTER UPDATE OF status ON tasks WHEN OLD.status != NEW.status BEGIN
   INSERT INTO driver_test_states(task,status) VALUES(NEW.id,NEW.status); END;`);
}finally{db.close();seed.close();}

function cli(lines){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--import',pathToFileURL(preload).href,join(root,'bin','shen.mjs'),'--cli'],{
   cwd:run,env:childEnv({A2P2A_HOME:home,SHEN_NO_WINDOWS_MCP:'1',TEST_TRACE:trace,NO_COLOR:'1',HTTP_PROXY:'',HTTPS_PROXY:'',ALL_PROXY:''}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';
  child.stdout.setEncoding('utf8').on('data',value=>out+=value);
  child.stderr.setEncoding('utf8').on('data',value=>err+=value);
  child.on('error',reject);
  const timeout=setTimeout(()=>child.kill(),30000);
  child.on('close',code=>{clearTimeout(timeout);resolve({code,out,err});});
  child.stdin.on('error',()=>{});
  child.stdin.end(lines.join('\n')+'\n');
 });
}
const invoke=await cli(['/plugins','/plugins enable driver-echo','/plugins','/plugins show driver-echo',
 'dispatch echo fixture','dispatch native fixture','/exit']);
console.log('--- raw CLI stdout ---\n'+invoke.out);
console.log('--- raw CLI stderr ---\n'+invoke.err);
assert.equal(invoke.code,0);
assert.match(invoke.out,/driver-echo[^\r\n]*driver[^\r\n]*drivers: echo/);
assert.match(invoke.out,/\[echo\/progress 25%\] Writing echo receipt/);
assert.match(invoke.out,/\[echo\/progress 100%\] Echo receipt written/);
const eventLines=readFileSync(eventTrace,'utf8');
console.log('--- raw bus progress events ---\n'+eventLines);
assert.deepEqual(eventLines.trim().split('\n').map(line=>JSON.parse(line).percent),[25,100]);
const audit=new DatabaseSync(join(home,'brain','knowledge.db'),{readOnly:true});
try{
 const rows=audit.prepare('SELECT id,status,driver,driver_preset,model,session_id,result_path,note,missing,inputs FROM tasks ORDER BY id').all();
 const states=audit.prepare('SELECT task,status FROM driver_test_states ORDER BY seq').all();
 console.log('--- raw SQLite state and final row queries ---');
 console.log(JSON.stringify({states,rows},null,2));
 assert.equal(rows.length,2);
 for(const row of rows){
  assert.deepEqual(states.filter(s=>s.task===row.id).map(s=>s.status),['pending','running','done']);
  console.log('statSync:',JSON.stringify({path:row.result_path,isFile:statSync(row.result_path).isFile(),size:statSync(row.result_path).size}));
  assert.equal(row.status,'done');
  assert.equal(row.missing,'');
 }
 const [echo,native]=rows;
 assert.equal(echo.driver,'echo');
 assert.equal(echo.driver_preset,'third-party/default');
 assert.equal(echo.session_id,'');
 assert.deepEqual(JSON.parse(echo.inputs),[join(ws,'materials.md')]);
 const body=readFileSync(echo.result_path,'utf8');
 console.log('--- raw echo file ---\n'+body);
 for(const text of ['Echo fixture goal','third-party/default',projectNote,'workspace-only, shared',join(ws,'materials.md')])assert.ok(body.includes(text),text);
 assert.equal(native.driver,'');
 assert.equal(native.model,'back');
 assert.match(native.session_id,/^shen-backend-demo-/);
 assert.equal(native.note,'DSH finished via finish_task');
 const requests=readFileSync(trace,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 console.log('--- raw offline model trace ---\n'+readFileSync(trace,'utf8'));
 assert.deepEqual(requests.filter(r=>r.side==='backend').map(r=>r.model),['back-fixture']);
 assert.equal(requests.filter(r=>r.side==='backend')[0].call.name,'finish_task');
}finally{audit.close();}
const list=await cli(['/tasks','/tasks 1','/tasks 2','/exit']);
console.log('--- raw CLI task ledger ---\n'+list.out);
assert.equal(list.code,0,list.err);
assert.match(list.out,/done.+driver: echo/);
assert.match(list.out,/done.+back/);

// Targeted lifecycle / error fixtures on the real in-process host and real SQLite ledger.
const otherHome=join(run,'unit-home');
mkdirSync(otherHome,{recursive:true});
const knowledge=openKnowledge(otherHome);
const manifest={name:'Fixture',apiVersion:'1',runtime:'node',kinds:['driver'],scope:'backend',defaultEnabled:true};
function plugin(id,code){
 const dir=join(otherHome,'plugins',id);
 mkdirSync(dir,{recursive:true});
 asJson(join(dir,'shen-plugin.json'),{...manifest,id});
 writeFileSync(join(dir,'index.mjs'),code);
}
plugin('bad-contract',`export default {id:'bad',name:'Bad'};`);
plugin('dup-contract',`export default {id:'echo',name:'Duplicate',run(){return {status:'done'};}};`);
const docs=readFileSync(join(root,'docs','DRIVER.md'),'utf8');
const minimal=docs.match(/```js\r?\n([\s\S]*?)```/)[1];
plugin('driver-example',minimal);
plugin('fixture-driver',`export default {id:'fixture',name:'Fixture',capabilities:{mcp:true,cancel:true},
 probe(){return globalThis.fixtureProbe?.()||{ok:true};},run(ctx){return globalThis.fixtureRun(ctx);}};`);
const host=createPluginHost({root,home:otherHome});
const bus=createBus();
const received=[];
bus.on(event=>received.push(event));
const noKernel=new Proxy({}, {get(){throw Error('driver touched DSH');}});
const globalMcp=[{serverName:'shared',transport:'streamable-http',url:'http://global.invalid',headers:{x:'fixture'}},
 {serverName:'global-only',transport:'stdio',command:'fixture'}];
const dispatcher=createDispatcher({host,knowledge,bus,kernel:noKernel,driverMcpServers:()=>globalMcp});
const tools=Object.fromEntries(workspaceTools({knowledge,dispatcher,workspacesRoot:run}).map(tool=>[tool.name,tool.execute]));
const dispatch=goal=>tools.task_dispatch({workspace:'default',goal,preset:'locally interpreted'});
try{
 assert.equal(parseManifest({...manifest,id:'bad-runtime',runtime:'process'}).ok,false);
 await host.start();
 assert.equal(host.state('driver-echo'),'disabled');
 assert.equal(host.driver('echo').name,'Duplicate');
 await host.enable('dup-contract',false);
 await host.enable('driver-echo');
 assert.equal(await host.enable('dup-contract'),'broken');
 for(const row of host.list().filter(row=>row.state==='broken'))console.log('plugin failure:',JSON.stringify({id:row.id,detail:row.detail}));
 assert.match(host.list().find(row=>row.id==='dup-contract').detail,/already registered by driver-echo/);
 assert.match(host.list().find(row=>row.id==='bad-contract').detail,/run must be a function/);
 assert.equal(await host.reload('driver-echo'),'ready');
 assert.equal(host.driver('echo').id,'echo');
 const guest=createDispatcher({host,knowledge,bus,kernel:noKernel,permissionGuard:{}});
 assert.throws(()=>guest.validateDriverSelection('echo'),/guest mode/);
 await assert.rejects(tools.workspace_add({id:'bad',driver:'nonexistent'}),/not loaded/);
 await tools.workspace_add({id:'default',path:ws,driver:'fixture'});
 assert.equal(knowledge.workspace('default').driver,'fixture');
 await assert.rejects(tools.task_dispatch({workspace:'default',goal:'explicit DSH override',driver:'dsh',attachments:['materials.md']}),/attachments require an external driver/);
 const minimalTask=await tools.task_dispatch({workspace:'default',goal:'Run the manual example',driver:'example'});
 await dispatcher.waitAll();
 const minimalRow=knowledge.task(minimalTask.taskId);
 assert.equal(minimalRow.status,'done');
 assert.match(readFileSync(minimalRow.result_path,'utf8'),/Run the manual example/);
 assert.deepEqual(received.splice(0).filter(e=>e.type==='driver-event').map(e=>e.kind),['progress','result']);
 console.log('PASS: the exact DRIVER.md example runs');

 globalThis.fixtureRun=ctx=>{
  assert.equal(ctx.preset,'locally interpreted');
  assert.equal(ctx.workspacePath,ws);
  assert.equal(ctx.note,projectNote);
  assert.deepEqual(ctx.attachments,[]);
  assert.equal(ctx.mcpConfig.find(m=>m.serverName==='shared').url,'http://workspace.invalid');
  assert.equal(ctx.mcpConfig.find(m=>m.serverName==='workspace-only').cwd,join(ws,'mcp-cwd'));
  assert.ok(ctx.mcpConfig.some(m=>m.serverName==='global-only'));
  ctx.mcpConfig[0].serverName='mutated';
  assert.equal(globalMcp[0].serverName,'shared');
  ctx.onEvent({type:'log',message:'checked context'});
  ctx.onEvent({type:'result',message:'preliminary result'});
  return {status:'done',resultPath:'deliverables/native.md',note:'completed',missing:'无，另外一句',usage:{inputTokens:7}};
 };
 let running=await dispatch('workspace default');
 await dispatcher.waitAll();
 let row=knowledge.task(running.taskId);
 assert.equal(row.status,'done');
 assert.equal(row.result_path,join(ws,'deliverables','native.md'));
 assert.match(row.note,/另外一句/);
 assert.deepEqual(JSON.parse(row.driver_usage),{inputTokens:7});
 assert.deepEqual(received.filter(e=>e.type==='driver-event').map(e=>e.kind),['log','result']);

 for(const [value,status,match,field] of [
  [{status:'done',resultPath:'not-a-real-file'},'blocked',/位置不存在/,'missing'],
  [{status:'blocked',missing:'missing-test.csv'},'blocked',/missing-test/,'missing'],
  [{status:'blocked',missing:'none'},'failed',/requires a genuine missing item/,'note'],
  [{status:'failed',note:'External exit code 9'},'failed',/exit code 9/,'note'],
  [{status:'waiting'},'failed',/status must be/,'note'],
 ]){
  globalThis.fixtureRun=()=>value;
  const task=await dispatch('completion check');
  await dispatcher.waitAll();
  row=knowledge.task(task.taskId);
  console.log('completion:',JSON.stringify({status:row.status,missing:row.missing,note:row.note}));
  assert.equal(row.status,status);
  assert.match(row[field],match);
 }
 globalThis.fixtureProbe=()=>({ok:false,reason:'CLI fixture is absent'});
 globalThis.fixtureRun=()=>assert.fail('probe false must prevent run');
 const unavailable=await dispatch('probe check');
 await dispatcher.waitAll();
 assert.equal(knowledge.task(unavailable.taskId).status,'blocked');
 assert.equal(knowledge.task(unavailable.taskId).missing,'CLI fixture is absent');
 let called=false;
 const probing=Promise.withResolvers(),probeResult=Promise.withResolvers();
 globalThis.fixtureRun=()=>{called=true;};
 globalThis.fixtureProbe=()=>{probing.resolve();return probeResult.promise;};
 const cancelledProbe=await dispatch('cancel during probe');
 await probing.promise;
 await tools.task_cancel({id:cancelledProbe.taskId});
 probeResult.resolve({ok:true});
 await dispatcher.waitAll();
 assert.equal(knowledge.task(cancelledProbe.taskId).status,'cancelled');
 assert.equal(called,false);
 globalThis.fixtureProbe=undefined;

 for(const method of ['tool','entry','stop']){
  const started=Promise.withResolvers(),stopped=Promise.withResolvers();
  const cleanup=Promise.withResolvers();
  let runs=0;
  globalThis.fixtureRun=async ({signal,onEvent})=>{
   runs++;
   signal.addEventListener('abort',()=>stopped.resolve(),{once:true});
   started.resolve();
   await cleanup.promise;
   assert.equal(signal.aborted,true);
   onEvent({type:'result',message:'must not surface'});
   return {status:'done',note:'must not overwrite cancellation'};
  };
  running=await dispatch('run until cancelled');
  await started.promise;
  const queued=await dispatch('queued then cancelled');
  if(method==='tool')for(const id of [queued.taskId,running.taskId])await tools.task_cancel({id});
  else if(method==='entry'){
   const entry=createCancelEntry({knowledge:()=>knowledge,dispatcher:()=>dispatcher,kernel:()=>noKernel});
   for(const id of [queued.taskId,running.taskId])entry.cancelTask(id);
  }else stopAll({kernel:{},knowledge,dispatcher});
  await stopped.promise;
  assert.equal(dispatcher.runningCount(),2,'do not release the workspace until the driver exits');
  cleanup.resolve();
  await dispatcher.waitAll();
  assert.equal(runs,1,'queued cancel must prevent run');
  assert.equal(knowledge.task(running.taskId).status,'cancelled');
  assert.equal(knowledge.task(queued.taskId).status,'cancelled');
  assert.ok(!received.some(e=>e.message==='must not surface'));
  console.log(`cancel via ${method}: signal fired; queued never started; late result ignored`);
 }
 const firstStarted=Promise.withResolvers(),release=Promise.withResolvers();
 globalThis.fixtureRun=async ()=>{firstStarted.resolve();await release.promise;return {status:'done'};};
 const first=await dispatch('starts with driver');
 await firstStarted.promise;
 const next=await dispatch('queued then disabled');
 await host.enable('fixture-driver',false);
 release.resolve();await dispatcher.waitAll();
 assert.equal(knowledge.task(first.taskId).status,'done');
 assert.equal(knowledge.task(next.taskId).status,'blocked');
 assert.match(knowledge.task(next.taskId).missing,/no longer loaded/);
 await assert.rejects(dispatch('new task after disable'),/not loaded/);
 await tools.workspace_set_driver({workspace:'default',driver:'dsh'});
 assert.equal(knowledge.workspace('default').driver,'');
 console.log('PASS: default selection, explicit routing, validation, health check, queue, disable and cancellation');
}finally{await host.stopAll();knowledge.close();}
