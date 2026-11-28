import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {installFixturePlugins} from './fixture-plugins.mjs';
import {childEnv} from './_test-env.mjs';

/**
 * **外接 IM 里也能打斜杠命令。**
 *
 * 用户要求原话："让微信上也能打这些命令行。"
 *
 * ★ 新架构下的真相（这一条原来是拿"假 iLink 服务端 + 核心自己的 /wechat on"测的，已经不成立）：
 *   · bin/shen.mjs **不再拥有微信**。微信是插件 connector-wechat 的一条通道；
 *     核心只认「通道」这个接口：`host.channel(id)` → `setIncoming(onIncoming)` →
 *     收到的消息路由成一轮前端会话 → 回复经**通道自己的 send** 发回去（出口只有一个）。
 *   · 老路（queueOutbox / startWechatChannel / wechatLoginFlow / 核心自带的 /wechat on）
 *     在核心里**已经不存在**，所以这一条不再假造 iLink 服务端。
 *
 * 通道选择：用 plugins/connector-demo（纯内存、零外部服务、与微信**完全同一个接口**）
 * 驱动入站，这样测的是"通道"这条通用接口，而不是微信私有实现。
 *
 * 观测手段（为什么还要一个探针插件）：
 *   核心把命令输出经**通道自己的 send** 送走 —— 它**不进 CLI 的 stdout**。
 *   所以这里在临时 home 里放一个 user 插件（probe-channel，同样是最小的 channel 实现），
 *   它的 send 把 `{to,text}` 原样写进临时文件。文件内容就是"通道里到底回了什么"的铁证。
 *   它同时验了"通道接口对普通插件也通用"这件事。
 *
 * 断言：
 *   ① 外部投进来的消息真的跑了一轮**前端会话**（假模型收到请求、人格段在场），回复经 send 出去；
 *   ② 从通道里发斜杠命令（/help）**有输出**（不是被吞掉、也不丢给模型）；
 *   ③ 要读终端输入的命令（/settings）被**明确拒绝并说原因**，不吃终端输入；
 *   ④ 未知命令回一句人话，不把 CLI 带崩。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-chan-cmd-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-chan-cmd-ws-'));

/**
 * 探针通道插件：写在**临时 home** 里（用户插件目录），随测试一起删掉，不进仓库。
 * 它就是个最小的 channel 实现 + 一个投递命令，send 把内容落盘。
 */
const PROBE_SOURCE=`
import {appendFileSync} from 'node:fs';
import {join} from 'node:path';
export default {
 async setup(api){
  const home=String(api.core?.home||api.config?.home||api.dataDir||'');
  const outFile=join(home,'probe-channel-sent.ndjson');
  const record=(to,text)=>{try{appendFileSync(outFile,JSON.stringify({to:String(to??''),text:String(text??'')})+'\\n','utf8');}catch{}};
  let open=false;
  let incoming=null;
  const channel={
   id:'probe',
   name:'探针通道',
   description:'测试用最小通道：收到什么交给核心，核心回什么写到临时文件',
   async start(){open=true;return {state:'ready'};},
   async stop(){open=false;return {state:'offline'};},
   status(){return {state:open?'ready':'offline',detail:open?'探针通道已开':'探针通道没开'};},
   async send({to,text}={}){
    if(!open)return {ok:false,state:'offline',error:'探针通道没开'};
    record(to,text);
    api.emit({type:'channel-status',channel:'probe',state:'ready',detail:'探针通道已送出 1 条'});
    return {ok:true,sent:1,to:String(to??'')};
   },
   setIncoming(fn){incoming=typeof fn==='function'?fn:null;},
   async receive(sender,text){
    if(!open)throw new Error('探针通道没开');
    if(typeof incoming!=='function')return null;
    await incoming({sender:String(sender??'owner'),text:String(text??'')});
    return null;
   },
  };
  api.registerChannel(channel);
  api.registerCommand({name:'probe-channel',description:'探针通道：say <文本> 投递一条',
   usage:'probe-channel <say>',
   async run({args,write}){
    const action=String(args?.[0]||'status').toLowerCase();
    if(action==='say'){await channel.receive('owner',args.slice(1).join(' ')||'你好');write('探针通道：已投递');return;}
    write(channel.status().detail);
   }});
  api.log('info','探针通道已登记');
 },
};
`;
const probeDir=join(home,'plugins','probe-channel');
mkdirSync(probeDir,{recursive:true});
writeFileSync(join(probeDir,'shen-plugin.json'),JSON.stringify({
 id:'probe-channel',name:'探针通道',version:'1.0.0',apiVersion:'1',runtime:'node',
 kinds:['channel','commands'],scope:'both',defaultEnabled:true,
 platforms:['win32','linux','darwin'],
 description:'测试用最小通道：收到的消息交给核心，核心回的写进临时文件',
},null,2),'utf8');
writeFileSync(join(probeDir,'index.mjs'),PROBE_SOURCE,'utf8');
const sentFile=join(home,'probe-channel-sent.ndjson');
/** 探针通道送出去的每一条（顺序即发送顺序）。 */
const sentRows=()=>{
 if(!existsSync(sentFile))return [];
 return readFileSync(sentFile,'utf8').split('\n').filter(Boolean).map(line=>{
  try{return JSON.parse(line);}catch{return {to:'',text:''};}
 });
};
const sentTexts=()=>sentRows().map(row=>row.text);

