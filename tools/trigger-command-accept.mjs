/**
 * `/trigger` 斜杠命令**真跑**验收（人工跑：`node tools/trigger-command-accept.mjs`）。
 *
 * 分工：
 *   · tools/trigger-command-test.mjs  —— 单测：解析、报错文案、goal 空格、off/on/rm，一秒跑完
 *   · 这个 —— **起真 CLI**（node bin/shen.mjs，真 main()、真 scheduler），把命令一条条敲进去，
 *     然后**真等 70 秒**，最后直接读 tasks 表：看是不是真的多出一行、origin 是不是 trigger:<id>
 *
 * 纪律：一律临时 SHEN_HOME，绝不碰真实的 ~/.shen2；开跑先打印解析出的 db 路径。
 * 模型走本机 mock HTTP（SSE），所以不联网、不需要真密钥。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {childEnv} from './_test-env.mjs';
import {openKnowledge} from '../src/knowledge.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-triggercmd-accept-'));
const wsRoot=join(home,'workspaces','accept');
mkdirSync(wsRoot,{recursive:true});
const dbPath=join(home,'brain','knowledge.db');
console.log(`临时 SHEN_HOME：${home}`);
console.log(`实际解析出的 db 路径：${dbPath}`);
console.log(`工作区目录：${wsRoot}`);
console.log('');

// ── mock 模型（后端任务跑起来要它；跑不跑得完不影响"有没有派活"的判定）──────
const requests=[];
const server=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 try{requests.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=obj=>res.write('data: '+JSON.stringify(obj)+'\n\n');
 send({id:'r',choices:[{index:0,delta:{role:'assistant',content:'收到，这就开始。'},finish_reason:null}]});
 send({id:'r',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:5}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {saveConfig,HOME}=await import('../src/config.mjs');
assert.equal(HOME,home,'必须用临时目录');
const {saveKey}=await import('../src/models.mjs');
saveKey(HOME,'SHEN_API_KEY','k');
saveConfig({baseURL,model:'mock'});

// 工作区先建好（`/trigger add` 会校验它存在）
{
 const knowledge=openKnowledge(home);
 knowledge.addWorkspace({id:'accept',name:'验收工作区',path:wsRoot});
 knowledge.close();
}

const lines=[];
const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
 cwd:wsRoot,
 env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'k',SHEN_NO_WINDOWS_MCP:'1',NO_COLOR:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true,
});
let out='',err='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{err+=chunk;});
const closed=new Promise(resolve=>child.on('close',code=>resolve(code)));

let cursor=0;
/** 等输出里出现 marker（从上次的位置往后找，避免撞到旧输出）。 */
function waitFor(marker,timeoutMs=180_000){
 return new Promise((resolve,reject)=>{
  const started=Date.now();
  const timer=setInterval(()=>{
   const at=out.indexOf(marker,cursor);
   if(at>=0){
    cursor=at+marker.length;
    clearInterval(timer);
    resolve();
    return;
   }
   if(Date.now()-started>timeoutMs){
    clearInterval(timer);
    reject(new Error(`等「${marker}」超时（${Math.round((Date.now()-started)/1000)}s）；输出尾部：\n${out.slice(-1500)}\n${err.slice(-800)}`));
   }
  },150);
 });
}
async function type(line,marker,timeoutMs){
 lines.push(line);
 child.stdin.write(line+'\n');
 if(marker)await waitFor(marker,timeoutMs);
}
/** 把从 start 到现在的输出切出来（贴原始输出用）。 */
function since(start){return out.slice(start);}
const mark=()=>out.length;

const query=sql=>{const db=new DatabaseSync(dbPath,{readOnly:true});try{return db.prepare(sql).all();}finally{db.close();}};

