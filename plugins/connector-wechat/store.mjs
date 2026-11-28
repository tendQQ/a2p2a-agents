import {configDefaults} from '../../src/config.mjs';
import {t} from './translate.mjs';
import {existsSync,mkdirSync,readFileSync,writeFileSync,appendFileSync,unlinkSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {readJson,atomicJson} from '../../src/storage.mjs';

/**
 * 微信通道的落盘层（对应 deep/src/wechat/wx.py 里 DATA_DIR 那一堆文件）。
 *
 * 目录布局：<home>/wechat/
 *   sync.json      长轮询游标 get_updates_buf（重启后接着上次收；**at-most-once** ——
 *                  批内还没处理的消息在本进程被杀/被叫停时会丢，见 channel-kit.mjs「读成功」那段）
 *   owner.json     最后给我发消息的人（主动发消息时的默认收件人）
 *   outbox.ndjson  主动发消息队列，一行一条 {"to":..,"text":..}
 *   .pid           单连接器判重（同一个 home 只允许一个连接器）
 *   stop           叫停标记（写文件而不是 IPC：连接器和前端是两个进程）
 *
 * 定位：这里只有文件读写，不知道 HTTP、也不发消息 —— 发消息由 wechat.mjs 的
 * sendText 负责，drainOutbox 通过回调把它接进来。
 */

/**
 * 明确的叫停说法。★ 不要太贪：「取消」在正常句子里也会出现，会误叫停。
 * ★ `/stop`、`/停` **不在这里**：它们是斜杠命令，要走到 handleCommand 的 /stop
 *   （打断当前回合 + 取消在跑的后端任务），不能被"叫停标记"这条短路截走。
 */
export const STOP_WORDS=new Set(['停','停下','停止','打断','/打断','别做了','stop']);

export function wechatDir(home){return join(home,'wechat');}
export function syncPath(home){return join(wechatDir(home),'sync.json');}
export function ownerPath(home){return join(wechatDir(home),'owner.json');}
export function outboxPath(home){return join(wechatDir(home),'outbox.ndjson');}
export function pidPath(home){return join(wechatDir(home),'.pid');}

// ── outbox 幂等台账 ─────────────────────────────────────────────────────────
/**
 * 为什么要有它（用户实测 2026-10-17）：正在回微信时被打断，微信里连收多条重复内容。
 * 根因是"同一轮被两个监听器各发一次"（已在内核层修掉），但**发货口也得能自己挡一道**：
 * 一条要发的内容带一个稳定的 id，重复入队就该直接丢掉，而不是再发一遍。
 *
 * 状态只有两种：
 *   queued —— 已经在队列里 / 正在发（重试中的也算）
 *   sent   —— 已经发出去了
 * 两者都算"这个 id 的事件已经发生过"，再来一次就是重复。
 *
 * 台账是**进程内**的：进程重启后从空开始（队列本身还在盘上，靠文件里的 id 兜第二道）。
 * 不落盘是故意的：这个台账只解决"同一进程里发两遍"，落盘反而会在换号/清库后留下假记录。
 */
const OUTBOX_IDS=new Map();
const OUTBOX_ID_LIMIT=500;
function rememberId(id,state){
 const key=String(id||'').trim();
 if(!key)return;
 OUTBOX_IDS.delete(key);
 OUTBOX_IDS.set(key,state);
 while(OUTBOX_IDS.size>OUTBOX_ID_LIMIT)OUTBOX_IDS.delete(OUTBOX_IDS.keys().next().value);
}
function forgetId(id){
 const key=String(id||'').trim();
 if(key)OUTBOX_IDS.delete(key);
}
/** 查一个 id 在台账里的状态（''=没见过 / 'queued' / 'sent' / 'failed'）。给测试和排查用。 */
export function outboxIdState(id){return OUTBOX_IDS.get(String(id||'').trim())||'';}

// ── 连续失败计数（B6a） ─────────────────────────────────────────────────────
/** 同一条条目连续失败到几次就放弃（用户口径：3 次）。 */
const defaults=configDefaults('connector-wechat');
export const OUTBOX_MAX_ATTEMPTS=defaults.outboxMaxAttempts;
/** 放弃的条目落到这个文件：人能直接打开看，不用翻日志。 */
export function outboxFailedPath(home){return join(wechatDir(home),'outbox-failed.ndjson');}

/**
 * 条目指纹：有幂等 id 就用 id；没有就用"收件人+正文+媒体"拼一个。
 * 为什么不用行号：重排会重写整行，行号一变计数就丢，"连续失败"就永远数不到 3。
 */
function itemKey(item){
 const id=String(item?.id||'').trim();
 if(id)return 'id:'+id;
 return `fp:${item?.to||''}\u0000${item?.media||''}\u0000${item?.text||''}`;
}
const OUTBOX_ATTEMPTS=new Map();
/** 这条已经连续失败几次了（测试用）。 */
export function outboxAttempts(key){return OUTBOX_ATTEMPTS.get(String(key||''))||0;}
function bumpAttempt(item){
 const key=itemKey(item);
 const count=(OUTBOX_ATTEMPTS.get(key)||0)+1;
 OUTBOX_ATTEMPTS.set(key,count);
 return {key,count};
}
function clearAttempt(item){OUTBOX_ATTEMPTS.delete(itemKey(item));}

/** 把"放弃"的条目记下来（append，一条一行；写失败不影响主流程）。 */
function recordFailed(home,item,{attempts,error}){
 const file=outboxFailedPath(home);
 try{
  ensureDir(home);
  appendFileSync(file,`${JSON.stringify({at:new Date().toISOString(),attempts,
   to:item.to||'',text:String(item.text||'').slice(0,2000),media:item.media||'',
   ...(item.id?{id:String(item.id)}:{}),error:String(error||'')})}\n`,{mode:0o600});
  lockMode(file);
 }catch{}
 if(item.id)rememberId(item.id,'failed');
 return file;
}
/** 队列文件里还有没有这个 id（别人写的、或本进程重启前写的）。 */
function outboxHasId(home,id){
 const file=outboxPath(home);
 if(!existsSync(file))return false;
 let raw='';
 try{raw=readFileSync(file,'utf8');}catch{return false;}
 for(const line of raw.split('\n')){
  const row=line.trim();
  if(!row)continue;
  try{if(String(JSON.parse(row)?.id||'')===String(id))return true;}catch{}
 }
 return false;
}
export function stopPath(home){return join(wechatDir(home),'stop');}

// ── 通道健康（C4：连续一天读不到才判定通道废了）──────────────────────────────
/**
 * 为什么要落盘：不落盘的话，"连续 24 小时没有一次成功读取"这条规则**一重启就清零**，
 * 那条通道永远判不死 —— 规则写在代码里却永远不生效，等于没有。
 *
 * 也正因为要落盘，写操作**必须有节流**（骨架里 persistEveryMs，默认 60 秒）：
 * 长轮询每 36 秒成功一次，每次都原子写一遍状态就没必要了。
 */
export function channelHealthPath(home){return join(wechatDir(home),'health.json');}
/** 读上次落盘的健康状态；没有/坏了就当"刚成功过"（别凭空判死）。 */
export function loadChannelHealth(home){
 const raw=readJson(channelHealthPath(home),{});
 const lastReadAt=Number(raw?.lastReadAt);
 return {
  state:String(raw?.state||''),
  lastReadAt:Number.isFinite(lastReadAt)&&lastReadAt>0?lastReadAt:0,
  fails:Number(raw?.fails)||0,
  lastError:String(raw?.lastError||''),
  at:String(raw?.at||''),
 };
}
/** 落盘健康状态。写失败不炸：这只是一份状态，不是数据（不许因为它把通道带停）。 */
export function saveChannelHealth(home,row={}){
 try{
  ensureDir(home);
  atomicJson(channelHealthPath(home),{state:String(row.state||''),lastReadAt:Number(row.lastReadAt)||0,
   fails:Number(row.fails)||0,lastError:String(row.lastError||'').slice(0,500),
   readCount:Number(row.readCount)||0,failedMessages:Number(row.failedMessages)||0,
   at:new Date().toISOString()});
  lockMode(channelHealthPath(home));
  return channelHealthPath(home);
 }catch{return '';}
}

// ── 读失败台账（C4：错误要记在**这一条**上）──────────────────────────────────
export function readErrorsPath(home){return join(wechatDir(home),'read-errors.ndjson');}
/**
 * 一条消息（或一次读取）失败 → 追加一行。人能直接打开看，不用翻终端日志。
 * 只有失败才写，所以不会像"每轮都写"那样把盘写爆。
 */
export function recordReadError(home,row={}){
 try{
  ensureDir(home);
  const file=readErrorsPath(home);
  appendFileSync(file,`${JSON.stringify({at:new Date().toISOString(),
   scope:String(row.scope||''),index:row.index===undefined?null:Number(row.index),
   id:String(row.id||''),sender:String(row.sender||''),fails:Number(row.fails)||0,
   kind:String(row.kind||''),status:Number(row.status)||0,retryable:row.retryable!==false,
   error:String(row.error||row.message||'').slice(0,800)})}\n`,{mode:0o600});
  lockMode(file);
  return file;
 }catch{return '';}
}

/**
 * 清掉**属于某个微信号的本机状态**（换号时用，用户口径 2026-10-17：「新账号进来旧账号直接删掉」）。
 *
 * 为什么必须清：owner 是**旧账号的用户 id**（新账号下无效）、outbox 里排的是给旧账号联系人的消息、
 * sync.json 是旧账号的更新游标（不清会读错流）。不清就会"换了号还在回给上一个人"。
 * ★ 不删 `.pid`（那是进程锁，由 acquireConnectorLock/release 管）；`.pid` 只属于进程，不属于账号。
 */
export function clearWechatState(home){
 const removed=[];
 OUTBOX_IDS.clear();          // 换号=旧账号的一切作废，幂等台账也一样
 OUTBOX_ATTEMPTS.clear();     // 连续失败计数同理（别把旧号的"坏条目"记到新号头上）
 for(const file of [syncPath(home),ownerPath(home),outboxPath(home),stopPath(home),
  channelHealthPath(home),readErrorsPath(home)]){
  try{if(existsSync(file)){unlinkSync(file);removed.push(file);}}catch{}
 }
 return {cleared:removed};
}

function ensureDir(home){const dir=wechatDir(home);mkdirSync(dir,{recursive:true});return dir;}
function lockMode(file){try{chmodSync(file,0o600);}catch{}}

// ── 游标 + 已处理消息（去重） ────────────────────────────────────────────────
export function loadSync(home){
 const raw=readJson(syncPath(home),{});
 return String(raw?.buf||'');
}
export function saveSync(home,buf){
 const file=syncPath(home);
 atomicJson(file,{buf:String(buf||'')});
 lockMode(file);
 return file;
}

// ── owner：最后给我发消息的人 ────────────────────────────────────────────────
export function getOwner(home){
 const raw=readJson(ownerPath(home),{});
 return String(raw?.id||'');
}
export function getOwnerInfo(home){
 const raw=readJson(ownerPath(home),{});
 const id=String(raw?.id||'');
 return id?{id,at:Number(raw?.at)||0}:null;
}
export function saveOwner(home,id){
 const uid=String(id||'').trim();
 if(!uid)return '';
 const file=ownerPath(home);
 atomicJson(file,{id:uid,at:Date.now()});
 lockMode(file);
 return file;
}

// ── outbox：主动发消息队列 ──────────────────────────────────────────────────
/**
 * 往 outbox 追加一条。`to` 省略时不写，发送时用 owner 兜底。
 *
 * `id` 是**幂等键**（可选）：同一件事只发一次。重复入队的同 id 条目直接丢掉，
 * 返回里带 `duplicate:true` —— 调用方据此知道"是拦住了，不是发失败了"。
 * 没有 id 的条目行为与以前完全一致（谁都能入队，不去重）。
 */
export function queueOutbox(home,{to,text,media,kind,fileName,contextToken,id}={}){
 // 带 media 的是"发图片/文件"，这时 text 可以没有（原来只允许纯文本）
 if(!media){
  if(typeof text!=='string')throw new Error(t('plugin.connector-wechat.wechat-store.queue-outbox.outbox-text-must-string', {arg1: `${Object.prototype.toString.call(text)}`}));
  if(!text.trim())throw new Error(t('plugin.connector-wechat.wechat-store.queue-outbox.outbox-text-cannot-empty'));
 }
 // ★ 幂等：同一个 id 再入队一次 = 同一件事已经发生过，直接丢掉（不发第二遍）。
 //   调用方拿 duplicate:true 就知道"没坏，是拦住了"，不会被误当成发送成功。
 const key=String(id||'').trim();
 if(key){
  const duplicate=reason=>{rememberId(key,'queued');
   return {file:outboxPath(home),to:to?String(to).trim():'',text:typeof text==='string'?text:'',id:key,duplicate:true,state:reason};};
  const known=OUTBOX_IDS.get(key);
  // 台账说"发过了" → 这就是重复
  if(known==='sent')return duplicate('sent');
  // 台账说"在队列里/正在发" → 也是重复（重试中的那条不能再排一份，否则发两遍）
  if(known==='queued')return duplicate('queued');
  // 台账没见过，但队列文件里有同 id（本进程重启前写的、或别的进程写的）→ 同样丢掉
  if(outboxHasId(home,key))return duplicate('queued');
 }
 ensureDir(home);
 const file=outboxPath(home);
 const item={...(key?{id:key}:{}),to:to?String(to).trim():'',text:typeof text==='string'?text:'',
  ...(media?{media:String(media),kind:kind?String(kind):'auto',fileName:fileName?String(fileName):''}:{}),
  ...(contextToken?{contextToken:String(contextToken)}:{})};
 appendFileSync(file,`${JSON.stringify(item)}\n`,{mode:0o600});
 lockMode(file);
 if(key)rememberId(key,'queued');
 return {file,...item};
}

function parseOutboxLine(line,home){
 const raw=line.trim();
 if(!raw)return null;
 let parsed;
 try{parsed=JSON.parse(raw);}catch{return null;} // 坏行直接丢，别卡住后面
 const to=String(parsed?.to||'').trim()||getOwner(home);
 const text=String(parsed?.text??'');
 // 媒体项（发图片/文件）**本来就没有文字** —— 之前这里用 !text.trim() 判"不可发"，
 // 结果用户要发的图和文件被当坏行静默丢掉，微信上怎么都发不过来（实测踩到）。
 const media=parsed?.media?String(parsed.media):'';
 if(!to)return null;
 if(!media&&!text.trim())return null;
 return {id:String(parsed?.id||''),to,text,media,kind:String(parsed?.kind||'auto'),fileName:String(parsed?.fileName||''),
  contextToken:String(parsed?.context_token||''),raw};
}

/**
 * 取走 outbox 里的待发消息。
 *
 * 不传 send：只认领（取走并清空文件），返回 {items}。
 * 传 send(item)：逐条 await send(item)。回调可以返回三种东西：
 *   · `false`            —— 这条**不该发**（比如没有收件人），丢掉，不算失败
 *   · `true`/undefined   —— 整条发出去了，删掉
 *   · `{sent,failed}`    —— **部分成功**：只有 `failed` 里那几段写回队列
 * 为什么支持"部分成功"：一条长回复会被切成好几片，中间某片被限流时，
 * 原来的写法只有两种选择——整条重排（已发出的片会**再发一遍**）或整条删掉
 * （没发出的片**永久丢失**）。用户对这两种都敏感，所以精确到"片"。
 *
 * 幂等键（item.id）：发成功记 'sent'、重排记 'queued'，两种都算"这件事已经发生过"，
 * 所以同一 id 再入队会被 queueOutbox 丢掉。这是**兜底**，根因（同一轮被两个监听器各发一次）
 * 在核心里修（bin/shen.mjs 的 channelTurnNarration 用轮次序号判活）。
 *
 * 为什么先清空再发：照 deep 的口径「万一发送中间崩了，宁可能丢一条，
 * 也不要重复轰炸对方」—— 已发出的绝不可能再被读到。
 * 返回 {items,sent,failed,failures,skipped}；`failures` 带原因，不再把错误吞掉；
 * `skipped` 是"连续失败到上限、这一轮被放弃"的条目（B6a，见文件顶部那段说明）。
 */
export async function drainOutbox(home,send,{outboxMaxAttempts=OUTBOX_MAX_ATTEMPTS}={}){
 const file=outboxPath(home);
 const empty={items:[],sent:0,failed:0,failures:[]};
 if(!existsSync(file))return empty;
 let lines;
 try{lines=readFileSync(file,'utf8').split('\n');}catch{return empty;}
 const items=[];
 for(const line of lines){
  const item=parseOutboxLine(line,home);
  if(item)items.push(item);
 }
 // 认领：先把队列清空（重复发送比丢一条更糟）
 if(items.length||lines.some(line=>line.trim())){
  try{writeFileSync(file,'',{mode:0o600});}catch{return empty;}
 }
 if(typeof send!=='function')return {...empty,items};
 let sent=0,failed=0;
 const leftovers=[];
 const failures=[];
 const skipped=[];        // 连续失败到上限、这一轮被放弃的条目（B6a）
 // 重排必须**带上 media**，否则失败一次的图片/文件下次会退化成空文本、永远发不出去
 const requeue=part=>JSON.stringify({...(part.id?{id:String(part.id)}:{}),to:part.to,text:part.text,
  ...(part.media?{media:part.media,kind:part.kind,fileName:part.fileName}:{}),
  ...(part.contextToken?{context_token:part.contextToken}:{})});
 for(const item of items){
  let outcome;
  try{outcome=await send(item);}
  catch(error){outcome={failed:[{text:item.text,error:String(error?.message||error)}]};}
  // ① 明确丢弃（比如没有收件人）：不算失败，也**不重排**，否则会变成永远发不出去的毒条目
  if(outcome?.drop===true){forgetId(item.id);continue;}
  // ② 老语义保持不动：回调返回 false = 这条没发出去 → 整条重排下次再试。
  //    （不要偷偷改这个含义：既有调用方和测试都按它写。）
  if(outcome===false){
   const error='发送未成功（回调没有给出原因）';
   failed++;
   failures.push({to:item.to,text:item.text,error});
   // ★ B6a：同一条连续失败到第 3 次就**不再重排**，它是"堵住整条队"的元凶。
   const attempt=bumpAttempt(item);
   if(attempt.count>=outboxMaxAttempts){
    const file=recordFailed(home,item,{attempts:attempt.count,error});
    skipped.push({to:item.to,text:item.text,attempts:attempt.count,error,file});
    continue;
   }
   rememberId(item.id,'queued');
   leftovers.push(requeue(item));
   continue;
  }
  // ③ 精确到片：只把**没发出去的那几段**写回队列。
  //    已发出的绝不重发，没发出的绝不丢。
  const failedParts=Array.isArray(outcome?.failed)?outcome.failed.filter(Boolean):[];
  if(!failedParts.length){sent++;rememberId(item.id,'sent');clearAttempt(item);continue;}
  failed++;
  // ★ B6a：片级失败也计数；到上限就整条放弃（不再把剩下的片排回去）
  const attempt=bumpAttempt(item);
  const giveUp=attempt.count>=outboxMaxAttempts;
  const lastError=String(failedParts.at(-1)?.error||'');
  if(giveUp){
   const file=recordFailed(home,item,{attempts:attempt.count,error:lastError||'部分分片发送失败'});
   for(const part of failedParts){
    const text=String(part?.text??item.text);
    const error=String(part?.error||'');
    if(!text.trim()&&!item.media)continue;
    failures.push({to:item.to,text,error});
   }
   skipped.push({to:item.to,text:item.text,attempts:attempt.count,error:lastError,file});
   continue;
  }
  rememberId(item.id,'queued');
  for(const part of failedParts){
   const text=String(part?.text??item.text);
   const error=String(part?.error||'');
   if(!text.trim()&&!item.media)continue;
   failures.push({to:item.to,text,error});
   leftovers.push(requeue({...item,text}));
  }
 }
 if(leftovers.length){
  try{appendFileSync(file,`${leftovers.join('\n')}\n`,{mode:0o600});}catch{}
 }
 return {items,sent,failed,failures,skipped};
}

// ── 积压可见性 ──────────────────────────────────────────────────────────────
/**
 * 队列里还压着多少条、多少字节。
 *
 * 为什么要单独有它：发不出去的东西会一直留在队列里，而原来的告警只报
 * "**这一次**失败了几条"，用户根本看不出到底积了多少（原话："我还收不到有多少呢"）。
 * `bytes` 用来判断"队列有没有变"——变了就说明有新东西要发，退避要立刻解除。
 */
export function outboxStats(home){
 const file=outboxPath(home);
 const empty={count:0,bytes:0,file};
 if(!existsSync(file))return empty;
 let raw='';
 try{raw=readFileSync(file,'utf8');}catch{return empty;}
 const bytes=Buffer.byteLength(raw);
 if(!raw.trim())return {count:0,bytes,file};
 // 只数**能发**的条目：坏行 drain 时会丢掉，不该算进积压数字里
 const count=raw.split('\n').reduce((total,line)=>total+(parseOutboxLine(line,home)?1:0),0);
 return {count,bytes,file};
}

/**
 * 一次 drain 之后该怎么对外说。
 *
 * 用户实测被刷了几百行一模一样的话——因为每 2 秒重试一次、每失败一次就喊一嗓子。
 * 所以把"该不该开口"和"说什么"收成一个纯函数，调用方拿 `state` 去重：
 *   · 报**总量**（队列里压着几条），不是"这一次失败几条"
 *   · `state` 只在"积压/失败数"真的变了才变 → 同一句话不会反复喊
 *   · 失败要退避，而且有上限 60 秒（不能拿 API 和终端一起刷屏）
 */
export function outboxReport({backlog=0,failed=0,streak=1,reason='',outboxRetryMaxMs=defaults.outboxRetryMaxMs}={}){
 if(!failed)return {state:'',retryMs:0,retrySec:0,reason:'',message:''};
 const retryMs=Math.min(outboxRetryMaxMs,5000*Math.max(1,Number(streak)||1));
 const retrySec=retryMs/1000;
 // ★ 把**失败原因**一起说出来。原来错误信息在三个地方被吞掉
  // （事件没人监听、catch 里只记 ok=false、也不落盘），于是"老是发不出去"
  // 但永远不知道为什么。原因不去重（state 里不带它），避免消息文案抖动导致刷屏。
 const why=String(reason||'').trim().slice(0,160);
 return {
  state:`${backlog}/${failed}`,
  retryMs,
  retrySec,
  reason:why,
  message:`outbox 有 ${backlog} 条没发出去（这次 ${failed} 条失败），${retrySec} 秒后重试${why?`｜原因：${why}`:''}`,
 };
}

// ── stop 标记 ───────────────────────────────────────────────────────────────
export function requestStop(home,reason='微信里叫停'){
 try{
  ensureDir(home);
  const file=stopPath(home);
  writeFileSync(file,`${new Date().toISOString()} ${reason}\n`,{mode:0o600});
  return true;
 }catch{return false;}
}
export function clearStop(home){
 try{
  const file=stopPath(home);
  if(!existsSync(file))return false;
  unlinkSync(file);
  return true;
 }catch{return false;}
}
export function isStopRequested(home){return existsSync(stopPath(home));}

// ── 单连接器判重（.pid）────────────────────────────────────────────────────
// 同一个 home 只允许一个连接器：两个连接器同时长轮询会互相抢游标、重复回消息。
const ACTIVE_LOCKS=new Set();
let exitHookInstalled=false;

function installExitHook(){
 if(exitHookInstalled)return;
 exitHookInstalled=true;
 // 进程退出（含异常退出）清掉自己写的 pid，别留个死 pid 让别人以为还在跑
 process.on('exit',()=>{for(const file of ACTIVE_LOCKS){try{unlinkSync(file);}catch{}}});
}

function isAlive(pid){
 try{process.kill(pid,0);return true;}
 catch(error){return error?.code==='EPERM';} // 存在但没权限 → 也算活着
}

/** 抢占连接器锁。已有连接器在跑就抛错（调用方要能直接看到原因）。 */
export function acquireConnectorLock(home){
 const file=pidPath(home);
 if(ACTIVE_LOCKS.has(file))throw new Error(t('plugin.connector-wechat.wechat-store.acquire-connector-lock.we-chat-connector-already-running', {file: `${file}`}));
 if(existsSync(file)){
  const holder=Number(String(readFileSync(file,'utf8')).trim());
  if(Number.isInteger(holder)&&holder>0&&(holder===process.pid||isAlive(holder))){
   throw new Error(t('plugin.connector-wechat.wechat-store.acquire-connector-lock.we-chat-connector-already-running.2', {holder: `${holder}`, file: `${file}`}));
  }
 }
 ensureDir(home);
 writeFileSync(file,String(process.pid),{mode:0o600});
 lockMode(file);
 installExitHook();
 ACTIVE_LOCKS.add(file);
 let released=false;
 return {
  pid:process.pid,
  file,
  release(){
   if(released)return false;
   released=true;
   ACTIVE_LOCKS.delete(file);
   try{
    if(existsSync(file)&&String(readFileSync(file,'utf8')).trim()===String(process.pid))unlinkSync(file);
   }catch{}
   return true;
  },
 };
}
