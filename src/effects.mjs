/**
 * 副作用队列（A7）：**先落盘，再执行**。
 *
 * 要解决的问题（用户实测过的痛点）：进程一退出 / 一次异常，正在做的副作用就**凭空消失**——
 * 后端做完的活，通知发不出去、微信那条转述永远丢掉，而且**没有任何痕迹**说它丢过。
 *
 * 三条硬规矩：
 *  1. **先落盘再执行**：`enqueue()` 写文件成功之后才调处理函数。写到一半崩了，下次启动
 *     `drain()` 会把它捡起来接着做。
 *  2. **同 kind + key 只做一次**：id 就是 `${kind}:${key}`。同一条已经在队列里（pending/done）
 *     就**不重复入队**，重启也不重复——重复发通知比漏一条更烦（用户口径）。
 *     只有显式重投（上一次已 failed）才重置尝试次数。
 *  3. **失败退避 2000ms → 60000ms**（翻倍，封顶），超过上限标 `failed` 并留 `last_error`，
 *     **不静默丢**：谁想查都能在 effects.json 里看到它为什么没做成。
 *
 * 存储用 JSON 文件而不是新表：这一版不想再动 knowledge.db 的 schema
 * （多一张表就多一次迁移/审批风险），而队列本来就需要"人能直接打开看"。
 *
 * ★ r62（r61 核验为真，实测旧 pending 项消失、无 .bak）：
 *   以前 `load()` 是 `try{parse}catch{items=[]}` —— **任何**解析错误都被当成"首次启动、空队列"，
 *   于是下一次 enqueue 的 save() 直接把原件覆盖掉：队列里还没做完的事**静默蒸发**。
 *   现在口径收紧成两条：
 *     · **只有 ENOENT**（文件不存在）才算"空队列"；
 *     · 解析/结构/读取出错 → 记 `loadError`、**原件一个字节不动**、`save()` 一律拒绝写
 *       （enqueue 返回 blocked + 日志 error），并给一个人能用的恢复入口 `recover()`。
 */