let failed=false;
try{
 // ── 0) 帮助入口：/help 里要看得到 /trigger；裸 /trigger 要打用法 + 事件类型 ──
 let atHelp=mark();
 await type('/help','/trigger');
 console.log('=== 0) /help 里的 /trigger（原来是隐形命令，这次必须有）===');
 console.log(since(atHelp).split('\n').filter(line=>line.includes('/trigger')||line.includes('/tasks')).join('\n'));
 console.log('');
 atHelp=mark();
 await type('/trigger','可用事件类型');
 console.log('=== 0b) 裸 /trigger（不带子命令 = 用法 + 事件类型）===');
 console.log(since(atHelp).trim());
 console.log('');

 // ── 1) 空表 ───────────────────────────────────────────────────────────────
 let at=mark();
 await type('/trigger list','还没有触发器');
 console.log('=== 1) /trigger list（空表）===');
 console.log(since(at).trim());
 console.log('');

 // ── 2) 三个错误分支（报错原文）─────────────────────────────────────────────
 at=mark();
 await type('/trigger add every 1m 不存在的工作区 目标','✖ 工作区');
 await type('/trigger add every 天天早上 accept 目标','能用的写法');
 await type('/trigger add on task.bogus accept 目标','可用事件类型');
 console.log('=== 2) 三个错误分支（工作区不存在 / spec 乱写 / 事件类型不认识）===');
 console.log(since(at).trim());
 console.log('');

 // ── 3) add every 1m ───────────────────────────────────────────────────────
 at=mark();
 await type('/trigger add every 1m accept 巡检：把队列里积压的单子过一遍','✔ 已加触发器');
 console.log('=== 3) /trigger add every 1m ===');
 console.log(since(at).trim());
 const idMatch=out.slice(at).match(/已加触发器 #(\d+)/);
 assert.ok(idMatch,'必须立刻打印新 id');
 const id=Number(idMatch[1]);
 console.log(`解析出的 id：${id}`);
 console.log('');

 // ── 4) list 看到它 ────────────────────────────────────────────────────────
 at=mark();
 await type('/trigger list','共 1 条');
 console.log('=== 4) /trigger list（有 1 条）===');
 console.log(since(at).trim());
 console.log('');

 // ── 5) off / on ───────────────────────────────────────────────────────────
 at=mark();
 await type(`/trigger off ${id}`,'已停用');
 await type(`/trigger on ${id}`,'已启用');
 console.log('=== 5) off / on（状态真的变了）===');
 console.log(since(at).trim());
 console.log(`表里 enabled=${query(`SELECT enabled FROM triggers WHERE id=${id}`)[0].enabled}`);
 console.log('');

 // ── 6) 加一条临时的，再 rm 掉 ─────────────────────────────────────────────
 at=mark();
 await type('/trigger add every 2h accept 这条是临时加的，马上删','✔ 已加触发器');
 const tmpMatch=out.slice(at).match(/已加触发器 #(\d+)/);
 const tmpId=Number(tmpMatch[1]);
 at=mark();
 await type(`/trigger rm ${tmpId}`,'✔ 已删除触发器');
 await type(`/trigger rm ${tmpId}`,'没有触发器');
 console.log('=== 6) rm（删掉 + 删不存在的那条）===');
 console.log(since(at).trim());
 console.log('');

 // ── 7) ★ 真等 70 秒：`every 1m` 必须真派活 ────────────────────────────────
 console.log('=== 7) 真等 70 秒（看 every 1m 会不会真的派活）===');
 const t0=Date.now();
 for(let step=1;step<=14;step+=1){
  await new Promise(resolve=>setTimeout(resolve,5000));
  const tasks=query('SELECT COUNT(*) AS n FROM tasks')[0].n;
  const last=query(`SELECT last_fired_at FROM triggers WHERE id=${id}`)[0].last_fired_at||'（空）';
  console.log(`t=${Math.round((Date.now()-t0)/1000)}s  tasks=${tasks}  last_fired_at=${last}`);
 }
 const waited=((Date.now()-t0)/1000).toFixed(1);

 // ── 8) 账单：tasks 表里到底多了什么 ───────────────────────────────────────
 const triggerRow=query(`SELECT * FROM triggers WHERE id=${id}`)[0];
 const taskRows=query('SELECT id,workspace,status,origin,goal,created_at FROM tasks ORDER BY id');
 console.log('');
 console.log(`=== 8) 等完 ${waited} 秒后的账（直接读 ${dbPath}）===`);
 console.log('SELECT * FROM triggers WHERE id='+id);
 console.log('  '+JSON.stringify(triggerRow));
 console.log('SELECT id,workspace,status,origin,goal,created_at FROM tasks ORDER BY id');
 for(const row of taskRows){
  console.log(`  #${row.id} workspace=${row.workspace} status=${row.status} origin=${JSON.stringify(row.origin)}`);
  console.log(`     goal=${JSON.stringify(row.goal)}`);
 }
 assert.ok(taskRows.length>=1,`等 ${waited} 秒后 tasks 必须真的多出行（实际 ${taskRows.length} 行）`);
 const firstTask=taskRows[0];
 assert.equal(firstTask.origin,`trigger:${id}`,'tasks.origin 必须是 trigger:<id>');
 assert.ok(firstTask.goal.startsWith('巡检：把队列里积压的单子过一遍'),'原目标要原样留在最前面');
 assert.match(firstTask.goal,/\[由触发器 \d+（cron：every 1m）于 .+ 自动派发\]/,'goal 里要有触发标记');
 assert.ok(triggerRow.last_fired_at,'last_fired_at 必须落库');
 console.log('');
 console.log(`判定：tasks 真多出 ${taskRows.length} 行 ✔   origin=trigger:${id} ✔   goal 带触发标记 ✔`);
 console.log(`判定：触发器 last_fired_at=${triggerRow.last_fired_at} ✔`);
 console.log(`判定：mock 模型收到 ${requests.length} 次请求（后端真的跑起来了）`);

 lines.push('/exit');
 child.stdin.write('/exit\n');
 const code=await closed;
 console.log('');
 console.log(`CLI 退出码：${code}`);
 console.log('敲进去的命令：');
 for(const line of lines)console.log(`  ${line}`);
}catch(error){
 failed=true;
 console.error(`\n✖ 验收失败：${error.message}`);
 console.error(`已经收到的输出尾部：\n${out.slice(-3000)}`);
 try{child.kill();}catch{}
}finally{
 await new Promise(resolve=>server.close(resolve));
 try{child.stdin.end();}catch{}
 if(!failed){
  console.log('');
  console.log(`临时目录（验收脚本自己删）：${home}`);
  rmSync(home,{recursive:true,force:true});
 }
 process.exitCode=failed?1:0;
}