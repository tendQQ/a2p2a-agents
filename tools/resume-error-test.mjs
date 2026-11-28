import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKernel} from '../src/runtime.mjs';

/**
 * 回归：**恢复会话失败时，必须把真实原因报出来。**
 *
 * 用户实测（启动就挂）：
 *     错误：session "shen-muve2zob" already exists
 * 这句话查不出任何东西。真因在于 runtime 里：
 *     if(resume){ try{ handle=await ctx.agents.resume(...) } catch{ handle=null } }   // ← 真实错误被吞
 *     if(!handle) handle=await ctx.agents.create(...)                                 // ← 撞上"磁盘上已有日志"
 * 也就是说，**"已存在"只是第二现场**：resume 已经在磁盘上看到了这个会话，只是没恢复成，
 * 而它的失败原因被 catch 掉了。这个测试把 resume 弄失败，验证真实原因必须出现。
 */
const home=mkdtempSync(join(tmpdir(),'shen-resume-err-'));
process.env.SHEN_RESUME_ERR_KEY='<REDACTED>';

const server=createServer((_req,res)=>{
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'x',choices:[{index:0,delta:{role:'assistant',content:'好'},finish_reason:null}]});
 send({id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));

const kernel=await createKernel({
 models:[{id:'m',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'x',
  apiKeyEnv:'SHEN_RESUME_ERR_KEY',contextWindow:8192,maxTokens:1024}],
 home,persona:'你是深。',onEvent:()=>{}});

try{
 // ---------- ① 先正常建一个会话，**真跑一轮**让日志落到磁盘 ----------
 // （日志是在第一次真正写入时才 materialize 的，光 createAgent 不会产生文件）
 await kernel.createAgent({sessionId:'s1',route:'m',modelName:'x',tools:[]});
 await kernel.submit('s1','你好');
 await kernel.closeAgent('s1');

 // ---------- ② 正常恢复：不该报错（别把好路走坏） ----------
 const resumed=await kernel.createAgent({sessionId:'s1',route:'m',modelName:'x',tools:[],resume:true});
 assert.equal(resumed.agent.status,'idle','正常情况下必须能恢复');
 await kernel.closeAgent('s1');
 console.log('  ① 正常恢复没问题 ✔');

 // ---------- ③ 把日志写坏 → resume 会失败 ----------
 const sessionsRoot=join(home,'sessions');
 const slugDir=readdirSync(sessionsRoot)[0];
 const logFile=join(sessionsRoot,slugDir,'s1','session.v4.jsonl');
 assert.ok(existsSync(logFile),`要能找到会话日志：${logFile}`);
 writeFileSync(logFile,'{这不是 JSON\n','utf8');

 let caught=null;
 try{
  await kernel.createAgent({sessionId:'s1',route:'m',modelName:'x',tools:[],resume:true});
 }catch(error){caught=error;}

 assert.ok(caught,'日志坏了就必须报错，不能装作没事');
 const message=String(caught.message||caught);
 // ★ 这是核心：真实原因必须在，不能只有一句"已存在"
 assert.match(message,/恢复会话「s1」失败/,'要说清是"恢复会话"失败，而不是丢一句 already exists');
 assert.match(message,/真实原因：/,'要带出 resume 的真实错误');
 assert.ok(!/^session "s1" already exists$/.test(message.trim()),
  `不能只报"已存在"（那就是用户看到的、查不出原因的版本）：${message}`);
 // 坏日志引发的解析错误要能看见
 assert.match(message,/JSON|解析|损坏|corrupt|unexpected|token/i,
  `坏日志的原因要能看出来：${message}`);
 // 要给出可操作的出路
 assert.match(message,/`a2p2a new`（或在启动参数里加 new）。/,'要告诉用户怎么开新会话走出去');
 console.log('  ② 恢复失败时报的是真实原因 + 出路 ✔');
 console.log(`     ${message.split('\n')[0].slice(0,110)}`);

 // ---------- ④ 老会话的日志不能被这次失败搞掉（用户的历史还在） ----------
 assert.ok(existsSync(logFile),'失败也不能把老日志删了');

 await kernel.close();
 console.log('shen resume-error tests: OK（恢复失败要说真原因，不能只丢"已存在"）');
}finally{
 await kernel.close().catch(()=>{});
 await new Promise(resolve=>server.close(resolve));
}
