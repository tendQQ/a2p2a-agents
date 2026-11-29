import {configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
/**
 * 触发器：让"到点就派活"和"某件事发生就派活"落成**真任务行**。
 *
 * 两种 kind：
 *   - cron    ：spec 是时间规则，every 30s / every 1m / every 2h / 五段 cron（分 时 日 月 周，
 *               如「0 * * * *」每小时、「30 14 * * *」每天 14:30、「*\/5 * * * *」每 5 分钟）
 *   - event   ：spec 是**白名单谓词**的 JSON，例如 {"type":"task","status":"done","workspace":"x"}
 *
 * ★ 三条铁律（上一轮踩过，见 CHANGES.md）：
 *  1. **不许有进程级永久去重集合**。上一版用一个 `fired` Set 记住 id，等于一条 trigger
 *     一辈子只触发一次（`every 1m` 派完一次就再也不动）——功能形同废掉。
 *     去重只认真实时间：拿 `last_fired_at` 和最小间隔比。同一轮 tick 内的重复用
 *     `tickFired` **局部**集合挡，每轮清空。
 *  2. **origin / triggerContext 不能凭空塞给 dispatch**。dispatch 的实际签名是
 *     `{workspaceId,goal,modelId,presetName,resident}`（src/dispatch.mjs），
 *     多给的键会被静默丢掉。所以触发标记**拼进 goal 正文**（人看任务列表时一眼知道
 *     这活是谁派的），同时也把 origin 交给 addTask 落到 tasks.origin 列。
 *  3. **错误不许吞**：派活失败就如实报（onError 或 stderr），不能假装触发成功。
 *
 * 语义：**at-most-once**。先写 last_fired_at 再派活——宁可少派一次，也不重复骚扰
 * （用户口径：重复派活比漏一次更烦）。
 */
const SECOND=1000;
const MINUTE=60_000;
const HOUR=3_600_000;

const cronFields=()=>[[t('triggers.cron-fields.minute'),0,59],[t('triggers.cron-fields.hour'),0,23],[t('triggers.cron-fields.day'),1,31],[t('triggers.cron-fields.month'),1,12],[t('triggers.cron-fields.weekday'),0,7]];

function parseCronField(text,[name,min,max],spec){
 // 标准 cron 按字段是否以 * 开头区分受限日字段（包括 */n），而不是看展开后是否恰好覆盖全域。
 const wildcard=text.startsWith('*');
 if(text==='*')return {wildcard,values:null};
 const fail=detail=>{throw new Error(t('triggers.fail.unsupported-trigger-spec')+spec+'（'+(name==='周'?t('triggers.cron-fields.weekday'):name)+t('triggers.fail.field')+detail+'）');};
 const check=raw=>{
  const value=Number(raw);
  if(value<min||value>max)fail(t('triggers.check.value')+raw+t('triggers.check.out-range-allowed')+min+'–'+max);
  return value;
 };
 const values=new Set();
 for(const part of text.split(',')){
  const match=part.match(/^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/);
  if(!match)fail('写法无效：「'+part+'」');
  const [,base,first,last,stride]=match;
  const start=base==='*'?min:check(first);
  const end=base==='*'?max:last===undefined?start:check(last);
  if(end<start)fail('范围 '+base+' 倒序');
  const step=stride===undefined?1:Number(stride);
  if(!Number.isSafeInteger(step)||step<1)fail('步进 '+stride+' 必须是正的安全整数');
  if(stride!==undefined&&base!=='*'&&last===undefined)fail('步进须用于 * 或范围：「'+part+'」');
  // 先按原始 0–7 取步进，再把 7 合并到 0；例如 1–7/2 必须包含周日。
  for(let n=start;n<=end;n+=step)values.add(name==='周'&&n===7?0:n);
 }
 return {wildcard,values};
}

/** 解析 interval 或五段 cron。不支持就抛；既有简单 cron 保留原返回结构。 */
export function parseTriggerSpec(spec){
 const s=String(spec??'').trim();
 if(!s)throw new Error(t('triggers.parse-trigger-spec.trigger-spec-cannot-empty'));
 let m=s.match(/^every\s+(\d+)\s*(s|m|h)$/i);
 if(m){
  const unit=m[2].toLowerCase();
  const ms=Number(m[1])*(unit==='h'?HOUR:unit==='m'?MINUTE:SECOND);
  if(!(ms>0))throw new Error(t('triggers.parse-trigger-spec.unsupported-trigger-spec', {s: `${s}`}));
  return {type:'interval',ms};
 }
 // 五段 cron：分 时 日 月 周。
 const parts=s.split(/\s+/);
 if(parts.length===5){
  const [minuteText,hourText,dom,mon,dow]=parts;
  const specs=cronFields();
  const fields=parts.map((text,index)=>parseCronField(text,specs[index],s));
  if(dom==='*'&&mon==='*'&&dow==='*'&&/^(?:\*|\d+)$/.test(hourText)){
   const stepMatch=minuteText.match(/^\*\/(\d+)$/);
   const step=stepMatch?Number(stepMatch[1]):minuteText==='*'?1:0;
   if((step>0&&step<60)||/^\d+$/.test(minuteText)){
    return {type:'cron',minute:step>0?null:Number(minuteText),step,hour:hourText==='*'?null:Number(hourText)};
   }
  }
  return {type:'cron',fields};
 }
 throw new Error(t('triggers.parse-trigger-spec.unsupported-trigger-spec', {s: `${s}`}));
}

/**
 * 这条 trigger 的最小触发间隔。
 *
 * interval：就是它自己的周期（不许比 1 秒更密，免得配错把机器打爆）。
 * cron    ：一分钟内只算一次（tick 一秒一次会反复撞上同一分钟）。
 * event   ：0——不走时间窗。事件该不该算"同一条事件"由指纹
 *           （trigger id + 事件类型/状态/任务号）判定。用时间窗压会漏派活：
 *           一秒内两条不同任务都 done，压成一条就是漏。
 */
function minGapOf(row){
 // 事件**不用时间窗**：同一瞬间两条不同任务都 done 是两件事，压掉就是漏派活。
 // "同一条事件"由 eventSeen 的指纹（trigger id + 类型/状态/任务号）判定。
 if(row.kind==='event')return 0;
 const parsed=parseTriggerSpec(row.spec);
 return parsed.type==='interval'?Math.max(parsed.ms,SECOND):MINUTE;
}

function lastFiredMs(row){
 const raw=row?.last_fired_at;
 if(!raw)return 0;
 const ms=Date.parse(raw);
 return Number.isNaN(ms)?0:ms;
}

/**
 * 到点了吗？是就返回本次的触发时刻（毫秒），不是返回 null。
 *
 * interval：距上次触发（没有上次就看 created_at）满一个周期才算到点——
 *   所以刚注册不会立刻炸一次，而是等满一个周期（`every 1m` = 1 分钟后第一发）。
 * cron：按服务器本地日历匹配五段；同一分钟内已经触发过就不再触发。
 */
function dueIn(row,date=new Date()){
 const nowMs=date.getTime();
 const last=lastFiredMs(row);
 const parsed=parseTriggerSpec(row.spec);
 if(parsed.type==='interval'){
  const created=Date.parse(row.created_at||'');
  const base=last||(Number.isNaN(created)?0:created)||nowMs;
  return nowMs-base>=parsed.ms?nowMs:null;
 }
 // Date 的本地 getter 以服务器本地时区为准；只匹配当前真实日期，不构造可能不存在的日子。
 if(parsed.fields){
  const [minute,hour,dom,mon,dow]=parsed.fields;
  const has=(field,value)=>field.values===null||field.values.has(value);
  if(!has(minute,date.getMinutes())||!has(hour,date.getHours())||!has(mon,date.getMonth()+1))return null;
  const dayMatch=has(dom,date.getDate());
  const weekdayMatch=has(dow,date.getDay());
  // Vixie cron 语义：日和周都受限时取 OR，让「1 号或周一」不被收窄成「恰逢周一的 1 号」。
  // 任一字段以 * 开头时取 AND，避免通配字段令另一字段的限制失效（也保留 */n 本身的筛选）。
  if(!(dom.wildcard||dow.wildcard?dayMatch&&weekdayMatch:dayMatch||weekdayMatch))return null;
 }else{
  if(parsed.hour!==null&&date.getHours()!==parsed.hour)return null;
  if(parsed.minute!==null){
   if(date.getMinutes()!==parsed.minute)return null;
  }else if(parsed.step>0){
   if(date.getMinutes()%parsed.step!==0)return null;
  }
 }
 if(last&&Math.floor(last/MINUTE)===Math.floor(nowMs/MINUTE))return null;
 return nowMs;
}

/** 事件谓词的键**白名单**：spec 里写了别的键就当没匹配（不许拿用户数据当命令）。 */
// ★ 扩展过一次（2026-11-01，/trigger 命令落地时）：加了 channel / state。
//   理由：通道事件（plugins/connector-wechat 的 {type:'channel-status',channel,state}）光靠 type
//   没法区分"就绪"和"掉线"，写不出"微信掉线就派活"。**只加真实存在的键名**，白名单的
//   语义没变：不在名单里的键照样当不匹配（防的是拿用户数据当命令）。
const PREDICATE_KEYS=['type','status','workspace','taskId','channel','state'];

/** 谓词匹配：所有键都必须相等；谓词不是对象 / 是数组 / 空对象 → 不匹配。 */
export function matches(predicate,event){
 if(!predicate||typeof predicate!=='object'||Array.isArray(predicate))return false;
 const entries=Object.entries(predicate);
 if(!entries.length)return false;
 return entries.every(([key,value])=>PREDICATE_KEYS.includes(key)&&String(event?.[key]??'')===String(value));
}

/**
 * 触发标记写进 goal 正文。
 * 为什么不用 `origin` 参数：dispatch 收不到（见文件头第 2 条）。
 * 这么写的好处是任务列表里**人眼可见**，谁派的、什么时候派的都留痕。
 */
export function goalWithOrigin(row,atIso){
 const base=String(row.goal??'').trim();
 return `${base}\n\n[由触发器 ${row.id}（${row.kind}：${row.spec}）于 ${atIso} 自动派发]`;
}

const defaults=configDefaults('triggers');
export function createTriggers({knowledge,bus,dispatcher,intervalMs=defaults.scanIntervalMs,clock=()=>new Date(),
 eventDedupeMs=defaults.eventDedupeMs,onError=null}){
 // stopped 只管"stop() 之后别再派活"。初始必须是 false：
 // tick() 允许在 start() 之前被手动调（测试、以及想立刻跑一轮的调用方）。
 let timer=null,stopped=false,offBus=null;
 // 只挡**同一轮 tick 内**的重复；每轮开头清空（绝不能变回永久集合）
 let tickFired=new Set();
 // 事件去重：同一个 trigger + 同一个事件指纹，短时间内只算一次
 // （bus 上一个状态可能被 emit 多次：running / done / 外部再 emit 一次…）
 const eventSeen=new Map();

 function reportError(error,row){
  if(typeof onError==='function'){
   try{onError(error,row);return;}catch{}
  }
  try{process.stderr.write(`· 触发器 ${row?.id} 派活失败：${error?.message||error}\n`);}catch{}
 }

 function fire(row,extra={}){
  const nowMs=Date.now();
  const last=lastFiredMs(row);
  // 唯一的时间去重：真实间隔。没有永久集合，所以 `every 1m` 每分钟都会再触发。
  if(last&&nowMs-last<minGapOf(row))return false;
  const atIso=new Date(nowMs).toISOString();
  const goal=goalWithOrigin(row,atIso);
  // 先记账再派活：at-most-once（派活抛错也不会在同一分钟内反复重试骚扰）
  try{knowledge.markFired(row.id,atIso);}
  catch(error){reportError(error,row);return false;}
  try{
   const result=dispatcher.dispatch({
    workspaceId:row.workspace,
    goal,
    modelId:row.model||undefined,
    origin:`trigger:${row.id}`,
   });
   return {triggerId:row.id,at:atIso,taskId:result?.taskId??null};
  }catch(error){
   reportError(error,row);
   return false;
  }
 }

 function onEvent(event){
  if(stopped||!event)return;
  for(const row of knowledge.listTriggers({kind:'event',enabled:true})){
   let predicate=null;
   try{predicate=JSON.parse(row.spec);}catch{continue;}
   if(!matches(predicate,event))continue;
   // ★ r62（r61 核验为真：4 个不同的 channel-status 事件在 1 分钟窗口内只派活 1 次）：
   //   指纹必须覆盖**构成这条事件身份的全部字段**。以前只有 type/status/taskId，
   //   于是 {channel:'wechat',state:'ready'} 之后的 {channel:'wechat',state:'expired'}
   //   被当成"同一条事件"丢掉 —— 用户配的"微信掉线就派活"永远不触发；多通道还会互相挤。
   //   channel / state 正是通道事件的身份字段（见上面 PREDICATE_KEYS 的注释）。
   //   任务事件没有这两个键 → 取值都是 ''，指纹与以前逐字一致（既有去重语义不变）。
   const fingerprint=[row.id,event.type??'',event.status??'',event.taskId??'',
    event.channel??'',event.state??''].join('|');
   const seen=eventSeen.get(fingerprint)||0;
   if(Date.now()-seen<eventDedupeMs)continue;
   eventSeen.set(fingerprint,Date.now());
   fire(row,{event});
  }
  // 清掉过期指纹，别让这张表一直长大
  const deadline=Date.now()-eventDedupeMs;
  for(const [key,at] of eventSeen)if(at<deadline)eventSeen.delete(key);
 }

 function tick(){
  if(stopped)return [];
  tickFired=new Set();
  const date=clock();
  const firedRows=[];
  for(const row of knowledge.listTriggers({kind:'cron',enabled:true})){
   const at=dueIn(row,date);
   if(at===null)continue;
   if(tickFired.has(row.id))continue;
   tickFired.add(row.id);
   const result=fire(row,{scheduledAt:new Date(at).toISOString()});
   if(result)firedRows.push(result);
  }
  tickFired=new Set();
  return firedRows;
 }

 function start(){
  if(timer)return;
  stopped=false;
  offBus=bus.on(onEvent);
  timer=setInterval(tick,intervalMs);
  timer.unref?.();   // 不许把进程吊住
  tick();
 }

 function stop(){
  stopped=true;
  if(timer){clearInterval(timer);timer=null;}
  if(offBus){try{offBus();}catch{} offBus=null;}
  tickFired=new Set();
  eventSeen.clear();
 }

 return {start,stop,tick,fire,due:dueIn,matches};
}

export {dueIn as triggerDue, matches as matchesPredicate};
