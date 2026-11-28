import {configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
/**
 * 模型调用失败的分级重试 —— 「自我修理」层。
 *
 * 为什么要这一层（用户口径 2026-11-13）：
 *   换到 goodnice.top 中转后，派给 GPT 的后端任务三次分别在 10 秒 / 2 分半 / 2 分半断掉，
 *   任务 note 全空、人只能看到「卡住了」——API 一抖，活就白干。所以先把**失败自动恢复**
 *   做好，再让贵的模型干活。
 *
 * 为什么不直接把内核自带的 `@deepseek-ai/dsh-llm-retry` 挂上：
 *   它有、而且挂点是对的（agent/request-error waterfall），但**一条 provider 只能配一个
 *   retryPolicy**（一条 initialDelayMs→maxDelayMs 的指数曲线）。用户要的是**两档**退避：
 *   · 网络/超时/5xx  → 2s → 4s → 8s → 16s → 32s（5 档对 5 次）
 *   · 429 限流       → 10s → 30s → 60s → 120s → 180s（不是纯指数，10/30/60/120/180 表达不出来）
 *   一条曲线没法同时给出这两个阶梯，所以**复用它的挂点、自己分级**：
 *     · 挂点：`agent/request-error` waterfall（内核在「一步失败」处调用，
 *       返回 {kind:'retry'} 就在**同一个打开的轮次里**重跑这一步 —— 不会重复提交用户消息）
 *     · 不自己造轮子：不重写 stream/重试协议，只在它的扩展点上做决策。
 *   想换回内核那份的话，卸掉本插件的挂载、给 provider 配 retryPolicy 并挂 dsh-llm-retry 即可。
 *
 * 分级口径（用户列表，逐条对着实现）：
 *   | 错误类型                     | 处理                                   |
 *   | 网络 / 连接超时 / 5xx        | 可重试，2s→4s→8s→16s→32s，最多 5 次     |
 *   | 429 限流                     | 可重试，10s→30s→60s→120s→180s，最多 5 次 |
 *   | 4xx（除 429，如 401/404）    | **不重试**，直接报错                    |
 *   | 流中断 / 响应截断            | 可重试，作为一次新的请求重发            |
 *   | 工具调用报错                 | 不在这层（那是模型自己该解决的事）       |
 *
 * 「次数累计」：计数按**会话**记（后端任务一个任务一个会话，sessionId 里带 taskId），
 *   跨轮次、跨 answerTask 一直累加，用光 5 次就不再自动重试 —— 必须人来决定。
 *   ⚠ 不要按「一次 submit 清零」：那样一个来回抖三下的上游会被无限重试。
 *
 * 错误码从哪来：pi-ai 适配器把失败映射成 failure.code（见
 *   node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js 的 classifyPiAiError）：
 *   RATE_LIMIT / SERVER / TIMEOUT / TRANSPORT / AUTH / INVALID_REQUEST / EMPTY_RESPONSE /
 *   CONTEXT_WINDOW_EXCEEDED / QUOTA_EXCEEDED / PI_AI_ERROR …
 *   没见过的码（PI_AI_ERROR / UNKNOWN / 空）退回**看错误正文**里有没有 429 / 5xx / timeout /
 *   ECONN* —— 正文是上游给的，不能只信 code。
 */

/** 自动重试的硬上限（用户口径 2026-11-13：5 次；用光就等人）。 */
const defaults=configDefaults('modelRetry');
export const MODEL_RETRY_MAX=defaults.maxRetries;

/**
 * 两档退避表（毫秒）。改这里就是改全系统的退避，别在调用点各写一套。
 * network：网络 / 连接超时 / 5xx（含流中断、空响应）
 * rate   ：429 限流（等久一点，上游往往在按分钟算配额）
 */
export const MODEL_RETRY_SCHEDULES=defaults.schedules;



/** 可重试：5xx / 超时 / 传输层 / 空响应（截断）。 */
const NETWORK_CODES=new Set(['SERVER','TIMEOUT','TRANSPORT','EMPTY_RESPONSE','NETWORK','LLM_STREAM_IDLE_TIMEOUT']);
/** 可重试：限流（等更久）。 */
const RATE_CODES=new Set(['RATE_LIMIT']);
/**
 * 不可重试：重试也不会好，只会多花钱多等。
 *   AUTH=401/403  INVALID_REQUEST=400/413/422  QUOTA_EXCEEDED=额度用完  ABORTED=被取消
 *   CONTEXT_WINDOW_EXCEEDED=上下文撑爆（该 /compact 或换模型）  INVALID_CONFIG / NO_ADAPTER=配置错
 */
const FATAL_CODES=new Set(['AUTH','INVALID_REQUEST','QUOTA_EXCEEDED','ABORTED','CONTEXT_WINDOW_EXCEEDED','INVALID_CONFIG','NO_ADAPTER']);

const CODE_LABEL={
 SERVER:"5xx server error",TIMEOUT:"Request timed out",TRANSPORT:"Connection or stream interrupted",EMPTY_RESPONSE:"Empty response (truncated)",
 NETWORK:"Network error",LLM_STREAM_IDLE_TIMEOUT:"Stream idle timeout",RATE_LIMIT:"429 rate limit",
 AUTH:"Authentication failed (401/403)",INVALID_REQUEST:"Request rejected (4xx)",QUOTA_EXCEEDED:"Quota exhausted",
 ABORTED:"Canceled",CONTEXT_WINDOW_EXCEEDED:"Context limit exceeded",INVALID_CONFIG:"Invalid model configuration",NO_ADAPTER:"No adapter",
 PI_AI_ERROR:"Model call failed",UNKNOWN:"Unclassified failure",
};

/**
 * 只看错误正文猜类型（没有 code / code 是兜底值时用）。
 * 顺序有讲究：429 → 5xx → 超时/传输 → 4xx。**4xx 判定放最后**，因为
 * 「timed out after 5000ms」这种正文里也有 5 位数，不能被当成 4xx 或误判成"不可重试"。
 */
function classifyMessage(message){
 const text=String(message||'');
 if(!text)return null;
 if(/\b429\b|rate.?limit|too many requests/i.test(text))return {family:'rate',label:"429 rate limit"};
 if(/\b5\d\d\b|internal server error|bad gateway|service unavailable|gateway time-?out/i.test(text))return {family:'network',label:CODE_LABEL.SERVER};
 if(/time(?:d)?\s*out|timeout|ETIMEDOUT|ESOCKETTIMEDOUT|LLM_STREAM_IDLE_TIMEOUT/i.test(text))return {family:'network',label:CODE_LABEL.TIMEOUT};
 if(/ECONN[A-Z]+|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|network|connection|fetch failed|other side closed|premature close|terminated|stream ended (?:before|without)|HTTP2 request did not get a response|empty (?:response|reply)/i.test(text))return {family:'network',label:CODE_LABEL.TRANSPORT};
 if(/\b(?:400|401|403|404|405|413|422)\b|invalid.?request|unauthoriz|forbidden|not found|authentication|api.?key/i.test(text))return {family:'fatal',label:CODE_LABEL.AUTH};
 return null;
}

/**
 * 给一个 failure（{message, code, providerRetryAfterMs}）定级。
 * @returns {{retryable:boolean,family:'network'|'rate'|'fatal',code:string,label:string,message:string}}
 *   family：network/rate 走退避表；fatal 直接上报，不重试。
 */
export function classifyModelFailure(failure={}){
 const code=String(failure?.code||'').trim().toUpperCase();
 const message=String(failure?.message||'').trim();
 const base={code:code||'UNKNOWN',message};
 if(RATE_CODES.has(code))return {...base,retryable:true,family:'rate',label:CODE_LABEL.RATE_LIMIT};
 if(NETWORK_CODES.has(code))return {...base,retryable:true,family:'network',label:CODE_LABEL[code]||CODE_LABEL.NETWORK};
 if(FATAL_CODES.has(code))return {...base,retryable:false,family:'fatal',label:CODE_LABEL[code]||CODE_LABEL.INVALID_REQUEST};
 // PI_AI_ERROR / UNKNOWN / 空 / 没见过的码：只能看正文
 const guess=classifyMessage(message);
 if(guess)return {...base,retryable:guess.family!=='fatal',family:guess.family,label:guess.label};
 return {...base,retryable:false,family:'fatal',label:code&&CODE_LABEL[code]?CODE_LABEL[code]:CODE_LABEL.PI_AI_ERROR};
}

/**
 * 一次完整调用的**失败序列摘要**（r33：以前 `runtime.mjs` 只把最后一个错误带回去）。
 *
 * 为什么必须有：**#94 就是被这个坑坑掉的** —— 它会话里明明是「空响应×5 → 超时×1」，
 * 库里却只写「请求超时」，于是所有人事后都以为死因是超时（连 r32 调查报告第一版也这么写）。
 * 现在把**连续同类**的捏成 `×N`，不同类之间用 `→` 串起来：先怎么抖、最后怎么死，一眼看得出。
 * @param failures 按发生顺序的 [{code,message}]
 * @returns 例：`响应为空（截断）×5 → 请求超时×1`；空数组返回 ''
 */
export function summarizeFailureSequence(failures){
 const rows=Array.isArray(failures)?failures.filter(row=>row&&typeof row==='object'):[];
 const runs=[];
 for(const row of rows){
  const info=classifyModelFailure(row);
  const key=info.code||'UNKNOWN';
  const last=runs[runs.length-1];
  if(last&&last.key===key)last.count+=1;
  else runs.push({key,count:1,label:info.label||key});
 }
 return runs.map(run=>`${run.label}×${run.count}`).join(' → ');
}

/** 第 attempt 次（从 1 开始）重试要等多久。上游给了 Retry-After 就取二者更大值，封顶 = 退避表里最长一档。 */
export function retryDelay(info,attempt,{failure={},schedules=MODEL_RETRY_SCHEDULES,maxRetryAfterMs=defaults.maxRetryAfterMs}={}){
 // 表：先看本次传入的 schedules（测试注入），拿不到、或给的是空表，就退回**本模块自己的**默认表。
 const wanted=schedules?.[info?.family];
 const table=Array.isArray(wanted)&&wanted.length?wanted
  :(Array.isArray(schedules?.network)&&schedules.network.length?schedules.network:MODEL_RETRY_SCHEDULES.network);
 // 第 N 次重试取第 N 档；N 超过表长（表比 MODEL_RETRY_MAX 短、或测试注入短表）就**停在最后一档**。
 // 以前只做 clamp：万一表是空的、或取到的不是数，base 就是 undefined → cancellableWait 立刻返回 →
 // 退避形同虚设、还会连着打上游。现在取不到数就退回默认表第一档（2000ms），延迟永远是正数。
 const index=Math.min(Math.max(1,Number(attempt)||1),table.length)-1;
 const picked=Number(table[index]);
 // 必须 >0：Number(null)===0、Number('')===0，表里混进脏值就会变成"0 毫秒后退避"=立刻连打上游。
 const base=Number.isFinite(picked)&&picked>0?picked:Number(MODEL_RETRY_SCHEDULES.network[0]);
 const asked=Number(failure?.providerRetryAfterMs);
 if(Number.isFinite(asked)&&asked>0)return Math.min(Math.max(base,asked),maxRetryAfterMs);
 return base;
}

/** 一行「原因」（打进控制台，也写进任务备注）。 */
export function retryReason(info,failure={}){
 const message=String(failure?.message||'').replace(/\s+/g,' ').trim();
 const detail=message.length>160?`${message.slice(0,160)}…`:message;
 return detail?`${info?.label||"Model call failed"}：${detail}`:(info?.label||"Model call failed");
}

/** 可取消的等待：返回 false 表示被取消/插件释放了，别再重试。 */
function cancellableWait(delayMs,signals){
 return new Promise(resolve=>{
  let done=false;
  const finish=value=>{if(done)return;done=true;clearTimeout(timer);for(const signal of signals)signal?.removeEventListener?.('abort',onAbort);resolve(value);};
  const timer=setTimeout(()=>finish(true),Math.max(0,Number(delayMs)||0));
  function onAbort(){finish(false);}
  for(const signal of signals){
   if(!signal)continue;
   if(signal.aborted){finish(false);return;}
   signal.addEventListener('abort',onAbort,{once:true});
  }
 });
}

/**
 * 造一个重试插件（cordis 插件对象，挂到内核 ctx 上）。
 *
 * 计数按会话 id 存（后端任务：`shen-backend-<工作区>-<taskId>`），**跨轮次累计**。
 * 挂点：`agent/request-error` waterfall，返回 {kind:'retry'} 让内核在同一个打开的轮次里重跑这一步。
 *
 * options:
 *   maxRetries  默认 5（= MODEL_RETRY_MAX，退避表也是 5 档）
 *   schedules   默认 MODEL_RETRY_SCHEDULES（测试可换小值，生产别动）
 *   onRetry(info)      每次重试前回调（前端播报用）
 *   onGiveUp(info)     重试用光、放弃时回调
 *   print       默认 true：往控制台打 `· 第 N 次重试（原因：…）`
 *   quiet       true = 不打控制台（测试里自己想控输出时用）
 */
export function modelRetryPlugin(options={}){
 const maxRetries=Number.isFinite(Number(options.maxRetries))?Math.max(0,Number(options.maxRetries)):MODEL_RETRY_MAX;
 const onRetry=typeof options.onRetry==='function'?options.onRetry:()=>{};
 const onGiveUp=typeof options.onGiveUp==='function'?options.onGiveUp:()=>{};
 const print=options.quiet||options.print===false?()=>{}:line=>{try{process.stdout.write(String(line)+'\n');}catch{}};
 // 退避表：默认用全局那份；测试可传小值，生产别动。
 const schedules=options.schedules&&typeof options.schedules==='object'?options.schedules:MODEL_RETRY_SCHEDULES;
 // 会话 id → {attempt, log[]}。**不按 submit 清零**（用户口径：累计计数）。
 // 上限只是防止长跑进程把几百个任务的记录攒在内存里。
 const records=new Map();
 const RECORD_LIMIT=500;
 function bucket(sessionId){
  const key=String(sessionId||t('model-retry.key.unknown-session'));
  let record=records.get(key);
  if(!record){
   record={attempt:0,log:[]};
   records.set(key,record);
   if(records.size>RECORD_LIMIT){
    const oldest=records.keys().next().value;
    if(oldest!==key)records.delete(oldest);
   }
  }
  return record;
 }
 function stats(sessionId){
  const record=records.get(String(sessionId||''));
  if(!record)return {attempt:0,maxRetries,log:[]};
  return {attempt:record.attempt,maxRetries,log:record.log.slice()};
 }
 const plugin={
  name:'shen-model-retry',
  maxRetries,
  /** 某个会话已经用掉几次重试 / 明细（dispatch 上报任务时要用）。 */
  stats,
  /** 忘掉一个会话的计数（会话真的收掉了才调）。 */
  forget(sessionId){records.delete(String(sessionId||''));},
  apply(ctx){
   const lifetime=new AbortController();
   const active=new Set();
   const track=operation=>{const tracked=operation.finally(()=>active.delete(tracked));active.add(tracked);return tracked;};
   /**
    * waterfall 处理：能重试就等一会儿返回 {kind:'retry'}；
    * 不能重试（4xx/额度/配置）或次数用光就 `next()` —— 让内核照原样抛错，
    * 由 dispatch 标 blocked 并上报（**不静默**）。
    */
   async function recover(payload,next){
    const {agent,failure,provider,signal}=payload||{};
    const info=classifyModelFailure(failure);
    if(!info.retryable)return next();
    const sessionId=String(agent?.session?.id||'');
    const record=bucket(sessionId);
    if(record.attempt>=maxRetries){
     const line=t('model-retry.line.all-arg1-automatic-retries', {arg1: `${record.attempt}`, arg2: `${retryReason(info,failure)}`});
     print(line);
     try{onGiveUp({sessionId,provider,attempt:record.attempt,maxRetries,code:info.code,family:info.family,label:info.label,message:info.message,log:record.log.slice()});}catch{}
     return next();
    }
    if(signal?.aborted||lifetime.signal.aborted)return next();
    const attempt=record.attempt+1;
    const delayMs=retryDelay(info,attempt,{failure,schedules,maxRetryAfterMs:options.maxRetryAfterMs});
    const entry={attempt,maxRetries,code:info.code,family:info.family,label:info.label,delayMs,
     message:info.message,reason:retryReason(info,failure),at:new Date().toISOString()};
    print(t('model-retry.recover.retry-arg1-reason-arg2', {arg1: `${attempt}`, arg2: `${entry.reason}`, arg3: `${Math.round(delayMs/100)/10}`, arg4: `${attempt}`, arg5: `${maxRetries}`}));
    const waited=await cancellableWait(delayMs,[signal,lifetime.signal]);
    if(!waited){
     // ★ 取消 / 插件释放：这一次重试**根本没发生** —— 不许记账、不许喊 onRetry。
     //   以前是先 `record.attempt=attempt` 再等退避：用户在退避中间按一下打断
     //   （steer(interrupt:true) / cancel），就白吃一次重试额度（5 次用光就不再自动重试），
     //   任务备注里还会多一行"第 N 次重试"，可上游一次都没被重发。
     //   实测：out/r18/probe-retry-abort.mjs（打断前 attempt=1，而 500 只打了 1 次）。
     print(t('model-retry.recover.interrupted-retry-attempt-was', {attempt: `${attempt}`}));
     return;
    }
    record.attempt=attempt;
    record.log.push(entry);
    if(record.log.length>20)record.log.shift();
    try{onRetry({sessionId,provider,...entry});}catch{}
    return {kind:'retry'};
   }
   const off=ctx.on('agent/request-error',(payload,next)=>track(recover(payload,next)));
   ctx.effect(()=>async()=>{
    off();
    lifetime.abort(new Error('shen-model-retry disposed'));
    await Promise.allSettled([...active]);
   },'shen-model-retry: abort and drain active retry waits');
  },
 };
 return plugin;
}

/**
 * 挂到内核上并返回句柄（runtime.mjs 用这一句）。
 * 把插件对象留在外面，是为了 `submit()` 能顺手取到「这个会话已经重试了几次」。
 */
export function installModelRetry(ctx,options={}){
 const plugin=modelRetryPlugin(options);
 const fiber=ctx.plugin(plugin);
 return {plugin,fiber,maxRetries:plugin.maxRetries,stats:plugin.stats,forget:plugin.forget};
}
