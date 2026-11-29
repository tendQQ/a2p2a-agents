import './host-peer-test-setup.mjs';
/**
 * 微信**登录轮询**的回归测试（对着一个假 iLink 服务）。
 *
 * 用户报的现象（2026-10-17）：「是我扫码的时候他弹网络错误。」
 * 一查发现：iLink 的轮询接口出错时回 `{ret:非0, err_msg:"…"}`，
 * 而我们**把它当成"还在等"咽了下去** —— 手机那边弹了错，PC 这边一片安静，
 * 用户只能干等到 480 秒超时。这就是这份测试要钉住的东西：
 *
 *   ① `ret!=0` / `err_msg` 必须原样冒成 `qr-error` 事件（不许静默）
 *   ② 出错**不能中断**轮询：后面扫码、确认照常走完
 *   ③ 扫码/超时/过期这些节点都要有事件（用户才知道进行到哪一步了）
 *   ④ 确认之后配置真的落盘（token / accountId / base_url）
 *
 * 靠 `SHEN_ILINK_BASE` 把基址指到本地假服务（这个环境变量也是给"换网关"留的口子）。
 */
import assert from 'node:assert/strict';

// 假二维码地址只供测试，禁止调用系统浏览器（子进程也继承此开关）。
process.env.SHEN_NO_BROWSER='1';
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

const json=(res,body,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};

