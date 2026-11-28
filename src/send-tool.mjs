/** Structured sending and delivery accounting over the live channel registry. */
import {t} from './i18n.mjs';
import {appendFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

/** 工具名。别处引用这个常量，别抄字符串（抄了就两个真相）。 */
export const SEND_TOOL_NAME='send_message';

/**
 * 等级口径：与脑库里既有的通知等级**同一套词**（silent / normal / urgent，见 knowledge.setNotifyLevel），
 * 免得同一个概念两套说法。这里的差别只有两条：
 *   · silent：不发终端回声（终端里只留那一次工具调用）；
 *   · urgent：连"排队了但没真发出去"都算失败（抛给模型），普通等级只如实回报。
 */
export const SEND_LEVELS=['silent','normal','urgent'];

/**
 * "这句话已经从工具发出去了"的台账（进程内、最近若干条）。
 *
 * 为什么需要：外接通道的前端叙述器会把模型每一步的正文**自动**发到通道
 * （bin/shen.mjs channelTurnNarration，用户口径 2026-10-17「干活时说的话也要发到通道」）。
 * 现在模型又说了一遍同样的正文、并且已经自己用 send_message 发走了 —— 不挡就会重复。
 * 只按**通道 + 正文**比（不比 to）：同一段话发回给同一个人，就是重复。
 */
const DELIVERED=[];
const DELIVERED_LIMIT=200;
/** 同一段正文算"刚发过"的时间窗：一轮之内足够，太长会误挡"后来又说了同样一句"。 */
const DELIVERED_WINDOW_MS=10*60*1000;
function keyOf(channel,text){return `${String(channel||'')}\u0000${String(text||'').trim()}`;}
/** 记一笔（只有**真的排出去了**才记：排队也算，因为它迟早会发）。 */
export function noteDelivered(channel,text,at=Date.now(),{source='tool',receiptId='',receiptStatus=null}={}){
 if(!String(text||'').trim())return;
 const key=keyOf(channel,text);
 const row=DELIVERED.find(item=>item.key===key&&item.source===source);
 if(row){row.at=at;row.receiptId=receiptId;row.receiptStatus=receiptStatus;return;}
 DELIVERED.push({key,at,source,receiptId,receiptStatus});
 while(DELIVERED.length>DELIVERED_LIMIT)DELIVERED.shift();
}
/** 这段话是不是刚刚已经通过工具发过了？（叙述器用它避免重复发送） */
export function deliveredViaTool(channel,text,{withinMs=DELIVERED_WINDOW_MS,now=Date.now()}={}){
 const key=keyOf(channel,text);
 for(let index=DELIVERED.length-1;index>=0;index--){
  const row=DELIVERED[index];
  if(row.key!==key||row.source!=='tool')continue;
  return now-row.at<=withinMs;
 }
 return false;
}
function receiptState(row){
 try{return row.receiptStatus?.(row.receiptId)||'';}catch{return '';}
}
/** 本轮成功投递合计；source 可单取工具或叙述器。待回执记录须 sent 才算。 */
export function deliveredSince(atMs,{source}={}){
 const since=Number(atMs)||0;
 const counts={tool:0,narration:0};
 for(const row of DELIVERED)if(row.at>=since&&(!row.receiptId||receiptState(row)==='sent'))counts[row.source]++;
 return source?counts[source]||0:deliveryCount(counts);
}
/** 纯函数：结论交付 = 工具成功投递 + 叙述器/兜底实际投递。 */
export function deliveryCount({tool=0,narration=0}={}){
 return Number(tool)+Number(narration);
}
/** 用户轮收尾给待回执请求一个有限的等待窗口。 */
export async function settleConclusionDeliveries(atMs,{timeoutMs=15000}={}){
 const since=Number(atMs)||0;
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  const pending=DELIVERED.some(row=>row.at>=since&&row.receiptId&&receiptState(row)==='queued');
  if(!pending)return;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
}
/**
 * 纯函数：这一片正文要不要走"内核自动把模型正文转发到通道"这条老路？
 *
 * 语义（用户口径 r19）：**工具已经发过就闭嘴；一次都没发过才兜底一次。**
 *   · isError            → true：出错行不受开关影响（那条会话不许静默）
 *   · !toolOnly          → true：开关关掉 = 完全回到老行为（逐片叙述 / 转发照发）
 *   · toolOnly + 本轮投递过（deliveredCount>0）→ false：别再说第二遍
 *   · toolOnly + 一次没投过（deliveredCount===0）→ true：兜底
 *
 * 为什么写成纯函数：读配置、看台账、碰通道都在调用处（bin/shen.mjs）；
 *   这里只做判断，才能被 tools/dup-send-gate-test.mjs 四态单测钉住。
 */
export function shouldAutoSend({toolOnly=false,deliveredCount=0,isError=false}={}){
 if(isError)return true;
 if(!toolOnly)return true;
 return Number(deliveredCount||0)===0;
}
/** r20：用户提问必须交付；最多催两次，系统投递轮直接放行。 */
export function needsConclusion({isUserAsk=false,deliveredCount=0,narrationCount=0,attempts=0}={}){
 if(!isUserAsk||deliveryCount({tool:deliveredCount,narration:narrationCount})>0)return 'ok';
 return Number(attempts)>=2?'alarm':'retry';
}
/** 每次判定落盘；观测失败不能阻断发信和模型轮次。 */
export function logConclusionGate(home,{channel,turnSeq,sourceKind,deliveredCount,action,note}){
 try{
  mkdirSync(home,{recursive:true});
  appendFileSync(join(home,'send-gate.ndjson'),JSON.stringify({at:new Date().toISOString(),channel,turnSeq,sourceKind,deliveredCount,action,note})+'\n','utf8');
 }catch{}
}
/** 清空台账（测试用；生产没人调）。 */
export function clearDelivered(){DELIVERED.length=0;}

function readableChannels(rows){
 return rows.map(row=>`${row.id}${row.name&&row.name!==row.id?`（${row.name}）`:''}`).join('、');
}

/**
 * 建 `send_message` 工具。
 *
 * @param channels 通道注册表的活口：`() => host.channels()`。
 *                 写成函数（不写死数组）：插件热重载/启用之后立刻就有新通道，
 *                 抄一份数组等于"加通道要重启"。
 * @param side     'frontend' | 'backend'（只用于回声与提示语，不改行为）。
 * @param echo     终端回声回调 `line => void`（前端才给；后端在终端那条轨道里已经看得见工具调用）。
 */
export function sendMessageTools({channels=()=>[],side='frontend',echo=null}={}){
 return [{
  name:SEND_TOOL_NAME,
  description:'Send your reply to the user through a registered channel. Use it instead of prose.',
  parameters:{
   type:'object',
   properties:{
    channel:{type:'string',description:'Registered channel id.'},
    to:{type:'string',description:'Recipient id; omit = the channel default.'},
    text:{type:'string',description:'Message body.'},
    level:{type:'string',enum:SEND_LEVELS,description:'silent | normal | urgent (default normal).'},
   },
   required:['channel','text'],
  },
  /**
   * 工具结果的渲染：给模型看 JSON（字段少、看得出来成没成），
   * 别渲染成一句"已发送"——那会把"只是排队"说成"已送达"。
   */
  output:{schema:{},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,{waitForReceipt=false}={}){
   const requested=String(args?.channel??'').trim();
   const text=String(args?.text??'');
   const level=SEND_LEVELS.includes(String(args?.level||''))?String(args.level):'normal';

   // ① 参数先管住：空正文发出去没有任何意义（outbox 也会拒）
   if(!text.trim())throw new Error(t('send-tool.execute.send-message-requires-nonempty'));

   // ② 问注册表"现在有哪些通道"（不猜、不写死）
   const raw=typeof channels==='function'?channels():channels;
   const rows=Array.isArray(raw)?raw.filter(row=>row&&row.id):[];
   const available=readableChannels(rows);
   if(!rows.length){
    throw new Error(t('send-tool.execute.no-channel-available-plugin'));
   }
   if(!requested)throw new Error(t('send-tool.execute.send-message-requires-channel', {available: `${available}`}));

   // ③ 通道名不认识 → 明确报错并列出可用通道（**绝不**静默回落到别的通道）
   const spec=rows.find(row=>row.id===requested);
   if(!spec){
    throw new Error(t('send-tool.execute.unknown-channel-requested-available', {requested: `${requested}`, available: `${available}`})
     +t('send-tool.execute.message-rerouted-another-channel'));
   }
   if(typeof spec.send!=='function'){
    throw new Error(t('send-tool.execute.channel-requested-has-no', {requested: `${requested}`}));
   }

   // ④ 交给通道自己的 send；只有支持回执的通道需要关联 ID。
   const target=String(args?.to??'').trim();
   const receiptId=typeof spec.deliveryStatus==='function'?`send-message:${randomUUID()}`:'';
   let result;
   try{
    result=await spec.send({...(target?{to:target}:{}),text,...(receiptId?{id:receiptId}:{})});
   }catch(error){
    // 通道自己的错误原样抛（"没配好""不知道发给谁"这些话只有通道说得准）
    throw new Error(t('send-tool.execute.channel-requested-failed-send', {requested: `${requested}`, arg2: `${String(error?.message||error)}`}));
   }

   const to=String(result?.to||target||'');
   const failed=Boolean(result&&result.ok===false);
   const queued=Boolean(result?.queued);
   const receipt={receiptId:String(result?.id||receiptId||'unconfirmed'),receiptStatus:id=>spec.deliveryStatus?.(id)};
   if(!failed)noteDelivered(requested,text,Date.now(),queued?receipt:{});
   let state=queued?receiptState(receipt):'';
   if(!failed&&queued&&(waitForReceipt||level==='urgent')){
    const deadline=Date.now()+15_000;
    while(state==='queued'&&Date.now()<deadline){
     await new Promise(resolve=>setTimeout(resolve,25));
     state=receiptState(receipt);
    }
   }
   const sent=!failed&&(!queued||state==='sent');

   if(failed&&!queued){
    const why=String(result?.error||result?.state||'通道没说原因');
    throw new Error(t('send-tool.execute.channel-requested-did-send', {requested: `${requested}`, why: `${why}`}));
   }
   if(!sent&&level==='urgent'){
    // urgent 的语义：**没真发出去就必须让模型知道**（它得换个办法，或者明确告诉用户）
    throw new Error(t('send-tool.execute.urgent-message-was-sent', {arg1: `${String(result?.error||result?.state||t('send-tool.execute.channel-off'))}`})
     +t('send-tool.execute.queued-outbox-will-sent', {requested: `${requested}`}));
   }

   // ⑤ 记账 + 终端回声：终端里的人不该"什么也看不见"
   const quiet=level==='silent';
   if(!quiet&&typeof echo==='function'){
    const who=to?`${requested} → ${to}`:requested;
    try{echo(`${who}：${text.replace(/\s+/g,' ').slice(0,120)}`);}catch{}
   }

   return failed
    ?{sent:false,queued:true,channel:requested,to,state:String(result?.state||'offline'),level,
      note:String(result?.error||t('send-tool.execute.queued-outbox-will-sent',{requested}))}
    :{sent,queued:queued&&!sent,channel:requested,to,level,
      ...(queued&&!sent?{note:String(result?.note||t('send-tool.execute.queued-outbox-will-sent',{requested}))}:{})};
  },
 }];
}

/** 独立结束工具：有正文则经注册通道发送，成功后通知内核收尾；无正文静默收尾。 */
export function endTurnTools({channels=()=>[],side='frontend',echo=null}={}){
 const [send]=sendMessageTools({channels,side,echo});
 return [{
  name:'end_turn',
  description:'End this turn. Optional text sends one message through the selected registered channel first; omit text to end silently. User turns still require delivery.',
  parameters:{type:'object',properties:{
   channel:{type:'string',description:'Registered channel id; required with text.'},
   to:{type:'string',description:'Recipient id; omit for channel default.'},
   text:{type:'string',description:'Optional message; omit for silent end.'},
   level:{type:'string',enum:SEND_LEVELS,description:'silent | normal | urgent (default normal).'},
  }},
  output:send.output,
  async execute(args,exec){
   if(typeof exec?.concludeTurn!=='function')throw new Error('end_turn: kernel concludeTurn unavailable');
   let delivery;
   if(String(args?.text??'').trim()){
    delivery=await send.execute(args,{waitForReceipt:true});
    if(!delivery.sent)throw new Error('end_turn: message queued but not sent; turn remains open');
   }
   exec.concludeTurn();
   return {ended:true,...(delivery?{delivery}:{})};
  },
 }];
}
