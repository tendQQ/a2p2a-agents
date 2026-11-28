import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,existsSync,openSync,closeSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';

/**
 * 回归：`atomicJson` 必须容忍 Windows 上**瞬时**的 rename 失败。
 *
 * 怎么发现的（2026-10-30）：跑 `npm run test:all` 时 `wechat-port-test` 崩了：
 *
 *   Error: EPERM: operation not permitted, rename '...sync.json.<uuid>.tmp' -> '...sync.json'
 *       at atomicJson (src/storage.mjs)
 *       at saveSync  (src/wechat-store.mjs)
 *       at poll      (src/wechat.mjs)
 *
 * 微信长轮询**每轮**都要存一次游标，而 Windows 上 rename 会因为
 * 杀毒软件扫描、搜索索引、或别的进程恰好开着目标文件而**瞬时** EPERM。
 * 原来 `atomicJson` 一次不成就抛 → **整个进程崩掉**。
 * 这不是测试环境的偶发问题：真用户挂着微信跑，一样会随机崩。
 *
 * ★ 复现手法要小心：**不能用 setTimeout 去放句柄**——
 *   `atomicJson` 是同步的（靠 `Atomics.wait` 小睡），会**阻塞事件循环**，
 *   定时器根本没机会跑，句柄永远不放，重试必然全失败（第一版测试就这么写错了）。
 *   所以这里让**另一个进程**占句柄，它到点退出、句柄由内核回收。
 */
const dir=mkdtempSync(join(tmpdir(),'atomic-retry-'));
const target=join(dir,'sync.json');
writeFileSync(target,'{"版本":"旧"}','utf8');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

/** 起一个子进程占住目标文件，到点自己退出（句柄随进程结束释放）。 */
async function holdWithChild(holdMs){
 const marker=join(dir,`opened-${Date.now()}.flag`);
 const code=[
  "const fs=require('node:fs');",
  `const fd=fs.openSync(${JSON.stringify(target)},'r+');`,
  `fs.writeFileSync(${JSON.stringify(marker)},'x');`,
  `setTimeout(()=>{try{fs.closeSync(fd);}catch{}process.exit(0);},${holdMs});`,
 ].join('');
 const child=spawn(process.execPath,['-e',code],{stdio:'ignore',windowsHide:true});
 const end=Date.now()+5000;
 while(!existsSync(marker)&&Date.now()<end)await sleep(10);
 assert.ok(existsSync(marker),'子进程没能占住文件');
 return child;
}

// ---------- ① 别的进程占 150ms 后放开：必须靠重试成功，不许抛 ----------
{
 const {atomicJson}=await import('../src/storage.mjs');
 const child=await holdWithChild(150);
 let threw=null;
 try{atomicJson(target,{版本:'新'});}catch(error){threw=error;}
 assert.equal(threw,null,`atomicJson 应该重试过去，不该抛：${threw?.code} ${threw?.message}`);
 assert.equal(JSON.parse(readFileSync(target,'utf8')).版本,'新','重试成功后内容要是新的');
 child.kill();
 console.log('  ① 别的进程占 150ms：atomicJson 靠重试写进去了 ✔');
}

// ---------- ② 一直占着不放：要抛**真实错误**，且不留临时文件 ----------
{
 const {atomicJson}=await import('../src/storage.mjs');
 const fd=openSync(target,'r+');   // 就在本进程占着，不放开
 try{
  let threw=null;
  try{atomicJson(target,{版本:'也不该写进去'});}catch(error){threw=error;}
  assert.ok(threw,'一直占用时应该抛错（不能假装成功）');
  assert.equal(threw.code,'EPERM',`抛的应该是真实原因，实际 ${threw.code}`);
  const leftovers=readdirSync(dir).filter(name=>name.endsWith('.tmp'));
  assert.deepEqual(leftovers,[],`失败后不该留下临时文件，实际留下：${leftovers.join(', ')}`);
  assert.equal(JSON.parse(readFileSync(target,'utf8')).版本,'新','失败时绝不能破坏原文件');
  console.log('  ② 一直占用：抛真实 EPERM、清掉临时文件、原文件没坏 ✔');
 }finally{
  try{closeSync(fd);}catch{}
 }
}

// ---------- ③ 正常路径照旧 ----------
{
 const {atomicJson}=await import('../src/storage.mjs');
 atomicJson(target,{版本:'正常'});
 assert.equal(JSON.parse(readFileSync(target,'utf8')).版本,'正常');
 assert.deepEqual(readdirSync(dir).filter(name=>name.endsWith('.tmp')),[],'正常写入后不该有临时文件');
 console.log('  ③ 正常写入没被改坏 ✔');
}

console.log('shen atomic-retry tests: OK（rename 瞬时 EPERM 不再崩进程）');
