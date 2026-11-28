import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKernel} from '../src/runtime.mjs';

/**
 * 压缩只由用户触发（口径 2026-10-30），所以这里钉两件事：
 *  ① `/compact` 真的能压：把中段历史换成一条摘要，压力要真的降下来；
 *  ② 自动压缩**关着**：压力过线也不许自己压（DSH 压缩器以 auto:false 挂）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-cpt-'));
process.env.SHEN_CPT_KEY='sk-cpt-test-1234';
let calls=0;

const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 calls++;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 const pad='z'.repeat(4000);
 send({id:'x',choices:[{index:0,delta:{role:'assistant',content:pad},finish_reason:null}]});
 send({id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1500,completion_tokens:1500}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));

try{
 const kernel=await createKernel({
  models:[{id:'m',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'x',
   apiKeyEnv:'SHEN_CPT_KEY',contextWindow:2000,maxTokens:512}],
  home,persona:'你是深。',onEvent:()=>{}});

 const handle=await kernel.createAgent({sessionId:'s',cwd:home,route:'m',modelName:'x',tools:[]});
 for(let index=1;index<=3;index++){
  await kernel.submit('s','长内容 '.repeat(200));
  await new Promise(resolve=>setTimeout(resolve,120));
 }

 const meter=kernel.ctx.get('tokenMeter');
 const before=meter.measure(handle.agent.session).totalTokens;
 assert.ok(before>1000,`压缩前应该有压力，实际 ${before}`);

 const result=await kernel.compact('s');
 assert.ok(result&&result.summarySeq!==undefined,`手动压缩必须返回摘要，实际 ${JSON.stringify(result)?.slice(0,120)}`);
 assert.ok(result.shadowedSeqs?.length>0,`要有被压掉的历史段，实际 ${result.shadowedSeqs?.length}`);

 const after=meter.measure(handle.agent.session).totalTokens;
 assert.ok(after<before,`压缩后压力必须下降：${before} → ${after}`);
 console.log(`  压缩：${before} → ${after} token，压掉 ${result.shadowedSeqs.length} 段`);

 // 不存在的会话要报错，不能静默
 await assert.rejects(()=>kernel.compact('不存在的会话'),/没有会话/);

 // ---------- 自动压缩已经关掉：过了建议线也**不许**自己压 ----------
 // 用户口径 2026-10-30：压缩靠模型总结是对的，但**什么时候压由用户决定**。
 {
  const autoHome=mkdtempSync(join(tmpdir(),'shen-auto-'));
  const events=[];
  const kernel2=await createKernel({
   models:[{id:'m',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'x',
    apiKeyEnv:'SHEN_CPT_KEY',contextWindow:2000,maxTokens:512}],
   home:autoHome,persona:'你是深。',compactAtRatio:0.2,onEvent:event=>events.push(event)});
  const h2=await kernel2.createAgent({sessionId:'a',cwd:autoHome,route:'m',modelName:'x',tools:[]});
  for(let index=1;index<=6;index++){
   await kernel2.submit('a','长内容 '.repeat(200));
   await new Promise(resolve=>setTimeout(resolve,150));
  }
  const pressure=kernel2.contextPressure('a');
  assert.ok(pressure&&pressure.ratio>=pressure.threshold,
   `测试前提：压力要真的过线，实际 ${JSON.stringify(pressure)}`);
  assert.equal(events.filter(event=>event.type==='compacted').length,0,
   '自动压缩必须关掉：压缩只由用户的 /compact 触发');
  // 用户自己压，才真的压
  const manual=await kernel2.compact('a');
  assert.ok(manual&&manual.summarySeq!==undefined,'用户 /compact 必须能压');
  const afterManual=kernel2.contextPressure('a');
  assert.ok(afterManual.used<pressure.used,`用户压完压力要降：${pressure.used} → ${afterManual.used}`);
  console.log(`  不自动压（压力 ${(pressure.ratio*100).toFixed(0)}% 也等着）；用户 /compact 后 ${pressure.used} → ${afterManual.used} token`);
  void h2;
  await kernel2.close();
 }

 // ---------- 窗口对齐：不填 contextWindow 时用 pi-ai 模型表里的真实值 ----------
 // 用户口径（2026-10-17）：deepseek-flash 是 **100 万** 上下文，要跟 DSH 完全对齐。
 // 踩过：我们以前写死 65536（甚至不填时 pi-ai 默认 262144），一轮截图就把上下文撑爆。
 {
  const winHome=mkdtempSync(join(tmpdir(),'shen-window-'));
  const kernel4=await createKernel({
   models:[{id:'m',baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash',apiKeyEnv:'SHEN_CPT_KEY'}],
   home:winHome,persona:'你是深。',onEvent:()=>{}});
  const llm=kernel4.ctx.get('llm');
  const info=await llm.resolveModelInfo('m','deepseek-flash',new AbortController().signal);
  assert.equal(info?.context?.contextWindow,1000000,
   `deepseek-flash 的窗口必须是 1000000（pi-ai 模型表），实际 ${info?.context?.contextWindow}`);
  console.log(`  窗口对齐：deepseek-flash = ${info.context.contextWindow} token（未写死，走 pi-ai 模型表）`);
  await kernel4.close();
 }

 // ---------- 思考档位：路由名带命名空间（不撞用户模型）+ 窗口认变体路由 ----------
 {
  const {effortRouteName}=await import('../src/runtime.mjs');
  const route=effortRouteName('main','high',['main','main-high']);
  assert.ok(route.startsWith('shen~effort~main~high'),`档位路由要带命名空间，实际 ${route}`);
  assert.notEqual(route,'main-high','不能和用户已有的模型 id 撞车');
  const clash=effortRouteName('main','high',['shen~effort~main~high']);
  assert.equal(clash,'shen~effort~main~high~1','真撞上也不覆盖，加序号');

  // 变体路由也要能查到窗口（以前只按基础模型 id 建表 → 档位下压力提示/压缩判断失效）
  const effortHome=mkdtempSync(join(tmpdir(),'shen-effort-'));
  const kernel5=await createKernel({
   models:[
    {id:'m',baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash',apiKeyEnv:'SHEN_CPT_KEY'},
    {id:'m-high',baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash',apiKeyEnv:'SHEN_CPT_KEY'},
   ],
   home:effortHome,persona:'你是深。',onEvent:()=>{}});
  const handle5=await kernel5.createAgent({sessionId:'s',cwd:effortHome,
   modelEntry:{id:'m',model:'deepseek-flash'},modelName:'deepseek-flash',effort:'high',tools:[]});
  void handle5;
  const pressure=kernel5.contextPressure('s');
  assert.ok(pressure&&pressure.window===1000000,
   `档位路由的窗口必须也是 1000000（否则压力提示失效），实际 ${JSON.stringify(pressure)}`);
  console.log(`  档位路由：${route} · 窗口 ${pressure.window}`);
  await kernel5.close();
 }

 await kernel.close();
 console.log('shen compact tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
