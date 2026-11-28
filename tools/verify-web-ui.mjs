/**
 * 网页 UI 插件的端到端验收：**通过真实 CLI** 起服务，再验页面、鉴权、状态与关闭。
 *
 * 为什么不在插件层面测（那边已有 31 项）：插件能自己跑起来，不等于**核心真的把它接上了**。
 * 这一份只问一件事：用户敲 `shen2`，能不能拿到一个能打开、且不裸奔的网页界面。
 *
 * 断言：URL 带 token、无 token 401、有 token 200 且页面自足（无外部 CDN）、
 *       /state 报出前后端模型与插件状态、退出后端口释放。
 *
 * 注意：进程必须**一直活着**才能验（CLI 一退出，插件就把服务关了——
 * 第一版脚本就是先跑完再 fetch，结果 ECONNREFUSED，这个坑记在这）。
 */
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-webui-'));
const PORT=17788;
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

const model=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'text/event-stream'});
 res.write(`data: ${JSON.stringify({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]})}\n\n`);
 res.write(`data: ${JSON.stringify({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:1}})}\n\n`);
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;

mkdirSync(home,{recursive:true});
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-main',language:'zh-CN'},null,1),'utf8');
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'mock',backend:'mock',
 items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]},null,1),'utf8');
writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
 'ui-web':{enabled:true,config:{port:PORT}},
 'connector-wechat':{enabled:false},
}},null,1),'utf8');

const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
 cwd:home,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{err+=chunk;});

async function isListening(port){
 try{
  const response=await fetch(`http://127.0.0.1:${port}/state`);
  return response.status===401||response.status===200;
 }catch{return false;}
}

/** 等输出里出现带 token 的地址（最多 45 秒）。 */
async function waitForUrl(){
 const started=Date.now();
 while(Date.now()-started<45000){
  const match=out.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/);
  if(match)return match[0];
  if(child.exitCode!==null)return '';
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 return '';
}

const url=await waitForUrl();
check('CLI 启动后打印了带 token 的网页地址',Boolean(url),'输出里没找到 URL；网页 UI 可能没被核心启动');

if(url){
 const origin=new URL(url).origin;
 const token=new URL(url).searchParams.get('token');

 const page=await fetch(url);
 const html=await page.text();
 check('带 token 能打开页面（200）',page.status===200,`HTTP ${page.status}`);
 check('页面自足（没有外部 CDN / 外链脚本）',!/https?:\/\/(?!127\.0\.0\.1)/.test(html),'页面里出现了外部地址');
 check('页面里有聊天区与前后端模型区',/chat|消息|对话/i.test(html)&&/后端|backend/i.test(html));

 const noToken=await fetch(`${origin}/state`);
 check('不带 token 的请求被拒（401）',noToken.status===401,`HTTP ${noToken.status}`);

 const state=await fetch(`${origin}/state?token=${token}`);
 const payload=await state.json().catch(()=>null);
 check('/state 返回 JSON',state.status===200&&Boolean(payload),`HTTP ${state.status}`);
 const plugins=Array.isArray(payload?.plugins)?payload.plugins:(payload?.plugins?Object.values(payload.plugins):[]);
 check(`/state 里能看到插件清单（实测 ${plugins.length} 个）`,
  plugins.length>=5&&plugins.some(row=>String(row?.id||row)==='ui-web')&&plugins.some(row=>String(row?.id||row)==='mcp-desktop'));
 const models=payload?.models||{};
 check('前后端模型都报出来了',Boolean(models.frontend||models.current)&&Boolean(models.backend),
  `frontend=${models.frontend||models.current||'?'} backend=${models.backend||'?'}`);
 check('网页服务确实在监听（本机可访问）',await isListening(PORT));

 // SSE：能连上并收到快照
 try{
  const controller=new AbortController();
  const es=await fetch(`${origin}/events?token=${token}`,{signal:controller.signal});
  const reader=es.body.getReader();
  const first=await Promise.race([reader.read(),new Promise(resolve=>setTimeout(()=>resolve({value:null}),5000))]);
  const text=first?.value?Buffer.from(first.value).toString('utf8'):'';
  check('SSE 连上并收到快照事件',/event: snapshot|data:/.test(text),`首帧：${text.slice(0,120)||'(空)'}`);
  controller.abort();
 }catch(error){
  check('SSE 连上并收到快照事件',false,error.message);
 }
}

// 退出：证明它会收尾（端口释放、进程退出）
child.stdin.write('/exit\n');
const code=await new Promise(resolve=>{
 const timer=setTimeout(()=>{try{child.kill();}catch{}resolve('timeout');},20000);
 child.on('close',value=>{clearTimeout(timer);resolve(value);});
});
check('CLI 正常退出',code===0,`退出码 ${code}`);
await new Promise(resolve=>setTimeout(resolve,600));
check('退出后端口已释放（没有吊住进程）',!await isListening(PORT));

if(!url){
 process.stdout.write(`\n--- CLI 输出 ---\n${out.slice(-1500)}\n${err.slice(-600)}\n`);
}
await new Promise(resolve=>model.close(resolve));

if(fail.length){
 process.stdout.write(`\nshen2 web ui verification: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 web ui verification: OK\n');
