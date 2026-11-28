import {t} from './i18n.mjs';
/**
 * 通道骨架（C3）：把「长连接 + 游标 + 幂等 id + 每条独立失败」抽成一层，
 *
 * 为什么抽这一层（用户在 #57 的原话：只抽接口，不要重写连接器）：
 *   · 长轮询主循环里真正难写的不是协议，而是**失败怎么算**：
 *     单次失败要不要报给用户、连续几次才升级、404 该重试还是该丢、什么时候判定通道废了。
 *     这些规则不该跟"具体协议的报文长什么样"绑在一起 —— 绑在一起就没法复用，
 *     也没法单独验证（想验"连续 3 次才升级"就只能去造假远端服务）。
 *   · 抽出来之后，一个二十行的内存假通道就能用同一套骨架跑通（tools/channel-kit-test.mjs），
 *     "抽对了没有"是可执行的判断，不是我觉得。
 *
 * 通道实现要提供的方法（最小集）：
 *   read({cursor, timeoutMs})  → {cursor, messages:[…]}
 *        读一批。**读失败就抛**（transport / 协议级 ret!=0 都算失败）。
 *        抛出的 error 上可以带三个约定字段：
 *          · silent:true        不算一次失败（例如"登录过期"，那不是抖动）
 *          · resetFails:true    把连续失败计数清零（回到干净状态）
 *          · retryAfterMs:number 这一次要等多久再读（默认走 backoffMs）
 *   ack({cursor, messages})    交代这一批（实现里把游标落盘）。省略 = loadCursor/saveCursor
 *   loadCursor() → cursor      启动时从哪儿接着读
 *   saveCursor(cursor)         游标落盘（同步；实现自己决定写到哪个文件）
 *   handle(message, ctx)       处理**一条**消息（解析、媒体、回话都在这里）
 *   send(to, text, meta)       发消息（重试策略归实现，骨架不管）
 *
 * 可选：
 *   idOf(message) → string     通道自己的消息 id（有就按幂等去重；没有就靠游标）
 *   beforeRead()               每轮读之前
 *   shouldStop() → boolean     外部叫停
 *   onEvent(event)             事件（骨架发 channel-* 系列，实现负责翻成自己的事件名）
 *   onFailure(row)             失败上报（结构化的一条，实现负责落盘/播报）
 *   state:{load(),save(row)}   把健康状态落盘：**重启后 24 小时的窗口接着算**
 *   now / sleep                可注入（测试用假时钟，不睡觉）
 *   escalateAfter              连续几次失败才升级成通道级 error（默认 3）
 *   deadAfterMs                连续多久没有一次成功读取就判定废了（默认 24 小时）
 *   backoffMs(fails)           失败后等多久（默认：前两次 2 秒，第 3 次起 5 秒）
 */

/** 连续失败几次才升级成**通道级** error（单次只 warn，不打扰用户）。 */
export const FAIL_ESCALATE_AFTER=3;
/** 连续多久没有任何一次成功读取，才判定这条通道废了（用户口径：一天）。 */
export const DEAD_AFTER_MS=24*60*60*1000;
/** 默认退避：前两次 2 秒、连续第 3 次起 5 秒（这条口径以前就在，别顺手改）。 */
export function defaultBackoff(fails){return Number(fails)>=3?5000:2000;}

/**
 * 读失败的分类。
 *
 * ★ 404 也重试（用户口径 2026-11-01）：404 可能是**权限丢了**、也可能是**游标失效**，
 *   跟"这条消息不存在"不是一回事。所以这里**没有任何一条路**把读失败判成"终局丢消息"：
 *   `retryable` 恒为 true，`kind` 只用来把话说清楚（404 单独一个 kind，
 *   一眼看得出"这是找不着，不是没了"）。
 *
 * 唯一不归这里管的是"登录过期"：那是 expired 语义，由实现标 silent。
 */
