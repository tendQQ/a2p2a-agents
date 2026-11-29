import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,readFileSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const {
 startWechatChannel,saveWechat,loadWechat,CHUNK,ERR_EXPIRY,STOP_WORDS,
 queueOutbox,drainOutbox,getOwner,saveOwner,requestStop,clearStop,isStopRequested,
 loadSync,wechatDir,
}=await import('../plugins/connector-wechat/protocol.mjs');

// ── 安全绳：整个测试只准在临时目录里操作 ────────────────────────────────────
const originalHome=process.env.HOME||process.env.USERPROFILE||'';
const tmpRoot=resolve(tmpdir()).toLowerCase();
const homeRoot=mkdtempSync(join(tmpdir(),'shen-wx-port-'));
process.env.HOME=homeRoot;
process.env.USERPROFILE=homeRoot;
assert.ok(resolve(process.env.HOME).toLowerCase().startsWith(tmpRoot),`HOME 必须在临时目录里（实际 ${process.env.HOME}）`);
assert.ok(resolve(process.env.HOME).toLowerCase()!==resolve(originalHome||tmpdir()).toLowerCase(),'HOME 必须被换成临时目录，不能是真实用户目录');
function newHome(name){
 const dir=join(homeRoot,name);
 mkdirSync(dir,{recursive:true});
 const full=resolve(dir).toLowerCase();
 assert.ok(full.startsWith(tmpRoot),`测试 home 必须在临时目录里（实际 ${full}）`);
 // 真实用户目录（~/.shen、~/wechat.json）绝不能被碰到；Windows 上 tmpdir 自己就在
 // 用户目录下面，所以只排除「等于真实 home」或「在真实 home 下但不是临时目录」两种情况。
 if(originalHome){
  const real=resolve(originalHome).toLowerCase();
  const insideTemp=tmpRoot.startsWith(real);   // 临时目录本身就在用户目录下（Windows 常见）
  if(!insideTemp)assert.ok(!full.startsWith(real),`测试不能写真实用户目录（实际 ${full}）`);
 }
 return dir;
}

// ── 假 iLink 服务端 ─────────────────────────────────────────────────────────
const log={updates:[],sent:[],typing:[],getconfig:0,headers:[]};
let deliver=[];         // 待推送的收消息
let counter=0;          // get_updates_buf 序号
let forcedErrors=0;     // 让 getupdates 连续返回错误（测退避）
let sendDelayMs=0;      // 让 sendmessage 卡住（测"发送卡住不堵收消息"）
let failWhenText='';    // 让含这个字样的那条消息被拒（测"部分失败只补那一片"）

