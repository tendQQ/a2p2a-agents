import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKernel} from '../src/runtime.mjs';

/**
 * 后端做完回来的通知：**只有一种** —— 立刻叫醒前端（用户口径 2026-11-14）。
 *
 * 「取消叫不叫我，所有的东西它都需要唤醒你，然后再由你决定去叫不叫我，而不是程序决定的。
 *  我只需要你醒就可以了。」—— 所以 silent / normal / urgent 三档已删除：
 *  · 一切通知都走 followup，把那一轮叫起来；返回值一律 'woken'
 *  · 「要不要说、要不要打扰用户」由前端自己判断，程序不许替它压掉
 *
 * ★ 也没有"刚说完话不到 60 秒先挂起、静默满 60 秒再叫醒一次"：
 *   那会凭空多开一轮，还会把已经做完的任务再说一遍（用户实测"莫名其妙又打断一次"）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-notify-'));
const bodies=[];
let holdMs=0;
process.env.SHEN_NOTIFY_KEY='<REDACTED>';

const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 bodies.push(body);
 if(holdMs)await new Promise(resolve=>setTimeout(resolve,holdMs));
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'x',choices:[{index:0,delta:{role:'assistant',content:'好'},finish_reason:null}]});
 send({id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const seen=text=>bodies.some(body=>body.includes(text));

const kernel=await createKernel({
 models:[{id:'m',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'x',apiKeyEnv:'SHEN_NOTIFY_KEY',contextWindow:8192,maxTokens:1024}],
 home,persona:'你是深。',onEvent:()=>{}});

try{
 const handle=await kernel.createAgent({sessionId:'front',cwd:home,route:'m',modelName:'x',tools:[]});
 assert.equal(handle.agent.status,'idle');
 // 先跑一轮：真实前端会话都是接着已有历史；也从这一步起 agent 循环才真正起来
 await kernel.submit('front','先随便说一句');
 await sleep(200);

 // ---------- ① 闲着 → 立刻开一轮 ----------
 const before=bodies.length;
 const mode1=kernel.notify('front','【通知】任务 #1 完成');
 assert.equal(mode1,'woken','闲着就该直接叫醒');
 await sleep(700);
 assert.ok(bodies.length>before,'叫醒后必须真的多跑一轮');
 assert.ok(seen('任务 #1 完成'),'通知内容要进上下文');

 // ---------- ② 不会过一会儿自己再补一轮 ----------
 const afterWake=bodies.length;
 await sleep(1200);
 assert.equal(bodies.length,afterWake,'不许有任何延迟提醒（60 秒那套已经删了）');

 // ---------- ③ 正在干活也一样叫醒（分级已删除，不许程序自己"先攒着"） ----------
 holdMs=900;
 const inflight=kernel.submit('front','先干一件长活');
 await sleep(200);
 assert.equal(handle.agent.status,'running','得先真的在跑');
 const duringBusy=bodies.length;
 const mode3=kernel.notify('front','【通知】任务 #3 完成');
 assert.equal(mode3,'woken','在干活时也必须返回 woken（一级都不许省）');
 await sleep(250);
 assert.equal(bodies.length,duringBusy,'正在跑的这一轮里不许再插一个请求（唤醒排在这一轮之后）');
 await inflight;
 holdMs=0;
 // 这一轮一结束，排队的那次唤醒就要真的开一轮，而且通知在它的上下文里
 for(let i=0;i<100&&bodies.length<=duringBusy;i+=1)await sleep(30);
 assert.ok(bodies.length>duringBusy,'叫醒之后必须真的多跑一轮');
 await sleep(200);
 assert.ok(bodies.at(-1).includes('任务 #3 完成'),'通知要进新的那一轮上下文');

 // ---------- ④ 之后照旧叫醒，也不会把旧通知再复读一遍 ----------
 const beforeWake2=bodies.length;
 assert.equal(kernel.notify('front','【通知】任务 #4 完成'),'woken');
 await sleep(600);
 assert.ok(bodies.length>beforeWake2);
 const stable=bodies.length;
 await sleep(1200);
 assert.equal(bodies.length,stable,'旧通知不许再被延迟复读');

 // ---------- ⑤ 强制打断：新输入立刻打断上一轮，然后正常跑新的一轮 ----------
 {
  holdMs=3000;
  const slow=kernel.submit('front','这一轮会很久');
  await sleep(200);
  assert.equal(handle.agent.status,'running','得先真的在跑');
  const interrupted=kernel.interrupt('front');
  assert.equal(interrupted,true,'在跑的时候打断必须返回 true');
  const beforeNew=bodies.length;
  await kernel.submit('front','打断后说新话');
  holdMs=0;
  await sleep(600);
  assert.ok(bodies.length>beforeNew,'打断之后新输入必须能跑到模型那儿');
  assert.equal(kernel.interrupt('front'),false,'不在跑的时候打断返回 false（不该误报）');
  await slow.catch(()=>{});
 }

 // ---------- ⑥ 不存在的会话 ----------
 assert.equal(kernel.notify('不存在','x'),null);

 // ---------- ⑦ 老调用传的 {level} 一律忽略：不挑选、不报错、照样叫醒 ----------
 for(const level of ['silent','normal','urgent','loud']){
  const beforeLevel=bodies.length;
  assert.equal(kernel.notify('front',`【通知】旧签名 ${level}`,{level}),'woken',`{level:'${level}'} 也必须 woken`);
  for(let i=0;i<100&&bodies.length<=beforeLevel;i+=1)await sleep(30);
  assert.ok(bodies.length>beforeLevel,`{level:'${level}'} 也必须真的叫醒`);
 }

 await kernel.close();
 console.log('shen notify-mode tests: OK（分级已删除：一切通知一律立刻叫醒；没有 60 秒二次提醒）');
}finally{
 await kernel.close().catch(()=>{});
 await new Promise(r=>server.close(r));
}
