import './host-peer-test-setup.mjs';
/**
 * 微信**发送延迟**回归测试（用户实测："回复在终端里已经看得见了，微信上还要等四五秒"）。
 *
 * 病根：插件的 `send()` 只把消息排进 outbox，真正发出去是**长轮询每轮开头** drain 一次
 * （`getupdates` 长轮询一次能挂 36 秒）。所以入队后要等下一轮才发。
 * 修法：入队方立刻调 `channel.kickOutbox()` —— **入队即发**，正在 drain 时记一个待办、跑完再发。
 *
 * 这份测试用一个"**故意把 getupdates 挂住**"的假 iLink 服务来验：
 *   · 长轮询被挂住时，入队 + kickOutbox 必须在很短时间内真的发出去（< 1.5 秒）
 *   · 消息内容原样到达发送接口
 *   · 不 kick 的时候**不会**凭空连发（只有 kick 这一条路触发；避免重复发送）
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

const sends=[];        // 真发出去的（时间 + 正文）
const sendTimes=[];    // 每次发送接口被调用
const json=(res,body)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};

const server=createServer((req,res)=>{
 let body='';
 req.on('data',chunk=>{body+=chunk;});
 req.on('end',()=>{
  const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
  if(url.pathname.endsWith('/getupdates')){
   // ★ 故意挂住：模拟"长轮询还没返回"，这时消息不该干等下一轮
   setTimeout(()=>json(res,{ret:0,get_updates_buf:'buf-1',msg_list:[]}),8000);
   return;
  }
  if(url.pathname.endsWith('/sendmessage')){
   sendTimes.push(Date.now());
   let parsed=null;
   try{parsed=JSON.parse(body);}catch{}
   sends.push({at:Date.now(),body:parsed});
   return json(res,{ret:0});
  }
  if(url.pathname.endsWith('/sendtyping'))return json(res,{ret:0});
  return json(res,{ret:0});
 });
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
process.env.SHEN_ILINK_BASE=`http://127.0.0.1:${server.address().port}`;

const wechat=await import('../plugins/connector-wechat/protocol.mjs');
const home=mkdtempSync(join(tmpdir(),'shen-send-latency-'));
wechat.saveWechat(home,{token:'tok',baseURL:process.env.SHEN_ILINK_BASE,accountId:'acc-1'});

const channel=await wechat.startWechatChannel({home});
await new Promise(resolve=>setTimeout(resolve,300));   // 让长轮询先挂上

const queuedAt=Date.now();
wechat.queueOutbox(home,{to:'owner',text:'到得够快吗'});
channel.kickOutbox();
await new Promise(resolve=>setTimeout(resolve,1500));

const latency=sends.length?sendTimes[0]-queuedAt:-1;
check(`长轮询挂住时，入队后 ${latency}ms 就真的发出去了（要求 < 1500ms）`,
 sends.length>0&&latency>=0&&latency<1500,`sends=${sends.length} latency=${latency}`);
check('消息内容原样到达发送接口',
 JSON.stringify(sends[0]?.body||{}).includes('到得够快吗'),JSON.stringify(sends[0]?.body||{}));
check('只发了一次（kick 不叠跑、不重复发）',sends.length===1,`sends=${sends.length}`);

// 不 kick：队列里不会再凭空冒出发送（发送只由 poll 的每轮 drain 或 kick 触发；
// 这里长轮询被挂住，所以这一小段时间里不该有第二次发送）
const before=sends.length;
wechat.queueOutbox(home,{to:'owner',text:'这条没人 kick'});
await new Promise(resolve=>setTimeout(resolve,1000));
check('没人 kick 时不会凭空连发（长轮询还挂着）',sends.length===before,`sends=${sends.length-before}`);

channel.stop();
await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
await channel.done();

if(fail.length){
 process.stdout.write(`\nshen wechat send-latency tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat send-latency tests: OK（入队即发，不再等长轮询下一轮）\n');
