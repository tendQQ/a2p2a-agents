import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {commandTools} from '../src/command-tools.mjs';

/**
 * 回归：**取消要真的取消**，不是标记一下。
 *
 * 背景（用户报的坑）：任务派出去跑歪了，点 task_cancel / 按 Ctrl+C，
 * 那条 `run_command` 却还在跑——最长要等它自己的超时上限（默认 120 秒、
 * 最长 600 秒）才回来。
 *
 * 根因：DSH 的取消是**协作式**的。它给工具主体一个 `exec.signal`，然后
 * **等工具停稳**（见 dsh-tools 的 ToolDefinition 契约："Async work must
 * observe or forward exec.signal and settle only after its owned work reaches
 * quiescence"）。原来的 run_command 压根不看 signal，于是整个取消链条断在这里。
 *
 * 这里验四件事：
 *   1. 中途取消 → 立刻结算（不是等命令自己跑完）
 *   2. 进程树真的死了（靠一个持续写文件的循环来证明，不是靠"没报错"）
 *   3. 已经取消的命令不再起进程
 *   4. 正常命令没被改坏
 */
const work=mkdtempSync(join(tmpdir(),'shen-cancel-'));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const withTimeout=(promise,ms,label)=>Promise.race([
 promise,
 new Promise((_resolve,reject)=>setTimeout(()=>reject(new Error(`${label}：${ms}ms 内没结算——取消没生效，工具主体一直挂着`)),ms)),
]);
const call=(tool,args,signal)=>tool.execute(args,{signal});

// ---------- 1. 中途取消：立刻结算 ----------
{
 const marker=join(work,'还在写.txt');
 // 每 400ms 追加一行：只要进程还活着，行数就会一直涨。
 // 所以"行数停止增长"能证明进程树真的死了，而不是"碰巧没报错"。
 const loop=`for($i=0;$i -lt 400;$i++){ Add-Content -LiteralPath '${marker}' -Value $i; Start-Sleep -Milliseconds 400 }`;
 const [runCommand]=commandTools({cwd:work});
 /**
 * 读标记文件行数。**必须容忍瞬时 EBUSY**：写方（pwsh 的 Add-Content）正在追加时
 * Windows 会锁住文件，`readFileSync` 直接抛（cancel-e2e 就是这么随机挂的）。
 * 多试几次，一直读不到返回 -1。
 */
async function count(){
 for(let attempt=0;attempt<50;attempt++){
  try{
   if(!existsSync(marker))return 0;
   return readFileSync(marker,'utf8').split('\n').filter(line=>line.trim()).length;
  }catch{await sleep(20);}
 }
 return -1;
}

 const controller=new AbortController();
 const started=Date.now();
 const running=withTimeout(call(runCommand,{command:loop},controller.signal),15_000,'取消后的命令');
 setTimeout(()=>controller.abort(),1_500);

 const result=await running;
 const elapsed=Date.now()-started;
 assert.equal(result.cancelled,true,`取消要如实回报，收到：${JSON.stringify(result).slice(0,200)}`);
 assert.ok(elapsed<10_000,`取消后要立刻结算，实际用了 ${elapsed}ms`);
 console.log(`  中途取消：${elapsed}ms 结算 ✔`);

 // ---------- 2. 进程树真的死了 ----------
 await sleep(500);
 const atCancel=await count();
 await sleep(2_000);
 const later=await count();
 assert.ok(atCancel>0,`命令本来应该在跑（一行都没写出来说明脚本压根没起来）：${JSON.stringify(result.output).slice(0,300)}`);
 assert.equal(later,atCancel,`取消后进程还在写文件（${atCancel} → ${later} 行）——进程树没被真正杀掉`);
 console.log(`  进程树真的死了：取消时 ${atCancel} 行，2 秒后还是 ${later} 行 ✔`);
}

// ---------- 3. 已经取消的命令：不该再起进程 ----------
{
 const [runCommand]=commandTools({cwd:work});
 const controller=new AbortController();
 controller.abort();
 const started=Date.now();
 // 用一条真会长跑的命令（Start-Sleep 现在不被特殊拦，但带上输出更好看进度）。
 const result=await withTimeout(call(runCommand,{command:'Start-Sleep -Seconds 30; Write-Output done'},controller.signal),5_000,'已取消的命令');
 assert.equal(result.cancelled,true);
 assert.ok(Date.now()-started<1_000,'已经取消的命令不该再起进程');
 console.log('  已取消 → 不再起进程 ✔');
}

// ---------- 4. 正常命令没被改坏 ----------
{
 const [runCommand]=commandTools({cwd:work});
 const result=await withTimeout(
  call(runCommand,{command:'Write-Output "取消支持没改坏正常路径"'},new AbortController().signal),
  30_000,'正常命令');
 assert.equal(result.exitCode,0,result.output);
 assert.match(result.output,/取消支持没改坏正常路径/);
 assert.ok(!result.cancelled);
 console.log('  正常命令没被改坏 ✔');
}

console.log('shen cancel/kill tests: OK（取消会真的杀掉进程树）');