// ── 假模型服务端：数请求 + 回一句固定的话 ───────────────────────────────────
const requests=[];
const model=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 try{requests.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'收到，我在。'},finish_reason:null}]});
 send({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:5}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;

function run(input,args=[]){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{cwd:workspace,
   // SHEN_DEBUG=1：插件装配日志默认静音（核心自己的口径，省得刷屏）。
   // 这一条要"等示例通道装配好"，所以按核心给的开关把装配日志打开 —— 不是放宽断言。
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1',SHEN_DEBUG:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,{timeout=60000,step=100,label='条件'}={}){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await fn())return true;await sleep(step);}
 throw new Error(`等待超时：${label}`);
}

let live=null;
let out='',err='';
try{
 // 一个能跑的假模型（纯本地配置，CLI 起不来就没法测）
 const added=await run('',['model','add','main','--url','http://127.0.0.1:1/v1','--name','mock','--key','sk-test']);
 assert.equal(added.code,0,String(added.err).slice(0,200));
 writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'main',backend:'main',
  items:[{id:'main',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]},null,1),'utf8');
 writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-chan',language:'zh-CN',outputViaTool:false},null,1),'utf8');
 writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
 // 开示例通道（官方那个，证明通用接口对内置插件也成立）+ 探针通道（用来观测核心回了什么）；
 // 关掉网页界面，免得测试去抢 7788 端口。
 // ★ connector-demo 已从产品 plugins/ 挪到 tools/fixtures：先装进这个临时 home（用户插件目录）再开
 installFixturePlugins(home,['connector-demo']);
 writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
  'connector-demo':{enabled:true,config:{prefix:'回声',autoReply:false}},
  'probe-channel':{enabled:true,config:{}},
  'ui-web':{enabled:false,config:{}},
 }},null,1),'utf8');

 live=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{cwd:workspace,
  env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1',SHEN_DEBUG:'1'}),
  stdio:['pipe','pipe','pipe'],windowsHide:true});
 live.stdout.on('data',c=>out+=c);live.stderr.on('data',c=>err+=c);
 const done=new Promise(resolve=>live.on('close',code=>resolve({code,out,err})));
 const feed=text=>live.stdin.write(text);

 // 两个通道都要起来（核心给通道行时会说「通道 示例通道」/「通道 探针通道」）
 await until(()=>/示例通道已登记/.test(out),{label:'示例通道插件装配'});
 feed('/demo-channel on\n');
 await until(()=>/通道 示例通道/.test(out),{label:'示例通道开起来'});
 feed('/probe-channel\n');
 await until(()=>/探针通道已开/.test(out),{label:'探针通道开起来'});
 console.log('  通道已开（示例通道 + 探针通道，走的都是同一条通道接口）✔');

 // ---------- ① 外部投进来的消息 → 真的跑了一轮前端会话，回复经通道 send 出去 ----------
 {
  const before=requests.length;
  const beforeSent=sentRows().length;
  feed('/probe-channel say 你好，这是外面投进来的一句话\n');
  await until(()=>sentRows().length>beforeSent,{label:'回复经通道自己的 send 发出去'});
  assert.ok(requests.length>before,'外部消息必须真的跑一轮前端会话（假模型要收到请求）');
  const system=String((requests.at(-1).messages||[]).filter(m=>m.role==='system').map(m=>m.content||'').join('\n'));
  assert.match(system,/You are a2p2a\./,'跑的是**前端会话**（人格段在场），不是某个旁路');
  assert.match(sentTexts().at(-1),/收到，我在。/,'通道发出去的必须是前端这一轮的正文');
  assert.equal(sentRows().at(-1).to,'owner','回复要发给投递消息的那个人');
  assert.ok(!/没发出去|发送失败/.test(out),'通道 send 不许报失败');
  console.log('  ① 外部消息真跑了前端一轮，回复经通道 send 出去 ✔');
 }

 // ---------- ② 通道里发斜杠命令：有输出，不是被吞掉 ----------
 {
  const beforeSent=sentRows().length;
  const beforeReq=requests.length;
  feed('/probe-channel say /help\n');
  await until(()=>sentRows().length>beforeSent,{label:'/help 的输出经通道发回来'});
  const reply=sentTexts().at(-1);
  assert.match(reply,/\/new/,'通道里的 /help 要能看到命令列表（以前是丢给模型、什么都没回）');
  assert.match(reply,/\/tasks/,'列表要完整');
  assert.match(reply,/\/stop/,'/stop 要能在通道里用（一个停止口）');
  assert.ok(reply.trim().length>0,'不能把空串发给用户');
  assert.equal(requests.length,beforeReq,'斜杠命令要**本地跑**，不许丢给模型');
  console.log('  ② 通道里的 /help 本地跑完，输出原样经 send 发回来 ✔');
 }

 // ---------- ③ 要读终端输入的命令：明确挡掉 ----------
 {
  const beforeSent=sentRows().length;
  const beforeReq=requests.length;
  feed('/probe-channel say /settings\n');
  await until(()=>sentRows().length>beforeSent,{label:'/settings 的拒绝理由发回来'});
  const reply=sentTexts().at(-1);
  assert.match(reply,/只能在终端里用/,'要读终端输入的命令必须明确拒绝并说原因');
  assert.match(reply,/在通道里用不了/,'拒绝的口气要让人知道「这条命令这里按不了」');
  assert.equal(requests.length,beforeReq,'被拒绝的命令不许偷偷丢给模型');
  console.log('  ③ 交互式命令被明确挡掉（不会挂住、不吃终端输入）✔');
 }

 // ---------- ④ 未知命令不能把 CLI 搞崩 ----------
 {
  const beforeSent=sentRows().length;
  feed('/probe-channel say /根本没有这个命令\n');
  await until(()=>sentRows().length>beforeSent,{label:'未知命令的回复'});
  assert.match(sentTexts().at(-1),/未知命令/,'未知命令要回一句人话');
  console.log('  ④ 未知命令有回复，没崩 ✔');
 }

 // ---------- ⑤ /stop 在通道里也走同一个口：没有在跑就如实说 ----------
 {
  const beforeSent=sentRows().length;
  const beforeReq=requests.length;
  feed('/probe-channel say /stop\n');
  await until(()=>sentRows().length>beforeSent,{label:'/stop 的回复发回来'});
  const reply=sentTexts().at(-1);
  assert.match(reply,/没有在跑/,'/stop 要如实说当前有没有在跑的东西');
  assert.equal(requests.length,beforeReq,'/stop 是本地命令，不许丢给模型');
  console.log('  ⑤ 通道里的 /stop 走同一个停止口（本地执行，不丢给模型）✔');
 }

 // ---------- ⑥ 官方示例通道同样这条路（证明不是探针专用的旁路）----------
 {
  const beforeReq=requests.length;
  feed('/demo-channel say 走官方示例通道的一条\n');
  await until(()=>/通道 demo owner/.test(out),{label:'示例通道把消息交给核心'});
  await until(()=>requests.length>beforeReq,{label:'示例通道的消息也跑了一轮前端会话'});
  console.log('  ⑤ 官方示例通道走的是同一条入站→前端→send 回路 ✔');
 }

 feed('/exit\n');
 const result=await done;
 assert.equal(result.code,0,`退出码要干净：${String(err).slice(0,300)}`);
 console.log('shen wechat-command tests: OK（通道里能打斜杠命令，交互式的明确挡掉）');
}catch(error){
 // 失败时把 CLI 的输出打出来，否则只看到一句"等待超时"什么也查不出
 console.error('--- 通道送出的最后几条 ---');
 console.error(sentTexts().slice(-3).map(text=>String(text).slice(0,400)).join('\n---\n'));
 console.error('--- CLI stdout（末尾）---');
 console.error(String(out).split('\n').slice(-40).join('\n'));
 console.error('--- CLI stderr（末尾）---');
 console.error(String(err).split('\n').slice(-20).join('\n'));
 throw error;
}finally{
 try{live?.stdin.end();}catch{}
 try{live?.kill();}catch{}
 await new Promise(resolve=>model.close(resolve));
 // 收尾失败（Windows 上目录被内核进程/句柄占着）不该把测试判成失败
 try{rmSync(home,{recursive:true,force:true});}catch{}
 try{rmSync(workspace,{recursive:true,force:true});}catch{}
}
