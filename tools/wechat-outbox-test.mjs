import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {queueOutbox,outboxStats,outboxReport,drainOutbox,outboxPath}=await import('../plugins/connector-wechat/store.mjs');

/**
 * 回归：outbox 发不出去时**刷屏**，而且**看不出积了多少**。
 *
 * 用户实测：终端里被刷了几百行一模一样的
 *   「微信通道：outbox 有 1 条没发出去，已放回队列」
 * 而且他看不出到底压了多少条、卡了多久（原话："我还收不到有多少呢"）。
 *
 * 两个毛病：
 *   ① 每 2 秒重试一次，每失败一次就喊一嗓子 —— 状况根本没变也喊
 *   ② 喊的是"这一次失败了几条"，不是"队列里到底压了几条"
 */
const home=mkdtempSync(join(tmpdir(),'shen-outbox-'));

// ---------- ① 队列里压了多少条，要能数出来 ----------
{
 assert.equal(outboxStats(home).count,0,'空队列是 0');
 queueOutbox(home,{to:'u1',text:'第一条'});
 queueOutbox(home,{to:'u1',text:'第二条'});
 assert.equal(outboxStats(home).count,2,'两条要数成 2');
 assert.ok(outboxStats(home).bytes>0,'顺便给出字节数（用来判断队列有没有变）');
 // 坏行不算"待发"：drain 会把它丢掉，不该出现在积压数字里
 writeFileSync(outboxPath(home),'这不是 JSON\n','utf8');
 assert.equal(outboxStats(home).count,0,'坏行不算待发');
}

// ---------- ② 同一句话不许反复喊；要说总量；退避要有上限 ----------
{
 const first=outboxReport({backlog:1,failed:1,streak:1});
 assert.match(first.message,/outbox 有 1 条/,'要说清**总量**');
 assert.ok(first.retryMs>0,'要有退避（不然每 2 秒拿 API 和日志刷屏）');

 const again=outboxReport({backlog:1,failed:1,streak:2});
 assert.equal(again.state,first.state,'状况没变 → state 一样，调用方据此闭嘴');
 assert.ok(again.retryMs>first.retryMs,'连续失败要退避得更久');

 const grew=outboxReport({backlog:3,failed:1,streak:3});
 assert.notEqual(grew.state,first.state,'积压变多 → state 变了，要再说一次');
 assert.match(grew.message,/3 条/,'必须报总量，不是这一次的数量');

 const capped=outboxReport({backlog:1,failed:1,streak:99});
 assert.ok(capped.retryMs<=60_000,`退避要有上限，实际 ${capped.retryMs}`);

 const fine=outboxReport({backlog:0,failed:0,streak:0});
 assert.equal(fine.message,'','没失败就不要说话');
 assert.equal(fine.retryMs,0,'没失败就不退避');
}

// ---------- ③ 发不出去的东西要留在队列里，而且要能看出在积 ----------
{
 const home2=mkdtempSync(join(tmpdir(),'shen-outbox2-'));
 queueOutbox(home2,{to:'u1',text:'发不出去的'});
 const result=await drainOutbox(home2,async()=>{throw new Error('网络炸了');});
 assert.equal(result.failed,1,'失败的条数要如实报');
 assert.equal(outboxStats(home2).count,1,'失败的要回到队列里（不能被吞掉）');
 const report=outboxReport({backlog:outboxStats(home2).count,failed:result.failed,streak:1});
 assert.match(report.message,/1 条/,'告警要跟队列里的真实积压对上');
}

// ---------- ④ 片级重排：只补没发出去的那片，已发出的绝不重发 ----------
{
 const home3=mkdtempSync(join(tmpdir(),'shen-outbox3-'));
 queueOutbox(home3,{to:'u1',text:'第一段'});
 queueOutbox(home3,{to:'u1',text:'第二段'});
 queueOutbox(home3,{to:'u1',text:'第三段'});
 const left=()=>readFileSync(outboxPath(home3),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
 // 第二条只发出去一半（精确到片）
 const result=await drainOutbox(home3,async item=>item.text==='第二段'
  ?{sent:['前半'],failed:[{text:'后半',error:'限流了'}]}
  :true);
 assert.equal(result.sent,2,'整条成功的算 sent');
 assert.equal(result.failed,1,'有片没发出去的算 failed');
 assert.deepEqual(left().map(i=>i.text),['后半'],'只有没发出去的那片回到队列（已发出的不重发）');
 assert.equal(left()[0].to,'u1','收件人要保住');
 console.log('  片级重排：只补没发出去的那片 ✔');
}

// ---------- ⑤ 失败原因不能再被吞掉（这就是"为什么老是发不出去"的线索）----------
{
 const home4=mkdtempSync(join(tmpdir(),'shen-outbox4-'));
 queueOutbox(home4,{to:'u1',text:'会被拒的'});
 const rejected=await drainOutbox(home4,async()=>({sent:[],failed:[{text:'会被拒的',error:'发送返回异常：{"ret":-2}'}]}));
 assert.equal(rejected.failures.length,1,'要留下失败原因');
 assert.match(rejected.failures[0].error,/ret.*-2/,'原因要原样带出来');
 assert.equal(rejected.failures[0].to,'u1','要知道是发给谁的');

 const home5=mkdtempSync(join(tmpdir(),'shen-outbox5-'));
 queueOutbox(home5,{to:'u1',text:'会抛错的'});
 const thrown=await drainOutbox(home5,async()=>{throw new Error('请求超时（15000ms）');});
 assert.match(thrown.failures[0].error,/请求超时/,'回调抛错时原因也不能丢');
 assert.equal(thrown.failed,1);

 // 原因要进告警文案（用户能直接看到）
 const report=outboxReport({backlog:1,failed:1,streak:1,reason:thrown.failures[0].error});
 assert.match(report.message,/请求超时/,'告警里要带原因，不能只说"发不出去"');
 assert.equal(report.reason,'请求超时（15000ms）');
 console.log('  失败原因不再被吞（事件 / catch / 落盘三处）✔');
}

// ---------- ⑥ 老语义不能动：回调返回 false = 整条失败要重排 ----------
// （我第一版差点把它偷偷改成"丢弃"，这条钉住它）
{
 const home6=mkdtempSync(join(tmpdir(),'shen-outbox6-'));
 queueOutbox(home6,{to:'u1',text:'老语义'});
 const result=await drainOutbox(home6,async()=>false);
 assert.equal(result.failed,1,'返回 false 仍然是"整条失败"');
 assert.equal(outboxStats(home6).count,1,'整条写回队列下次再试');
 assert.equal(result.sent,0);
 // 明确丢弃要用 {drop:true}，不能靠 false
 const home7=mkdtempSync(join(tmpdir(),'shen-outbox7-'));
 queueOutbox(home7,{to:'u1',text:'该丢的'});
 const dropped=await drainOutbox(home7,async()=>({drop:true}));
 assert.equal(dropped.failed,0,'明确丢弃不算失败');
 assert.equal(outboxStats(home7).count,0,'丢弃的不能留在队列里（否则变成永远发不出去的毒条目）');
 console.log('  老语义（false = 整条重排）/ 丢弃（drop）分工清楚 ✔');
}

console.log('shen wechat outbox tests: OK（积压看得见，告警不刷屏，只补没发出去的那片）');
