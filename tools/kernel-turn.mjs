import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const anchor=process.env.SHEN_DSH_ANCHOR||import.meta.url;
const req=createRequire(anchor),load=async name=>import(pathToFileURL(req.resolve('@deepseek-ai/'+name)).href);
let requests=0;
const server=createServer(async(request,response)=>{
 let body='';for await(const c of request)body+=c;
 const parsed=JSON.parse(body);requests++;
 assert.equal(parsed.model,'mock');
 response.writeHead(200,{'content-type':'text/event-stream'});
 response.write('data: '+JSON.stringify({id:'mock',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'真实DSH循环回复'},finish_reason:null}]})+'\n\n');
 response.write('data: '+JSON.stringify({id:'mock',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:10,prompt_tokens_details:{cached_tokens:80}}})+'\n\n');
 response.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
process.env.SHEN_TEST_KEY='mock-only';
const {Context}=await load('cordis');const ctx=new Context(),fibers=[];
try{
 for(const name of ['cordis-plugin-timer','dsh-llm','dsh-session','dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-agent','dsh-agent-loop']){
  const m=await load(name);fibers.push(ctx.plugin(m.default||m,name==='dsh-system-prompt'?{includeHarnessIdentity:false,includeRuntimeContext:false,personaPrefix:'你是深。'}:name==='dsh-agent-loop'?{agents:[]}:{}));
 }
 const pi=await load('dsh-llm-pi-ai');
 fibers.push(ctx.plugin(pi,{providers:{shen:{api:'openai-completions',apiKeyEnv:'SHEN_TEST_KEY',baseURL:`http://127.0.0.1:${server.address().port}/v1`,models:[{id:'mock',contextWindow:32768}],defaultMaxTokens:1024}}}));
 await new Promise(resolve=>setImmediate(resolve));
 const events=[];ctx.on('session/event',(_session,event)=>events.push(event));
 const handle=await ctx.agents.create({sessionId:'shen-kernel-test',meta:{cwd:process.cwd()},agentOptions:{provider:'shen',model:'mock'}});
 const {createUserMessage}=await load('dsh-llm');
 handle.agent.followup(createUserMessage({content:[{type:'text',text:'你好'}],source:{kind:'user'}}));
 await handle.agent.whenIdle();
 console.log(events.map(e=>e.type));
 const answer=events.find(e=>e.type==='assistant/message');
 assert.ok(answer,'DSH must commit an assistant message');
 assert.ok(JSON.stringify(answer.data).includes('真实DSH循环回复'));
 assert.equal(requests,1);
 console.log('Actual DSH AgentLoop + pi-ai HTTP + durable events: OK');
 await handle.dispose();
}finally{for(const f of fibers.toReversed())await f.dispose();await new Promise(resolve=>server.close(resolve));}
