import {existsSync,mkdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname} from 'node:path';

/** 同步小睡。Node 没有同步 sleep，Atomics.wait 是唯一不烧 CPU 的办法。 */
function sleepSync(ms){
 try{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);}
 catch{const end=Date.now()+ms;while(Date.now()<end);}
}

/**
 * 原子替换，**带重试**。
 *
 * ★ 踩过的坑（2026-10-30）：`renameSync` 在 Windows 上会**瞬时**失败
 *   （EPERM / EBUSY / EACCES）——杀毒软件正在扫刚写出来的临时文件、
 *   搜索索引器刚好开着目标文件、或别的进程手上有句柄。
 *   微信长轮询**每一轮**都要存游标（`saveSync` → `atomicJson`），
 *   撞上一次就把整个进程崩掉：`test:all` 就是这么被中断的。
 *   这不是"偶发测试问题"——真用户挂着微信跑，同样会随机崩。
 *   重试几次就过去了；**最终仍失败就删临时文件并抛出真实错误**（不静默丢数据）。
 */
function renameWithRetry(temp,target){
 let lastError=null;
 for(let attempt=0;attempt<8;attempt++){
  try{renameSync(temp,target);return;}
  catch(error){
   lastError=error;
   const code=error?.code;
   if(code!=='EPERM'&&code!=='EBUSY'&&code!=='EACCES')break;
   sleepSync(15*(attempt+1));
  }
 }
 try{unlinkSync(temp);}catch{}
 throw lastError;
}

export function atomicJson(file,value){
 mkdirSync(dirname(file),{recursive:true});
 const temp=`${file}.${randomUUID()}.tmp`;
 // 不写 BOM：我们自己写的文件要能被自己读回来
 writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});
 renameWithRetry(temp,file);
 return value;
}

/**
 * 读坏一个 JSON 时喊一嗓子的记录表（按**文件路径**去重）。
 *
 * ★ 为什么要有（2026-10-18）：`readJson` 读坏了就静默回落到 `{}`，对 `credentials.json`
 *   意味着"看起来没配密钥"——用户看到的是"我明明配过了"，日志里一个字节都没有。
 *   但也不能每读一次喊一次：`models.mjs` 那类文件一次启动能被读十几遍，喊成刷屏
 *   反而会被无视（同 `src/models.mjs` 的 `_maskWarned` 口径：第一次说清，后面闭嘴）。
 *
 * ★ 只打印**路径 + 解析错误摘要**，绝不打文件内容：这几个文件里装的是密钥。
 *   通知失败（管道关了/没 stderr）也不许把读取流程带崩——所以整段 try 包住。
 */
let warnedFiles=null;
function warnBadJsonOnce(file,error){
 if(!warnedFiles)warnedFiles=new Set();
 if(warnedFiles.has(file))return false;
 warnedFiles.add(file);
 const detail=String(error?.message||error||'unknown').replace(/\s+/g,' ').slice(0,160);
 try{
  process.stderr.write(`⚠ JSON 读不出来，已按默认值继续：${file}（${detail}；内容不打印，文件里可能有密钥）\n`);
 }catch{}
 return true;
}

/**
 * 读一个 JSON 配置。
 *
 * ★ **必须剥掉 UTF-8 BOM**（`EF BB BF`）。
 * Windows editors and some PowerShell commands prefix UTF-8 JSON with a BOM.
 * Strip it before parsing, regardless of which subsystem owns the file.
 *
 * ★ 兜底行为**不变**（坏文件照样回落，控制流一个岔都不多），只是多一声可见的警告：
 *   坏文件继续用默认值跑得住，但用户/排错的人能看见是哪一份、坏在哪。
 */
export function readJson(file,fallback){
 if(!existsSync(file))return structuredClone(fallback);
 try{
  const raw=readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  return JSON.parse(raw);
 }catch(error){
  warnBadJsonOnce(file,error);
  return structuredClone(fallback);
 }
}
