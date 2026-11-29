import './host-peer-test-setup.mjs';
/**
 * 「已登录就别再起二维码轮询」的回归测试（插件层）。
 *
 * 用户实测（2026-10-17）：微信通道明明在跑、收发都正常，屏幕上却反复刷
 * `通道 wechat iLink 报错：请求超时（15000ms）`，最后还冒"二维码过期了"。
 * 根因：`wechat_login` 是给**模型**用的工具，已登录时它也会再起一个登录轮询，
 * 而那张二维码早已作废 → 每 2 秒问一次 qrStatus，每次撞 15 秒超时。
 *
 * 现在的规矩：
 *   · 已登录 + 模型调 `wechat_login`（没传 relogin）→ **一个请求都不发**，直接说"已登录"
 *   · 要换号必须显式 `relogin: true`（或人在 /settings 点"扫码登录" → 命令带 --new）
 */
import assert from 'node:assert/strict';

// 假二维码地址只供测试，禁止调用系统浏览器（子进程也继承此开关）。
process.env.SHEN_NO_BROWSER='1';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createPluginHost} from '../src/plugins/host.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

let qrRequests=0;
const json=(res,body)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};
const server=createServer((req,res)=>{
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 if(url.pathname.endsWith('/get_bot_qrcode')){qrRequests+=1;return json(res,{qrcode:'id-1',qrcode_img_content:'http://127.0.0.1/qr.png',ret:0});}
 if(url.pathname.endsWith('/get_qrcode_status'))return json(res,{ret:0,status:'wait'});
 json(res,{ret:0});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
process.env.SHEN_ILINK_BASE=base;

const home=mkdtempSync(join(tmpdir(),'shen-login-guard-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));
const wechat=await import('../plugins/connector-wechat/protocol.mjs');
wechat.saveWechat(home,{token:'tok',baseURL:base,accountId:'acc-1'});

const knowledge=openKnowledge(home);
const host=createPluginHost({root,home,core:()=>({home,knowledge,bus:createBus(),config:{}}),log:()=>{}});
try{
 await host.start();
 const state=await host.enable('connector-wechat',true);
 check('插件能启用',state==='ready',`状态 ${state}`);
 const tool=host.toolsFor('frontend').find(row=>row.name==='wechat_login');
 check('前端能看到 wechat_login 工具',Boolean(tool),host.toolsFor('frontend').map(row=>row.name).join(','));

 const result=await tool.execute({},{});
 check('已登录 + 没传 relogin：直接说已登录（不起轮询）',
  result?.already===true&&result?.loggedIn===true,JSON.stringify(result));
 check('已登录 + 没传 relogin：**一个二维码请求都没发**',qrRequests===0,`qrRequests=${qrRequests}`);
 check('返回里没有骗人的新二维码地址',String(result?.qrUrl||'')==='',JSON.stringify(result));

 // 状态工具仍然如实说已登录
 const statusTool=host.toolsFor('frontend').find(row=>row.name==='wechat_status');
 const status=await statusTool.execute({},{});
 check('wechat_status 仍如实报已登录',status?.loggedIn===true,JSON.stringify(status).slice(0,160));
}finally{
 try{await host.stopAll();}catch{}
 knowledge.close();
 await new Promise(resolve=>server.close(resolve));
}

if(fail.length){
 process.stdout.write(`\nshen wechat login-guard tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat login-guard tests: OK（已登录时模型调 wechat_login 不再起无用轮询、不发任何请求）\n');
