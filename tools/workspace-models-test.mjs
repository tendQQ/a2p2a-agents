import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {addModel,useModel,saveKey,loadRegistry,resolveModel,applyKeys} from '../src/models.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

/** 一个工作区挂多个模型，前端从这里挑；挑集合外的不许派。 */
const home=mkdtempSync(join(tmpdir(),'shen-wsm-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-wsm-root-'));

function modelServer(marker){
 const hits=[];
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c;hits.push(JSON.parse(body).model);
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
  send({id:'m',choices:[{index:0,delta:{role:'assistant',content:marker},finish_reason:null}]});
  send({id:'m',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
  res.end('data: [DONE]\n\n');
 });
 return {server,hits};
}
const A=modelServer('A');const B=modelServer('B');const C=modelServer('C');
for(const item of [A,B,C])await new Promise(r=>item.server.listen(0,'127.0.0.1',r));
const urlOf=item=>`http://127.0.0.1:${item.server.address().port}/v1`;

try{
 addModel(home,{id:'fast',baseURL:urlOf(A),model:'m-fast',note:'日常快问快答'});
 addModel(home,{id:'deep',baseURL:urlOf(B),model:'m-deep',note:'难问题，慢但准'});
 addModel(home,{id:'other',baseURL:urlOf(C),model:'m-other',note:'别的部门的'});
 for(const id of ['fast','deep','other'])saveKey(home,resolveModel(home,id).apiKeyEnv,`key-${id}-123456`);
 useModel(home,'fast','backend');
 applyKeys(home);

 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({models:loadRegistry(home).items,home,persona:stablePrompt(knowledge),onEvent:e=>bus.emit(e)});
 const registry=loadRegistry(home);
 function resolveBackendModel(id){
  const wanted=(id&&registry.items.some(x=>x.id===id))?id:loadRegistry(home).backend;
  const entry=resolveModel(home,wanted)||loadRegistry(home).items[0];
  return {id:entry.id,route:entry.id,name:entry.model};
 }
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,resolveBackendModel});
 const tools=Object.fromEntries(workspaceTools({knowledge,dispatcher,workspacesRoot:wsRoot}).map(t=>[t.name,t]));
 const call=(name,args)=>tools[name].execute(args,{signal:new AbortController().signal});

 // 一个工作区挂两个模型
 const created=await call('workspace_add',{id:'proj',models:['fast','deep']});
 assert.deepEqual(created.可用模型,['fast','deep']);

 // 集合外的模型不许派
 assert.throws(()=>dispatcher.dispatch({workspaceId:'proj',goal:'试试',modelId:'other'}),/只允许用这些模型：fast、deep/);

 // 集合内的可以派，并且任务记下用的是哪个
 const before=A.hits.length;
 const run=dispatcher.dispatch({workspaceId:'proj',goal:'用快模型干活',modelId:'fast'});
 await dispatcher.waitAll();
 assert.equal(run.model,'fast');
 assert.ok(knowledge.task(run.taskId).model==='fast');
 assert.ok(A.hits.length>before,'发到 fast 对应的接口');
 assert.equal(B.hits.length,0,'不该发到 deep');

 // 默认模型也在集合里时，不指定就用默认
 const two=dispatcher.dispatch({workspaceId:'proj',goal:'用默认的'});
 await dispatcher.waitAll();
 assert.equal(two.model,'fast','不指定时用工作区默认模型');

 // 换集合：把默认模型从集合里去掉了，默认要自动回落到集合里的第一个
 const updated=await call('workspace_set_models',{workspace:'proj',models:['deep','other']});
 assert.deepEqual(updated.可用模型,['deep','other']);
 assert.equal(updated.默认模型,'deep','默认模型被移出集合时必须自动回落');

 // 前端挑选时要能看到备注
 // Two real dispatches above; add 58 inert ledger rows, then prove paging and counting differ.
 assert.equal(knowledge.countWorkspaceTasks('proj'),2);
 for(let i=0;i<58;i++)knowledge.addTask({workspace:'proj',goal:`Count fixture ${i+1}`});
 await call('workspace_add',{id:'empty'});
 await call('workspace_add',{id:'other-ws'});
 knowledge.addTask({workspace:'other-ws',goal:'A row in a different workspace'});
 const pageRows=knowledge.listTasks({workspace:'proj'}).length;
 const list=await call('workspace_list',{});
 assert.equal(pageRows,50);
 const counts=Object.fromEntries(list.map(row=>[row.id,row.tasks]));
 assert.deepEqual(counts,{proj:60,empty:0,'other-ws':1});
 console.log('workspace_list task counts:',JSON.stringify({pageRows,counts}));
 const modelList=registry.items.map(item=>({id:item.id,备注:item.note}));
 assert.match(JSON.stringify(modelList),/日常快问快答/,'备注必须能拿到，前端才知道怎么选');
 assert.match(JSON.stringify(modelList),/难问题，慢但准/);

 await kernel.close();
 knowledge.close();
 console.log('shen workspace models tests: OK');
}finally{
 for(const item of [A,B,C])await new Promise(r=>item.server.close(r));
}
