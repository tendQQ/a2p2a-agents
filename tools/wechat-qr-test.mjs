import './host-peer-test-setup.mjs';
/**
 * 微信二维码：**只归一成一个能直接显示的地址，不再自己写网页**。
 *
 * 用户口径（2026-10-17）：「别老是给我报一个文件地址，直接把那个网页发过来——那网页可以直接显示，
 * 不需要你自己乱写 UI。这个原本你自己写的 UI 就彻底删掉。」
 *
 * 所以这里验收的是：
 *   ① data: / http(s) / 裸 base64 / svg 文本 都能归一成**一个地址**
 *   ② 落盘检查：**一个 UI 文件都不许写**（旧实现会写 wechat-qr.html / wechat-qr.png / -raw.txt）
 *   ③ http 那一路的两种真实故障要**如实带出原因**：
 *      · HTTP 200 + JSON 错误（iLink 常见）→ 地址照给，原因写清楚
 *      · 连不上 → 地址照给，原因写清楚
 *   ④ 认不出来时不硬凑（url 为空 + 原始值截一段）
 *   ⑤ 二进制下载仍要带回 status 与 Content-Type（排查靠它）
 */
import assert from 'node:assert/strict';

// 假二维码地址只供测试，禁止调用系统浏览器（子进程也继承此开关）。
process.env.SHEN_NO_BROWSER='1';
import {mkdtempSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';

const {resolveQrTarget,httpBinary,openUrl}=await import('../plugins/connector-wechat/protocol.mjs');

// 一张 1×1 的 PNG（真实魔数，imageMagic 认它）
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AF+7l0AAAAASUVORK5CYII=','base64');

const cases=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 cases.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

const home=mkdtempSync(join(tmpdir(),'shen-qr-url-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));

// ① data: 形式：原样用（浏览器直接显示）
const dataURL=`data:image/png;base64,${png.toString('base64')}`;
const data=await resolveQrTarget(home,{qrImage:dataURL});
check('data: URL 原样给出',data.url===dataURL&&data.kind==='data');

// ② 裸 base64：包成 data URL
const bare=await resolveQrTarget(home,{qrImage:png.toString('base64')});
check('裸 base64 包成 data:image/png;base64,…',bare.url.startsWith('data:image/png;base64,')&&bare.kind==='base64');

// ③ svg 文本：包成 data URL
const svg=await resolveQrTarget(home,{qrImage:'<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'});
check('svg 文本包成 data:image/svg+xml;base64,…',svg.url.startsWith('data:image/svg+xml;base64,'));

// ④ http：服务器回真图片 → 原样给，不啰嗦
{
 const server=createServer((req,res)=>{res.writeHead(200,{'content-type':'image/png'});res.end(png);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${server.address().port}/qr.png`;
 const ok=await resolveQrTarget(home,{qrImage:url});
 check('http 图片地址原样给出（kind=image，不带告警）',ok.url===url&&ok.kind==='image'&&!ok.note,JSON.stringify(ok));
 await new Promise(r=>server.close(r));
}

// ④b ★ iLink 实测形状：二维码地址回的是**一个网页**（text/html）——
//    那正好就是"能直接显示的网页"，浏览器打开即可，**不许报警**。
{
 const server=createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  res.end('<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>微信扫码</title></head><body></body></html>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${server.address().port}/q/x?qrcode=abc&bot_type=3`;
 const page=await resolveQrTarget(home,{qrImage:url});
 check('二维码网页（text/html）→ kind=page，地址原样给、不报警',
  page.url===url&&page.kind==='page'&&!page.note,JSON.stringify(page));
 check('地址里的 & 没被吃掉（整串原样交出去）',page.url.includes('qrcode=abc&bot_type=3'),page.url);
 await new Promise(r=>server.close(r));
}

// ⑤ ★ 真实故障：HTTP 200 + JSON 错误 → 地址照给，原因说清楚
{
 const server=createServer((req,res)=>{
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({code:40001,message:'qrcode expired or invalid app id'}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${server.address().port}/qr.png`;
 const bad=await resolveQrTarget(home,{qrImage:url});
 check('200 + JSON：地址照给（用户能直接打开那个网页）',bad.url===url&&bad.kind==='url');
 check('200 + JSON：原因写清楚（状态码/类型/JSON 原文）',
  /返回的不是图片/.test(bad.note||'')&&/HTTP 200/.test(bad.note||'')
  &&/application\/json/.test(bad.note||'')&&/qrcode expired or invalid app id/.test(bad.note||''),
  bad.note);
 await new Promise(r=>server.close(r));
}

// ⑥ 连不上：地址照给，原因说清楚（不再"可能白屏"了事）
{
 const dead=await resolveQrTarget(home,{qrImage:'http://127.0.0.1:1/none.png'});
 check('连不上时也把地址与原因都给出',dead.url==='http://127.0.0.1:1/none.png'&&/取这个地址失败/.test(dead.note||''),dead.note);
}

// ⑦ 认不出来：不硬凑
const weird=await resolveQrTarget(home,{qrImage:'这是一个不知道什么格式的二维码值'});
check('认不出来时 url 为空 + 原始值截一段',weird.url===''&&weird.kind==='text'&&/不知道什么格式/.test(weird.raw||''));
check('空值有明确说法',(await resolveQrTarget(home,{qrImage:''})).kind==='empty');

// ⑧ ★ 落盘检查：**一个 UI 文件都不许写**（旧实现写 html/png/raw.txt）
check('整个过程没有写出任何 UI 文件（目录里是空的）',
 readdirSync(home).length===0,`目录里出现了：${readdirSync(home).join('、')}`);

// ⑨ 二进制下载的基本形状（排查靠它）
{
 const server=createServer((req,res)=>{res.writeHead(404,{'content-type':'text/plain'});res.end('nope');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const result=await httpBinary(`http://127.0.0.1:${server.address().port}/x`);
 check('httpBinary 带回状态码与 Content-Type',
  result.status===404&&/text\/plain/.test(String(result.contentType||'')),JSON.stringify({status:result.status,type:result.contentType}));
 await new Promise(r=>server.close(r));
}

// ⑩ 打开地址的入口在（测试里不真开浏览器）
check('openUrl 是函数（交给浏览器显示，不再自己写网页）',typeof openUrl==='function');

if(cases.length){
 process.stdout.write(`\nshen wechat qr tests: FAILED（${cases.length}）\n`);
 for(const row of cases)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat qr tests: OK\n');
