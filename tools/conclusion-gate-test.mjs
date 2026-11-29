import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {queueOutbox,drainOutbox,outboxIdState}=await import('../plugins/connector-wechat/store.mjs');
import {needsConclusion,logConclusionGate,settleConclusionDeliveries,sendMessageTools,clearDelivered,deliveredSince} from '../src/send-tool.mjs';
const home=mkdtempSync(join(tmpdir(),'shen-conclusion-gate-'));
process.env.SHEN_HOME=home;
console.log(`SHEN_HOME=${home}\nDB=${join(home,'brain/knowledge.db')}`);
let failed=0;
async function check(label,fn){try{await fn();console.log(`✔ ${label}`);}catch(e){failed++;console.log(`✘ ${label}\n${e.stack}`);}}
await check('① 用户轮 + 0 投递 + 已催 0 次 → retry',()=>assert.equal(needsConclusion({isUserAsk:true,deliveredCount:0,attempts:0}),'retry'));
await check('② 用户轮 + 0 投递 + 已催 1 次 → retry',()=>assert.equal(needsConclusion({isUserAsk:true,deliveredCount:0,attempts:1}),'retry'));
await check('③ 用户轮 + 0 投递 + 已催 2 次 → alarm',()=>assert.equal(needsConclusion({isUserAsk:true,deliveredCount:0,attempts:2}),'alarm'));
await check('④ 用户轮已投递 → ok',()=>{for(const attempts of [0,1,2])assert.equal(needsConclusion({isUserAsk:true,deliveredCount:1,attempts}),'ok');});
await check('⑤ 系统轮 shen-task + 0 投递 → ok',()=>{for(const attempts of [0,1,2])assert.equal(needsConclusion({isUserAsk:false,deliveredCount:0,attempts}),'ok');});
const src=readFileSync(new URL('../bin/shen.mjs',import.meta.url),'utf8');
const sig='async function channelTurnNarration(spec,sender,text,turnSeq,attachments=[])';
const body=src.slice(src.indexOf(sig),src.indexOf('function pluginBridge()',src.indexOf(sig)));
await check('⑥ 源码：原签名、5 处引用（含通道退出回声）、用户分支独占催办；relay 原闸保留',()=>{
 assert.ok(src.includes(sig+'{'));
 assert.equal((src.match(/sendToChannel\(/g)||[]).length,5);
 assert.ok(/const turnSource=new Map\(\)/.test(src));
 assert.ok(src.indexOf("turnSource.set(")<src.indexOf('await channelTurnNarration('));
 assert.match(src,/sourceKind==='wechat'\?'user':sourceKind/);
 assert.match(body,/turnSource.get\(`\$\{spec.id\}:\$\{turnSeq\}`\)/);
 const userAt=body.indexOf("if(sourceKind==='user'){");
 const systemAt=body.indexOf('  }else{',userAt);
 assert.ok(userAt>=0&&systemAt>userAt);
 const userBlock=body.slice(userAt,systemAt);
 assert.match(userBlock,/while\(true\)/);
 assert.match(userBlock,/needsConclusion\(\{isUserAsk:true,deliveredCount,attempts\}\)/);
 assert.equal((body.match(/await turn\('【系统】你还没有向用户交付结论/g)||[]).length,1);
 assert.ok(userBlock.includes("await turn('【系统】你还没有向用户交付结论"));
 assert.match(userBlock,/await chain;/);
 assert.match(userBlock,/await queue\(t\('cli\.channel-turn-narration\.turn-delivered-no-content'\).*,true\)/);
 assert.ok(body.lastIndexOf('finally{off();}')>systemAt,'监听覆盖催办，最终必释放');
 const relay=src.slice(src.indexOf('effects.handlers.relay=async payload=>{'),src.indexOf('effects.start();'));
 assert.ok(!relay.includes('needsConclusion')&&!relay.includes('nudgeMailbox'));
 assert.ok(relay.includes('shouldAutoSend(')&&relay.includes('deliveredViaTool(payload.channelId,text)'));
});
await check('日志落盘含必填字段，写失败被隔离',()=>{
 logConclusionGate(home,{channel:'wechat',turnSeq:1,sourceKind:'user',deliveredCount:0,action:'retry',note:'单测：第一次催办'});
 const row=JSON.parse(readFileSync(join(home,'send-gate.ndjson'),'utf8').trim());
 assert.ok(Date.parse(row.at));assert.equal(row.action,'retry');assert.equal(row.sourceKind,'user');
 const bad=join(home,'file-not-dir');writeFileSync(bad,'x');
 assert.doesNotThrow(()=>logConclusionGate(bad,{action:'alarm'}));
 console.log(`日志实际路径=${join(home,'send-gate.ndjson')}\n真实样例=${JSON.stringify(row)}`);
});
await check('失败但已排队不算真成功；成功才入台账',async()=>{
 clearDelivered();
 const tool=sendMessageTools({channels:()=>[{id:'wechat',send:async()=>({ok:false,queued:true,state:'offline'})}]})[0];
 const result=await tool.execute({channel:'wechat',text:'失败已排队'});
 assert.equal(result.sent,false);assert.equal(deliveredSince(0),0);
 const success=sendMessageTools({channels:()=>[{id:'wechat',send:async()=>({ok:true,queued:false})}]})[0];
 await success.execute({channel:'wechat',text:'通道成功接收'});assert.equal(deliveredSince(0),1);
 clearDelivered();
});
await check('微信 ok+queued 只算排队，outbox 真 sent 后才停止催办',async()=>{
 clearDelivered();
 const tool=sendMessageTools({channels:()=>[{id:'wechat',deliveryStatus:outboxIdState,send:async({to,text,id})=>{
  queueOutbox(home,{to:to||'owner',text,id});return {ok:true,queued:true,id};
 }}]})[0];
 await tool.execute({channel:'wechat',text:'回执验证'});
 assert.equal(deliveredSince(0),0);
 assert.equal(needsConclusion({isUserAsk:true,deliveredCount:deliveredSince(0),attempts:0}),'retry');
 const drain=new Promise((resolve,reject)=>setTimeout(()=>drainOutbox(home,async()=>({sent:['回执验证'],failed:[]})).then(resolve,reject),50));
 await settleConclusionDeliveries(0,{timeoutMs:1000});
 await drain;
 assert.equal(deliveredSince(0),1);
 assert.equal(needsConclusion({isUserAsk:true,deliveredCount:deliveredSince(0),attempts:1}),'ok');
 clearDelivered();
});
await check('回执等待有上限，失败不无限卡住',async()=>{
 clearDelivered();
 const tool=sendMessageTools({channels:()=>[{id:'wechat',deliveryStatus:outboxIdState,send:async({text,id})=>{queueOutbox(home,{to:'owner',text,id});return {ok:true,queued:true,id};}}]})[0];
 await tool.execute({channel:'wechat',text:'暂未确认'});
 await settleConclusionDeliveries(0,{timeoutMs:50});
 assert.equal(deliveredSince(0),0);
 clearDelivered();
});
console.log(`conclusion-gate-test: ${failed?'FAILED '+failed:'OK'}`);
process.exitCode=failed?1:0;
