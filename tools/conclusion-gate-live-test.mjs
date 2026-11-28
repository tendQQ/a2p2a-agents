import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const home=mkdtempSync(join(tmpdir(),'shen-r20-live-'));const workspace=mkdtempSync(join(tmpdir(),'shen-r20-live-ws-'));
console.log(`SHEN_HOME=${home}\nDB=${join(home,'brain/knowledge.db')}`);
const requests=[];let mode='alarm',nudges=0;
const model=createServer(async(req,res)=>{
 let raw='';for await(const chunk of req)raw+=chunk;
 const body=JSON.parse(raw);requests.push(body);
 const users=body.messages.filter(m=>m.role==='user');const last=JSON.stringify(users.at(-1)?.content||'');
 const nudge=last.includes('你还没有向用户交付结论');if(nudge)nudges++;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 const toolDone=body.messages.at(-1)?.role==='tool';
 if(mode==='success'&&nudge&&!toolDone){
  send({id:'mock',choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'conclusion-delivery',type:'function',function:{name:'send_message',arguments:JSON.stringify({channel:'wechat',text:'这是催办后交付的结论。'})}}]},finish_reason:null}]});
  send({id:'mock',choices:[{index:0,delta:{},finish_reason:'tool_calls'}]});
 }else{
  send({id:'mock',choices:[{index:0,delta:{role:'assistant',content:' '},finish_reason:null}]});
  send({id:'mock',choices:[{index:0,delta:{},finish_reason:'stop'}]});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>model.listen(0,'127.0.0.1',r));const baseURL=`http://127.0.0.1:${model.address().port}/v1`;
const plug=join(home,'plugins','conclusion-probe');mkdirSync(plug,{recursive:true});
writeFileSync(join(plug,'shen-plugin.json'),JSON.stringify({id:'conclusion-probe',name:'结论探针',version:'1.0.0',apiVersion:'1',runtime:'node',kinds:['channel','commands'],scope:'both',defaultEnabled:true,platforms:['win32','linux','darwin'],description:'本地结论门测试'}));
writeFileSync(join(plug,'index.mjs'),`
import {appendFileSync} from 'node:fs';import {join} from 'node:path';
export default {async setup(api){let incoming;let core;
 const channel={id:'wechat',name:'结论探针',async start(ctx){core=ctx.core;return {state:'ready'};},async stop(){},status(){return {state:'ready'};},setIncoming(fn){incoming=fn;},async send({to,text}){appendFileSync(join(api.core.home,'sent.ndjson'),JSON.stringify({to,text})+'\\n');return {ok:true,queued:false};}};
 api.registerChannel(channel);
 api.registerCommand({name:'gate-probe',description:'模拟入站和任务唤醒',async run({args,write}){
 if(args[0]==='notify'){write('notify='+core.kernel.notify(core.session.id,'系统任务完成：无需回复'));return;}
 await incoming({sender:'owner',text:'用户提问：请交付结论',source:{kind:args[0]||'user'}});write('probe done');
 }});
}};`);
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'main',backend:'main',items:[{id:'main',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]}));
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'r20-live',outputViaTool:true}));
writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}}));
writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{'conclusion-probe':{enabled:true},'ui-web':{enabled:false},'connector-wechat':{enabled:false}}}));
const child=spawn(process.execPath,[join(root,'bin/shen.mjs'),'--cli'],{cwd:workspace,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',SHEN_NO_WINDOWS_MCP:'1',SHEN_DSH_ANCHOR:process.env.SHEN_DSH_ANCHOR,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
const rows=file=>existsSync(join(home,file))?readFileSync(join(home,file),'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)):[];
const until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<45000){if(fn())return;if(child.exitCode!==null)throw Error(`CLI exit ${child.exitCode}`);await new Promise(r=>setTimeout(r,30));}throw Error('等待超时 '+label);};
const feed=s=>child.stdin.write(s+'\n');
try{
 await until(()=>out.includes('通道 结论探针'),'通道启动');
 feed('/gate-probe user');await until(()=>rows('send-gate.ndjson').some(r=>r.action==='alarm'),'用户零输出报警');
 const first=rows('send-gate.ndjson');assert.deepEqual(first.map(r=>r.action),['retry','retry','alarm']);assert.equal(requests.length,3);assert.equal(nudges,2);assert.equal(rows('sent.ndjson').length,1);console.log('✔ 用户提问原轮空输出 → 真 CLI 调模型共 3 轮，催办 2 次，queue 告警 1 条');
 mode='success';const at=first.length;const sentBefore=rows('sent.ndjson').length;feed('/gate-probe wechat');
 await until(()=>rows('send-gate.ndjson').slice(at).some(r=>r.action==='ok'),'催办后工具投递');
 assert.deepEqual(rows('send-gate.ndjson').slice(at).map(r=>r.action),['retry','ok']);assert.equal(rows('sent.ndjson').length,sentBefore+1);assert.match(rows('sent.ndjson').at(-1).text,/催办后交付的结论/);console.log('✔ wechat 来源归一为 user；首轮空输出，催办后 send_message 成功 → ok，不重复告警');
 mode='alarm';const sysAt=rows('send-gate.ndjson').length;const reqAt=requests.length;const sentAt=rows('sent.ndjson').length;feed('/gate-probe shen-task');await until(()=>rows('send-gate.ndjson').length>sysAt,'系统来源放行');assert.equal(requests.length,reqAt+1);assert.equal(rows('send-gate.ndjson').at(-1).action,'ok');assert.equal(rows('send-gate.ndjson').at(-1).sourceKind,'shen-task');assert.equal(rows('sent.ndjson').length,sentAt);console.log('✔ 通道来源 shen-task + 空输出 → 模型 1 轮，0 催办，0 告警');
 const beforeNotify=requests.length;const logCount=rows('send-gate.ndjson').length;feed('/gate-probe notify');await until(()=>requests.length>beforeNotify,'真后端唤醒');await new Promise(r=>setTimeout(r,1500));assert.equal(requests.length,beforeNotify+1);assert.equal(rows('send-gate.ndjson').length,logCount);assert.equal(rows('sent.ndjson').length,sentAt);assert.match(out,/notify=woken/);console.log('✔ kernel.notify 真后端任务唤醒 source.kind=shen-task + 空输出 → 模型 1 轮，0 催办，0 告警');
 console.log(`日志实际路径=${join(home,'send-gate.ndjson')}\n真实样例=${JSON.stringify(first[0])}`);
 console.log('conclusion-gate-live-test: OK');
}catch(e){console.log(out+'\nSTDERR\n'+err);throw e;}finally{
 writeFileSync(join(home,'cli.stdout.log'),out);writeFileSync(join(home,'cli.stderr.log'),err);writeFileSync(join(home,'model-requests.json'),JSON.stringify(requests,null,2));
 try{feed('/exit');}catch{}await new Promise(r=>setTimeout(r,400));if(child.exitCode===null)child.kill();model.closeAllConnections();model.close();
}
