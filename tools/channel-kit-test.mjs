/**
 * C3 通道骨架的验收：**同一个骨架，换一个通道实现照样跑通**。
 *
 * 判断标准是任务书给的那条：抽完之后，写一个新的假通道（二十行内存实现）
 * 能复用同一套骨架跑通，就证明抽对了。所以这份测试**完全不 import 微信**，
 * 只用 src/channel-kit.mjs + 下面那个二十行的内存通道。
 *
 * 顺带把骨架里的四条语义（C4 抽出来的那四条）在**非微信**的通道上再验一遍：
 * 每条独立失败 / 连续 3 次才升级 / 404 也重试 / 一天判死。
 * 时钟是注入的假时钟（骨架允许 now/sleep 注入），所以这份测试不睡觉。
 */
import assert from 'node:assert/strict';
import {createChannelSkeleton,classifyReadFailure,FAIL_ESCALATE_AFTER,DEAD_AFTER_MS} from '../src/channel-kit.mjs';

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}
/** 让出事件循环（骨架的循环是 Promise 链，用真实定时器推进它）。 */
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function until(fn,{timeout=3000,label='条件'}={}){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await fn())return true;await tick();}
 throw new Error(`等待超时：${label}`);
}

// ══════════════════════════════════════════════════════════════════════════
// 那个"二十行的假通道"：只有读一批 / 游标 / 处理一条 / 发送，别的什么都没有。
// 它能跑通 = 骨架真的可复用（不是只有微信能跑）。
// ══════════════════════════════════════════════════════════════════════════
function memoryChannel(){
 const inbox=[],sent=[],handled=[];
 let cursor='0',fails=0,failWith=null;
 return {
  inbox,sent,handled,
  push:(id,text)=>inbox.push({id,text}),
  breakIt:(count,error)=>{fails=count;failWith=error;},
  loadCursor:()=>cursor,
  saveCursor:next=>{cursor=String(next);},
  read:async({cursor:from})=>{
   if(fails>0){fails-=1;throw failWith;}
   const messages=inbox.splice(0,inbox.length);
   // 真实通道的 read 一定在等网络；这里没有网络，就让出一拍，别把事件循环饿死
   if(!messages.length)await new Promise(resolve=>setTimeout(resolve,0));
   return {cursor:String(Number(from)+1),messages};
  },
  handle:async(message,ctx)=>{
   if(String(message.text).startsWith('炸'))throw new Error(`这条处理不了：${message.text}`);
   handled.push(message);
   await ctx.send(message.id,`收到 ${message.text}`);
  },
  send:async(to,text)=>{sent.push({to,text});},
  cursorNow:()=>cursor,
 };
}

/** 用假时钟建一个骨架（now/sleep 注入 → 不睡觉）。 */
function makeRunner(channel,{clock,events,deadAfterMs=DEAD_AFTER_MS,escalateAfter=FAIL_ESCALATE_AFTER}={}){
 const runner=createChannelSkeleton({
  id:'memory',
  now:()=>clock.t,
  sleep:async ms=>{clock.t+=ms;},
  loadCursor:channel.loadCursor,
  saveCursor:channel.saveCursor,
  read:channel.read,
  handle:(message,ctx)=>channel.handle(message,ctx),
  idOf:message=>String(message?.id||''),
  send:(to,text)=>channel.send(to,text),
  onEvent:event=>events.push(event),
  onFailure:()=>{},
  deadAfterMs,
  escalateAfter,
 });
 return runner;
}