export function classifyReadFailure({error,status=0}={}){
 const code=Number(status||error?.status||0)||0;
 const message=String(error?.message||error||'').slice(0,200);
 const byStatus={
  400:'400 请求不合法（也可能是游标格式变了）',
  401:'401 没通过鉴权（token 可能被换掉了）',
  403:'403 权限不足/被拒（权限可能是刚丢的）',
  404:'404 找不到（可能是权限丢了或游标失效，不是"消息不存在"）',
  408:'408 请求超时',
  409:'409 冲突（游标可能被别处改了）',
  410:'410 资源没了（可能被回收，仍先重试）',
  425:'425 太早',
  429:'429 限流',
 };
 if(code===404)return {retryable:true,kind:'not-found',status:code,reason:byStatus[404]};
 if(code>=500&&code<600)return {retryable:true,kind:'server',status:code,reason:`${code} 服务端错误`};
 if(byStatus[code])return {retryable:true,kind:'status',status:code,reason:byStatus[code]};
 if(/超时/.test(message))return {retryable:true,kind:'timeout',status:code,reason:'请求超时（长轮询里这算正常，等下一轮）'};
 return {retryable:true,kind:'network',status:code,reason:message||'读失败（没给原因）'};
}

/**
 * 建一个通道骨架。
 * 返回 {start(), stop(), done(), health(), cursor(), seenCount()}。
 */