const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const url=new URL(req.url,'http://x');
 const payload=body?JSON.parse(body):{};
 const json=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o));};
 log.headers.push({authorizationtype:req.headers.authorizationtype,'ilink-app-id':req.headers['ilink-app-id'],authorization:req.headers.authorization});
 if(url.pathname.endsWith('getupdates')){
  log.updates.push({buf:payload.get_updates_buf??null,at:Date.now()});
  if(req.headers.authorization!=='Bearer test-token')return json({ret:0,errcode:ERR_EXPIRY});
  if(forcedErrors>0){forcedErrors--;return json({ret:-1,errcode:-1});}
  const msgs=deliver.splice(0,deliver.length);
  return json({ret:0,errcode:0,get_updates_buf:`buf-${++counter}`,msgs});
 }
 if(url.pathname.endsWith('getconfig')){log.getconfig++;return json({ret:0,typing_ticket:'ticket-1'});}
 if(url.pathname.endsWith('sendtyping')){log.typing.push(payload);return json({ret:0});}
 if(url.pathname.endsWith('sendmessage')){
  // 可选的"发送卡住"：用来验证它不会把收消息堵死
  if(sendDelayMs)await new Promise(r=>setTimeout(r,sendDelayMs));
  const text=String(payload?.msg?.item_list?.[0]?.text_item?.text??'');
  // 可选的"含这个字样的一律被拒"：用来验证部分失败只补没发出去的那片
  if(failWhenText&&text.includes(failWhenText))return json({ret:-2,errcode:-2});
  log.sent.push(payload.msg);return json({ret:0});
 }
 return json({ret:0});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}`;

const msg=(from,text)=>({from_user_id:from,context_token:`ctx-${from}`,item_list:[{type:1,text_item:{text}}]});
const textOf=m=>String(m?.item_list?.[0]?.text_item?.text??'');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,{timeout=5000,step=50,label='条件'}={}){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await fn())return true;await wait(step);}
 throw new Error(`等待超时：${label}`);
}
function setup(home,name='acct-1'){
 saveWechat(home,{token:'test-token',baseURL,accountId:name});
 assert.equal(loadWechat(home).accountId,name,'配置必须能存能读');
}
async function withChannel(home,{onMessage=async()=>'',onInterrupt=()=>{},run}){
 const channel=startWechatChannel({home,onMessage,onInterrupt,onEvent:()=>{}});
 try{return await run(channel);}
 finally{channel.stop();await channel.done();}
}

let failed=0;
try{
 // ── 1. 游标持久化：重启后从上次的 buf 继续 ────────────────────────────────
 {
  const home=newHome('cursor');
  setup(home);
  assert.equal(loadSync(home),'','新 home 一开始不该有游标');
  await withChannel(home,{run:async()=>{
   await until(()=>log.updates.length>=1,{label:'第一次 getupdates'});
  }});
  const syncFile=join(wechatDir(home),'sync.json');
  assert.ok(existsSync(syncFile),`游标必须落盘到 ${syncFile}`);
  const saved=JSON.parse(readFileSync(syncFile,'utf8'));
  assert.match(String(saved.buf),/^buf-\d+$/,`sync.json 里必须是 get_updates_buf（实际 ${saved.buf}）`);
  assert.equal(loadSync(home),saved.buf,'loadSync 必须读回同一个游标');

  const before=log.updates.length;
  await withChannel(home,{run:async()=>{
   await until(()=>log.updates.length>before,{label:'重启后的 getupdates'});
  }});
  assert.equal(log.updates[before].buf,saved.buf,`重启后 getupdates 必须带上次保存的游标（期望 ${saved.buf}，实际 ${log.updates[before].buf}）`);
  console.log('  ✓ 游标持久化');
 }

 // ── 2. owner / outbox / stop / 单连接器判重 ──────────────────────────────
 {
  const home=newHome('flow');
  setup(home);
  let interrupts=0,called=0;
  await withChannel(home,{onInterrupt:()=>{interrupts++;},onMessage:async text=>{called++;return `回：${text}`;},run:async channel=>{
   // 第二个连接器必须被拒绝，且第一个不受影响
   assert.throws(()=>startWechatChannel({home,onMessage:async()=>''}),/连接器/,'同目录第二个连接器必须被拒绝');
   assert.match(
    (()=>{try{startWechatChannel({home,onMessage:async()=>''});}catch(error){return String(error.message);}return '';})(),
    /只允许一个|只能起一个|已经在跑/,
    '拒绝原因要说清楚是连接器判重',
   );
   assert.equal(existsSync(join(wechatDir(home),'.pid')),true,'运行时必须有 .pid');

   // owner：记住最后给我发消息的人
   deliver.push(msg('user-a','你好'));
   await until(()=>getOwner(home)==='user-a',{label:'owner 落盘'});
   assert.equal(getOwner(home),'user-a','getOwner 必须返回最后发消息的人');
   await until(()=>log.sent.some(m=>textOf(m)==='回：你好'),{label:'普通消息回复'});

   // 被拒绝之后第一个连接器仍然正常工作
   deliver.push(msg('user-a','还在吗'));
   await until(()=>log.sent.some(m=>textOf(m)==='回：还在吗'),{label:'判重被拒后第一个连接器仍要工作'});
   console.log('  ✓ 单连接器判重 + 第一个仍工作');

   // outbox：省略 to → 用 owner
   queueOutbox(home,{text:'主动一句'});
   await until(()=>log.sent.some(m=>textOf(m)==='主动一句'),{label:'outbox 被通道发出去'});
   const sentOne=log.sent.filter(m=>textOf(m)==='主动一句');
   assert.equal(sentOne[0].to_user_id,'user-a','outbox 省略 to 时必须用 owner');
   assert.equal(sentOne.length,1,'outbox 发了就不能重复发');
   await wait(900);
   assert.equal(log.sent.filter(m=>textOf(m)==='主动一句').length,1,'已发送的 outbox 不能重复发');
   assert.equal(readFileSync(join(wechatDir(home),'outbox.ndjson'),'utf8').trim(),'','发完必须删掉已发送行');

   // outbox：显式 to
   queueOutbox(home,{to:'user-b',text:'给 B 的'});
   await until(()=>log.sent.some(m=>textOf(m)==='给 B 的'),{label:'指定 to 的 outbox'});
   assert.equal(log.sent.filter(m=>textOf(m)==='给 B 的')[0].to_user_id,'user-b','显式 to 必须生效');
   console.log('  ✓ owner 记忆 + outbox 主动发送');

   // stop 机制：requestStop → 下一轮 onInterrupt + 清标志
   assert.equal(isStopRequested(home),false,'默认没有叫停标记');
   const beforeInterrupts=interrupts;
   assert.equal(requestStop(home,'测试叫停'),true);
   assert.equal(isStopRequested(home),true,'requestStop 之后必须读到标记');
   await until(()=>interrupts>beforeInterrupts,{label:'stop → onInterrupt'});
   await until(()=>isStopRequested(home)===false,{label:'stop 标志被清掉'});
   assert.equal(called,2,'stop 不产生额外的 onMessage 调用');
   console.log('  ✓ stop 机制（onInterrupt + 清标志）');
  }});

  // clearStop：无通道也要能用
  requestStop(home,'手测');
  assert.equal(isStopRequested(home),true);
  assert.equal(clearStop(home),true);
  assert.equal(isStopRequested(home),false,'clearStop 必须清掉标记');
  assert.equal(clearStop(home),false,'重复 clear 返回 false，但不该抛错');

  // 通道停了之后 .pid 必须被清掉，否则下一个连接器永远起不来
  assert.equal(existsSync(join(wechatDir(home),'.pid')),false,'stop 之后必须清掉 .pid');
  // 停了之后同一目录可以再起（不是永久占坑）
  const beforeRestart=log.updates.length;
  await withChannel(home,{run:async()=>{await until(()=>log.updates.length>beforeRestart,{label:'重新启动后仍能长轮询'});}});
  console.log('  ✓ .pid 释放');
 }

 // ── 3. 「停止」不交给 onMessage ──────────────────────────────────────────
 {
  const home=newHome('stopword');
  setup(home);
  assert.ok(STOP_WORDS.has('停止')&&STOP_WORDS.has('打断')&&STOP_WORDS.has('stop'),'STOP_WORDS 必须含 停止/打断/stop');
  // /stop 是**斜杠命令**（走 handleCommand：打断当前回合 + 取消在跑的后端任务），
  // 不能留在这条"叫停标记"的短路上，否则后半截永远跑不到。
  assert.ok(!STOP_WORDS.has('/stop')&&!STOP_WORDS.has('/停'),'斜杠 /stop 必须交给命令层，不能被叫停短路截走');
  let called=0,interrupts=0;
  await withChannel(home,{onMessage:async()=>{called++;return '不该看到我';},onInterrupt:()=>{interrupts++;},run:async()=>{
   deliver.push(msg('user-s','停止'));
   await until(()=>log.sent.some(m=>m.to_user_id==='user-s'),{label:'停止的确认回复'});
   await wait(300);
   assert.equal(called,0,'收到「停止」不能调用 onMessage');
   assert.ok(!log.sent.some(m=>textOf(m)==='不该看到我'),'收到「停止」不能把任务交给模型');
   await until(()=>interrupts>=1,{label:'停止 → onInterrupt'});
   await until(()=>isStopRequested(home)===false,{label:'停止标志被清掉'});
   console.log('  ✓ STOP_WORDS 叫停');
  }});
 }

 // ── 4. /status 直接回状态，不交给 onMessage ──────────────────────────────
 {
  const home=newHome('status');
  setup(home,'acct-status');
  let called=0;
  await withChannel(home,{onMessage:async()=>{called++;return '不该看到我';},run:async()=>{
   const before=log.sent.length;
   deliver.push(msg('user-q','/status'));
   await until(()=>log.sent.length>before,{label:'/status 回复'});
   await wait(300);
   assert.equal(called,0,'/status 不能调用 onMessage');
   const reply=log.sent[before];
   assert.equal(reply.to_user_id,'user-q','状态要回给提问的人');
   const text=textOf(reply);
   assert.ok(text.trim().length>0,'状态文本不能是空');
   assert.ok(text.includes('acct-status'),`状态文本要带账号（实际 ${JSON.stringify(text.slice(0,80))}）`);
   assert.ok(/轮询/.test(text),'状态文本要带轮询次数');

   const before2=log.sent.length;
   deliver.push(msg('user-q','/状态'));
   await until(()=>log.sent.length>before2,{label:'/状态 回复'});
   assert.equal(called,0,'/状态 不能调用 onMessage');
   console.log('  ✓ /status 与 /状态');
  }});
 }

 // ── 5. 原有行为：票据只换一次 / 分片 / 非字符串报错 ──────────────────────
 {
  const home=newHome('typing');
  setup(home);
  const before=log.getconfig;
  await withChannel(home,{onMessage:async text=>`回 ${text}`,run:async()=>{
   deliver.push(msg('user-t','一'));
   await until(()=>log.sent.some(m=>textOf(m)==='回 一'),{label:'第一条回复'});
   deliver.push(msg('user-t','二'));
   await until(()=>log.sent.some(m=>textOf(m)==='回 二'),{label:'第二条回复'});
  }});
  assert.equal(log.getconfig-before,1,`同一实例同一用户只该换一次 typing 票据（实际 ${log.getconfig-before} 次）`);
  assert.ok(log.typing.length>=1,'必须发过「正在输入」');
  console.log('  ✓ typing 票据只换一次');
 }
 {
  const home=newHome('chunk');
  setup(home);
  const body='字'.repeat(CHUNK+50);
  await withChannel(home,{onMessage:async()=>body,run:async()=>{
   deliver.push(msg('user-chunk','长'));
   await until(()=>log.sent.filter(m=>m.to_user_id==='user-chunk').length>=2,{label:'分片发送',timeout:6000});
  }});
  const parts=log.sent.filter(m=>m.to_user_id==='user-chunk').map(textOf);
  assert.equal(parts.length,2,`超过 ${CHUNK} 字必须切两片（实际 ${parts.length}）`);
  assert.equal(parts[0].length,CHUNK,`第一片必须是 ${CHUNK}`);
  assert.equal(parts[1].length,50,'第二片是剩下的');
  console.log(`  ✓ ${CHUNK} 分片`);
 }
 {
  const home=newHome('nonstring');
  setup(home);
  await withChannel(home,{onMessage:async()=>({bad:true}),run:async()=>{
   deliver.push(msg('user-x','对象'));
   await until(()=>log.sent.some(m=>m.to_user_id==='user-x'),{label:'非字符串回复要报错'});
  }});
  const texts=log.sent.filter(m=>m.to_user_id==='user-x').map(textOf);
  assert.ok(texts.some(t=>/必须是字符串/.test(t)),`非字符串回复必须报错（实际 ${JSON.stringify(texts)}）`);
  assert.ok(!texts.some(t=>t.trim()==='[object Object]'),'绝不能把 [object Object] 原样发出去');
  console.log('  ✓ 非字符串回复报错');
 }

 // ── 6. 长轮询错误退避：前两次 ~2s，连续第 3 次后 ~5s ─────────────────────
 {
  const home=newHome('backoff');
  setup(home);
  forcedErrors=3;
  const start=log.updates.length;
  await withChannel(home,{run:async()=>{
   await until(()=>log.updates.length>=start+4,{timeout:20000,label:'退避期间 4 次请求'});
  }});
  const t=[0,1,2,3].map(i=>log.updates[start+i].at);
  const gap=(a,b)=>t[b]-t[a];
  assert.ok(gap(0,1)>=1500&&gap(0,1)<=3500,`前两次失败间隔应约 2 秒（实际 ${gap(0,1)}ms）`);
  assert.ok(gap(1,2)>=1500&&gap(1,2)<=3500,`第二次失败后间隔应约 2 秒（实际 ${gap(1,2)}ms）`);
  assert.ok(gap(2,3)>=4200,`连续失败 3 次后间隔应约 5 秒（实际 ${gap(2,3)}ms）`);
  console.log('  ✓ 轮询错误退避 2s/5s');
 }

 // ── 7. 落盘层的独立语义 ─────────────────────────────────────────────────
 {
  const home=newHome('store');
  // 没有 owner 又没有 to 的条目：永久发不出去，认领后丢弃（照 deep 的口径）
  queueOutbox(home,{text:'没有收件人'});
  const dropped=await drainOutbox(home);
  assert.equal(dropped.items.length,0,'缺 to 且没有 owner 的条目必须丢弃，不能卡住队列');
  // 有 to 的：drainOutbox 不带 send 时只认领
  queueOutbox(home,{to:'user-z',text:'claim 我'});
  const claimed=await drainOutbox(home);
  assert.equal(claimed.items.length,1,'drainOutbox 必须认领条目');
  assert.equal(claimed.items[0].to,'user-z');
  assert.equal(claimed.items[0].text,'claim 我');
  const again=await drainOutbox(home);
  assert.equal(again.items.length,0,'认领过的条目不能重复返回');
  // to 省略 → owner 兜底
  saveOwner(home,'user-owner');
  assert.equal(getOwner(home),'user-owner');
  queueOutbox(home,{text:'给 owner'});
  const withOwner=await drainOutbox(home);
  assert.equal(withOwner.items.length,1);
  assert.equal(withOwner.items[0].to,'user-owner','to 省略时必须用 owner');
  // 坏行不能卡住整个队列
  writeFileSync(join(wechatDir(home),'outbox.ndjson'),'{这不是 JSON\n'+JSON.stringify({to:'user-z',text:'好的'})+'\n');
  const mixed=await drainOutbox(home);
  assert.equal(mixed.items.length,1,'坏行必须跳过，后面的正常条目要留下');
  assert.equal(mixed.items[0].text,'好的');
  // 发失败的要写回队列下次再试；发成功的不能重复
  queueOutbox(home,{to:'user-z',text:'会失败'});
  queueOutbox(home,{to:'user-z',text:'会成功'});
  const firstPass=await drainOutbox(home,async item=>item.text!=='会失败');
  assert.equal(firstPass.sent,1,'成功的算 sent');
  assert.equal(firstPass.failed,1,'失败的算 failed');
  const rawLines=readFileSync(join(wechatDir(home),'outbox.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
  assert.equal(rawLines.length,1,'失败的要写回队列下次再试');
  assert.equal(rawLines[0].text,'会失败');
  assert.ok(!rawLines.some(i=>i.text==='会成功'),'成功的绝不能重复');
  const secondPass=await drainOutbox(home,async()=>true);
  assert.equal(secondPass.items.length,1,'重试要把失败那条发出去');
  assert.equal(secondPass.sent,1);
  assert.equal(secondPass.failed,0);
  assert.equal((await drainOutbox(home)).items.length,0,'全部发成功后队列要空');
  console.log('  ✓ 落盘层：owner / outbox 认领与重试');
 }

 // ── 主动发送卡住时，**收消息不能被它堵死**（用户实测："微信通道卡死了"）─────────
 // 原来 drain 是 await 在长轮询**前面**的：一条卡住的消息最多能占几分钟
 // （每片 3 次重试 × 15 秒超时），那期间连消息都收不到。
 {
  const home=newHome('nonblock');
  setup(home);
  sendDelayMs=1500;                                    // 让 sendmessage 卡住 1.5 秒
  queueOutbox(home,{to:'user-hold',text:'卡住的主动消息'});
  let incomingAt=0;
  const started=Date.now();
  await withChannel(home,{onMessage:async()=>{incomingAt=Date.now();return '在';},run:async()=>{
   deliver.push(msg('user-hold','在吗'));
   // 收消息必须**很快**被处理，不能被那条卡住的主动发送堵在后面
   await until(()=>incomingAt>0,{timeout:800,label:'卡住的发送不该堵住收消息'});
  }});
  const waited=incomingAt-started;
  sendDelayMs=0;
  await wait(1700);                                    // 等那条卡住的请求自己收尾，别拖着假服务关闭
  assert.ok(waited<800,`收消息只该等几十毫秒，实际等了 ${waited}ms —— 说明 drain 把轮询堵住了`);
  console.log(`  ✓ 主动发送卡住不堵收消息（${waited}ms 内就收到了）`);
 }

 // ── 部分失败：只有没发出去的那片进队列，已发出的绝不重发 ────────────────────
 // 这是"B"方案的端到端验收：3 片里中间那片被拒，第 1、3 片不能重发，第 2 片不能丢。
 {
  const home=newHome('partial');
  setup(home);
  failWhenText='FAILME';
  // 一条会被切成 3 片的长回复，把标记放在**中间那片**
  const reply='A'.repeat(CHUNK)+'FAILME'+'B'.repeat(CHUNK);
  const readOutbox=()=>{
   const raw=existsSync(join(wechatDir(home),'outbox.ndjson'))?readFileSync(join(wechatDir(home),'outbox.ndjson'),'utf8'):'';
   return raw.trim()?raw.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)):[];
  };
  let queued=null;
  await withChannel(home,{onMessage:async()=>reply,run:async()=>{
   deliver.push(msg('user-part','长回复'));
   // 在"刚被写回队列"的那一刻抓下来：drain 随后会认领它，文件会短暂变空
   await until(()=>{const items=readOutbox();if(items.length){queued=items;return true;}return false;},
    {timeout:20000,label:'没发出去的那片要进队列'});
  }});
  const sentTexts=log.sent.filter(m=>m.to_user_id==='user-part').map(textOf);
  assert.equal(sentTexts.length,2,`三片里只该有 2 片发出去（实际 ${sentTexts.length}）`);
  assert.ok(sentTexts.every(t=>!t.includes('FAILME')),'被拒的那片不能算发出去');
  assert.equal(sentTexts[0].length,CHUNK,'第 1 片是完整的（没被重发或截断）');
  assert.equal(sentTexts[1].length,6,'第 3 片是最后那 6 个字');
  assert.equal(queued.length,1,`队列里只该剩那一片（实际 ${queued.length}）`);
  assert.ok(queued[0].text.includes('FAILME'),'留在队列里的必须正好是被拒的那片');
  assert.equal(queued[0].to,'user-part','收件人要保住');
  failWhenText='';
  console.log(`  ✓ 部分失败只补没发出去的那片（发出 2 片 / 队列留 1 片）`);
 }

 // 协议头（照 wx.py）
 const header=log.headers.find(h=>h.authorization);
 assert.ok(header,'必须发过带 Authorization 的请求');
 assert.equal(header.authorizationtype,'ilink_bot_token','必须带 AuthorizationType');
 assert.equal(header['ilink-app-id'],'bot','必须带 iLink-App-Id');
 assert.equal(header.authorization,'Bearer test-token','必须带 Bearer token');

 console.log('shen wechat port tests: OK');
}catch(error){
 failed=1;
 console.error('shen wechat port tests: FAILED');
 console.error(error?.stack||String(error));
}finally{
 await new Promise(r=>server.close(r));
}
// 不用 process.exit：stdout 走管道时可能被截断。留一个兜底定时器，防止有句柄没关掉。
process.exitCode=failed;
setTimeout(()=>process.exit(failed),500).unref();