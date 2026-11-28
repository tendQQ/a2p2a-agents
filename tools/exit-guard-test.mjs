/**
 * 退出兜底（改进清单 #10）：不许再在 500ms 上硬切，退不掉要把"谁不放手"报出来。
 *
 * 为什么要有这条测试：`bin/shen.mjs` 原来的 `setTimeout(()=>process.exit(...),500)` 是
 * **盲切**——它既可能切在大库 checkpoint 之前（白 checkpoint），也永远说清是哪不退出。
 * 这条测试用**真的活句柄**（一个听着的 HTTP 服务器 = 现实里的 MCP 子进程/长轮询）证明：
 *   ① 没有残留句柄时，进程自己就退，兜底不插嘴（stderr 一个字不写）；
 *   ② 有残留句柄时，等到宽限期才退，并且**报出句柄类型与数量**；
 *   ③ 退出码由调用方给，兜底只搬运、不改语义（0 还是 0，3 还是 3）；
 *   ④ `bin/shen.mjs` 真的接上了这个机制，而且宽限期 ≥ 2s（防止有人又内联一个 500）。
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {describeActiveHandles} from '../src/exit-guard.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const guardUrl=pathToFileURL(join(here,'..','src','exit-guard.mjs')).href;

/** 起一个子进程（stdin 关掉，piped 输出），跑完把 code/stderr/耗时交回来。 */
function runChild(script){
 return new Promise((resolve,reject)=>{
  const startedAt=Date.now();
  const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  let out='',err='';
  child.stdout.on('data',chunk=>{out+=chunk;});
  child.stderr.on('data',chunk=>{err+=chunk;});
  child.on('error',reject);
  // 兜底超时：真挂住了就是失败（这条测试本身就是防挂住的）
  const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error(`子进程 ${8000}ms 没退出：\n${out}\n${err}`));},8000);
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err,ms:Date.now()-startedAt});});
 });
}

// ① 没有残留句柄：进程自己就该退，兜底不插嘴
{
 const result=await runChild(`import {armExitWatchdog} from ${JSON.stringify(guardUrl)};
armExitWatchdog({graceMs:1500,code:0});`);
 assert.equal(result.code,0,`正常退出码必须是 0，实际 ${result.code}\n${result.err}`);
 assert.ok(result.ms<1400,`没有残留句柄时不该等满宽限期（等了 ${result.ms}ms）`);
 assert.ok(!/active handles/.test(result.err),`没有残留句柄时不许报句柄：${JSON.stringify(result.err)}`);
}

// ② 有残留句柄：等宽限期、报类型与数量、退出码 0
{
 const result=await runChild(`import {createServer} from 'node:http';
import {armExitWatchdog} from ${JSON.stringify(guardUrl)};
armExitWatchdog({graceMs:600,code:0});
// 一个真的在听的服务器 = 现实里的"还有人不放手"
const server=createServer(()=>{});
server.listen(0,'127.0.0.1',()=>process.stdout.write('listening\\n'));`);
 assert.equal(result.code,0,`有句柄时退出码仍必须是 0，实际 ${result.code}\n${result.err}`);
 assert.match(result.out,/listening/,`子进程应当真的把服务器起起来了：${JSON.stringify(result.out)}`);
 assert.ok(result.ms>=550,`必须等够宽限期再退（实际 ${result.ms}ms，说明还在硬切）`);
 assert.equal(result.err,'(On exit, 1 active handles remained: Server×1; after 600 ms, forcing exit with code 0）\n');
}

// ③ 退出码只搬运、不改语义：给 3 就退 3
{
 const result=await runChild(`import {createServer} from 'node:http';
import {armExitWatchdog} from ${JSON.stringify(guardUrl)};
armExitWatchdog({graceMs:300,code:3});
const server=createServer(()=>{});
server.listen(0,'127.0.0.1');`);
 assert.equal(result.code,3,`退出码必须原样搬运（期望 3，实际 ${result.code}）\n${result.err}`);
 assert.equal(result.err,'(On exit, 1 active handles remained: Server×1; after 300 ms, forcing exit with code 3）\n');
}

// ④ 句柄清单本身：类型/数量对得上，std 三件套不算
{
 const before=describeActiveHandles();
 assert.equal(before.total,before.counts.reduce((sum,row)=>sum+row.count,0),'total 必须等于各类数量之和');
 assert.ok(!before.counts.some(row=>['stdout','stderr','stdin','WriteStream'].includes(row.name)),
  `标准输入输出不算"没释放的句柄"：${JSON.stringify(before.counts)}`);
 const server=createServer(()=>{});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const during=describeActiveHandles();
 await new Promise(resolve=>server.close(resolve));
 assert.ok(during.counts.some(row=>row.name==='Server'),`听着端口的服务器必须被数出来：${JSON.stringify(during.counts)}`);
}

// ⑤ 接线检查：bin/shen.mjs 用的是这个机制，宽限期 ≥ 2000ms，旧的 500ms 硬切不在了
{
 const source=readFileSync(join(here,'..','bin','shen.mjs'),'utf8');
 assert.match(source,/from '\.\.\/src\/exit-guard\.mjs'/,`bin/shen.mjs 没有接 src/exit-guard.mjs`);
 assert.match(source,/armExitWatchdog\(\{graceMs:EXIT_GRACE_MS,code:process\.exitCode\?\?0\}\)/,
  'bin/shen.mjs 的退出兜底改过口径了？请同步这条测试');
 const grace=/const EXIT_GRACE_MS=(\d+);/.exec(source);
 assert.ok(grace,`bin/shen.mjs 里找不到 EXIT_GRACE_MS`);
 assert.ok(Number(grace[1])>=2000,`退出宽限期必须 ≥ 2000ms（现在 ${grace[1]}ms；500ms 会切在 checkpoint 前面）`);
 assert.ok(!/setTimeout\(\(\)=>process\.exit\(process\.exitCode\?\?0\),500\)/.test(source),
  '500ms 硬切又回来了');
}

console.log('shen2 exit guard test: OK（无句柄即刻退、有句柄报类型后退、退出码不变、宽限期 2s）');