// ① 骨架能复用：换一个通道实现，游标 / 处理 / 发送全跑通
{
 process.stdout.write('\n① 二十行假通道复用同一套骨架\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 channel.push('m-1','一');channel.push('m-2','二');channel.push('m-3','三');
 const runner=makeRunner(channel,{clock,events});
 const started=runner.start();
 try{
  await until(()=>channel.handled.length===3,{label:'三条消息都被处理'});
  runner.stop();await started;
  check('假通道的三条消息都被处理（handle 被调用）',channel.handled.length===3,
   JSON.stringify(channel.handled));
  check('ctx.send 走的是通道自己的 send（三条回复）',channel.sent.length===3,JSON.stringify(channel.sent));
  check('游标被 ack 落到实现里（>0）',Number(channel.cursorNow())>0,`cursor=${channel.cursorNow()}`);
  check('骨架自己统计读了几轮',runner.health().readCount>=1,JSON.stringify(runner.health()));
  check('骨架没把微信的任何东西带进来（事件名是 channel-* 不是 wechat-*）',
   events.every(event=>String(event.type||'').startsWith('channel-')),JSON.stringify(events.map(e=>e.type)));
 }finally{
  runner.stop();await runner.done();
 }
}

// ② 幂等 id：同一条消息被服务端再给一次，只处理一次
{
 process.stdout.write('\n② 幂等 id（同一条不许处理两遍）\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 const runner=makeRunner(channel,{clock,events});
 const started=runner.start();
 try{
  channel.push('dup-1','只该处理一次');
  await until(()=>channel.handled.length===1,{label:'第一条被处理'});
  channel.push('dup-1','只该处理一次');       // 服务端/游标抖了一下，同一条又来一次
  await until(()=>events.some(event=>event.type==='channel-duplicate'),{label:'幂等命中'});
  check('同一条消息只处理一次',channel.handled.length===1,JSON.stringify(channel.handled));
  check('骨架记下了重复（duplicates）',runner.health().duplicates===1,JSON.stringify(runner.health()));
 }finally{
  runner.stop();await runner.done();
 }
}

// ③ 每条独立失败：中间那条坏，前后两条照常
{
 process.stdout.write('\n③ 每条独立失败\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 channel.push('bad-1','炸的这条');channel.push('ok-2','好的第二条');channel.push('ok-3','好的第三条');
 const runner=makeRunner(channel,{clock,events});
 const started=runner.start();
 try{
  await until(()=>channel.handled.length===2,{label:'另外两条被处理'});
  check('坏的那条被跳过，另外两条照常处理',
   channel.handled.map(m=>m.id).join(',')==='ok-2,ok-3',JSON.stringify(channel.handled));
  const health=runner.health();
  check('错误记在这一条上（failedMessages=1，带 id）',
   health.failedMessages===1&&health.messageFailures[0]?.id==='bad-1',JSON.stringify(health.messageFailures));
  check('单条失败不升级成通道级 error（state≠error）',health.state!=='error',JSON.stringify(health));
  check('同批之后的读取照旧',health.readCount>=1,JSON.stringify(health));
 }finally{
  runner.stop();await runner.done();
 }
}

// ④ 连续 3 次才升级（单次只 warn）
{
 process.stdout.write('\n④ 连续 3 次才升级\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 // 一次挂三次（**连续**才算数：中间读通一次就会清零，这是"连续"的定义）
 channel.breakIt(3,new Error('读挂了'));
 const runner=makeRunner(channel,{clock,events});
 const started=runner.start();
 try{
  await until(()=>events.some(e=>e.type==='channel-error'),{label:'第 3 次升级'});
  const types=events.filter(e=>String(e.type||'').startsWith('channel-')&&e.type!=='channel-stopped')
   .map(e=>e.type);
  check('前两次只有 warn，第 3 次才是通道级 error',
   JSON.stringify(types.slice(0,3))===JSON.stringify(['channel-warn','channel-warn','channel-error']),
   JSON.stringify(types));
  check('前两次的 warn 一条都没丢',types.filter(name=>name==='channel-warn').length===2,JSON.stringify(types));
  const escalated=events.find(e=>e.type==='channel-error');
  check('升级事件带 fails=3',Number(escalated?.fails)===FAIL_ESCALATE_AFTER,JSON.stringify(escalated));
  check('升级后 health().state=error',runner.health().state==='error',JSON.stringify(runner.health()));
  await until(()=>events.some(e=>e.type==='channel-recovered'),{label:'恢复'});
  check('读通之后发一次 channel-recovered',
   events.filter(e=>e.type==='channel-recovered').length===1,JSON.stringify(types));
  check('恢复后连续失败清零',runner.health().consecutiveFails===0,JSON.stringify(runner.health()));
 }finally{
  runner.stop();await runner.done();
 }
}

// ⑤ 404 也重试（骨架里判 = retryable，不是"消息没了"）
{
 process.stdout.write('\n⑤ 404 也重试\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 const notFound=Object.assign(new Error('404 not found'),{status:404});
 channel.breakIt(2,notFound);
 channel.push('after-404','404 之后这条必须还在');
 const runner=makeRunner(channel,{clock,events});
 const started=runner.start();
 try{
  await until(()=>channel.handled.length===1,{label:'404 之后仍读到消息'});
  check('404 之后没有放弃（消息照常读到并处理）',channel.handled[0]?.id==='after-404',
   JSON.stringify(channel.handled));
  const warns=events.filter(e=>e.type==='channel-warn');
  check('404 记成 warn，且 kind=not-found',warns.every(e=>e.kind==='not-found'),JSON.stringify(warns));
  check('404 的判定在分类函数里也是可重试',classifyReadFailure({status:404}).retryable===true,
   JSON.stringify(classifyReadFailure({status:404})));
  check('两次 404 没有升级成通道级 error',events.filter(e=>e.type==='channel-error').length===0,
   JSON.stringify(events.map(e=>e.type)));
 }finally{
  runner.stop();await runner.done();
 }
}

// ⑥ 连续一天读不到才判死（假时钟推进，不睡觉）
{
 process.stdout.write('\n⑥ 连续一天读不到才判死\n');
 const clock={t:1_000_000};
 const events=[];
 const channel=memoryChannel();
 const runner=makeRunner(channel,{clock,events,deadAfterMs:5_000});
 const started=runner.start();
 try{
  // 第一次读成功 → lastReadAt 就是 clock.t；之后一直坏
  channel.breakIt(50,new Error('一直读不到'));
  await until(()=>runner.health().dead===true,{timeout:5000,label:'判死'});
  check('连续超过阈值没读到 → 判定废了',runner.health().dead===true,JSON.stringify(runner.health()));
  check('发了 channel-dead 事件并说清多久没读到',
   events.some(e=>e.type==='channel-dead'&&e.silentForMs>=5_000),
   JSON.stringify(events.filter(e=>e.type==='channel-dead')));
  const readsWhenDead=runner.health().readCount;
  await tick();await tick();await tick();
  check('判死之后不再空转打接口',runner.health().readCount===readsWhenDead,
   `${readsWhenDead} -> ${runner.health().readCount}`);
  check('deadAfterMs 默认值就是一天',DEAD_AFTER_MS===24*60*60*1000,String(DEAD_AFTER_MS));
 }finally{
  runner.stop();await runner.done();
 }
}

// ⑦ 判死不是终审：落盘里写着"废了"，但重启后第一次读通了就得活过来
{
 process.stdout.write('\n⑦ 判死之后重启要给它一次机会\n');
 const clock={t:9_000_000};
 const events=[];
 const channel=memoryChannel();
 const saved=[];
 const runner=createChannelSkeleton({
  id:'memory',
  now:()=>clock.t,
  sleep:async ms=>{clock.t+=ms;},
  loadCursor:channel.loadCursor,
  saveCursor:channel.saveCursor,
  read:channel.read,
  handle:(message,ctx)=>channel.handle(message,ctx),
  idOf:message=>String(message?.id||''),
  send:(to,text)=>channel.send(to,text),
  onEvent:event=>events.push(event),
  // 盘上写着"早就读不到了"（25 小时前）
  state:{load:()=>({state:'dead',lastReadAt:clock.t-25*60*60*1000,fails:9}),save:row=>saved.push(row)},
  deadAfterMs:DEAD_AFTER_MS,
 });
 channel.push('revive-1','重启之后还得能收到');
 const started=runner.start();
 try{
  await until(()=>channel.handled.length===1,{timeout:5000,label:'重启后第一条要读到'});
  check('盘上写着"废了"，重启后仍会去读（不试就永远废了）',channel.handled.length===1,
   JSON.stringify(channel.handled));
  check('读通之后判死状态被清掉（dead 不是终审）',runner.health().dead===false,JSON.stringify(runner.health()));
  check('读通之后 state 回到 ok',runner.health().state==='ok',JSON.stringify(runner.health()));
  check('落盘的状态也跟着改回来',saved.length>0&&saved.at(-1).state==='ok',JSON.stringify(saved.slice(-2)));
  void started;
 }finally{
  runner.stop();await runner.done();
 }
}

if(fail.length){
 process.stdout.write(`\nshen channel-kit tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen channel-kit tests: OK（二十行假通道复用同一套骨架：游标/幂等/每条独立失败/分级/判死）\n');
