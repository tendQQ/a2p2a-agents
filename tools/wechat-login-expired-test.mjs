import './host-peer-test-setup.mjs';
/**
 * 「登录过期了还报已登录」的回归测试（插件层）。
 *
 * 用户实测（2026-10-31）：微信发消息一直没反应，`shen2 wechat status` 却说
 * "已登录（账号 …），通道没开"。真相是 token 早就被服务端判成 session timeout
 * （errcode -14），而当时的判断只看 wechat.json 在不在。
 *
 * 现在的规矩：
 *   · 探活走 getconfig（不消费消息）：ret=0 → 真的能用；-14 → 过期
 *   · 过期时：`wechat status` 说"已登录过期"，`wechat_open` 明确拒绝并让人重新扫码，
 *     `wechat_login` **不再**回"已经登录了"，而是真的起一个新的二维码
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
let configProbes=0;
const json=(res,body)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};
const server=createServer((req,res)=>{
 const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
 if(url.pathname.endsWith('/getconfig')){configProbes+=1;return json(res,{errcode:-14,errmsg:'session timeout'});}
 if(url.pathname.endsWith('/get_bot_qrcode')){qrRequests+=1;return json(res,{qrcode:'id-1',qrcode_img_content:'http://127.0.0.1/qr.png',ret:0});}
 if(url.pathname.endsWith('/get_qrcode_status'))return json(res,{ret:0,status:'wait'});
 // 过期 token 调其它接口也应该是过期，不是 0
 if(url.pathname.endsWith('/getupdates'))return json(res,{errcode:-14,errmsg:'session timeout'});
 json(res,{ret:0});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
process.env.SHEN_ILINK_BASE=base;

const home=mkdtempSync(join(tmpdir(),'shen-login-expired-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain','knowledge.db'));
const wechat=await import('../plugins/connector-wechat/protocol.mjs');
wechat.saveWechat(home,{token:'stale-token',baseURL:base,accountId:'acc-old'});

const knowledge=openKnowledge(home);
const host=createPluginHost({root,home,core:()=>({home,knowledge,bus:createBus(),config:{}}),log:()=>{}});
try{
 await host.start();
 const state=await host.enable('connector-wechat',true);
 check('插件能启用',state==='ready',`状态 ${state}`);

 // ① 探活本身：-14 必须判成过期，不能当"已登录"
 const probe=await wechat.probeLogin({token:'stale-token',baseURL:base});
 check('probeLogin：errcode -14 → 过期',probe.ok===false&&probe.expired===true,JSON.stringify(probe));
 check('probeLogin：真的问了服务端',configProbes>=1,`getconfig 次数 ${configProbes}`);

 // ② status 必须说实话
 const statusTool=host.toolsFor('frontend').find(row=>row.name==='wechat_status');
 const status=await statusTool.execute({},{});
 check('wechat_status：说过期（不再假装已登录）',status?.state==='expired'&&status?.loginExpired===true,JSON.stringify(status).slice(0,200));
 check('wechat_status：给出下一步（重新扫码）',/login|扫码|登录/.test(String(status?.fixNote||'')),String(status?.fixNote||''));

 // ③ 开通道必须拒绝，并说清原因，而不是开了却收不到
 const openTool=host.toolsFor('frontend').find(row=>row.name==='wechat_open');
 let openError='';
 let openResult=null;
 try{openResult=await openTool.execute({},{});}catch(error){openError=String(error?.message||error);}
 check('wechat_open：过期时明确报错（不许静默开一个收不到的通道）',
   /过期/.test(openError)||/过期/.test(JSON.stringify(openResult||{})),
   openError||JSON.stringify(openResult||{}).slice(0,200));

 // ④ 重新登录必须真的起二维码，不能回"已经登录了"
 const loginTool=host.toolsFor('frontend').find(row=>row.name==='wechat_login');
 const login=await loginTool.execute({},{});
 check('wechat_login：过期时不再回"已经登录了"',login?.already!==true,JSON.stringify(login).slice(0,200));
 check('wechat_login：真的去要了新二维码',qrRequests>=1,`qrcode 请求 ${qrRequests}`);
}finally{
 try{await host.stopAll();}catch{}
 knowledge.close();
 await new Promise(resolve=>server.close(resolve));
}

if(fail.length){
 process.stdout.write(`\nshen wechat login-expired tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen wechat login-expired tests: OK（过期就说过期；开通道拒绝；重新登录真起二维码）\n');
// 重新登录会起二维码轮询（真实行为）：测试点到为止，直接清掉进程
process.exit(0);
