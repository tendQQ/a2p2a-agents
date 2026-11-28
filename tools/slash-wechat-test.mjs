import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {childEnv} from './_test-env.mjs';

/**
 * `/wechat` 斜杠命令在新架构下的口径：**永远不静默，永远说清下一步。**
 *
 * ★ 这条原来是测"核心自己那套微信"的（/wechat off 不许静默、status 要报 outbox 积压 N 条、
 *   interrupt / send 直连……）。那套核心代码**已经全部删掉**：微信是插件
 *   connector-wechat 的一条通道，`/wechat` 是**插件命令**。所以老断言里凡是描述
 *   "核心自己的 outbox / 队列积压 / interrupt"的，都不再是真相 —— 已经删掉（见文末说明）。
 *
 * 现在钉死的两件事（用户口径：屏幕上不能什么都没有）：
 *   ① 插件**没启用**时：`/wechat status` 必须说"微信现在是插件 connector-wechat"、
 *      "还没登录"、"通道本来就没开"，并且给出**下一步怎么开**（/plugins enable connector-wechat，
 *      然后 /wechat login / /wechat on）。
 *   ② 插件**启用但没登录**时：如实报"没配好/没登录"（绝不说 ready），并给出下一步命令。
 *
 * 用假 home 跑真 CLI，断言屏幕输出。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-slashwx-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-slashwx-ws-'));
process.env.SHEN_HOME=home;
const {HOME}=await import('../src/config.mjs');
assert.equal(HOME,home,'必须用临时目录');

function run(input,args=[]){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{cwd:workspace,
   // SHEN_DEBUG=1：插件装配日志默认静音（核心自己的口径）。③ 要断言"启动时通道状态报
   // not_configured"，那是插件装配时的一行日志 —— 按核心给的开关打开它，不是放宽断言。
   env:childEnv({SHEN_HOME:home,NO_COLOR:'1',SHEN_DEBUG:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}
const strip=text=>String(text).split('\n').filter(line=>!/ExperimentalWarning|trace-warnings/.test(line)).join('\n');

try{
 // 先把模型登记上，否则 CLI 起不来（纯本地配置）
 const added=await run('',['model','add','main','--url','http://127.0.0.1:1/v1','--name','mock','--key','sk-test']);
 assert.equal(added.code,0,strip(added.err).slice(0,200));

 // ---------- ① 插件没启用：/wechat 必须说清"它现在是插件 + 怎么开" ----------
 {
  // §不写 plugins.json：connector-wechat 的 defaultEnabled 就是 false
  const r=await run('/wechat status\n/wechat\n/exit\n');
  const out=strip(r.out);
  assert.equal(r.code,0,`退出码要干净：${strip(r.err).slice(0,200)}`);
  assert.match(out,/微信现在是插件 connector-wechat/,
   `没启用时必须说清"微信是插件"（不能静默、也不能假装核心还有微信）：${JSON.stringify(out.slice(-400))}`);
  assert.match(out,/核心不再内置/,'要说清核心不再内置微信（否则会有两条真相）');
  assert.match(out,/还没登录/,'没登录要如实说没登录');
  assert.match(out,/通道本来就没开/,'没开通道也要如实说');
  assert.match(out,/\/plugins enable connector-wechat/,'要给出下一步：怎么把插件打开');
  assert.match(out,/\/wechat login/,'要给出打开之后怎么登录');
  assert.match(out,/\/wechat on/,'要给出打开之后怎么开通道');
  console.log('  ① 插件没启用时 /wechat status 说清了"它是插件 + 怎么开" ✔');
 }

 // ---------- ①b `/wechat` 不带子命令 = status（口径与老版本一致）----------
 {
  const r=await run('/wechat\n/exit\n');
  const out=strip(r.out);
  assert.match(out,/微信现在是插件 connector-wechat/,'`/wechat` 默认就是 status，不能静默');
  console.log('  ①b `/wechat` 不带子命令仍然是 status ✔');
 }

 // ---------- ② 插件启用但没登录：如实报 not_configured，并给下一步 ----------
 {
  writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
   'connector-wechat':{enabled:true,config:{}},
   'ui-web':{enabled:false,config:{}},
  }},null,1),'utf8');

  const r=await run('/wechat status\n/exit\n');
  const out=strip(r.out);
  const tail=out.slice(-600);
  assert.equal(r.code,0,`退出码要干净：${strip(r.err).slice(0,200)}`);
  // 通道状态是插件自己报的：没登录 → not_configured（绝不能说 ready/已登录）
  assert.match(out,/not_configured/,`没配好时状态必须是 not_configured（不许说 ready）：${JSON.stringify(tail)}`);
  assert.ok(!/状态是 ready|通道已开 · 账号/.test(out),'没登录却报"ready/通道已开"');
  // 人话 + 下一步
  assert.match(out,/没登录过微信|还没登录|先运行 shen wechat login/,
   `要如实说没登录，并给出下一步：${JSON.stringify(tail)}`);
  assert.match(out,/wechat login|wechat_login/,'要给出下一步命令（登录）');
  assert.match(out,/没配好就说没配好/,'口径要明确：没配好就说没配好');
  console.log('  ② 插件启用但没登录：如实报 not_configured，并给出下一步 ✔');
 }

 // ---------- ③ 通道的 not_configured 口径在启动行上也一致（不是两套真相）----------
 // 注意：这里**不**断言 `/plugins show` 的"状态"字段。
 //   那个字段是**插件**的装配状态（connector-wechat 装配成功 = ready/就绪），
 //   不是**通道**的配置状态（没登录 = not_configured）。两者本来就不同，别混成一个。
 {
  const r=await run('/exit\n');
  const out=strip(r.out);
  assert.match(out,/\[connector-wechat\] 微信通道已登记（not_configured）/,
   `插件装配时通道状态必须报 not_configured（不许说 ready）：${JSON.stringify(out.slice(0,700))}`);
  console.log('  ③ 启动时通道状态也是 not_configured（与 /wechat status 一个口径）✔');
 }

 console.log('shen slash-wechat tests: OK（/wechat 永不静默：没启用说怎么开，没登录说下一步）');
}catch(error){
 console.error('shen slash-wechat tests: FAILED');
 throw error;
}finally{
 try{rmSync(home,{recursive:true,force:true});}catch{}
 try{rmSync(workspace,{recursive:true,force:true});}catch{}
}

/**
 * 删掉的断言（以及为什么）——不许用假断言换绿灯：
 *
 *  · `/wechat off` "本来就没开"不静默：`stopWechatNow` 那套（以及 `stopWechatNow` 里
 *    `if(!wechatChannel)return;`）在核心里已经不存在；核心里没有"核心自己的微信通道"可关，
 *    这条命令现在由插件实现（`/wechat off` → 插件的 wechat 命令）。没启用插件时它根本
 *    不是这个命令（见 ① 的输出），启用后关的是插件通道。**原文的行为不可达，故删除。**
 *  · status 报「待发：N 条」队列积压：那是核心 outbox（`outboxStats(HOME)`）的说法。
 *    核心不再有 outbox，队列属于插件的 store；`wechat_status` 工具照旧报 pendingOutbox，
 *    但那不是 `/wechat status` 这条 CLI 命令的输出了。**这个不变量在核心侧已不存在，故删除。**
 *  · `/wechat interrupt` "通道没开"、`/wechat send` 直接入队 + 条数对得上、
 *    `/status` 带 `"微信待发": N`：全部依赖"核心拥有微信通道和 outbox"这个前提，
 *    新架构下前提没了。通道自己的状态/收发现由插件负责，插件侧行为由
 *    tools/plugin-ui-channel-test.mjs 与 plugins/connector-wechat 自己的用例覆盖。
 */
