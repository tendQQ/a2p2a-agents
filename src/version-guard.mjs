/**
 * 写前版本校验（乐观锁 + 排队）：谁读过什么、当时内容 hash 是多少，全记在这里。
 *
 * 为什么要有（r58 只读实测，用户口径 2026-11-20）：
 *   · 同一工作区现在只排到「回合结束」，尾巴/waiting 复活/跨工作区/前端四个口子在队列外；
 *     实测已经发生过 3 对双方同时调工具的并发（#108 尾轮与 #109 重叠 49 秒）。
 *   · `write` 只做 `.backup`，**不比对版本**；tasks 表里 hash/version 列是 0 个。
 *   · 于是「丢失更新」全程零报错：A 读 → B 改 → A 写回旧内容，静默覆盖。
 * 下一步用户要让**同一个工作区跑多个后端**（各管一个方向、共享同一个目录），
 * 所以共享目录下的并发写是必然的 —— 冲突检测是前提。
 *
 * 口径（用户原话，2026-11-20 修正）：
 *   「如果有人在 write 的话就直接把他的往后拖，拖到那个人写好之后再把新的给他读。」
 *   → 撞车**不报错退出**，而是「排队（src/write-lock.mjs 的 withQueuedLock）→ 拿到锁 →
 *     比对版本 → 版本变了就把最新内容交回去让它重做」。
 *
 * 三条边界（别自己扩）：
 *   ① 登记只在**进程内**（一个 Map）。跨进程（人手动编辑、别的程序写）不靠它，
 *      靠**hash 比对**兜住：对不上就是「被人改过」，走同一条路。
 *   ② 不碰数据库表结构（tasks 表不加列）。
 *   ③ 没有会话身份（单测/脚本直接调工具，`exec.agent.session.id` 拿不到）时**不做校验**：
 *      没有「谁」可比，硬拦只会把既有脚本全拦死。真实链路（内核派发的工具调用）一定会带
 *      agent/session，见 dsh-agent-loop 的 executeToolCalls。
 *
 * ★ r62 修的两处（r61 核验为**真**，实测 9,737,499 B 文件第二次写被整文件覆盖）：
 *   A. **读写必须用同一种指纹**。以前 `read` 登记全文件 SHA-256，而 `fingerprint()` 对
 *      >8 MiB 的文件退回 `stat:size:mtime` —— 两个指纹**永不可能相等**，于是大文件每次写
 *      都被判 stale。现在大文件也走全文件 SHA-256，只是**流式**算（内存只占一个 chunk）。
 *   B. **拿不到完整正文时绝不许说"版本对得上、直接写"**。以前 stat 分支不返回 buffer，
 *      冲突处理把它当空串：`latest:''` + 更新会话基线 → 模型下一次写就把 9.7 MB 盖成 15 字节。
 *      现在这种情况返回 `contentAvailable:false` + 明确"必须重新读取"，**并且不动基线**。
 */
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';

/** 超过这个字节数就不整份读进内存算 hash，改用**流式** SHA-256（指纹口径与 read 完全一致）。 */
const MAX_HASH_BYTES=8*1024*1024;
/** 不一致时交回给模型的「最新内容」上限（与 read 的单页上限同一数量级）。 */
const MAX_LATEST_CHARS=200000;

/** 路径规范化成登记表的键（Windows 大小写不敏感）。 */
export function pathKey(file){
 const abs=resolve(String(file||''));
 return process.platform==='win32'?abs.toLowerCase():abs;
}

/** hash 前 8 位：错误文案里只说这 8 位，长了没人看。 */
export function shortHash(hash){return String(hash||'').slice(0,8);}

export function hashOf(buffer){return createHash('sha256').update(buffer).digest('hex');}

/**
 * 大文件的全文件 SHA-256：**流式**读，绝不整份进内存。
 *
 * 为什么不能退回 `stat:size:mtime`（r62 的教训）：读的时候登记的是内容 hash，
 * 写的时候比的是 mtime，两个口径不同 → 永远不相等。而且 stat 分支也不返回正文，
 * 冲突处理拿不到"最新内容"，只能给模型一个空串 —— 模型以为"版本对得上"，写下去就整文件覆盖。
 */
async function hashFileStreaming(file){
 const hash=createHash('sha256');
 const stream=createReadStream(file,{highWaterMark:1024*1024});
 for await(const chunk of stream)hash.update(chunk);
 return hash.digest('hex');
}

/**
 * 这次工具调用是**哪个会话**发起的。
 * 内核在 dsh-agent-loop 的 executeToolCalls 里给每个 exec 塞了 `agent`，
 * `agent.session.id` 就是后端的 `shen-backend-<工作区>-<任务>` 或前端的 `shen-main`。
 */
export function sessionKeyOf(exec){
 try{
  const id=exec?.agent?.session?.id;
  return typeof id==='string'?id.trim():'';
 }catch{return '';}
}

/** session → Map(pathKey → {hash,size,mtimeMs,at,by})。进程内，进程没了就没了（口径①）。 */
const REGISTRY=new Map();

function bucket(session,{create=false}={}){
 const key=String(session||'').trim();
 if(!key)return null;
 let map=REGISTRY.get(key);
 if(!map){
  if(!create)return null;
  map=new Map();
  REGISTRY.set(key,map);
 }
 return map;
}

/**
 * 磁盘上这个文件现在的指纹。文件不存在返回 null。
 *
 * @returns {Promise<null|{hash:string,size:number,mtimeMs:number,mode:'hash'|'hash-stream',
 *   contentAvailable:boolean,buffer?:Buffer}>}
 *   `contentAvailable`：这次**有没有拿到完整正文**（小文件整份读了才有）。
 *   没有它的时候上层**不许**把 latest 当正文交给模型，也不许更新会话基线。
 */
