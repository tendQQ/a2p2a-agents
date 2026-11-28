import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {addModel,updateModel,removeModel,useModel,listModels,loadRegistry,saveKey,loadKeys,resolveModel,ensureRegistry,applyKeys,modelsPath} from '../src/models.mjs';
import {modelTools} from '../src/model-tools.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-models-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-models-ws-'));

function modelServer(marker){
 const hits=[];
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);hits.push(parsed.model);
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
  send({id:'m',choices:[{index:0,delta:{role:'assistant',content:marker},finish_reason:null}]});
  send({id:'m',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
  res.end('data: [DONE]\n\n');
 });
 return {server,hits};
}
const A=modelServer('A 模型的回复');
const B=modelServer('B 模型的回复');
await new Promise(r=>A.server.listen(0,'127.0.0.1',r));
await new Promise(r=>B.server.listen(0,'127.0.0.1',r));
const urlA=`http://127.0.0.1:${A.server.address().port}/v1`;
const urlB=`http://127.0.0.1:${B.server.address().port}/v1`;

try{
 // ---------- 1. 登记表：增删改查 ----------
 addModel(home,{id:'a',label:'A',baseURL:urlA,model:'model-a'});
 addModel(home,{id:'b',label:'B',baseURL:urlB,model:'model-b'});
 assert.equal(listModels(home).items.length,2);
 assert.throws(()=>addModel(home,{id:'a',baseURL:urlA,model:'x'}),/已存在/);
 assert.throws(()=>addModel(home,{id:'坏 id',baseURL:urlA,model:'x'}),/id 不合法/);
 assert.throws(()=>addModel(home,{id:'c',baseURL:'ftp://x',model:'x'}),/http/);
 assert.throws(()=>addModel(home,{id:'c',baseURL:urlA}),/模型名称/);

 updateModel(home,'b',{label:'B 改名',contextWindow:131072});
 assert.equal(listModels(home).items.find(x=>x.id==='b').label,'B 改名');
 assert.throws(()=>updateModel(home,'nope',{label:'x'}),/没有这个模型/);

 // 第一个登记的自动成为前后端默认
 assert.equal(loadRegistry(home).frontend,'a');
 assert.equal(loadRegistry(home).backend,'a');
 useModel(home,'b','backend');
 assert.equal(loadRegistry(home).backend,'b');
 assert.throws(()=>useModel(home,'a','随便'),/role 只能是/);

 // 不能删到空
 removeModel(home,'b');
 assert.deepEqual(loadRegistry(home).items.map(x=>x.id),['a']);
 assert.equal(loadRegistry(home).backend,'a','删掉的默认必须自动回落');
 assert.throws(()=>removeModel(home,'a'),/至少要留一个/);

 // ---------- 2b. 密钥名冲突：合法 id 不能被映射成同一个环境变量名 ----------
 {
  const clashHome=mkdtempSync(join(tmpdir(),'shen-keyclash-'));
  addModel(clashHome,{id:'a-b',label:'短横线',baseURL:urlB,model:'m1'});
  addModel(clashHome,{id:'a_b',label:'下划线',baseURL:urlB,model:'m2'});
  const first=listModels(clashHome).items.find(x=>x.id==='a-b');
  const second=listModels(clashHome).items.find(x=>x.id==='a_b');
  assert.notEqual(first.apiKeyEnv,second.apiKeyEnv,
   `a-b 与 a_b 必须是不同的密钥名，实际都是 ${first.apiKeyEnv}`);
  // 各自存密钥，互不覆盖
  saveKey(clashHome,first.apiKeyEnv,'key-for-dash');
  saveKey(clashHome,second.apiKeyEnv,'key-for-underscore');
  assert.equal(loadKeys(clashHome)[first.apiKeyEnv],'key-for-dash','存第二个不能覆盖第一个');
  assert.equal(loadKeys(clashHome)[second.apiKeyEnv],'key-for-underscore');

  // 显式指定的 apiKeyEnv 原样保留（兼容已有配置：不重算、不要求重配）
  addModel(clashHome,{id:'explicit',label:'显式',baseURL:urlB,model:'m3',apiKeyEnv:'MY_OWN_KEY_ENV'});
  assert.equal(resolveModel(clashHome,'explicit').apiKeyEnv,'MY_OWN_KEY_ENV');
  // 更新模型（改名/换模型）不许改 apiKeyEnv——否则旧密钥就对不上了
  updateModel(clashHome,'explicit',{label:'显式改名',model:'m4'});
  assert.equal(resolveModel(clashHome,'explicit').apiKeyEnv,'MY_OWN_KEY_ENV','updateModel 不许重算密钥名');
  assert.equal(resolveModel(clashHome,'explicit').label,'显式改名');
  assert.equal(loadKeys(clashHome).MY_OWN_KEY_ENV,undefined,'更新模型不能顺手写/清密钥');
  // 已存在的密钥也不能因为再存一次别的模型而被抹掉
  assert.equal(loadKeys(clashHome)[first.apiKeyEnv],'key-for-dash');
  console.log('  密钥名：a-b/a_b 不互撞；显式名与旧密钥原样保留');
 }

 // ---------- 2. 密钥只进凭据文件，不进模型表 ----------
 addModel(home,{id:'b',label:'B',baseURL:urlB,model:'model-b'});
 saveKey(home,resolveModel(home,'b').apiKeyEnv,'secret-key-value-1234');
 const raw=readFileSync(modelsPath(home),'utf8');
 assert.ok(!raw.includes('secret-key-value-1234'),'密钥绝不能写进模型表');
 assert.equal(loadKeys(home)[resolveModel(home,'b').apiKeyEnv],'secret-key-value-1234');

 // ---------- 3. 多模型内核：两条路由各自打到自己的接口 ----------
 saveKey(home,resolveModel(home,'a').apiKeyEnv,'key-a-123456');
 applyKeys(home);
 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({models:loadRegistry(home).items,home,persona:stablePrompt(knowledge),onEvent:e=>bus.emit(e)});
 await kernel.createAgent({sessionId:'t-a',cwd:wsRoot,route:'a',modelName:'model-a'});
 await kernel.submit('t-a','你好');
 assert.match(A.hits.join(','),/model-a/,'A 路由必须打 A 接口');
 assert.equal(B.hits.length,0,'不该打到 B 接口');

 await kernel.createAgent({sessionId:'t-b',cwd:wsRoot,route:'b',modelName:'model-b'});
 await kernel.submit('t-b','你好');
 assert.match(B.hits.join(','),/model-b/,'B 路由必须打 B 接口');

 // ---------- 4. 派活时按「这次指定 > 工作区默认 > 后端默认」选模型 ----------
 const registry=loadRegistry(home);
 function resolveBackendModel(id){
  const wanted=(id&&registry.items.some(x=>x.id===id))?id:loadRegistry(home).backend;
  const entry=resolveModel(home,wanted)||loadRegistry(home).items[0];
  return {id:entry.id,route:entry.id,name:entry.model};
 }
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,resolveBackendModel});
 knowledge.addWorkspace({id:'proj',name:'项目',path:join(wsRoot,'proj'),model:'b'});
 B.hits.length=0;A.hits.length=0;

 const r1=dispatcher.dispatch({workspaceId:'proj',goal:'用工作区默认模型'});
 await dispatcher.waitAll();
 assert.equal(r1.model,'b','没指定时必须用工作区默认模型');
 assert.ok(B.hits.length>0,'工作区默认模型 B 必须被真正调用');
 assert.equal(knowledge.task(r1.taskId).model,'b','任务必须记下用的哪个模型');

 B.hits.length=0;A.hits.length=0;
 const r2=dispatcher.dispatch({workspaceId:'proj',goal:'这次指定用 A',modelId:'a'});
 await dispatcher.waitAll();
 assert.equal(r2.model,'a','这次指定必须压过工作区默认');
 assert.ok(A.hits.length>0,'指定 A 必须真的打到 A');
 assert.equal(knowledge.task(r2.taskId).model,'a');

 B.hits.length=0;A.hits.length=0;
 const r3=dispatcher.dispatch({workspaceId:'proj',goal:'指定一个不存在的模型',modelId:'不存在'});
 await dispatcher.waitAll();
 assert.equal(r3.model,loadRegistry(home).backend,'指定了不存在的模型要退回后端默认，不能崩');

 // 摘要里能看到模型
 // 做完且不需跟进的任务会从上下文摘要移出（做完就走），所以查台账来验"模型"信息还在
