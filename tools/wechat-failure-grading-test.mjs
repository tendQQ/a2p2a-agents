import './host-peer-test-setup.mjs';
/**
 * C4 入口失败分级的验收（真跑，不睡觉——等的是真实时间，不是假的）。
 *
 * 四条语义逐条验（用户口径 2026-11-01，一条都不许改）：
 *   ① 每条消息独立失败：批里一条坏，错误只记在**这一条**上，同批其它条照常走
 *   ② 连续 3 次才升级：单次失败只 warn（不报错给用户），连续第 3 次才升成通道级 error
 *   ③ 404 也重试：404 不当成"消息没了"丢掉（可能是权限丢了 / 游标失效），要重试
 *   ④ 连续一天读不到才丢弃：24 小时没有任何一次成功读取，才判定这条通道废了
 *
 * 假服务端完全照 iLink 的形状，只在这里造"坏"：坏监听器、坏 ret、HTTP 404。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,readFileSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {
 startWechatChannel,saveWechat,classifyReadFailure,channelHealthPath,readErrorsPath,DEAD_AFTER_MS,
}=await import('../plugins/connector-wechat/protocol.mjs');

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,{timeout=8000,step=40,label='条件'}={}){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await fn())return true;await wait(step);}
 throw new Error(`等待超时：${label}`);
}

// ── 假 iLink 服务端 ────────────────────────────────────────────────────────
const log={updates:0,sent:[],statuses:[]};
let deliver=[];              // 待推送的消息
let script=[];               // getupdates 的"剧本"：'ok' / {ret:-1} / {http:404} / {http:500}
let counter=0;
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const url=new URL(req.url,'http://x');
 const payload=body?JSON.parse(body):{};
 const json=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o));};
 if(url.pathname.endsWith('getupdates')){
  log.updates+=1;
  await wait(60);                       // 别让循环空转打满 CPU
  const step=script.length?script.shift():'ok';
  if(step&&step.http){
   // 非 JSON 的错误页（真实服务端 404 就这样）：httpJson 会带上 HTTP 状态码
   res.writeHead(step.http,{'content-type':'text/html; charset=utf-8'});
   res.end(`<html><body>${step.http} not found</body></html>`);
   log.statuses.push(step.http);
   return;
  }
  if(step&&step.ret!==undefined){json({ret:step.ret,errcode:step.errcode??step.ret});return;}
  const msgs=deliver.splice(0,deliver.length);
  return json({ret:0,errcode:0,get_updates_buf:`buf-${++counter}`,msgs});
 }
 if(url.pathname.endsWith('getconfig'))return json({ret:0,typing_ticket:'ticket-1'});
 if(url.pathname.endsWith('sendtyping'))return json({ret:0});
 if(url.pathname.endsWith('sendmessage')){
  log.sent.push({to:String(payload?.msg?.to_user_id||''),text:String(payload?.msg?.item_list?.[0]?.text_item?.text??'')});
  return json({ret:0});
 }
 return json({ret:0});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}`;

const homeRoot=mkdtempSync(join(tmpdir(),'shen-wx-grade-'));
function newHome(name){
 const dir=join(homeRoot,name);
 mkdirSync(dir,{recursive:true});
 saveWechat(dir,{token:'test-token',baseURL,accountId:`acct-${name}`});
 return dir;
}
const msg=(from,text,id)=>({...(id?{msg_id:id}:{}),from_user_id:from,context_token:`ctx-${from}`,
 item_list:[{type:1,text_item:{text}}]});
const readErrors=home=>{
 const file=readErrorsPath(home);
 if(!existsSync(file))return [];
 return readFileSync(file,'utf8').split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line));
};

try{
 // ══ ① 每条消息独立失败：一条坏不影响同批其它条 ═══════════════════════════
 {
  process.stdout.write('\n① 每条消息独立失败\n');
  const home=newHome('per-message');
  script=[];deliver=[];log.sent.length=0;log.updates=0;
  const events=[];
  let called=[];
  const channel=startWechatChannel({home,
   onMessage:async text=>{called.push(text);return `回：${text}`;},
   // 坏监听器：真实世界里通道的事件监听器就是会抛（插件 emit 出错 / 总线断了）。
   // 老代码没有 per-message 保护 —— 它会把**这一批剩下的消息**连同长轮询一起带走。
   onEvent:event=>{
    events.push(event);
    if(event?.type==='wechat-incoming'&&event.sender==='user-BAD')throw new Error('监听器炸了');
   },
  });
  try{
   deliver.push(msg('user-A','第一条'),msg('user-BAD','会炸的这条'),msg('user-C','第三条'));
   await until(()=>log.sent.some(row=>row.text==='回：第一条')&&log.sent.some(row=>row.text==='回：第三条'),
    {label:'同批里的好消息都有回复'});
   await wait(300);
   const sentTo=to=>log.sent.filter(row=>row.to===to).map(row=>row.text);
   check('同批其它消息照常处理（user-A 有回复）',sentTo('user-A').includes('回：第一条'),JSON.stringify(log.sent));
   check('同批其它消息照常处理（user-C 有回复）',sentTo('user-C').includes('回：第三条'),JSON.stringify(log.sent));
   check('坏的那条没有假装成功（user-BAD 没有任何回复）',sentTo('user-BAD').length===0,JSON.stringify(sentTo('user-BAD')));
   check('错误记在**这一条**上（wechat-message-failed 带 index/sender）',
    events.some(e=>e.type==='wechat-message-failed'&&e.sender==='user-BAD'&&e.index===1),
    JSON.stringify(events.filter(e=>e.type==='wechat-message-failed')));
   const health=channel.health();
   check('健康计数里 failedMessages=1',health.failedMessages===1,JSON.stringify(health));
   check('单条消息失败**不**升级成通道级 error',health.state!=='error'&&!events.some(e=>e.type==='wechat-error'),
    `state=${health.state} errors=${events.filter(e=>e.type==='wechat-error').length}`);
   check('长轮询没有因此停掉（还在继续读）',
    await (async()=>{const before=health.readCount;await until(()=>channel.health().readCount>before,{timeout:4000});return true;})(),
    `readCount=${channel.health().readCount}`);
   const rows=readErrors(home);
   check('坏消息落到了 read-errors.ndjson（人能直接打开看）',
    rows.some(row=>row.scope==='message'&&row.sender==='user-BAD'&&row.index===1),
    JSON.stringify(rows.slice(-3)));
  }finally{
   channel.stop();await channel.done();
  }
 }

 // ══ ② 连续 3 次才升级（单次只 warn）══════════════════════════════════════
 {
  process.stdout.write('\n② 连续 3 次才升级成通道级 error\n');
  const home=newHome('escalate');
  script=[];deliver=[];log.sent.length=0;
  const events=[];
  // 先来两次失败，再来成功：应该**一次 wechat-error 都没有**
  script.push({ret:-1},{ret:-1});
  const mild=startWechatChannel({home,onMessage:async()=>'',onEvent:event=>events.push(event)});
  try{
   await until(()=>events.filter(e=>e.type==='wechat-warn').length>=2,{label:'两次 warn'});
   await wait(400);
   check('前两次失败只发 warn（2 次）',events.filter(e=>e.type==='wechat-warn').length===2,
    JSON.stringify(events.filter(e=>e.type==='wechat-warn'||e.type==='wechat-error')));
   check('前两次失败**没有**通道级 error',events.filter(e=>e.type==='wechat-error').length===0,
    JSON.stringify(events.filter(e=>e.type==='wechat-error')));
   await until(()=>mild.health().state==='ok',{label:'恢复成 ok'});
   check('恢复之后健康状态回到 ok（连续失败清零）',mild.health().consecutiveFails===0,JSON.stringify(mild.health()));
  }finally{
   mild.stop();await mild.done();
  }

  // 再来一次：连续三次失败 → 第 3 次升级，只喊一次
  const home2=newHome('escalate3');
  script=[];deliver=[];log.sent.length=0;
  const events2=[];
  script.push({ret:-1},{ret:-1},{ret:-1});
  let escalated=null;
  const hard=startWechatChannel({home:home2,onMessage:async()=>'',onEvent:event=>{
   events2.push(event);
   if(event.type==='wechat-error')escalated=event;
  }});
  try{
   await until(()=>Boolean(escalated),{timeout:20000,label:'连续第 3 次失败 → 升级'});
   check('连续第 3 次失败才出现通道级 error',Boolean(escalated),JSON.stringify(events2.map(e=>e.type)));
   check('升级事件里写清是第几次（fails=3）',Number(escalated?.fails)===3,JSON.stringify(escalated));
   check('升级事件里带可读的原因',String(escalated?.message||'').length>0,JSON.stringify(escalated));
   check('健康状态变成 error',hard.health().state==='error',JSON.stringify(hard.health()));
   await until(()=>events2.some(e=>e.type==='wechat-recovered'),{timeout:20000,label:'恢复事件'});
   check('恢复后发一次 wechat-recovered',events2.filter(e=>e.type==='wechat-recovered').length===1,
    JSON.stringify(events2.filter(e=>e.type==='wechat-recovered')));
   check('恢复后健康状态回到 ok',hard.health().state==='ok'&&hard.health().consecutiveFails===0,
    JSON.stringify(hard.health()));
  }finally{
   hard.stop();await hard.done();
  }
 }

 // ══ ③ 404 也重试（不许当成"消息没了"丢掉）═════════════════════════════════
 {
  process.stdout.write('\n③ 404 也重试\n');
  const info=classifyReadFailure({status:404});
  check('404 的判定是 retryable=true（不是"再试也没用"）',info.retryable===true,JSON.stringify(info));
  check('404 单独一个 kind（一眼看得出"这是找不着，不是没了"）',info.kind==='not-found',JSON.stringify(info));

  const home=newHome('retry404');
  script=[];deliver=[];log.sent.length=0;log.updates=0;log.statuses.length=0;
  const events=[];
  script.push({http:404},{http:404});     // 两次 404，然后正常
  const channel=startWechatChannel({home,onMessage:async text=>`回：${text}`,onEvent:event=>events.push(event)});
  try{
   deliver.push(msg('user-404','404 之后这条必须还在'));
   await until(()=>log.sent.some(row=>row.text==='回：404 之后这条必须还在'),{timeout:20000,label:'404 之后消息仍被处理'});
   check('404 之后没有放弃读：消息照常收到并回复',
    log.sent.some(row=>row.text==='回：404 之后这条必须还在'),JSON.stringify(log.sent));
   check('真的重试了（getupdates 至少 3 次：两次 404 + 一次成功）',log.updates>=3,`updates=${log.updates}`);
   check('两次 404 只算 warn，没有升级成通道级 error',events.filter(e=>e.type==='wechat-error').length===0,
    JSON.stringify(events.filter(e=>e.type==='wechat-error')));
   const rows=readErrors(home).filter(row=>row.scope==='read');
   check('404 记在读失败台账里，带 status=404 且 retryable=true',
    rows.some(row=>row.status===404&&row.retryable===true),JSON.stringify(rows));
  }finally{
   channel.stop();await channel.done();
  }
 }

 // ══ ④ 连续一天读不到才丢弃 ═══════════════════════════════════════════════
 {
  process.stdout.write('\n④ 连续一天读不到才判定通道废了\n');
  check('默认阈值就是 24 小时',DEAD_AFTER_MS===24*60*60*1000,String(DEAD_AFTER_MS));

  // ④a 刚失败过一会儿：不许判死
  {
   const home=newHome('notyet');
   mkdirSync(join(home,'wechat'),{recursive:true});
   writeFileSync(channelHealthPath(home),JSON.stringify({state:'ok',lastReadAt:Date.now()-60*60*1000,fails:2}),'utf8');
   script=[];deliver=[];log.updates=0;
   const early=startWechatChannel({home,onMessage:async()=>''});
   try{
    await until(()=>log.updates>=2,{label:'早期还在正常读'});
    check('只断了一小时：不判死（还在继续读）',early.health().dead===false&&log.updates>=2,
     `dead=${early.health().dead} updates=${log.updates}`);
   }finally{
    early.stop();await early.done();
   }
  }

  // ④b 落盘里已经是「25 小时前成功过一次」，而且服务端仍然不通：启动后**试一次**就该判死
  {
   const home=newHome('dead');
   mkdirSync(join(home,'wechat'),{recursive:true});
   const staleAt=Date.now()-25*60*60*1000;
   writeFileSync(channelHealthPath(home),JSON.stringify({state:'ok',lastReadAt:staleAt,fails:7}),'utf8');
   script=[];deliver=[];log.updates=0;
   // 服务端一直坏（HTTP 500）：这样「读一次」必然失败，判死才有意义
   for(let i=0;i<30;i++)script.push({http:500});
   const events=[];
   const dead=startWechatChannel({home,onMessage:async()=>'',onEvent:event=>events.push(event)});
   try{
    await until(()=>events.some(e=>e.type==='wechat-channel-dead'),{timeout:15000,label:'判死事件'});
    check('连续 24 小时没读到 → 发 wechat-channel-dead',events.some(e=>e.type==='wechat-channel-dead'),
     JSON.stringify(events.map(e=>e.type)));
    const health=dead.health();
    check('健康状态是 dead，且说清多久没读到',health.dead===true&&health.state==='dead'&&health.silentForMs>=DEAD_AFTER_MS-5000,
     JSON.stringify(health));
    // ★ 判死不是「一次都不试」：本次启动先真读一次（不试的话废了就永远废了），
    //   试完还不通就不再空转打接口。
    check('判死前只试了一次、之后不再空转打接口',log.updates<=1,'updates='+log.updates);
    await dead.done();
    const saved=JSON.parse(readFileSync(channelHealthPath(home),'utf8'));
    check('判定结果落盘（重启后仍然知道这条通道废过）',saved.state==='dead',JSON.stringify(saved));
    check('落盘里记着「最后一次成功读取」的时间',Number(saved.lastReadAt)===staleAt,JSON.stringify(saved));
   }finally{
    dead.stop();await dead.done();
   }
  }

  // ④c 判死不是终审：盘上写着废了，但重启后读通了 → 必须活过来（别让用户重启一百次都没用）
  {
   const home=newHome('revive');
   mkdirSync(join(home,'wechat'),{recursive:true});
   const staleAt=Date.now()-25*60*60*1000;
   writeFileSync(channelHealthPath(home),JSON.stringify({state:'dead',lastReadAt:staleAt,fails:9}),'utf8');
   script=[];deliver=[];log.updates=0;
   const events=[];
   const revived=startWechatChannel({home,onMessage:async()=>'',onEvent:event=>events.push(event)});
   try{
    await until(()=>log.updates>=1,{label:'重启后的第一次读'});
    await wait(300);
    check('盘上写着废了，重启后仍会去读（不试就永远废了）',log.updates>=1,'updates='+log.updates);
    check('读通之后 dead 被清掉、状态回到 ok',revived.health().dead===false&&revived.health().state==='ok',
     JSON.stringify(revived.health()));
    check('读通之后不再发判死事件',!events.some(e=>e.type==='wechat-channel-dead'),
     JSON.stringify(events.map(e=>e.type)));
    const saved=JSON.parse(readFileSync(channelHealthPath(home),'utf8'));
    check('落盘状态也改回 ok',saved.state==='ok',JSON.stringify(saved));
   }finally{
    revived.stop();await revived.done();
   }
  }
 }
}finally{
 await new Promise(resolve=>server.close(resolve));
}

if(fail.length){
 process.stdout.write(`\nshen wechat failure grading tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat failure grading tests: OK（每条独立失败 / 连续 3 次才升级 / 404 也重试 / 一天才判死）\n');
