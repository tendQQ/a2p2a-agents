/**
 * r35 活体验证：**后端任务做完，前端到底会不会被立刻叫醒**。
 *
 * 这是 r35 最关键的一条证据 —— 单测只能证明"等级落库了"，证明不了"落库的等级真的起作用"。
 * 所以这里跑**真的 bin/shen.mjs**（临时 SHEN_HOME + 本机假模型，不联网），
 * 用真实的前端/后端两条会话走一遍：前端 task_dispatch 派活 → 后端立刻 finish_task →
 * 看前端是被**叫醒开新一轮**，还是只把通知塞进上下文等用户下次开口。
 *
 * 判据（比"终端打印了什么"硬）：
 *   · 前端**又向模型发了一次请求**，且这次请求的上下文里带着 `【后端任务】…`
 *     → 前端真的被叫醒了（不是等用户输入，因为整段测试用户一个字都没再说）
 *   · 没有这个请求 → 没叫醒（通知只是进了上下文 / 或者根本没播）
 *
 * 三个用例（SHEN_R35_CASE）：
 *   default 前端不传 notify        → 人派的活默认 urgent → 必须立刻叫醒
 *   normal  前端传 notify:'normal' → 触发器那一档        → 不许叫醒，但要等用户下次开口带出来
 *   silent  前端传 notify:'silent' → 只留台账            → 不许叫醒，下次开口也不该看见它
 *
 * 用法：`node tools/r35-notify-immediate-live.mjs`（默认 default）
 *      `SHEN_R35_CASE=normal node tools/r35-notify-immediate-live.mjs`
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const CASE=String(process.env.SHEN_R35_CASE||'default').trim();
if(!['default','normal','silent'].includes(CASE))throw new Error(`SHEN_R35_CASE 只能是 default/normal/silent，收到 ${CASE}`);
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-r35live-home-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-r35live-cwd-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-r35live-ws-'));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
console.log(`临时 SHEN_HOME：${home}`);
console.log(`用例：${CASE}`);

// ── 假模型 ────────────────────────────────────────────────────────────────
const frontRequests=[];       // {at, body}
const backendRequests=[];
let backendDelayMs=800;       // 让后端"晚一点"做完，保证通知到达时前端已经闲着（不然测的是"正在干活"那一路）
let backendFinishedAt=0;      // 假后端把 finish_task 交出去的时刻（算"做完 → 叫醒"的端到端滞后）
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const isBackend=body.includes('You are the backend of');
 const hasToolResult=/"role"\s*:\s*"tool"/.test(body);
 const at=Date.now();
 if(isBackend)backendRequests.push({at,body});else frontRequests.push({at,body});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 if(isBackend){
  if(backendDelayMs)await sleep(backendDelayMs);
  res.writeHead(200,{'content-type':'text/event-stream'});
  if(!hasToolResult){
   // 后端第一轮就把活干完（快活的极端情形：只花一次往返）
   send({id:'b1',choices:[{index:0,delta:{role:'assistant',content:'收到目标，立刻做完。'},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'bt1',type:'function',function:{name:'finish_task',arguments:JSON.stringify({summary:'r35 活体验证的交付',resultPath:'deliverables/报告.md',missing:''})}}]},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:30,completion_tokens:6}});
  }else{
   send({id:'b2',choices:[{index:0,delta:{role:'assistant',content:'干完了。'},finish_reason:null}]});
   send({id:'b2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:4}});
  }
  res.end('data: [DONE]\n\n');
  backendFinishedAt=Date.now();
  return;
 }
 res.writeHead(200,{'content-type':'text/event-stream'});
 if(!hasToolResult){
  // 前端第一轮：把这活派给后端（notify 只在用例需要时传）
  const args={workspace:'demo',goal:'跑一个很快就结束的活'};
  if(CASE!=='default')args.notify=CASE;
  send({id:'f1',choices:[{index:0,delta:{role:'assistant',content:'好，我把这活派给后端。'},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'ft1',type:'function',function:{name:'task_dispatch',arguments:JSON.stringify(args)}}]},finish_reason:null}]});
  send({id:'f1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:80,completion_tokens:12}});
 }else{
  // 派完立刻回话（这一轮结束后前端就闲着了）；被叫醒那一轮也一样只回一句话
  const woken=body.includes('【后端任务】');
  send({id:'f2',choices:[{index:0,delta:{role:'assistant',content:woken?'后端做完了，我汇报一下。':'已经派给后端了，做完我告诉你。'},finish_reason:null}]});
  send({id:'f2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:8}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey}=await import('../src/models.mjs');
const reg=addModel(home,{id:'main',baseURL,model:'mock'});
saveKey(home,reg.items[0].apiKeyEnv,'mock-key');
useModel(home,'main','frontend');
useModel(home,'main','backend');
const {openKnowledge}=await import('../src/knowledge.mjs');
const seed=openKnowledge(home);
seed.addWorkspace({id:'demo',name:'演示',path:wsRoot});
seed.close();
mkdirSync(join(wsRoot,'deliverables'),{recursive:true});
writeFileSync(join(wsRoot,'deliverables','报告.md'),'交付正文');

// ── 起真进程 ──────────────────────────────────────────────────────────────
const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{cwd:workspace,
 env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';
child.stdout.on('data',c=>{out+=c;});
child.stderr.on('data',c=>{err+=c;});
const waitFor=async(predicate,{timeoutMs=25000,what=''})=>{
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  if(predicate())return true;
  await sleep(50);
 }
 throw new Error(`等不到：${what}\n---- stdout ----\n${out}\n---- stderr ----\n${err}`);
};

try{
 // 用户只说一句话，然后**再也不说话**（后面所有动静都必须是系统自己叫醒的）
 child.stdin.write('把这活派给 demo 工作区\n');
 await waitFor(()=>/后端任务 #\d+ (done|blocked|failed|waiting)/.test(out),{what:'后端任务终态出现在终端'});
 const finalLine=(out.match(/后端任务 #\d+ (done|blocked|failed|waiting)/)||[''])[0];
 console.log(`终端播报：${finalLine}`);
 await sleep(2500);

 const wokenRequests=frontRequests.filter(row=>row.body.includes('【后端任务】'));
 const wakeLag=wokenRequests.length?wokenRequests[0].at-backendFinishedAt:null;
 console.log(`前端请求总数=${frontRequests.length}，上下文里带【后端任务】的=${wokenRequests.length}${wakeLag!==null?`（后端做完 → 叫醒共 ${wakeLag}ms）`:''}`);
 console.log(`后端请求总数=${backendRequests.length}`);

 // ── 判定 ────────────────────────────────────────────────────────────────
 if(CASE==='default'){
  assert.ok(/（已叫醒前端/.test(out),`人派的活必须立刻叫醒前端；终端没有"已叫醒前端"\n---- stdout ----\n${out}`);
  assert.equal(wokenRequests.length,1,`期望前端被叫醒且只叫醒一次，实际 ${wokenRequests.length} 次`);
  assert.ok(wakeLag<3000,`叫醒太慢：${wakeLag}ms`);
  assert.ok(/已经派给后端了|后端做完了/.test(out),'前端必须真的说过话');
  console.log(`\n✔ 用例 default：人派的活 → 后端一结束就唤醒前端（用户一个字都没再说，端到端 ${wakeLag}ms）`);
 }else if(CASE==='normal'){
  assert.ok(/（前端正在干活，先放进它上下文，不打断）/.test(out),`normal 档不该叫醒；终端没有"先放进它上下文"\n---- stdout ----\n${out}`);
  assert.equal(wokenRequests.length,0,`normal 档不该叫醒前端，实际被叫醒了 ${wokenRequests.length} 次`);
  // 通知没丢：用户下次开口时，它才跟着上下文一起到模型眼前
  const beforeCount=frontRequests.length;
  child.stdin.write('那件事怎么样了？\n');
  await waitFor(()=>frontRequests.length>beforeCount,{what:'用户再说话之后前端要再发一次请求'});
  await sleep(500);
  const carried=frontRequests.slice(beforeCount).some(row=>row.body.includes('【后端任务】'));
  assert.ok(carried,'normal 档的通知必须等用户下次开口带出来，不能凭空消失');
  console.log('\n✔ 用例 normal：不叫醒；用户下次开口时才把通知带进上下文（不丢）');
 }else{
  assert.ok(/（silent：只留台账，不叫醒）/.test(out),`silent 档不该叫醒；终端没有"silent：只留台账"\n---- stdout ----\n${out}`);
  assert.equal(wokenRequests.length,0,`silent 档不该叫醒前端，实际 ${wokenRequests.length} 次`);
  const beforeCount=frontRequests.length;
  child.stdin.write('那件事怎么样了？\n');
  await waitFor(()=>frontRequests.length>beforeCount,{what:'用户再说话之后前端要再发一次请求'});
  await sleep(500);
  const carried=frontRequests.slice(beforeCount).some(row=>row.body.includes('【后端任务】'));
  assert.ok(!carried,'silent 档只留台账，不该把通知塞进模型上下文');
  console.log('\n✔ 用例 silent：不叫醒、也不进上下文（只留台账）');
 }
 child.stdin.write('/exit\n');
 await sleep(800);
}catch(error){
 console.log('\n✘ 失败');
 console.log(error.message);
 try{child.stdin.write('/exit\n');}catch{}
 await sleep(500);
 process.exitCode=1;
}finally{
 try{child.kill();}catch{}
 await new Promise(r=>server.close(r));
}
