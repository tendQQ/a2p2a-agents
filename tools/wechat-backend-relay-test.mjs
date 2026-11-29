import './host-peer-test-setup.mjs';
/**
 * 后端"弹出内容"（任务完成/受阻/等回答的通知）**必须能在微信上看到**。
 *
 * 用户报（2026-10-17）："后端弹出的内容。微信上看不到。"
 * 正确链路：后端任务事件 → 核心叫醒前端 → 前端用自己的话转述 → **经通道 send 发到微信**。
 *
 * 这个测试用真 CLI + 假 iLink + 假模型，完整走一遍：
 *   微信来消息 → 前端派活给后端 → 后端 finish_task → 前端被叫醒转述 → 假 iLink 收到 sendmessage。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-wx-relay-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-wx-relay-ws-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-wx-relay-root-'));

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

// ── 假模型：前端先派活；后端收尾；前端被叫醒时转述 ─────────────────────────
const modelCalls=[];
const model=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 modelCalls.push(JSON.parse(body||'{}'));
 const isBackend=body.includes('You are the backend of');
 const hasTool=(()=>{try{return (JSON.parse(body).messages||[]).some(m=>m.role==='tool');}catch{return false;}})();
 const woken=body.includes('【后端任务】');
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=object=>res.write('data: '+JSON.stringify(object)+'\n\n');
 if(isBackend){
  if(!hasTool){
   send({id:'b1',choices:[{index:0,delta:{role:'assistant',content:'收到目标，我来做。'},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'bt1',type:'function',
    function:{name:'finish_task',arguments:JSON.stringify({summary:'报告写完了',resultPath:'deliverables/报告.md',missing:''})}}]},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:30,completion_tokens:6}});
  }else{
   send({id:'b2',choices:[{index:0,delta:{role:'assistant',content:'干完了。'},finish_reason:null}]});
   send({id:'b2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:4}});
  }
 }else if(woken){
  // ★ 被后端叫醒的这一轮：前端要说人话，并且这句必须出现在微信上
  send({id:'w1',choices:[{index:0,delta:{role:'assistant',content:'后端做完了：报告写完了，文件在 deliverables/报告.md。'},finish_reason:null}]});
  send({id:'w1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:60,completion_tokens:10}});
 }else if(!hasTool){
  send({id:'f1',choices:[{index:0,delta:{role:'assistant',content:'好，我把这活派给后端。'},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'ft1',type:'function',
   function:{name:'task_dispatch',arguments:JSON.stringify({workspace:'demo',goal:'写一份报告'})}}]},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:80,completion_tokens:12}});
 }else{
  send({id:'f2',choices:[{index:0,delta:{role:'assistant',content:'已经派给后端了，做完我告诉你。'},finish_reason:null}]});
  send({id:'f2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:8}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;

// ── 假 iLink：记下所有 sendmessage（= 真的发到微信了吗） ────────────────────
const wechatSent=[];
const ilink=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 res.writeHead(200,{'content-type':'application/json'});
 if(url.pathname.includes('sendmessage')){
  wechatSent.push(body);
  res.end(JSON.stringify({ret:0}));
  return;
 }
 if(url.pathname.includes('getupdates')){
  // 长轮询：稍等再回空，别把 CPU 打满
  setTimeout(()=>res.end(JSON.stringify({ret:0,get_updates_buf:'buf',msg_list:[]})),200);
  return;
 }
 res.end(JSON.stringify({ret:0}));
});
await new Promise(resolve=>ilink.listen(0,'127.0.0.1',resolve));
const ilinkBase=`http://127.0.0.1:${ilink.address().port}`;

// ── 临时 home：mock 模型 + 已登录微信 + 插件开着 + demo 工作区 ──────────────
process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey}=await import('../src/models.mjs');
const registry=addModel(home,{id:'main',baseURL,model:'mock'});
saveKey(home,registry.items[0].apiKeyEnv,'mock-key');
useModel(home,'main','frontend');
useModel(home,'main','backend');
const {openKnowledge}=await import('../src/knowledge.mjs');
const seed=openKnowledge(home);
seed.addWorkspace({id:'demo',name:'演示',path:wsRoot});
seed.close();
// 用户以前在微信里发过话（owner 会落盘）——转发器靠它决定"发给谁"
const wechatStore=await import('../plugins/connector-wechat/store.mjs');
wechatStore.saveOwner(home,'<CONTACT>');
mkdirSync(join(wsRoot,'deliverables'),{recursive:true});
writeFileSync(join(wsRoot,'deliverables','报告.md'),'交付正文','utf8');
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-wx-relay',language:'zh-CN',outputViaTool:false},null,1),'utf8');
writeFileSync(join(home,'wechat.json'),JSON.stringify({token:'tok-wx',base_url:ilinkBase,account_id:'acc-wx'},null,1),'utf8');
writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
 'connector-wechat':{enabled:true,config:{}}, 'ui-web':{enabled:false,config:{}},
}},null,1),'utf8');

const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{
 cwd:workspace,env:childEnv({SHEN_HOME:home,SHEN_ILINK_BASE:ilinkBase,NO_COLOR:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{err+=chunk;});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate,ms=120000){
 const start=Date.now();
 while(Date.now()-start<ms){
  if(predicate())return true;
  if(child.exitCode!==null)return false;
  await sleep(200);
 }
 return false;
}

try{
 // 等通道开起来（登录过就该自动开）
 assert.ok(await until(()=>/✔ 通道 微信|✔ 通道 wechat/.test(out),15000),out+err);
 // 从微信那边来一条消息（相当于用户在微信上说这句话）
 // 通道插件只从 iLink 收消息；这里直接驱动内核那条路不行 —— 所以模拟 iLink 推送一条更新。
 // 用 getupdates 返回一条消息：需要真实协议形状，成本高；改为在 CLI 里用 /wechat 不行。
 // 折中：直接往 stdin 打一句（前端那一轮与微信发起的那轮同一条转发/通知链路）。
 child.stdin.write('把这活派给 demo 工作区\n');
 const dispatched=await until(()=>/后端任务 #\d+ done/.test(out),20000);
 check('后端任务完成（前端可见）',dispatched,(out.match(/后端任务[^\n]*/)||[''])[0]);
 // 关键：后端任务完成的通知要被前端转述、并发到**微信**（假 iLink 的 sendmessage）
 const relayed=await until(()=>wechatSent.some(body=>body.includes('后端做完了')),15000);
 check('后端完成的内容真的发到微信了（sendmessage 收到转述）',relayed,
  `sendmessage 次数=${wechatSent.length} 内容=${JSON.stringify(wechatSent).slice(0,400)}`);
 if(relayed){
  const text=wechatSent.find(body=>body.includes('后端做完了'));
  check('发到微信的是人话（不是系统状态串）',!/【后端任务】|missing=|result_path/.test(text),text.slice(0,300));
 }
 child.stdin.write('/exit\n');
 await new Promise(resolve=>{const timer=setTimeout(()=>{try{child.kill();}catch{}resolve();},20000);child.on('close',()=>{clearTimeout(timer);resolve();});});
}finally{
 if(child.exitCode===null){try{child.kill();}catch{}}
 await new Promise(resolve=>model.close(resolve));
 await new Promise(resolve=>ilink.close(resolve));
}
void modelCalls;

if(fail.length){
 process.stdout.write(`\nshen2 wechat backend-relay tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.stdout.write(`\n--- CLI 输出（尾部）---\n${out.slice(-2500)}\n${err.slice(-400)}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 wechat backend-relay tests: OK（后端完成的通知/结果能在微信上看到）\n');
