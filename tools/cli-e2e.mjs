import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-cli-home-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-cli-ws-'));
let round=0;const seen=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);seen.push(parsed);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 const hasTool=(parsed.messages||[]).some(m=>m.role==='tool');
 if(!hasTool){
  round++;
  // 第一段发言 → 工具调用 → 第二段发言（用户要的“中途返回”形状）
  send({id:'1',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'好的，我去查一下。'},finish_reason:null}]});
  send({id:'1',object:'chat.completion.chunk',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'memory_search',arguments:JSON.stringify({query:'天气'})}}]},finish_reason:null}]});
  send({id:'1',object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:800,completion_tokens:12,prompt_tokens_details:{cached_tokens:640}}});
 }else{
  send({id:'2',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'今天天气是晴。'},finish_reason:null}]});
  send({id:'2',object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:900,completion_tokens:20,prompt_tokens_details:{cached_tokens:768}}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

function run(args,input,{timeoutMs=60000}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   cwd:workspace,
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',SHEN_MODEL:undefined,NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';const timer=setTimeout(()=>{child.kill();reject(new Error('超时'));},timeoutMs);
  child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
  child.stdin.end(input);
 });
}

try{
 // 必须在导入 config.mjs 之前把 SHEN_HOME 指向临时目录，否则会写进真实用户目录
 process.env.SHEN_HOME=home;
 const {saveConfig,HOME}=await import('../src/config.mjs');
 assert.equal(HOME,home,'测试必须使用临时数据目录');
 const {saveKey}=await import('../src/models.mjs');
 saveKey(HOME,'SHEN_API_KEY','mock-key');saveConfig({baseURL,model:'mock'});

 const result=await run(['--cli'],'今天天气怎么样？\n/memory\n/exit\n');
 assert.equal(result.code,0,result.err);
 const out=result.out;
 const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
 const banner=out.split(/\r?\n/).find(line=>line.startsWith('  ◉◌ '));
 assert.equal(banner?.replace(/^  ◉◌ +/,''),`a2p2a-agents v${version}`,'必须有完整的品牌和当前发行版本横幅');
 console.log(banner);
 assert.match(out,/你 › 今天天气怎么样？/,'必须回显用户输入');
 // 中途分段：两段发言 + 工具行必须按顺序出现
 const first=out.indexOf('好的，我去查一下。');
 const toolLine=out.indexOf('⚙ memory_search');
 const second=out.indexOf('今天天气是晴。');
 assert.ok(first>=0,`第一段发言必须出现\n---stdout---\n${out}\n---stderr---\n${result.err}`);
 assert.ok(toolLine>first,'工具调用必须出现在第一段之后');
 assert.ok(second>toolLine,'第二段发言必须出现在工具结果之后——这就是“不要只返回最后结果”');
 assert.match(out,/用量：输入 900（缓存命中 768 · 未命中 132，命中率 85\.3%）· 输出 20/,'用量行必须显示总输入与切分');
 assert.ok(!/这是不可逆操作/.test(out));
 assert.ok(!/批准|审批|approve/i.test(out),'不允许出现弹窗式审批');
 assert.match(out,/用户记忆/,'/memory 必须可用');
 assert.equal(seen.length,2,'两次模型请求（工具调用 + 收尾）');
 assert.equal(round,1,'只有第一次请求不带工具结果');
 console.log('shen cli e2e: OK');
}finally{
 await new Promise(r=>server.close(r));
}