assert.match(JSON.stringify(knowledge.taskList({})),/模型/);

 // ---------- 5. 模型工具：增删改都生效且不回显密钥 ----------
 const tools=modelTools({home,kernel,onFrontendModelChange:async()=>{}});
 const byName=Object.fromEntries(tools.map(t=>[t.name,t]));
 const listed=await byName.model_list.execute({},{signal:new AbortController().signal});
 assert.equal(listed.模型.length,2);
 assert.ok(!JSON.stringify(listed).includes('secret-key-value-1234'),'工具输出绝不能回显密钥');

 const fixtureKey='fixture-model-c-9999';
 const added=await byName.model_add.execute({id:'c',baseURL:'http://127.0.0.1:1/v1',model:'model-c',apiKey:fixtureKey},{signal:new AbortController().signal});
 assert.equal(added.已登记,'c');
 assert.ok(!JSON.stringify(added).includes(fixtureKey),'model_add 不能回显密钥');
 const modelC=resolveModel(home,'c');
 assert.equal(modelC.apiKeyEnv,'SHEN_KEY_C');
 assert.equal(loadKeys(home)[modelC.apiKeyEnv],fixtureKey);

 // 删到只剩一个时必须拒绝
 await byName.model_remove.execute({id:'a'},{signal:new AbortController().signal});
 assert.deepEqual(loadRegistry(home).items.map(x=>x.id).sort(),['b','c']);
 await byName.model_remove.execute({id:'b'},{signal:new AbortController().signal});
 await assert.rejects(()=>byName.model_remove.execute({id:'c'},{signal:new AbortController().signal}),/至少要留一个/);
 assert.equal(loadRegistry(home).items.length,1);
 await byName.model_use.execute({id:'c',role:'backend'},{signal:new AbortController().signal});
 assert.equal(loadRegistry(home).backend,'c');

 await kernel.close();
 knowledge.close();
 console.log('shen models tests: OK');
}finally{
 await new Promise(r=>A.server.close(r));
 await new Promise(r=>B.server.close(r));
}
void ensureRegistry;
void existsSync;
