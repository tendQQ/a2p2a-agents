import './host-peer-test-setup.mjs';
/**
 * 复现/回归：二维码状态接口是**长轮询**（服务端挂 ~30 秒才回 wait），
 * 客户端却按 15 秒切断 —— 于是每次轮询都变成 `iLink 报错：请求超时（15000ms）`，
 * 二维码永远等不到扫码确认（用户 2026-10-31 实测：重新扫码也登不上）。
 *
 * 现在的规矩：
 *   · 轮询超时（默认 40 秒，比服务端 30 秒长）→ **当成还在等**，不报错、不刷屏
 *   · 真正的上游错误（ret!=0 / err_msg / 网络错误）→ 照样如实报出来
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

const HOLD_MS=1200;   // 假服务端：把请求挂住（模拟真服务端的 ~30 秒长轮询）
let statusCalls=0;
const json=(res,body)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};
const server=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 if(url.pathname.endsWith('/get_bot_qrcode'))return json(res,{qrcode:'qr-1',qrcode_img_content:'http://127.0.0.1/qr.png',ret:0});
 if(url.pathname.endsWith('/get_qrcode_status')){
  statusCalls+=1;
  await new Promise(r=>setTimeout(r,HOLD_MS));   // 挂住不立刻回
  return json(res,{ret:0,status:'wait'});
 }
 json(res,{ret:0});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;

// 让客户端比"服务端挂住的时间"还短 → 每次轮询都会超时（就是用户看到的现场）
process.env.SHEN_ILINK_BASE=base;
process.env.SHEN_QR_POLL_TIMEOUT_MS='500';

const home=mkdtempSync(join(tmpdir(),'shen-qr-longpoll-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));
const wechat=await import('../plugins/connector-wechat/protocol.mjs');

{
 const events=[];
 const result=await wechat.loginWechat(home,{onEvent:event=>events.push(event),timeoutMs:4_500});
 const kinds=events.map(event=>event.type);
 check('拿得到二维码',kinds.includes('qr'),kinds.join(','));
 check('真的发生了超时（假服务端挂 1.2s > 客户端 0.5s）',statusCalls>=1,`状态请求 ${statusCalls} 次`);
 check('轮询超时**不再**报成 iLink 报错（不刷屏）',
  !kinds.includes('qr-error'),`events=${kinds.join(',')}`);
 check('超时之后继续等（不是一次超时就放弃）',statusCalls>=2,`状态请求 ${statusCalls} 次`);
 check('等到期会说"二维码超时"，不静默',kinds.includes('qr-timeout')&&result===null,
  `${kinds.join(',')} result=${JSON.stringify(result)}`);
}

// 真错误仍然要报（上游 ret!=0 / err_msg）：由 wechat-login-poll-test 覆盖并已通过，
// 这里不重复造一个切不了 base 的假场景。

await new Promise(resolve=>server.close(resolve));

if(fail.length){
 process.stdout.write(`\nshen wechat qr-longpoll tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat qr-longpoll tests: OK（长轮询超时不再当成错误刷屏，二维码能等到扫码）\n');
process.exit(0);
