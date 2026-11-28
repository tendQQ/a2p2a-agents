import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const anchor=process.env.SHEN_DSH_ANCHOR||import.meta.url;
const req=createRequire(anchor);
const load=async name=>import(pathToFileURL(req.resolve('@deepseek-ai/'+name)).href);
const {Context}=await load('cordis');
const ctx=new Context();
const fibers=[];
for(const name of ['cordis-plugin-timer','dsh-llm','dsh-session','dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-agent','dsh-agent-loop']){
 const m=await load(name);
 fibers.push(ctx.plugin(m.default||m,name==='dsh-system-prompt'?{includeHarnessIdentity:false,includeRuntimeContext:false,personaPrefix:'你是深。'}:name==='dsh-agent-loop'?{agents:[]}:{}));
}
await new Promise(resolve=>setImmediate(resolve));
for(const key of ['llm','sessions','sessionProjections','systemPrompt','tools','agents','agentLoop'])assert.ok(ctx.get(key),`Missing DSH service: ${key}`);
console.log('Real DSH kernel services ready: llm, sessions, projections, prompt, tools, agents, loop');
for(const f of fibers.toReversed())await f.dispose();
