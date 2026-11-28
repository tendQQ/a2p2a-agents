import assert from 'node:assert/strict';import {createServer} from 'node:http';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createKernel} from '../src/runtime.mjs';
/**
 * r37：通知分级已删除（用户口径 2026-11-14「取消叫不叫我…我只需要你醒就可以了」）。
 * 这个文件原来断言 r22 的三态（silent 只留诊断 / normal 攒到下一步 / urgent 才叫醒），
 * 那套语义已被用户明确废除。现在断言的是新事实：**三种调用一律 'woken'，并且都真的多跑一轮 HTTP**。
 */
const home=mkdtempSync(join(tmpdir(),'shen-r22-notify-'));console.log('SHEN_HOME='+home+'\nDB='+join(home,'brain/knowledge.db'));
const bodies=[];const model=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;bodies.push(JSON.parse(raw));res.writeHead(200,{'content-type':'text/event-stream'});for(const o of [{id:'x',choices:[{index:0,delta:{role:'assistant',content:'已知悉'},finish_reason:null}]},{id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}]}])res.write('data: '+JSON.stringify(o)+'\n\n');res.end('data: [DONE]\n\n');});await new Promise(r=>model.listen(0,'127.0.0.1',r));process.env.SHEN_R22_NOTIFY_KEY='mock-key';const kernel=await createKernel({models:[{id:'m',baseURL:`http://127.0.0.1:${model.address().port}/v1`,model:'mock',apiKeyEnv:'SHEN_R22_NOTIFY_KEY',contextWindow:8192}],home,persona:'',onEvent:()=>{}});const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 await kernel.createAgent({sessionId:'front',cwd:home,route:'m',tools:[]});await kernel.submit('front','建立对话');
 // 三种老调用：不带 level / {level:'silent'} / {level:'normal'} —— 全部 woken，全部真叫醒
 for(const row of [{label:'不带等级',options:undefined},{label:'silent',options:{level:'silent'}},{label:'normal',options:{level:'normal'}}]){
  const before=bodies.length;
  const marker=`诊断-${row.label}`;
  const mode=row.options?kernel.notify('front',marker,row.options):kernel.notify('front',marker);
  assert.equal(mode,'woken',`${row.label} 也必须返回 woken（分级已删除）`);
  for(let i=0;i<100&&bodies.length===before;i+=1)await sleep(30);
  assert.ok(bodies.length>before,`${row.label} 必须真的叫醒（HTTP 增量 0）`);
  assert.ok(JSON.stringify(bodies.at(-1)).includes(marker),`${row.label} 的内容要进新的那一轮上下文`);
  await sleep(150);
  console.log(`PASS ${row.label} → woken，且真多跑一轮 HTTP（${before} → ${bodies.length}）`);
 }
 assert.equal(kernel.notify('missing','x',{level:'normal'}),null);console.log('PASS 会话不存在返回 null');
 // 分级已删除：老调用传个非法等级也不该抛（参数一律忽略），照样叫醒
 const beforeBad=bodies.length;
 assert.equal(kernel.notify('front','非法等级也照叫',{level:'bad'}),'woken');
 for(let i=0;i<100&&bodies.length===beforeBad;i+=1)await sleep(30);
 assert.ok(bodies.length>beforeBad);
 console.log('PASS 非法等级不再抛错（分级已删除，参数忽略），照样叫醒');
 console.log('watchdog-notify-test: OK（分级已删除：三种调用一律 woken 并真叫醒）');
}finally{await kernel.close();model.closeAllConnections();await new Promise(r=>model.close(r));}
