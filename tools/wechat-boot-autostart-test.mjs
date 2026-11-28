/**
 * 微信"启动时自动开通道"的复现/回归。
 *
 * 用户报（2026-10-17）："微信上来，他每次都需要我去使用一下登录，然后登录之后就瞬间登录好了，
 * 然后再把它打开。" = 每次启动都要 ① 登录（其实已登录，瞬间成功）② 再手动开通道。
 * 期望：**已经登录过 → 启动时通道自己开**，不用手动 login/on。
 *
 * 这个测试用假 iLink 服务 + 有 wechat.json 的临时 home 起一个真 CLI，
 * 看启动输出里通道那一行到底是"已开"还是"没开：原因"。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

// 假 iLink：getupdates 立刻返回空（通道会不停轮询，但不会卡住）
const ilink=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'application/json'});
 res.end(JSON.stringify({ret:0,get_updates_buf:'buf-1',msg_list:[]}));
});
await new Promise(resolve=>ilink.listen(0,'127.0.0.1',resolve));
const ilinkBase=`http://127.0.0.1:${ilink.address().port}`;

const home=mkdtempSync(join(tmpdir(),'shen-wechat-boot-'));
const workspace=join(home,'ws');
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL:'http://127.0.0.1:1/v1',model:'mock',sessionId:'shen-boot',language:'zh-CN'},null,1),'utf8');
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'main',backend:'main',
 items:[{id:'main',model:'mock',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY'}]},null,1),'utf8');
writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
// ★ 已经登录过：这两样是"不用再扫码"的证据
writeFileSync(join(home,'wechat.json'),JSON.stringify({token:'tok-boot',base_url:ilinkBase,account_id:'acc-boot'},null,1),'utf8');
// 插件开着（用户上次启用过，plugins.json 会记住）
writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
 'connector-wechat':{enabled:true,config:{}}, 'ui-web':{enabled:false,config:{}},
}},null,1),'utf8');

const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{
 cwd:home,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',SHEN_ILINK_BASE:ilinkBase,NO_COLOR:'1',SHEN_DEBUG:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{err+=chunk;});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate,ms=60000){
 const start=Date.now();
 while(Date.now()-start<ms){if(predicate())return true;if(child.exitCode!==null)return false;await sleep(150);}
 return false;
}

try{
 // 启动流程走完（出现输入提示或通道行）
 await until(()=>/你 ›|通道 wechat/.test(out),60000);
 // 给自动开通道一点时间（通道启动是启动流程里的一步）
 await until(()=>/通道 wechat/.test(out)||/你 ›/.test(out),30000);
 await sleep(1500);

 const opened=/✔ 通道 wechat/.test(out)||/通道已开/.test(out);
 const failedLine=(out.match(/· 通道 wechat 没开[^\n]*/)||[''])[0];
 check('已登录过 → 启动时微信通道**自动开**（不用再 login/on）',opened,
  failedLine||`启动输出里没有"通道 wechat"成功行。相关片段：\n${out.slice(-1200)}`);
 check('启动输出里不再出现"没登录过微信"这类需要手动登录的提示',!/没登录过微信|先运行 shen wechat login/.test(out),
  (out.match(/没登录过微信[^\n]*/)||[''])[0]);

 child.stdin.write('/exit\n');
 await new Promise(resolve=>{const timer=setTimeout(()=>{try{child.kill();}catch{}resolve();},20000);child.on('close',()=>{clearTimeout(timer);resolve();});});
}finally{
 if(child.exitCode===null){try{child.kill();}catch{}}
 await new Promise(resolve=>ilink.close(resolve));
}
void existsSync;void workspace;

if(fail.length){
 process.stdout.write(`\nshen2 wechat boot-autostart tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.stdout.write(`\n--- CLI 输出（尾部）---\n${out.slice(-2000)}\n${err.slice(-400)}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 wechat boot-autostart tests: OK（登录过就自动开通道，不用手动 login/on）\n');
