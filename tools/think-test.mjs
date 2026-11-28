import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/** 思考强度：登记、改、热生效；用量行要能自己解释（显示总输入）。 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-think-'));

let lastBody=null;
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 lastBody=JSON.parse(body);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'t',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'t',choices:[{index:0,delta:{},finish_reason:'stop'}],
  usage:{prompt_tokens:2530,completion_tokens:42,prompt_tokens_details:{cached_tokens:2377}}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey,loadRegistry,resolveModel}=await import('../src/models.mjs');
const reg=addModel(home,{id:'main',baseURL:url,model:'m',note:'默认'});
saveKey(home,reg.items[0].apiKeyEnv,'sk-think-12345678');
useModel(home,'main','frontend');useModel(home,'main','backend');
assert.equal(resolveModel(home,'main').reasoningEffort,'off','默认没有思考强度');

function shen(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
   cwd:here,env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 // ① 命令行加模型时可以带思考强度
 const add=await shen('/model add quick --url '+url+' --name m2 --key sk-quick-12345678 --note "快问快答" --effort low\n/model list\n/exit\n');
 assert.equal(add.code,0,`${add.err}\n${add.out}`);
 assert.match(add.out,/思考强度：low/,'加模型时要能带思考强度');
 assert.match(add.out,/备注：快问快答/);

 // ② /think 改当前前端模型的强度，并立刻生效
 const think=await shen('/think high\n/think\n/exit\n');
 assert.equal(think.code,0,`${think.err}\n${think.out}`);
 assert.match(think.out,/思考强度已设为 high/,'/think 必须能改');
 assert.match(think.out,/当前思考强度：high/,'/think 不带参数要显示当前值');
 assert.equal(resolveModel(home,'main').reasoningEffort,'high','必须真的写进登记表');

 // ③ /think 无参数时给用法说明
 const noArg=await shen('/think\n/exit\n');
 assert.match(noArg.out,/用法：\/think/);

 // ④ 思考强度会进到适配器配置：带 effort 的模型仍能正常发请求
 const run=await shen('你好\n/exit\n');
 assert.equal(run.code,0,`${run.err}\n${run.out}`);
 assert.ok(lastBody,`必须真的发出去请求\n---stdout---\n${run.out}\n---stderr---\n${run.err}`);
 assert.equal(lastBody.model,'m');
 // 思考强度必须真的进到请求体（openai-completions 协议就是 reasoning_effort）
 assert.equal(lastBody.reasoning_effort,'high',`思考强度没进请求体：${Object.keys(lastBody).join(',')}`);

 // ⑤ 用量行要显示总输入，让人一眼看懂“未命中”是什么的一部分
 assert.match(run.out,/用量：输入 2530（缓存命中 2377 · 未命中 153，命中率 94\.0%）· 输出 42/,
  `用量行必须显示总输入与切分，实际：${run.out.split('\n').filter(l=>l.includes('用量')).join('|')}`);

 console.log('shen think tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
