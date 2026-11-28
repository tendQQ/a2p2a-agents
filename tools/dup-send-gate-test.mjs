/**
 * r19 验收：**"工具已经发过就闭嘴；一次都没发过才兜底一次"** 的闸门。
 *
 * 守四态（shouldAutoSend 是纯函数，直接钉）：
 *   ① toolOnly:true  + deliveredCount:1 → false（工具发过 → 内核不再自动转发）
 *   ② toolOnly:true  + deliveredCount:0 → true （一次没发 → 兜底）
 *   ③ toolOnly:false (任意条数)        → true （老行为，逐片叙述 / relay 照发）
 *   ④ isError:true  (任意组合)         → true （出错行不受开关影响）
 *
 * 再钉两处**接线**（纯函数对了但没人调，等于没改）：
 *   · bin/shen.mjs 的 channelTurnNarration 里出现 shouldAutoSend；
 *   · bin/shen.mjs 的 effects.handlers.relay 里出现 shouldAutoSend；
 *   · channelTurnNarration 的函数签名原样（tools/wechat-notify-test.mjs 有正则盯着它）。
 *
 * 纪律：只用临时 SHEN_HOME，不碰日常数据目录。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {shouldAutoSend,deliveredSince,noteDelivered,clearDelivered} from '../src/send-tool.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');

// ── 夹具：临时 home（先设环境再动态 import knowledge，它现算路径）────────────
const home=mkdtempSync(join(tmpdir(),'shen2-dupgate-'));
mkdirSync(join(home,'brain'),{recursive:true});
process.env.SHEN_HOME=home;
process.stdout.write(`  临时 home：${home}\n`);
process.stdout.write(`  脑库：${join(home,'brain','knowledge.db')}\n`);
process.stdout.write(`  配置：${join(home,'config.json')}\n`);

const fail=[];
async function check(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

// ── ① 四态 ──────────────────────────────────────────────────────────────────
await check('① toolOnly:true + 本轮投递 1 条 → 不自动发（false）',()=>{
 assert.equal(shouldAutoSend({toolOnly:true,deliveredCount:1,isError:false}),false);
});
await check('② toolOnly:true + 本轮 0 条 → 兜底一次（true）',()=>{
 assert.equal(shouldAutoSend({toolOnly:true,deliveredCount:0,isError:false}),true);
});
await check('③ toolOnly:false → 老行为（true，逐片叙述照发）',()=>{
 assert.equal(shouldAutoSend({toolOnly:false,deliveredCount:0,isError:false}),true);
 assert.equal(shouldAutoSend({toolOnly:false,deliveredCount:5,isError:false}),true);
});
await check('④ isError:true → 不受开关影响（true）',()=>{
 assert.equal(shouldAutoSend({toolOnly:true,deliveredCount:3,isError:true}),true);
 assert.equal(shouldAutoSend({toolOnly:false,deliveredCount:0,isError:true}),true);
});
await check('④b isError 优先于 toolOnly（工具发过也要发出错行）',()=>{
 assert.equal(shouldAutoSend({toolOnly:true,deliveredCount:99,isError:true}),true);
});

// ── ② deliveredSince：按"本轮起点"数条数，不给参数按 0 算（不炸） ─────────────
await check('deliveredSince：只数本轮起点之后的投递',()=>{
 clearDelivered();
 const t0=Date.now();
 noteDelivered('wechat','上一轮的话',t0-5000);
 assert.equal(deliveredSince(t0),0,'起点之前的投递不该算进来');
 noteDelivered('wechat','这一轮的话',t0+10);
 assert.equal(deliveredSince(t0),1);
 noteDelivered('wechat','这一轮第二句',t0+20);
 assert.equal(deliveredSince(t0),2);
 assert.equal(deliveredSince(undefined),3,'不给起点=从 0 算，返回台账总条数');
 clearDelivered();
});

// ── ③ 接线：两处出口都真的调了 shouldAutoSend，签名原样 ──────────────────────
const shen=readFileSync(join(root,'bin','shen.mjs'),'utf8');
const SIG='async function channelTurnNarration(spec,sender,text,turnSeq,attachments=[])';
await check('bin/shen.mjs：channelTurnNarration 签名原样',()=>{
 assert.ok(shen.includes(SIG),`找不到原签名（tools/wechat-notify-test.mjs 的 /\\.test/ 也会红）`);
});
await check('bin/shen.mjs：channelTurnNarration 里调了 shouldAutoSend',()=>{
 const start=shen.indexOf(SIG);
 assert.ok(start>=0,'找不到叙述器');
 const end=shen.indexOf('function pluginBridge()',start);
 assert.ok(end>start,'找不到叙述器的收尾标记（pluginBridge）');
 const body=shen.slice(start,end);
 assert.ok(body.includes('shouldAutoSend('),'叙述器里没有 shouldAutoSend —— 出口 A 没接上');
 assert.ok(body.includes('deliveredSince(turnStart)'),'叙述器里没有 deliveredSince(turnStart) —— 本轮计数没接上');
 assert.ok(body.includes('deliveredViaTool(spec.id,body)'),'老闸（deliveredViaTool 精确比对）被删了，要保留做双保险');
 assert.ok(body.includes('（兜底：模型没用 send_message，按老路径发了一次）'),'兜底那一行终端提示没了 —— 安全阀要有');
});
await check('bin/shen.mjs：effects.handlers.relay 里调了 shouldAutoSend',()=>{
 const start=shen.indexOf('effects.handlers.relay=async payload=>{');
 assert.ok(start>=0,'找不到 relay handler');
 const end=shen.indexOf('effects.start();',start);
 assert.ok(end>start,'找不到 relay handler 的收尾标记（effects.start）');
 const body=shen.slice(start,end);
 assert.ok(body.includes('shouldAutoSend('),'relay 里没有 shouldAutoSend —— 出口 B 没接上');
 assert.ok(body.includes('deliveredViaTool(payload.channelId,text)'),'relay 的老闸被删了，要保留');
});
await check('src/send-tool.mjs：shouldAutoSend / deliveredSince 都导出了',async()=>{
 const mod=await import('../src/send-tool.mjs');
 assert.equal(typeof mod.shouldAutoSend,'function');
 assert.equal(typeof mod.deliveredSince,'function');
});

// ── ④ 逃生门接线：outputViaTool:false 时开关真的读成 false ───────────────────
await check('outputViaToolEnabled：读得到临时 config.json（关=老行为）',async()=>{
 const {outputViaToolEnabled}=await import('../src/knowledge.mjs');
 writeFileSync(join(home,'config.json'),JSON.stringify({outputViaTool:false}),'utf8');
 assert.equal(outputViaToolEnabled(),false,'写了 outputViaTool:false 还读成开 —— 逃生门没接上');
 writeFileSync(join(home,'config.json'),JSON.stringify({outputViaTool:true}),'utf8');
 assert.equal(outputViaToolEnabled(),true);
});

if(fail.length){
 process.stdout.write(`\n✘ dup-send-gate-test 失败 ${fail.length} 项：\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\n✔ dup-send-gate-test 全绿（四态 + 两处接线 + 逃生门）\n');