export function createChannelSkeleton(spec={}){
 const {
  id='channel',
  read,
  ack=null,
  loadCursor=()=>'',
  saveCursor=()=>{},
  handle=async()=>{},
  idOf=null,
  senderOf=message=>message?.sender??message?.from,
  beforeRead=()=>{},
  shouldStop=()=>false,
  onEvent=()=>{},
  onFailure=()=>{},
  state=null,
  now=()=>Date.now(),
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  escalateAfter=FAIL_ESCALATE_AFTER,
  deadAfterMs=DEAD_AFTER_MS,
  backoffMs=defaultBackoff,
  dedupeLimit=200,
  persistEveryMs=60_000,
 }=spec;
 if(typeof read!=='function')throw new Error(t('channel-kit.create-channel-skeleton.channel-requires-read-cursor'));
 if(typeof handle!=='function')throw new Error(t('channel-kit.create-channel-skeleton.channel-requires-handle-message'));

 // 游标：lastOkAt 从落盘的 health 里捡回来 —— 不然一重启，24 小时的窗口就被清零了，
  // "连续一天读不到"这条规则永远触发不了（那是自欺欺人）。
 let persisted=null;
 try{persisted=state?.load?.()||null;}catch{persisted=null;}
 let cursor=String(loadCursor()||'');
 let lastReadAt=Number(persisted?.lastReadAt)||now();
 let consecutiveFails=Number(persisted?.fails)||0;
 let lastError=String(persisted?.lastError||'');
 let stopped=false;
 let running=false;
 let dead=Boolean(persisted?.state==='dead');
 // ★ 判死之后重启**必须给它一次机会**：否则"通道废了"会变成永久的
 //   （重启也不读、就永远读不通 —— 用户按提示重启一百次也没用）。
 //   所以本次启动的**第一次读**一定要发出去，读通了就算活过来。
 let firstReadPending=true;
 let escalated=false;
 let escalatedAt=0;
 let readCount=0,messageCount=0,failedMessages=0,duplicates=0;
 let lastSavedAt=0;
 const messageFailures=[];
 const seen=new Map();     // 幂等 id（通道给了 id 才用；LRU 到 dedupeLimit）

 const emit=event=>{try{onEvent(event);}catch{}};
 const fail=row=>{try{onFailure(row);}catch{}};

 function persist(force=false){
  if(!state?.save)return;
  const at=now();
  if(!force&&at-lastSavedAt<persistEveryMs)return;
  lastSavedAt=at;
  try{
   state.save({state:dead?'dead':(escalated?'error':'ok'),lastReadAt,fails:consecutiveFails,
    lastError,readCount,failedMessages});
  }catch{}
 }

 function health(){
  const sinceOk=Math.max(0,now()-lastReadAt);
  return {
   channel:id,
   state:dead?'dead':(escalated?'error':(consecutiveFails?'degraded':'ok')),
   cursor,readCount,messageCount,failedMessages,duplicates,
   consecutiveFails,lastError,lastReadAt,
   silentForMs:sinceOk,
   deadAfterMs,
   willDeadInMs:deadAfterMs>0?Math.max(0,deadAfterMs-sinceOk):null,
   dead,
   messageFailures:messageFailures.slice(-10),
  };
 }

 /** 读失败 → 分级：单次只 warn；连续第 escalateAfter 次才升成通道级 error。 */
 function noteReadFailure(error){
  const info=classifyReadFailure({error,status:error?.status});
  // silent：这不是抖动（比如「登录过期」），别计进连续失败，也别喊
 if(error?.silent){
  if(error?.resetFails)consecutiveFails=0;
  return {info,escalated:false,silent:true};
 }
  if(error?.resetFails)consecutiveFails=0;
  consecutiveFails+=1;
  lastError=`${info.reason}${info.status?`（HTTP ${info.status}）`:''}`;
  if(consecutiveFails>=escalateAfter){
   // 升级：只在"刚升级"和"原因变了"时喊，别刷屏（同一个错误每 2 秒一行是以前踩过的坑）
   const first=!escalated;
   escalated=true;escalatedAt=first?now():escalatedAt;
   if(first)emit({type:'channel-error',channel:id,scope:'read',fails:consecutiveFails,
    message:lastError,kind:info.kind,status:info.status,retryable:info.retryable});
   else emit({type:'channel-error-still',channel:id,scope:'read',fails:consecutiveFails,message:lastError});
  }else{
   // 单次失败：只记 warn，**不报错给用户**（用户口径：一次抖动不该弹错误）
   emit({type:'channel-warn',channel:id,scope:'read',fails:consecutiveFails,
    message:lastError,kind:info.kind,status:info.status,retryable:info.retryable});
  }
  fail({scope:'read',channel:id,fails:consecutiveFails,kind:info.kind,status:info.status,
   retryable:info.retryable,message:lastError});
  persist(true);
  return {info,escalated:consecutiveFails>=escalateAfter,silent:false};
 }

 /** 读成功：计数清零，并在"刚从 error 恢复"时说一句（否则用户以为还坏着）。 */
 function noteReadOk(){
  readCount+=1;
  lastReadAt=now();
  dead=false;              // 读通了就是活过来了（判死不是终审）
  if(escalated){
   emit({type:'channel-recovered',channel:id,afterFails:consecutiveFails,
    downMs:Math.max(0,lastReadAt-escalatedAt)});
  }
  consecutiveFails=0;
  escalated=false;
  escalatedAt=0;
  lastError='';
  persist();
 }

 /** 一条消息失败 → **只记在这一条上**，不升级、不影响同批的其他条。 */
 function noteMessageFailure(index,message,error){
  failedMessages+=1;
  const row={channel:id,index,
   id:idOf?String(idOf(message)||''):'',
   sender:String(senderOf(message)||''),
   error:String(error?.message||error||'')};
  messageFailures.push(row);
  while(messageFailures.length>20)messageFailures.shift();
  emit({type:'channel-message-failed',channel:id,...row});
  fail({scope:'message',channel:id,...row});
  persist(true);
  return row;
 }

 function rememberSeen(key){
  if(!key)return;
  seen.delete(key);
  seen.set(key,now());
  while(seen.size>dedupeLimit)seen.delete(seen.keys().next().value);
 }

 async function loop(){
  running=true;
  try{
   while(!stopped){
    if(shouldStop())break;
    // 连续一天读不到 → 判定这条通道废了：不再空转打接口，把结论说出来。
    // 但本次启动的**第一次读**先放过去：刚起来的进程还没证明过自己读不通。
    if(deadAfterMs>0&&!firstReadPending&&now()-lastReadAt>=deadAfterMs){
     dead=true;
     const row={scope:'channel',channel:id,kind:'dead',
      message:`连续 ${Math.round(deadAfterMs/3600000)} 小时没有一次成功读取，判定这条通道废了`,
      silentForMs:now()-lastReadAt,consecutiveFails};
     emit({type:'channel-dead',channel:id,...row});
     fail(row);
     persist(true);
     break;
    }
    try{beforeRead();}
    catch(error){emit({type:'channel-warn',channel:id,scope:'before-read',fails:consecutiveFails,
     message:String(error?.message||error)});}
    if(stopped)break;
    let batch;
    firstReadPending=false;
    try{
     batch=await read({cursor,timeoutMs:undefined});
    }catch(error){
     noteReadFailure(error);
     const wait=Number(error?.retryAfterMs)>0?Number(error.retryAfterMs):backoffMs(consecutiveFails);
     await sleep(wait);
     continue;
    }
    // ★ r62：读成功 → **先落游标，再逐条处理**。这是 at-most-once 的取舍，**不是**"不丢不重"
    //   （以前这行注释写的是"重建/重启后接着收，不丢不重"—— 那句话是假的，已改掉）。
    //   真实语义：游标一落盘，这批消息在服务端就不再重发；随后逐条处理时若
    //   · 进程被杀 / 崩溃，或
    //   · 通道被叫停（下面 `if(stopped)break;`），
    //   **本批里还没轮到的那几条就永久丢了**（失败清单里也不会有它们）。
    //   可丢失窗口 =「读成功」到「本批最后一条处理完」之间，且只在被杀/叫停/崩溃时触发；
    //   某一条处理失败**不丢**（失败记在这一条上，游标照样前进）。
    //   改成就地后 ack 会把"崩溃丢消息"换成"崩溃重复派活"，而用户口径是重复比漏更烦。
    //   要真做 durable inbox（先存批次再提交游标、重启补做），前提是通道能给可去重的消息 id。
    const next=batch?.cursor;
    if(typeof next==='string'&&next!==cursor){
     cursor=next;
     try{
      if(typeof ack==='function')ack({cursor,messages:batch?.messages||[]});
      else saveCursor(cursor);
     }catch(error){
      // ★ r62：这里原来写"消息还在服务端，下一轮会再读一次（幂等兜住）"—— 半句是假的：
      //   内存里的游标已经前进了，本进程下一轮用的是**新**游标，不会重读这一批；
      //   真正会重读的是"之后进程重启、从磁盘上的旧游标开始"→ 那是**重复处理**，
      //   没有稳定消息 id 时无法去重。游标没落盘 = 重启后可能重复。
      emit({type:'channel-warn',channel:id,scope:'cursor',fails:consecutiveFails,
       message:`游标没落盘：${String(error?.message||error)}`});
     }
    }
    noteReadOk();
    const messages=Array.isArray(batch?.messages)?batch.messages:[];
    let index=-1;
    for(const message of messages){
     index+=1;
     if(stopped)break;
     const key=idOf?String(idOf(message)||''):'';
     if(key&&seen.has(key)){
      duplicates+=1;
      emit({type:'channel-duplicate',channel:id,index,id:key});
      continue;
     }
     rememberSeen(key);
     try{
      await handle(message,{index,send:spec.send,channel:id,health});
      messageCount+=1;
     }catch(error){
      noteMessageFailure(index,message,error);
     }
    }
   }
  }finally{
   running=false;
   emit({type:'channel-stopped',channel:id,readCount,messageCount,failedMessages});
  }
 }

 let started=null;
 return {
  id,
  start(){
   if(!started)started=loop();
   return started;
  },
  stop(){stopped=true;},
  done(){return started||Promise.resolve();},
  health,
  cursor:()=>cursor,
  runner:()=>({running,stopped}),
  seenCount:()=>seen.size,
  /** 只给测试/排查用：把一条消息走一遍"失败只算这一条"的路。 */
  messageFailures:()=>messageFailures.slice(),
 };
}