import {configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {dirname,join} from 'node:path';

const defaults=configDefaults('effects');

/**
 * @param home      数据目录（队列落在 `<home>/effects.json`）
 * @param handlers  {kind: async (payload, meta) => any}；没注册的 kind 直接标 failed
 * @param file      可选：直接指定队列文件（测试用）
 */
export function createEffects({home,handlers={},file=null,now=()=>Date.now(),log=()=>{},
 minDelayMs=defaults.minDelayMs,maxDelayMs=defaults.maxDelayMs,maxAttempts=defaults.maxAttempts,scanIntervalMs=defaults.scanIntervalMs}={}){
 const path=file||join(home,'effects.json');
 /** @type {Array<{id:string,kind:string,key:string,payload:any,status:string,attempts:number,next_at:number,created_at:string,updated_at:string,finished_at:string,last_error:string}>} */
 let items=[];
 const busy=new Set();
 let timer=null;
 /**
  * 队列文件坏了（不是 ENOENT）就记在这儿：非空 = **暂停写入**。
  * 绝不"当成空队列继续跑" —— 那等于用一份空队列把原件覆盖掉。
  */
 let loadError='';

 function iso(at=now()){return new Date(at).toISOString();}

 /** 只有"文件不存在"才等于"首次启动、空队列"。 */
 function load(){
  let raw;
  try{
   raw=readFileSync(path,'utf8');
  }catch(error){
   items=[];
   if(error?.code==='ENOENT'){loadError='';return items;}
   // 读不了（权限/占用/它是个目录…）：同样**不许**当空
   loadError=`读不了副作用队列 ${path}：${error?.message||error}`;
   return items;
  }
  let parsed;
  try{
   parsed=JSON.parse(raw);
  }catch(error){
   items=[];
   loadError=`副作用队列 ${path} 不是合法 JSON：${error?.message||error}（原件已保留，未覆盖）`;
   return items;
  }
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!Array.isArray(parsed.items)){
   items=[];
   loadError=`副作用队列 ${path} 结构不对：期望 {"version":1,"items":[…]}（原件已保留，未覆盖）`;
   return items;
  }
  items=parsed.items.filter(row=>row&&typeof row.id==='string');
  loadError='';
  return items;
 }

 /** 原子落盘：先写 .tmp 再 rename，断电最多丢"这一次"，不会把整个队列变成半截 JSON。 */
 function save(){
  if(loadError){
   // ★ 原件一个字节都不动
   throw new Error(t('effects.save.effects-queue-file-invalid', {path: `${path}`, loadError: `${loadError}`})
    +t('effects.save.repair-call-recover-rename'));
  }
  mkdirSync(dirname(path),{recursive:true});
  const body=JSON.stringify({version:1,saved_at:iso(),items},null,1);
  const tmp=`${path}.tmp`;
  writeFileSync(tmp,body,'utf8');
  renameSync(tmp,path);
 }

 const idOf=(kind,key)=>`${kind}:${key}`;
 const find=id=>items.find(row=>row.id===id)||null;

 function delayFor(attempts){
  const raw=minDelayMs*Math.pow(2,Math.max(0,attempts-1));
  return Math.min(maxDelayMs,raw);
 }

 /**
  * 入队。**同步**返回（落盘完成才返回）：调用方拿到结果时，这件事已经"记在账上"了。
  * 执行是异步的（`run` 不 await）——副作用一般不需要调用方等。
  *
  * 队列文件坏了 → 返回 `{status:'blocked'}` + 日志一条 error（**报错但不崩宿主**：
  * 一行通知入不了队，不该把整个深带走）。
  */
 function enqueue(kind,key,payload){
  const id=idOf(kind,key);
  if(loadError){
   log('error',`副作用 ${id} 入队被拒绝：${loadError}`);
   return {id,status:'blocked',blocked:true,error:loadError,recover:'recover()'};
  }
  const existed=find(id);
  if(existed){
   if(existed.status==='done')return {id,status:'done',skipped:'已经做过一次'};
   if(existed.status==='pending')return {id,status:'pending',skipped:'已经排队'};
   // failed 的允许重投：人来要求重来，就把它重置
   existed.status='pending';
   existed.attempts=0;
   existed.next_at=0;
   existed.last_error='';
   existed.finished_at='';
   existed.updated_at=iso();
   save();
   void run(id);
   return {id,status:'pending',retried:true};
  }
  const at=now();
  items.push({id,kind:String(kind),key:String(key),payload:payload??null,status:'pending',
   attempts:0,next_at:0,created_at:iso(at),updated_at:iso(at),finished_at:'',last_error:''});
  save();            // ★ 先落盘
  void run(id);      // 再执行
  return {id,status:'pending'};
 }

 async function run(id){
  if(busy.has(id))return {id,skipped:'正在执行'};
  const item=find(id);
  if(!item)return {id,skipped:'不在队列里'};
  if(item.status==='done'||item.status==='failed')return {id,status:item.status};
  const handler=handlers[item.kind];
  if(typeof handler!=='function'){
   item.status='failed';
   item.last_error=`没有注册 ${item.kind} 的处理函数`;
   item.updated_at=iso();
   item.finished_at=item.updated_at;
   save();
   log('warn',`副作用 ${id} 失败：${item.last_error}`);
   return {id,status:'failed',error:item.last_error};
  }
  busy.add(id);
  try{
   await handler(item.payload,{id,kind:item.kind,key:item.key,attempts:item.attempts});
   item.status='done';
   item.last_error='';
   item.updated_at=iso();
   item.finished_at=item.updated_at;
   save();
   return {id,status:'done'};
  }catch(error){
   item.attempts+=1;
   item.last_error=String(error?.message||error);
   item.updated_at=iso();
   if(item.attempts>=maxAttempts){
    item.status='failed';
    item.finished_at=item.updated_at;
    log('warn',`副作用 ${id} 重试 ${item.attempts} 次仍失败，标记 failed：${item.last_error}`);
   }else{
    item.next_at=now()+delayFor(item.attempts);
    log('warn',`副作用 ${id} 第 ${item.attempts} 次失败，${delayFor(item.attempts)}ms 后重试：${item.last_error}`);
   }
   save();
   return {id,status:item.status,error:item.last_error,attempts:item.attempts};
  }finally{
   busy.delete(id);
  }
 }

 /** 扫一遍到点该做的（启动时调一次，之后由 start() 的定时器轮询）。 */
 async function drain(){
  if(loadError)return [];      // 队列文件坏了：什么都不做（也绝不覆盖原件）
  const at=now();
  const due=items.filter(row=>row.status==='pending'&&Number(row.next_at||0)<=at).map(row=>row.id);
  const results=[];
  for(const id of due)results.push(await run(id));
  return results;
 }

 /** 只跑定时器，不需要 drain 的返回值。启动一次就够。 */
 function start({intervalMs=scanIntervalMs}={}){
  if(timer)return;
  timer=setInterval(()=>{drain().catch(()=>{});},intervalMs);
  timer.unref?.();          // 不许把进程吊住
  drain().catch(()=>{});    // 上次没做完的接着做
 }

 function stop(){
  if(timer){clearInterval(timer);timer=null;}
 }

 function list({status}={}){
  return status?items.filter(row=>row.status===status):items.slice();
 }

 function stats(){
  const out={pending:0,done:0,failed:0};
  for(const row of items)if(out[row.status]!==undefined)out[row.status]+=1;
  return out;
 }

 /**
  * 恢复入口：把坏文件**改名备份**（不删、不覆盖原件），队列从空开始。
  * 只有 loadError 非空时才需要它；没坏就原样返回，不做任何事。
  */
 function recover({mode='backup'}={}){
  if(!loadError)return {recovered:false,note:'队列文件没问题，不需要恢复'};
  const problem=loadError;
  if(!existsSync(path)){
   items=[];
   loadError='';
   return {recovered:true,note:'那个文件已经不在，队列从空开始',problem};
  }
  const stamp=iso(now()).replace(/[:.]/g,'-');
  const target=`${path}.broken-${stamp}`;
  renameSync(path,target);       // ★ 原件搬走，不删不覆盖
  items=[];
  loadError='';
  if(mode==='backup')save();     // 立刻落一份空队列，下次启动就是干净的
  log('warn',`副作用队列已恢复：坏文件备份到 ${target}，队列从空开始（原因：${problem}）`);
  return {recovered:true,backup:target,path,problem};
 }

 load();
 if(loadError)log('error',`副作用队列不可用（已暂停写入，原件保留）：${loadError}；修好它或调用 recover()`);
 // handlers 必须交出去：调用方常需要**在使用点**补装处理函数（先建队列、后接线的顺序），
 // 只传不还的话那边就是 `undefined.notify=…` 当场炸（踩过）。
 return {path,handlers,enqueue,run,drain,start,stop,list,stats,load,save,delayFor,recover,
  // r62：给排查/验收用 —— 队列文件有没有坏、坏在哪
  loadError:()=>loadError,blocked:()=>Boolean(loadError)};
}
