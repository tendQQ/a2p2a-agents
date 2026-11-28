import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/**
 * 后端卡住时，/exit 必须照样退出（不能永远等），并把没跑完的任务标成 blocked。
 * 起因：退出时无界等待 dispatcher.waitAll()，后端一卡进程就永远不退。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-exit-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-exit-ws-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-exit-root-'));

let backendRequests=0;
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const isBackend=body.includes('You are the backend of');
 if(isBackend){
  backendRequests++;
  // 后端的请求永远不回应 —— 模拟卡死
  return;
 }
 const parsed=JSON.parse(body);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 if(!(parsed.messages||[]).some(m=>m.role==='tool')){
  send({id:'f1',choices:[{index:0,delta:{role:'assistant',content:'好，派给后端。'},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'t1',type:'function',function:{name:'task_dispatch',arguments:JSON.stringify({workspace:'demo',goal:'会卡住的任务'})}}]},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:10,completion_tokens:5}});
 }else{
  send({id:'f2',choices:[{index:0,delta:{role:'assistant',content:'已经派出去了。'},finish_reason:null}]});
  send({id:'f2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:4}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));

process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey}=await import('../src/models.mjs');
const reg=addModel(home,{id:'main',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'mock'});
saveKey(home,reg.items[0].apiKeyEnv,'mock-key');
useModel(home,'main','frontend');useModel(home,'main','backend');
const {openKnowledge}=await import('../src/knowledge.mjs');
const seed=openKnowledge(home);
seed.addWorkspace({id:'demo',name:'演示',path:wsRoot});
seed.close();

try{
 const started=Date.now();
 const result=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
   cwd:workspace,env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error(`超时未退出（后端卡住时不能永远等）：\n${out}`));},60000);
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
  child.stdin.end('把这个活派给 demo 工作区\n/exit\n');
 });
 const seconds=(Date.now()-started)/1000;
 assert.ok(seconds<45,`必须在合理时间内退出，实际 ${seconds.toFixed(1)} 秒`);
 assert.equal(result.code,0,result.err);
 assert.ok(backendRequests>0,'后端必须真的被调用过（说明确实卡住了）');
 assert.match(result.out,/没跑完/,'必须提示还有任务没跑完');

 // 没跑完的任务必须被标成 blocked，而不是永远停在 running
 const check=openKnowledge(home);
 const tasks=check.listTasks({workspace:'demo'});
 assert.equal(tasks.length,1);
 assert.equal(tasks[0].status,'blocked',`卡住的任务应标为 blocked，实际 ${tasks[0].status}`);
 assert.match(tasks[0].missing,/没跑完/,'必须说清为什么没跑完');
 check.close();
 console.log(`shen exit test: OK（${seconds.toFixed(1)} 秒退出）`);
}finally{
 await new Promise(r=>server.close(r));
}
