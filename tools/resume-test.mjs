import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-resume-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-resume-ws-'));
process.env.SHEN_HOME=home;
const {saveConfig,HOME}=await import('../src/config.mjs');
assert.equal(HOME,home,'必须使用临时目录');
const {saveKey}=await import('../src/models.mjs');

let request=0;let secondRunMessages=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);request++;
 if(request>1)secondRunMessages=(parsed.messages||[]).map(m=>m.role);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'r',choices:[{index:0,delta:{role:'assistant',content:'记住了。'},finish_reason:null}]});
 send({id:'r',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:5}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
saveKey(HOME,'SHEN_API_KEY','k');saveConfig({baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'mock'});

function runOnce(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{cwd:workspace,
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'k',NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}
try{
 const first=await runOnce('我叫测试用户\n/exit\n');
 assert.equal(first.code,0,first.err);
 const second=await runOnce('我刚才说我叫什么？\n/exit\n');
 assert.equal(second.code,0,second.err);
 assert.ok(request>=2,`第二次运行必须真的发请求（实际 ${request}）`);
 assert.ok(secondRunMessages.includes('user'),'恢复的会话必须带上历史消息');
 assert.ok(secondRunMessages.filter(r=>r==='user').length>=2,'历史里应当同时有上一轮和本轮的用户消息');
 console.log('shen resume test: OK（重启后沿用同一会话历史）');
}finally{
 await new Promise(r=>server.close(r));
}
