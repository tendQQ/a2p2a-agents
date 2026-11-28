/**
 * 外接通道入站的端到端验收：**外部消息真的能进前端会话，回复真的能发出去**。
 *
 * 为什么单独立这一份：通道接口（微信那类外接 IM）的价值全在"收得到、发得出"。
 * 中间踩过一个坑——宿主把通道对象**投影成副本**给出去，插件挂在自己对象上的
 * `setIncoming` 就丢了，于是"收到的消息进不来"（而且不报错，只是没人理）。
 * 这个测试就是为了让那种情况**必须失败**。
 *
 * 用 connector-demo（纯内存、零外部服务）当被验对象：它走的是和微信**完全同一个**接口。
 * 验收点：
 *   1. 通道能开；2. 外部投一条消息 → 前端真的跑了一轮（假模型收到请求）；
 *   3. 前端那一轮结束 → 回复经通道自己的 send 发出去（没有"没发出去"的报错）。
 */
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {installFixturePlugins} from './fixture-plugins.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-chan-'));
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

let modelCalls=0;
// 第一轮是**两步**：先叙述一句再调工具，然后给出最终回复 —— 用来验证
// "在干活的时候不只要发最终结果，进展也要发到通道"（用户口径 2026-10-17）。
// 第二轮（failMode）故意失败：正文可能已经流出来了，最后一步抛错，通道仍要收到回复。
let failMode=false;
const model=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 modelCalls+=1;
 if(failMode){
  res.writeHead(400,{'content-type':'application/json'});
  res.end(JSON.stringify({error:{message:'pi-ai detected context overflow for model "mock"',type:'invalid_request_error'}}));
  return;
 }
 let parsed=null;
 try{parsed=JSON.parse(body||'{}');}catch{}
 const messages=Array.isArray(parsed?.messages)?parsed.messages:[];
 const hasToolResult=messages.some(message=>message?.role==='tool');
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 if(!hasToolResult){
  send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'我先跑个命令确认环境。'},finish_reason:null}]});
  send({id:'1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_1',type:'function',
   function:{name:'run_command',arguments:JSON.stringify({command:'echo hi'})}}]}}]});
  send({id:'1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:10,completion_tokens:5}});
  res.end('data: [DONE]\n\n');
  return;
 }
 send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'跑完了，结果是 hi。'},finish_reason:null}]});
 send({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:6}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;

mkdirSync(home,{recursive:true});
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-main',language:'zh-CN'},null,1),'utf8');
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'mock',backend:'mock',
 items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]},null,1),'utf8');
writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
// 只开示例通道（纯内存，不连任何外部服务），并用 /demo-channel 投消息进去
// ★ connector-demo 已从产品 plugins/ 挪到 tools/fixtures：装进这个临时 home（用户插件目录）再用
installFixturePlugins(home,['connector-demo']);
writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
 'connector-demo':{enabled:true,config:{}},
}},null,1),'utf8');

const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{
 cwd:home,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{err+=chunk;});

async function waitFor(predicate,ms=60000){
 const started=Date.now();
 while(Date.now()-started<ms){
  if(predicate())return true;
  if(child.exitCode!==null)return false;
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 return false;
}

// 等插件装配完（示例通道登记后会打日志）
const ready=await waitFor(()=>/示例通道/.test(out),45000);
check('示例通道插件已装配',ready,'没看到通道插件的日志');

child.stdin.write('/demo-channel on\n');
const opened=await waitFor(()=>/示例通道已开|通道 demo/.test(out),15000);
check('通道能打开',opened,'/demo-channel on 没有生效');

const callsBefore=modelCalls;
child.stdin.write('/demo-channel say 你好，这是外部投进来的一条消息\n');
const inbound=await waitFor(()=>/通道 demo/.test(out)&&modelCalls>callsBefore,60000);
check('外部消息进来了，并且**真的跑了一轮前端会话**',inbound,
 `通道行=${/通道 demo/.test(out)} · 模型调用 ${callsBefore} → ${modelCalls}`);

const replied=await waitFor(()=>/没发出去|发送失败/.test(out)?false:/已发出|通道 demo/.test(out),20000);
check('回复经通道自己的 send 发出去（没有"没发出去"）',! /没发出去|发送失败/.test(out),'出现了发送失败行');

// 进展也要发到通道（"我先跑个命令确认环境。"/"跑完了，结果是 hi。" 至少两条）
const sendsNow=()=>(out.match(/已发出 \d+ 条/g)||[]).length;
const narrated=await waitFor(()=>sendsNow()>=2,30000);
check('干活过程中的**进展**也发到通道了（不只最终结果）',narrated,`已发出次数=${sendsNow()}`);
check('进展与最终回复都真的产生过',/我先跑个命令确认环境/.test(out)&&/跑完了，结果是 hi/.test(out),
 `进展=${/我先跑个命令确认环境/.test(out)} 最终=${/跑完了，结果是 hi/.test(out)}`);

// 第二轮：这一轮**出错**（正文已流出后抛错）——回复必须照样发到通道
// （用户实测 2026-10-17：微信上一条都没收到，因为 turn() 抛错把整条回复吞了）
{
 failMode=true;
 const sentBefore=(out.match(/已发出 \d+ 条/g)||[]).length;
 child.stdin.write('/demo-channel say 这一轮会失败，但回复也得送到\n');
 const wrote=await waitFor(()=>/失败：|这一轮出错了/.test(out),60000);
 check('出错的一轮：终端如实说失败（不是静默）',wrote,'没看到失败行');
 const delivered=await waitFor(()=>(out.match(/已发出 \d+ 条/g)||[]).length>sentBefore,30000);
 check('出错的一轮：**正文仍然发到通道**（不能因为抛错就吞掉整条回复）',delivered,
  `发送次数 ${sentBefore} → ${(out.match(/已发出 \d+ 条/g)||[]).length}`);
}

child.stdin.write('/exit\n');
const code=await new Promise(resolve=>{
 const timer=setTimeout(()=>{try{child.kill();}catch{}resolve('timeout');},20000);
 child.on('close',value=>{clearTimeout(timer);resolve(value);});
});
check('CLI 正常退出',code===0,`退出码 ${code}`);
void replied;

if(fail.length){
 process.stdout.write(`\n--- CLI 输出（尾部）---\n${out.slice(-1600)}\n${err.slice(-500)}\n`);
}
await new Promise(resolve=>model.close(resolve));

if(fail.length){
 process.stdout.write(`\nshen2 channel inbound verification: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 channel inbound verification: OK\n');
