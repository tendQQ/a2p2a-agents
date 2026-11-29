import './host-peer-test-setup.mjs';
/**
 * outbox 幂等 + 片级不重复（不发真微信：只连本地假 iLink）。
 *
 * 用户实测（2026-10-17）：正在回微信时被打断，微信里连收多条重复内容。
 * 根因（同一轮被两个监听器各发一次）在核心里修；这里守的是**发货口自己那一层**：
 *   ① 同一条内容带同一个 id 重复入队 → 只发一次（多入队的直接丢掉，但要如实回报"我拦住了"）；
 *   ② 不同 id 的同文内容不能被吃掉（去重不能伤正常内容）；
 *   ③ 片级：一条内容切成 3 片时，任何一环抛错都不许把"已经发出去的片"再发一遍。
 *
 * ③ 的老行为（现在会失败的那种）：drain 的回调里一抛错，drainOutbox 就按"整条没发出去"
 * 把**整条**重排回队列 —— 已经发出去的第 1、2 片会在下一次 drain 里再发一遍。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// 分片长度必须在 import wechat.mjs **之前**定下来（CHUNK 是模块加载时算的）
process.env.SHEN_WECHAT_CHUNK='40';

const originalHome=process.env.HOME||process.env.USERPROFILE||'';
const tmpRoot=resolve(tmpdir()).toLowerCase();
const homeRoot=mkdtempSync(join(tmpdir(),'shen-wx-idem-'));
process.env.HOME=homeRoot;
process.env.USERPROFILE=homeRoot;
assert.ok(resolve(process.env.HOME).toLowerCase().startsWith(tmpRoot),`HOME 必须在临时目录里（实际 ${process.env.HOME}）`);
assert.ok(resolve(process.env.HOME).toLowerCase()!==resolve(originalHome||tmpdir()).toLowerCase(),'HOME 必须换成临时目录');
function newHome(name){
 const dir=join(homeRoot,name);
 mkdirSync(dir,{recursive:true});
 assert.ok(resolve(dir).toLowerCase().startsWith(tmpRoot),`测试 home 必须在临时目录里（实际 ${dir}）`);
 return dir;
}

const {queueOutbox,drainOutbox,outboxIdState,wechatDir,outboxStats,saveWechat,startWechatChannel,CHUNK}=
 await import('../plugins/connector-wechat/protocol.mjs');

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const outboxLines=home=>{
 const file=join(wechatDir(home),'outbox.ndjson');
 if(!existsSync(file))return [];
 return readFileSync(file,'utf8').split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line));
};

let failed=0;
const check=(label,ok,detail='')=>{
 if(ok){process.stdout.write(`  ✔ ${label}\n`);return;}
 failed++;
 process.stdout.write(`  ✘ ${label}${detail?`\n     ${detail}`:''}\n`);
};

const sent=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 res.writeHead(200,{'content-type':'application/json'});
 if(url.pathname.includes('sendmessage')){
  const payload=JSON.parse(body||'{}');
  sent.push({to:String(payload?.msg?.to_user_id||''),text:String(payload?.msg?.item_list?.[0]?.text_item?.text??'')});
  res.end(JSON.stringify({ret:0}));
  return;
 }
 if(url.pathname.includes('getupdates')){setTimeout(()=>{try{res.end(JSON.stringify({ret:0,errcode:0,get_updates_buf:'buf',msgs:[]}));}catch{}},120);return;}
 if(url.pathname.includes('getconfig')){res.end(JSON.stringify({ret:0,typing_ticket:'ticket-1'}));return;}
 res.end(JSON.stringify({ret:0}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}`;

try{
 // ── ① 同一个 id 重复入队：只留一条 ────────────────────────────────────────
 {
  const home=newHome('queue');
  const first=queueOutbox(home,{to:'u1',text:'同一件事',id:'k-1'});
  assert.equal(first.duplicate,undefined,'第一次入队不该是重复');
  const second=queueOutbox(home,{to:'u1',text:'同一件事',id:'k-1'});
  check('同 id 第二次入队被拦下（duplicate=true）',second.duplicate===true,JSON.stringify(second));
  const lines=outboxLines(home);
  check('队列里只有一条（没被追加第二份）',lines.length===1,JSON.stringify(lines));
  check('队列里的条目带着 id',lines[0]?.id==='k-1',JSON.stringify(lines[0]));

  // 发出去之后，同 id 再来一次也要拦住（不是"队列空了就再发一遍"）
  let drainedId='';
  const pass=await drainOutbox(home,async item=>{drainedId=item.id;return {sent:[item.text],failed:[]};});
  check('drain 把这条发出去了',pass.sent===1,JSON.stringify(pass));
  check('drain 拿到的条目带着 id',drainedId==='k-1',String(drainedId));
  check('发完之后队列是空的',outboxStats(home).count===0,JSON.stringify(outboxStats(home)));
  check('台账记成 sent',outboxIdState('k-1')==='sent',outboxIdState('k-1'));
  const third=queueOutbox(home,{to:'u1',text:'同一件事',id:'k-1'});
  check('发过之后同 id 再入队还是被拦（不会补发第二遍）',third.duplicate===true,JSON.stringify(third));
  check('队列里依旧没有它',outboxStats(home).count===0,JSON.stringify(outboxStats(home)));
  console.log('  ✓ 同 id 重复入队只发一次');
 }

 // ── ② 不同 id 的同文内容：不能吃掉（去重不许伤正常内容）────────────────────
 {
  const home=newHome('distinct');
  queueOutbox(home,{to:'u1',text:'同样的话',id:'a-1'});
  const again=queueOutbox(home,{to:'u1',text:'同样的话',id:'a-2'});
  check('不同 id 的同文内容照样入队',again.duplicate===undefined,JSON.stringify(again));
  const lines=outboxLines(home);
  check('两条都在队列里',lines.length===2,JSON.stringify(lines));
  const pass=await drainOutbox(home,async item=>({sent:[item.text],failed:[]}));
  check('两条都发出去了',pass.sent===2,JSON.stringify(pass));
  // 没有 id 的条目行为不变（谁都能入队，不去重）
  queueOutbox(home,{to:'u1',text:'不带 id'});
  queueOutbox(home,{to:'u1',text:'不带 id'});
  check('不带 id 的条目还是老行为（两条都进队列，不去重）',outboxStats(home).count===2,JSON.stringify(outboxStats(home)));
  await drainOutbox(home,async()=>true);
  console.log('  ✓ 去重只认 id，不吃正常内容');
 }

 // ── ③ 部分失败重排：id 跟着走，且重排不会被自己的幂等挡住 ─────────────────
 {
  const home=newHome('partial');
  queueOutbox(home,{to:'u1',text:'会一半失败',id:'p-1'});
  const first=await drainOutbox(home,async()=>({sent:['第一片'],failed:[{text:'第二片',error:'限流'}]}));
  check('第一条算失败（有一片没发出去）',first.failed===1,JSON.stringify(first));
  const lines=outboxLines(home);
  check('重排回队列的只有没发出去的那片',lines.length===1&&lines[0].text==='第二片',JSON.stringify(lines));
  check('重排保留了幂等键',lines[0]?.id==='p-1',JSON.stringify(lines[0]));
  const second=await drainOutbox(home,async()=>({sent:['x'],failed:[]}));
  check('重排的那片能发出去（没被自己的幂等挡住）',second.sent===1,JSON.stringify(second));
  console.log('  ✓ 部分失败只补没发出去的那片，幂等键一路带着');
 }

 // ── ④ 片级：一条内容切 3 片时，播报事件抛错不许让已发的片再发一遍 ──────────
 {
  assert.ok(CHUNK===40,`分片长度必须是 40（实际 ${CHUNK}）`);
  const home=newHome('chunked');
  saveWechat(home,{token:'tok',baseURL,accountId:'acc'});
  // 三片内容必须**各不相同**（同文内容本来就该各发一次，那是正常的，不是重复）
  const text='A'.repeat(40)+'B'.repeat(40)+'C'.repeat(40);   // 40 字一片 → 3 片
  queueOutbox(home,{to:'u-chunk',text,id:'c-1'});
  // 播报事件**故意抛错**：模拟"事件监听器自己坏了"（真实世界：前端/插件 emit 出错）
  const channel=startWechatChannel({home,
   onMessage:async()=> '',
   onEvent:event=>{if(event?.type==='wechat-outbox-sent')throw new Error('播报炸了');},
  });
  try{
   const end=Date.now()+8000;
   while(Date.now()<end&&sent.filter(row=>row.to==='u-chunk').length<3)await sleep(50);
   await sleep(1200);                            // 再等一会儿：老代码这时会重排+重发
  }finally{
   channel.stop();
   await channel.done();
  }
  const mine=sent.filter(row=>row.to==='u-chunk');
  const counts=new Map();
  for(const row of mine)counts.set(row.text,(counts.get(row.text)||0)+1);
  const repeated=[...counts.entries()].filter(([,count])=>count>1);
  check('三片各发了一次',mine.length===3&&new Set(mine.map(row=>row.text)).size===3,
   `实际 ${mine.length} 条：${JSON.stringify(mine.map(row=>row.text.length))}`);
  check('没有哪一片被发过两次（播报抛错不许变成整条重排）',repeated.length===0,JSON.stringify(repeated));
  check('队列最后是空的（没有幽灵条目一直重试）',outboxStats(home).count===0,JSON.stringify(outboxStats(home)));
  console.log('  ✓ 片级：播报抛错不会把已发的片再发一遍');
 }

 console.log('');
}finally{
 await new Promise(resolve=>server.close(resolve));
}

if(failed){
 process.stdout.write(`shen2 wechat outbox idempotency tests: FAILED（${failed}）\n`);
 process.exitCode=1;
}else{
 process.stdout.write('shen2 wechat outbox idempotency tests: OK（同 id 只发一次；片级不重发；正常内容不丢）\n');
}
setTimeout(()=>process.exit(process.exitCode||0),300).unref();