let polls=0;
let qrCalls=0;
let account='bot-1';      // ← 第二个场景要换成另一个账号
let alwaysError=false;    // ← 节流场景：每次轮询都回同一个错误
const server=createServer((req,res)=>{
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 if(url.pathname.endsWith('/get_bot_qrcode')){
  qrCalls+=1;
  return json(res,{qrcode:'id-1',qrcode_img_content:'http://127.0.0.1/qr-page',ret:0});
 }
 if(url.pathname.endsWith('/get_qrcode_status')){
  polls+=1;
  if(alwaysError)return json(res,{ret:2,err_msg:'网络错误'});
  if(polls===1)return json(res,{ret:2,err_msg:'网络错误'});           // ← 上游报错（用户看到的那句）
  if(polls===2)return json(res,{ret:0,status:'scaned'});              // 已扫码
  return json(res,{ret:0,status:'confirmed',ilink_bot_id:account,bot_token:'tok-'+account});   // 已确认
 }
 json(res,{ret:404,err_msg:'no such path'},404);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;

// ★ 必须在 import 之前设好基址（ILINK_BASE 在模块加载时读）
process.env.SHEN_ILINK_BASE=base;
const wechat=await import('../plugins/connector-wechat/protocol.mjs');
const home=mkdtempSync(join(tmpdir(),'shen-login-poll-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));

const events=[];
const result=await wechat.loginWechat(home,{onEvent:event=>events.push(event),timeoutMs:30000});

const kinds=events.map(event=>event.type);
check('拿到了二维码并发出 qr 事件',kinds.includes('qr'),kinds.join(','));
check(`上游 ret!=0 / err_msg 会冒成 qr-error（实测轮询 ${polls} 次）`,
 kinds.includes('qr-error')&&events.find(event=>event.type==='qr-error')?.message==='网络错误',
 JSON.stringify(events));
check('出错没有中断轮询：后面还走完了扫码与确认',
 kinds.includes('qr-scaned')&&kinds.includes('qr-confirmed'),kinds.join(','));
check('登录成功并返回结果（accountId + 配置文件路径）',
 Boolean(result?.accountId==='bot-1'&&String(result?.file||'').endsWith('wechat.json')),JSON.stringify(result));
const saved=wechat.loadWechat(home);
check('配置真的落盘（token / accountId）',
 saved?.token==='tok-bot-1'&&saved?.accountId==='bot-1',JSON.stringify(saved));
check('保存的 base_url 用的就是当时那个基址（redirect 换域也走这条）',
 String(saved?.baseURL||'')===base,`${saved?.baseURL} vs ${base}`);
check('假服务被问了一次二维码接口',qrCalls===1,`qrCalls=${qrCalls}`);

// ⑩ 单飞：并发两次登录只能起**一个**轮询（也只拿一张二维码）。
//    用户实测的"登录成功后还在刷 iLink 报错：请求超时"就是两个轮询打架导致的。
{
 const beforeQr=qrCalls;
 polls=0;   // 重置：这一轮直接走 已扫码 → 已确认
 const [a,b]=await Promise.all([
  wechat.loginWechat(home,{onEvent:()=>{},timeoutMs:30000}),
  wechat.loginWechat(home,{onEvent:()=>{},timeoutMs:30000}),
 ]);
 check('并发两次登录只拿一张二维码（单飞）',qrCalls-beforeQr===1,`这次新增 qr 请求 ${qrCalls-beforeQr} 次`);
 check('并发两次登录拿到同一个结果（后到的复用前一个 Promise）',
  JSON.stringify(a)===JSON.stringify(b),JSON.stringify({a,b}));
}

// ⑪ 换号：新账号登录成功后，**旧账号的本机状态直接清掉**（用户口径 2026-10-17）。
//    owner 是旧账号的用户 id、outbox 排的是给旧联系人的消息、sync 是旧账号的游标 —— 不清就会回给上一个人。
{
 wechat.saveOwner(home,'old-user');
 wechat.queueOutbox(home,{to:'old-user',text:'这条是旧账号的待发'});
 const beforeOwner=wechat.getOwner(home);
 const beforeBacklog=wechat.outboxStats(home).count;
 check('（准备）旧账号确实有 owner 与待发消息',beforeOwner==='old-user'&&beforeBacklog>0,`owner=${beforeOwner} backlog=${beforeBacklog}`);

 account='bot-2';
 polls=0;
 const switchedEvents=[];
 const result=await wechat.loginWechat(home,{onEvent:event=>switchedEvents.push(event),timeoutMs:30000});
 check('换号被识别出来（结果里带 switched）',
  result?.switched?.from==='bot-1'&&result?.switched?.to==='bot-2',JSON.stringify(result?.switched));
 check('qr-confirmed 事件里也带 switched',
  switchedEvents.some(event=>event.type==='qr-confirmed'&&event.switched?.to==='bot-2'),JSON.stringify(switchedEvents.map(e=>e.type)));
 check('旧账号的 owner 被清掉（不会再回给上一个人）',wechat.getOwner(home)==='',`owner=${wechat.getOwner(home)}`);
 check('旧账号的待发消息被清掉',wechat.outboxStats(home).count===0,`backlog=${wechat.outboxStats(home).count}`);
 check('新账号已经生效',wechat.loadWechat(home)?.accountId==='bot-2',JSON.stringify(wechat.loadWechat(home)?.accountId));
}

// ⑫ 同账号重新登录**不该**误清（不能把同一个号的状态当换号删掉）
{
 wechat.saveOwner(home,'owner-of-bot-2');
 polls=0;
 const again=await wechat.loginWechat(home,{onEvent:()=>{},timeoutMs:30000});
 check('同账号再登录不会报换号',!again?.switched,JSON.stringify(again?.switched));
 check('同账号再登录保留 owner',wechat.getOwner(home)==='owner-of-bot-2',`owner=${wechat.getOwner(home)}`);
}

// ⑬ 同一个错误不许每 2 秒刷一次（用户实测：屏幕被 `iLink 报错：请求超时（15000ms）` 刷屏）
{
 alwaysError=true;
 polls=0;
 const events=[];
 const startedAt=Date.now();
 const result=await wechat.loginWechat(home,{onEvent:event=>events.push(event),timeoutMs:8000});
 const elapsed=Date.now()-startedAt;
 const errors=events.filter(event=>event.type==='qr-error');
 check(`约 ${Math.round(elapsed/1000)} 秒内同一个错误只报 ${errors.length} 次（节流：≤1）`,
  errors.length<=1,`events=${events.map(event=>event.type).join(',')}`);
 check('轮询到期限会明确说"二维码超时"（不是静默返回）',
  events.some(event=>event.type==='qr-timeout')&&result===null,
  `${events.map(event=>event.type).join(',')} result=${JSON.stringify(result)}`);
 alwaysError=false;
}

await new Promise(resolve=>server.close(resolve));

if(fail.length){
 process.stdout.write(`\nshen wechat login poll tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat login poll tests: OK（上游报错不再被咽掉；出错也能走完整个登录）\n');
