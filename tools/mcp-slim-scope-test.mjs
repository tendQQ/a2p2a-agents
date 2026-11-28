/**
 * MCP 瘦身的**作用域**回归测试。
 *
 * 这是踩过的坑（由集成子任务实测抓到）：
 * mcp-slim 包住 `prompt.section` / `tools.register` 时用了 `original = service.method.bind(service)`，
 * 于是把**调用方的 `this`（DSH 的 scoped proxy）**吃掉，每一次注册都落进内核 root 层。后果：
 *   1. 第二个 agent 注册 `deployment:persona-prefix` → "already registered"，直接起不来；
 *   2. 段名跨会话重复 → 同一内核里第二个会话必失败（后端派活起不来）；
 *   3. 段/工具**串味**：A 会话的东西出现在 B 会话的系统提示词与工具表里。
 *
 * 修法：包装里用 `original.call(this, decl)` 转发，保留调用方作用域。
 * 这个测试就是防止有人再把 bind 写回去。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';

const fail=[];
async function check(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

let captured=[];
const model=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 try{captured.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;
process.env.SHEN_API_KEY='mock';

const home=mkdtempSync(join(tmpdir(),'shen2-scope-'));
const knowledge=openKnowledge(home);
const bus=createBus();
const kernel=await createKernel({model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',home,
 persona:stablePrompt(knowledge),mcpServers:[],mcpSlim:{enabled:true},onEvent:event=>bus.emit(event)});

const toolA={name:'a_tool',description:'Tool of agent A.',parameters:{},required:[],
 output:{schema:{},render:(_a,value)=>[{type:'text',text:String(value)}]},async execute(){return 'A';}};
const toolB={name:'b_tool',description:'Tool of agent B.',parameters:{},required:[],
 output:{schema:{},render:(_a,value)=>[{type:'text',text:String(value)}]},async execute(){return 'B';}};

let agentA=null,agentB=null,errorA='',errorB='';

await check('同一内核里能建第一个 agent（人格走 section）',async()=>{
 try{agentA=await kernel.createAgent({sessionId:'shen-a',persona:'PERSONA-AAA',tools:[toolA]});}
 catch(error){errorA=error.message;}
 assert.equal(errorA,'',`第一个 agent 都建不起来：${errorA}`);
});
await check('同一内核里能建第二个 agent（段名不许撞 root 层）',async()=>{
 try{agentB=await kernel.createAgent({sessionId:'shen-b',persona:'PERSONA-BBB',tools:[toolB]});}
 catch(error){errorB=error.message;}
 assert.equal(errorB,'',`第二个 agent 建不起来：${errorB}`);
});

if(agentA&&agentB){
 await check('A 的发言只进 A 的请求（不串味）',async()=>{
  captured=[];
  await kernel.submit('shen-a','说话');
  await new Promise(resolve=>setTimeout(resolve,300));
  const request=captured.at(-1);
  const text=JSON.stringify(request?.messages??[]);
  const names=(request?.tools??[]).map(tool=>tool.function?.name);
  assert.ok(text.includes('PERSONA-AAA'),'A 的系统提示词里应当有 A 的人格');
  assert.ok(!text.includes('PERSONA-BBB'),'A 的请求里出现了 B 的人格——段串味了');
  assert.ok(names.includes('a_tool'),`A 的工具表缺 a_tool：${names.join(',')}`);
  assert.ok(!names.includes('b_tool'),`A 的工具表里混进了 b_tool：${names.join(',')}`);
 });
 await check('B 的发言只进 B 的请求（工具表也不许串）',async()=>{
  captured=[];
  await kernel.submit('shen-b','说话');
  await new Promise(resolve=>setTimeout(resolve,300));
  const request=captured.at(-1);
  const text=JSON.stringify(request?.messages??[]);
  const names=(request?.tools??[]).map(tool=>tool.function?.name);
  assert.ok(text.includes('PERSONA-BBB'),'B 的系统提示词里应当有 B 的人格');
  assert.ok(!text.includes('PERSONA-AAA'),'B 的请求里出现了 A 的人格——段串味了');
  assert.ok(names.includes('b_tool'),`B 的工具表缺 b_tool：${names.join(',')}`);
  assert.ok(!names.includes('a_tool'),`B 的工具表里混进了 a_tool：${names.join(',')}`);
 });
}

await kernel.close();
knowledge.close();
await new Promise(resolve=>model.close(resolve));

if(fail.length){
 process.stdout.write(`\nshen2 mcp slim scope tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 mcp slim scope tests: OK\n');
