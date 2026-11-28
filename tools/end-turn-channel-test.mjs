import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const home=mkdtempSync(join(tmpdir(),'shen-r21-live-'));const workspace=mkdtempSync(join(tmpdir(),'shen-r21-live-ws-'));
console.log(`SHEN_HOME=${home}\nDB=${join(home,'brain/knowledge.db')}`);
const requests=[];let mode='body',nudges=0;
const model=createServer(async(req,res)=>{
 let raw='';for await(const chunk of req)raw+=chunk;
 const body=JSON.parse(raw);requests.push(body);
 const users=body.messages.filter(m=>m.role==='user');const last=JSON.stringify(users.at(-1)?.content||'');
 const nudge=last.includes('你还没有向用户交付结论');if(nudge)nudges++;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 const toolDone=body.messages.at(-1)?.role==='tool';
 if(mode==='silent'){
  send({id:'mock',choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'silent-end',type:'function',function:{name:'end_turn',arguments:'{}'}}]},finish_reason:null}]});
  send({id:'mock',choices:[{index:0,delta:{},finish_reason:'tool_calls'}]});
 }else if(mode==='success'&&nudge&&!toolDone){
  send({id:'mock',choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'conclusion-delivery',type:'function',function:{name:'end_turn',arguments:JSON.stringify({channel:'wechat',text:'这是催办后交付的结论。'})}}]},finish_reason:null}]});
  send({id:'mock',choices:[{index:0,delta:{},finish_reason:'tool_calls'}]});
 }else{
  send({id:'mock',choices:[{index:0,delta:{role:'assistant',content:mode==='body'?'叙述器已经交付的正文':mode==='fallback'?'FAIL_ONCE:兜底正文':' '},finish_reason:null}]});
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
 const channel={id:'wechat',name:'结论探针',async start(ctx){core=ctx.core;return {state:'ready'};},async stop(){},status(){return {state:'ready'};},setIncoming(fn){incoming=fn;},async send({to,text}){if(text==='FAIL_ONCE:兜底正文'&&!this.failedOnce){this.failedOnce=true;return {ok:false,queued:false,error:'injected first send failure'};}appendFileSync(join(api.core.home,'sent.ndjson'),JSON.stringify({to,text})+'\\n');return {ok:true,queued:false};}};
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
 mode='body';feed('/gate-probe user');await until(()=>rows('send-gate.ndjson').length===1,'正文已交付');
 assert.equal(requests.length,1);assert.equal(nudges,0);assert.equal(rows('sent.ndjson').length,1);assert.equal(rows('send-gate.ndjson')[0].action,'ok');
 console.log('PASS defect 1 actual CLI: tool=0, narrator body=1, HTTP=1, nudge=0, alarm=0');
 mode='fallback';const fallbackReq=requests.length,fallbackSent=rows('sent.ndjson').length;feed('/gate-probe user');await until(()=>rows('send-gate.ndjson').length===2,'fallback delivery');
 assert.equal(requests.length,fallbackReq+1);assert.equal(nudges,0);assert.equal(rows('sent.ndjson').length,fallbackSent+1);assert.equal(rows('send-gate.ndjson').at(-1).action,'ok');
 assert.match(out,/兜底：模型没用 send_message/);
 console.log('PASS defect 1 actual fallback: first narrator send rejected, fallback sent, HTTP=1, nudge=0, alarm=0');
 let gateAt=rows('send-gate.ndjson').length,reqAt=requests.length,sentAt=rows('sent.ndjson').length;
 mode='silent';feed('/gate-probe shen-task');await until(()=>rows('send-gate.ndjson').length>gateAt,'system silent end');
 assert.equal(requests.length,reqAt+1);assert.equal(rows('sent.ndjson').length,sentAt);assert.equal(rows('send-gate.ndjson').at(-1).action,'ok');
 console.log('PASS actual CLI system source + end_turn(no text): delivery=0, HTTP=1, no nudge/alarm');
 gateAt=rows('send-gate.ndjson').length;reqAt=requests.length;sentAt=rows('sent.ndjson').length;
 feed('/gate-probe user');await until(()=>rows('send-gate.ndjson').slice(gateAt).some(r=>r.action==='alarm'),'user silent requires delivery');
 assert.deepEqual(rows('send-gate.ndjson').slice(gateAt).map(r=>r.action),['retry','retry','alarm']);assert.equal(requests.length,reqAt+3);assert.equal(rows('sent.ndjson').length,sentAt+1);
 console.log('PASS actual CLI user source + end_turn(no text): two nudges, one alarm (per-turn HTTP=1; outer delivery gate enforces user contract)');
 gateAt=rows('send-gate.ndjson').length;reqAt=requests.length;sentAt=rows('sent.ndjson').length;
 mode='success';feed('/gate-probe wechat');await until(()=>rows('send-gate.ndjson').slice(gateAt).some(r=>r.action==='ok'),'message end turn');
 assert.deepEqual(rows('send-gate.ndjson').slice(gateAt).map(r=>r.action),['retry','ok']);assert.equal(requests.length,reqAt+2);assert.equal(rows('sent.ndjson').length,sentAt+1);
 console.log('PASS actual CLI wechat->user: empty turn, nudge, end_turn(text), no model request after tool, one delivery');
 console.log('send-gate='+join(home,'send-gate.ndjson'));
 console.log('end-turn-channel-test: OK');
}catch(e){console.log(out+'\nSTDERR\n'+err);throw e;}finally{
 writeFileSync(join(home,'cli.stdout.log'),out);writeFileSync(join(home,'cli.stderr.log'),err);writeFileSync(join(home,'model-requests.json'),JSON.stringify(requests,null,2));
 try{feed('/exit');}catch{}await new Promise(r=>setTimeout(r,400));if(child.exitCode===null)child.kill();model.closeAllConnections();model.close();
}
