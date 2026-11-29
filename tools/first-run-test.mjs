import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/**
 * 首次运行向导的端到端测试。
 * 这条路径之前从没被覆盖，结果真崩过一次（config is not defined）。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-first-'));

const seen=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 // ★ 空 body 守卫（B2）：向导第一步是 GET /v1/models，**没有请求体**。
 //   以前这里直接 JSON.parse(body)，空串抛 SyntaxError，整个测试死在一句
 //   "Unexpected end of JSON input" 上，看不出是哪个请求、也看不出跟环境变量有关。
 //   现在：空 body 按"列模型"回应；有 body 但不是 JSON 才明确回 400。
 let parsed={};
 if(!body.trim()){
  seen.push({method:req.method,url:req.url,emptyBody:true});
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({object:'list',data:[{id:'mock-model',object:'model',owned_by:'mock'}]}));
  return;
 }
 try{parsed=JSON.parse(body);}
 catch(error){
  seen.push({method:req.method,url:req.url,badJson:body.slice(0,200)});
  res.writeHead(400,{'content-type':'application/json'});
  res.end(JSON.stringify({error:{message:`mock 服务只收 JSON：${error.message}`,body:body.slice(0,200)}}));
  return;
 }
 seen.push({method:req.method,url:req.url,parsed});
 // 向导的连通性测试是不带 stream 的普通请求；正式对话走流式
 if(parsed.stream){
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
  send({id:'f',choices:[{index:0,delta:{role:'assistant',content:'向导之后的第一次回答'},finish_reason:null}]});
  send({id:'f',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}});
  res.end('data: [DONE]\n\n');
  return;
 }
 res.writeHead(200,{'content-type':'application/json'});
 res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'连接成功'}}]}));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

function run(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
   cwd:here,
   // ★ 干净环境（B1）：临时 home 必须是**真空的**，本机 SHEN_API_KEY 一进来向导就不问了
   env:childEnv({SHEN_HOME:home,SHEN_FORCE_WIZARD:'1',NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 assert.ok(!existsSync(join(home,'models.json')),'起点必须是空配置');

 // 向导问三项，然后正常跑一轮
 const result=await run(`s\ns\n${baseURL}\n向导模型\nsk-wizard-abcdefgh\ns\ns\n你好\n/exit\n`);
 assert.equal(result.code,0,`${result.err}\n${result.out}`);
 assert.match(result.out,/第一次使用/,'必须进入向导');
 assert.match(result.out,/接口地址/);
 assert.match(result.out,/模型名称/);
 assert.match(result.out,/API Key/);
 assert.match(result.out,/正在测试连接.*成功/,'连通性测试必须跑并且成功');
 assert.match(result.out,/向导之后的第一次回答/,'配好之后必须能正常对话');
 assert.ok(!result.out.includes('is not defined'),'不允许再出现变量未定义的崩溃');

 // 配置必须真的落盘
 const registry=JSON.parse(readFileSync(join(home,'models.json'),'utf8'));
 assert.equal(registry.items.length,1);
 assert.equal(registry.items[0].id,'main');
 assert.equal(registry.items[0].model,'向导模型');
 assert.equal(registry.items[0].baseURL,baseURL);
 assert.equal(registry.frontend,'main');
 assert.equal(registry.backend,'main');
 const creds=readFileSync(join(home,'credentials.json'),'utf8');
 assert.ok(creds.includes('sk-wizard-abcdefgh'),'密钥必须写进凭据文件');
 assert.ok(!readFileSync(join(home,'models.json'),'utf8').includes('sk-wizard-abcdefgh'),'模型表不能有密钥');
 assert.ok(!result.out.includes('sk-wizard-abcdefgh'),'输出里不能回显密钥');

 // 第二次运行不能再进向导（已经配好了）
 const again=await run('你好\n/exit\n');
 assert.equal(again.code,0,again.err);
 assert.ok(!/第一次使用/.test(again.out),'配好之后不应再进向导');
 assert.match(again.out,/向导之后的第一次回答/);

 // All-skip (including the endpoint and both model roles) retains a local CLI.
 const blankHome=mkdtempSync(join(tmpdir(),'shen-first-blank-'));
 const blank=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{
   cwd:here,env:childEnv({SHEN_HOME:blankHome,SHEN_FORCE_WIZARD:'1',NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end('s\ns\ns\ns\ns\n/status\n/exit\n');
 });
 assert.equal(blank.code,0,blank.err);
 assert.match(blank.out,/本地命令仍可使用/);
 assert.match(blank.out,/"已配置密钥数": 0/);
 assert.ok(!existsSync(join(blankHome,'credentials.json')));

 console.log('shen first-run tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
void seen;
