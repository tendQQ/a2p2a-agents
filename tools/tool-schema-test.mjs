import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tool} from '../src/tool-helper.mjs';

/**
 * 工具 schema 必须是模型接口能接受的形状。
 * 起因：零参数工具的 required 传了 {}，被接口直接拒掉：
 *   Invalid schema for function 'model_list': {} is not of type "array"
 * 假服务端不校验 schema，所以之前没测出来 —— 这里用 DSH 自己的校验器把关。
 */
const anchor=process.env.SHEN_DSH_ANCHOR||import.meta.url;
const req=createRequire(anchor);
const toolsMod=await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-tools')).href);
const {assertObjectJsonSchema,assertSupportedJsonSchema}=toolsMod;

const home=mkdtempSync(join(tmpdir(),'shen-schema-'));
const {openKnowledge,stablePrompt}=await import('../src/knowledge.mjs');
const {basicTools}=await import('../src/basic-tools.mjs');
const {commandTools}=await import('../src/command-tools.mjs');
const {skillTools,noteTools}=await import('../src/learning-tools.mjs');
const {workspaceTools}=await import('../src/workspace-tools.mjs');
const {modelTools}=await import('../src/model-tools.mjs');
const {createPluginHost}=await import('../src/plugins/host.mjs');
const {setPluginState}=await import('../src/plugins/store.mjs');
setPluginState(home,'connector-wechat',{enabled:true});
const pluginHost=createPluginHost({root:fileURLToPath(new URL('..',import.meta.url)),home,core:()=>({home}),log:()=>{}});
await pluginHost.start();
const connectorTools=pluginHost.toolsFor('frontend');
await pluginHost.stopAll();
const {createBus}=await import('../src/bus.mjs');
const {createKernel}=await import('../src/runtime.mjs');
const {createDispatcher}=await import('../src/dispatch.mjs');
const {taskTools}=await import('../src/backend.mjs');

const knowledge=openKnowledge(home);
const bus=createBus();
const kernel={reloadModels:async()=>{}};
const dispatcher={dispatch:()=>({})};
const dummy=()=>{};

const all=[
 ...basicTools({cwd:home,knowledge}),
 ...commandTools({cwd:home}),
 ...skillTools({knowledge}),
 ...noteTools({knowledge,workspacePath:home}),
 ...workspaceTools({knowledge,dispatcher,workspacesRoot:home}),
 ...modelTools({home,kernel}),
 ...connectorTools,
 ...taskTools({knowledge,taskId:1,workspacePath:home}),
];

assert.ok(all.length>=20,`工具数量不对：${all.length}`);

const names=new Set();
for(const item of all){
 assert.ok(item.name&&typeof item.name==='string',`工具有名字：${JSON.stringify(item).slice(0,80)}`);
 assert.ok(!names.has(item.name),`工具名重复：${item.name}`);
 names.add(item.name);

 const parameters=item.parameters;
 assert.equal(parameters?.type,'object',`${item.name}: parameters.type 必须是 object`);
 assert.ok(parameters.properties&&typeof parameters.properties==='object'&&!Array.isArray(parameters.properties),
  `${item.name}: properties 必须是对象`);
 assert.ok(Array.isArray(parameters.required),`${item.name}: required 必须是数组，实际 ${JSON.stringify(parameters.required)}`);
 for(const key of parameters.required){
  assert.equal(typeof key,'string',`${item.name}: required 里必须是字符串`);
  assert.ok(Object.prototype.hasOwnProperty.call(parameters.properties,key),
   `${item.name}: required 里的 ${key} 没有在 properties 里声明`);
 }

 // 用它自己的校验器再过一遍（模型接口真正会做的检查）
 try{
  assertSupportedJsonSchema(parameters);
  assertObjectJsonSchema(parameters);
 }catch(error){
  assert.fail(`${item.name}: schema 不合法 —— ${error.message}`);
 }
}

// 工具本身要能被拒绝非法定义（防止以后再写错）
const noop=async()=>{};
assert.throws(()=>tool('x','',{a:{type:'string'}},{},noop),/required 必须是数组/,'required 不是数组必须当场报错');
assert.throws(()=>tool('x','',{a:{type:'string'}},['b'],noop),/未声明/,'required 里有没声明的参数必须报错');
assert.throws(()=>tool('x','',[],noop),/properties/,'properties 不是对象必须报错');

// 零参数工具也要能真的执行
const modelList=all.find(item=>item.name==='model_list');
assert.ok(modelList,'必须有 model_list');
const result=await modelList.execute({},{signal:new AbortController().signal});
assert.ok(result&&typeof result==='object');

// 前端真实工具集也要全部合规（从 CLI 那条路取）
const frontend=await import('../src/model-tools.mjs');
assert.ok(frontend.modelTools({home,kernel}).length>=5);

// 最强的一条：真的发一轮请求，校验 HTTP 里那份 tools（就是接口会校验的东西）
const {createServer}=await import('node:http');
let wireTools=null;
const mock=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const parsed=JSON.parse(body);
 if(Array.isArray(parsed.tools))wireTools=parsed.tools;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'s',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'s',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>mock.listen(0,'127.0.0.1',r));
process.env.SHEN_SCHEMA_KEY='schema-check-key';
const kernelHandle=await createKernel({
 models:[{id:'check',baseURL:`http://127.0.0.1:${mock.address().port}/v1`,model:'m',apiKeyEnv:'SHEN_SCHEMA_KEY',contextWindow:8192,maxTokens:1024}],
 home,persona:'你是深。',onEvent:()=>{},
});
try{
 await kernelHandle.createAgent({sessionId:'schema-check',cwd:home,route:'check',modelName:'m',tools:all});
 await kernelHandle.submit('schema-check','你好');
 assert.ok(Array.isArray(wireTools)&&wireTools.length>0,`HTTP 里没有 tools：${wireTools}`);
 for(const fn of wireTools){
  const name=fn?.function?.name||fn?.name;
  const parameters=fn?.function?.parameters||fn?.parameters;
  assert.ok(name,`工具有名字：${JSON.stringify(fn).slice(0,100)}`);
  assert.equal(parameters?.type,'object',`${name}: 发出去的 parameters.type 必须 object`);
  assert.ok(Array.isArray(parameters?.required),`${name}: 发出去的 required 必须是数组，实际 ${JSON.stringify(parameters?.required)}`);
  try{assertObjectJsonSchema(parameters);}
  catch(error){assert.fail(`${name}: 发给接口的 schema 不合法 —— ${error.message}`);}
 }
 console.log(`（HTTP 里实际发出的 ${wireTools.length} 个工具 schema 也全部合规）`);
}finally{
 await kernelHandle.close();
 await new Promise(r=>mock.close(r));
}
knowledge.close();
void stablePrompt;void bus;
console.log(`shen tool schema tests: OK（${all.length} 个工具全部合规）`);