export async function fingerprint(file,{withBuffer=false}={}){
 const info=await stat(file).catch(()=>null);
 if(!info||!info.isFile())return null;
 const size=Number(info.size);
 const mtimeMs=Number(info.mtimeMs);
 if(size>MAX_HASH_BYTES){
  // 大文件：**流式**全文件 hash（口径与 read 一致），不整份进内存，也不退回 stat。
  return {hash:await hashFileStreaming(file),size,mtimeMs,mode:'hash-stream',contentAvailable:false};
 }
 const buffer=await readFile(file);
 return {hash:hashOf(buffer),size:buffer.length,mtimeMs,mode:'hash',contentAvailable:true,
  ...(withBuffer?{buffer}:{})};
}

function entryOf(file,session){
 return bucket(session)?.get(pathKey(file))||null;
}

function mtimeOf(file){
 return stat(file).then(info=>Number(info.mtimeMs)||0).catch(()=>0);
}

/**
 * 登记「这个 session 读过这个文件」。
 * `snapshot` 可以只给 {hash,size}（read 工具手里已经有刚读到的字节，不必再读一遍盘）。
 */
export async function noteRead(file,{session,snapshot=null}={}){
 const map=bucket(session,{create:true});
 if(!map)return null;
 const print=snapshot&&snapshot.hash?{...snapshot,mtimeMs:snapshot.mtimeMs||await mtimeOf(file)}:await fingerprint(file);
 if(!print)return null;
 const entry={hash:print.hash,size:Number(print.size)||0,mtimeMs:Number(print.mtimeMs)||0,at:Date.now(),by:'read'};
 map.set(pathKey(file),entry);
 return entry;
}

/** 登记「这个 session 刚写过这个文件」（写完**立刻从磁盘重算**，绝不拿内存里的字符串算 hash：
 *  带 BOM / 换行被转换时两者不等，下一次写就会被自己误判成「被人改过」）。 */
export async function noteWrite(file,{session}={}){
 const map=bucket(session,{create:true});
 if(!map)return null;
 const print=await fingerprint(file);
 if(!print)return null;
 const entry={hash:print.hash,size:print.size,mtimeMs:print.mtimeMs,at:Date.now(),by:'write'};
 map.set(pathKey(file),entry);
 return entry;
}

export function lookup(file,{session}={}){return entryOf(file,session);}

/**
 * 写之前的判定（**必须在拿到写锁之后**调用，锁外调用等于没锁）。
 *
 * @returns {Promise<
 *   {kind:'ok',exists:boolean,current:object|null,previous:string} |
 *   {kind:'blind',current:object} |
 *   {kind:'stale',previous:string,current:object,latest:string,
 *    contentAvailable:boolean,truncated:boolean,total:number,size:number}
 * >}
 *   `contentAvailable:true` 才表示 `latest` 是**完整正文**（可以据此直接重写、并把基线挪到新版本）；
 *   `false` 表示只给了一段预览（或者连预览都没有）—— 上层必须要求模型**重新读取**。
 */
export async function checkBeforeWrite(file,{session}={}){
 if(!session){
  // 口径③：没有会话身份就不校验（脚本/单测直接调工具）
  return {kind:'ok',exists:true,current:null,previous:'',checked:false,
   why:'没有会话身份（脚本直接调用工具），不做版本校验'};
 }
 const previous=entryOf(file,session);
 const current=await fingerprint(file,{withBuffer:true});
 if(!current){
  // 磁盘上还没有这个文件：没有东西会被覆盖，谈不上丢失更新
  return {kind:'ok',exists:false,current:null,previous:previous?.hash||'',checked:true};
 }
 if(!previous){
  // 从未 read 过就整文件覆盖已有文件 = 盲写：这条**仍然拒绝**（口径不变）
  return {kind:'blind',current};
 }
 if(previous.hash!==current.hash){
  // 版本对不上：不写，把最新内容交回去让它重做（「拖完再给他读」）
  const whole=Buffer.isBuffer(current.buffer)?current.buffer:null;
  const text=whole?whole.toString('utf8'):'';
  // ★ r62：只有**整份正文都在手里**才算 available。大文件（流式 hash）根本没有 buffer；
  //   文本再长也不给（截断的正文写回去 = 把后面的字节吃掉）。
  const contentAvailable=Boolean(whole)&&text.length<=MAX_LATEST_CHARS;
  if(!contentAvailable){
   // ★ 关键：**不登记**。基线停在"你读到的那个版本"，模型只能重新 read。
   //   以前这里会 noteRead(新 hash)，于是下一次写直接放行 —— 9.7 MB 被盖成 15 字节就是这么来的。
   return {kind:'stale',previous:previous.hash,current,
    latest:text.slice(0,MAX_LATEST_CHARS),contentAvailable:false,
    truncated:true,total:whole?text.length:Number(current.size)||0,size:Number(current.size)||0};
  }
  await noteRead(file,{session,snapshot:{hash:current.hash,size:current.size}});
  return {kind:'stale',previous:previous.hash,current,latest:text,contentAvailable:true,
   truncated:false,total:text.length,size:Number(current.size)||0};
 }
 return {kind:'ok',exists:true,current,previous:previous.hash,checked:true};
}

/** 测试/诊断用：清空登记表（生产没人调）。 */
export function resetVersionRegistry(){REGISTRY.clear();}
/** 测试/诊断用：登记表现在有多少条（给了 session 就只数那一个会话）。 */
export function versionEntryCount(session){
 const key=String(session||'').trim();
 if(key)return bucket(key)?.size||0;
 let total=0;
 for(const map of REGISTRY.values())total+=map.size;
 return total;
}
export {MAX_LATEST_CHARS,MAX_HASH_BYTES};
