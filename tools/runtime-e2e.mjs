import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const home=mkdtempSync(join(tmpdir(),'shen-home-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-ws-'));
process.env.SHEN_API_KEY='mock-key';

let round=0;const seen=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);seen.push(parsed);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=obj=>res.write('data: '+JSON.stringify(obj)+'\n\n');
 const hasToolResult=(parsed.messages||[]).some(m=>m.role==='tool');
 if(!hasToolResult){
  round++;
  send({id:'m',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'我先记住这个偏好。'},finish_reason:null}]});
  send({id:'m',object:'chat.completion.chunk',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'memory_write',arguments:JSON.stringify({title:'回答偏好',summary:'先给结论，简短'})}}]},finish_reason:null}]});
  send({id:'m',object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:100,completion_tokens:20}});
 }else{
  send({id:'m',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'已经记住了：先给结论、简短。'},finish_reason:null}]});
  send({id:'m',object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:150,completion_tokens:15}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

const {openKnowledge,stablePrompt}=await import('../src/knowledge.mjs');
const {basicTools}=await import('../src/basic-tools.mjs');
const {createRuntime}=await import('../src/runtime.mjs');

const knowledge=openKnowledge(home);
writeFileSync(join(workspace,'note.txt'),'原始内容');
const events=[];
const runtime=await createRuntime({
 assignment:undefined,
 model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',cwd:workspace,
 prompt:stablePrompt(knowledge),
 sessionId:'shen-e2e',knowledge,
 tools:basicTools({cwd:workspace,knowledge}),
 onEvent:event=>events.push(event),
});

try{
 await runtime.submit('记住我偏好简短回答');
 const types=events.map(e=>e.type);
 assert.ok(types.includes('session'),'必须收到持久会话事件');
 const sessionTypes=events.filter(e=>e.type==='session').map(e=>e.event.type);
 assert.ok(sessionTypes.includes('tool/call'),'工具调用必须落进会话日志');
 assert.ok(sessionTypes.includes('tool/result'),'工具结果必须落进会话日志');
 assert.ok(sessionTypes.includes('assistant/message'));
 const stream=events.filter(e=>e.type==='stream').map(e=>e.chunk);
 assert.ok(stream.some(c=>c.type==='text-delta'),'必须有文本增量');
 const answer=events.filter(e=>e.type==='session'&&e.event.type==='assistant/message').pop();
 assert.match(JSON.stringify(answer.event.data),/已经记住了/);
 assert.equal(seen.length,2,'应该有两轮模型请求（工具调用 + 收尾）');
 assert.equal(round,1,'第二轮请求必须带上工具结果');
 assert.deepEqual(knowledge.userMemory().map(x=>x.title),['回答偏好']);
 assert.match(stablePrompt(knowledge),/先给结论，简短/,'记忆必须进入稳定提示前缀');

 // 提示前缀稳定性：连续两次渲染必须逐字一致（缓存命中前提）
 const before=stablePrompt(knowledge);
 assert.equal(before,stablePrompt(knowledge));
 console.log('shen runtime e2e: OK');
}finally{
 await runtime.close();
 knowledge.close();
 await new Promise(r=>server.close(r));
}
