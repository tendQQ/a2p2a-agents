/**
 * `/trigger` 斜杠命令：给触发系统一个**方向盘**。
 *
 * 触发系统上一轮就落地了（src/triggers.mjs + triggers 表 + 真跑验收），但**没有入口**：
 * 用户只能用脚本调 addTrigger——等于功能存在、人用不上。这一层只做三件事：
 *   ① 把一句人话（`/trigger add every 30m ws 目标…`）解析成**干净的参数**；
 *   ② 参数不合法就**明确报错 + 给出正确写法**（工作区不存在 / spec 非法 / 事件类型不认识，
 *      这三类都不许静默失败——静默失败的下一步就是"到点了没派活，还不知道为啥"）；
 *   ③ 读写全部走 **knowledge 的那几个 trigger 方法** + **triggers.mjs 的 parseTriggerSpec**。
 *      **这里不碰存储、不碰调度、不自己算时间**：另写一套就等于有两个真相。
 *      （命令写的是 DB 行；正在跑的 scheduler 每秒 listTriggers 一次，所以新加的行
 *        下一秒就被它看见 —— 加/停/删**立刻生效**，不用重启。）
 *
 * ★ 目标（goal）里可能有空格，而且**要按原文整段取**：不能用 tokenize 之后再
 *   `join(' ')` 拼回去——那样连续空格会被压掉、引号也已经被吃掉了。所以 scan() 记住
 *   每个词在原文里的位置，goal 直接切原文尾巴。
 */
import {t} from './i18n.mjs';
import {existsSync} from 'node:fs';
import {parseTriggerSpec} from './triggers.mjs';

/**
 * 事件类型白名单：**只列代码里真的会 emit 的类型**，不发明名字。
 *
 * 来源（全仓 grep `emit(` 得到，写得出来就要说得清出处）：
 *   · src/dispatch.mjs       → {type:'task', status, workspace, taskId, model, effort, missing}
 *                              status 实际取值：running / waiting / blocked / done / failed / cancelled
 *   · plugins/connector-wechat/index.mjs → {type:'channel-status', channel, state, detail}
 *                              state 实际取值：ready / expired / send_failed / error / offline /
 *                                              not_configured / login_pending
 *   · src/channel-kit.mjs    → channel-error / channel-error-still / channel-warn /
 *                              channel-recovered / channel-message-failed / channel-dead /
 *                              channel-duplicate / channel-stopped
 *
 * 每条右边是写进 triggers.spec 的**谓词 JSON**，谓词的键必须落在 triggers.mjs 的
 * PREDICATE_KEYS 白名单里（type/status/workspace/channel/taskId/state），否则匹配永远为假。
 */
export const EVENT_TYPES=[
 ['task',{type:'task'},t('trigger-command.event-types.any-task-event-started')],
 ['task.running',{type:'task',status:'running'},t('trigger-command.event-types.backend-task-started')],
 ['task.done',{type:'task',status:'done'},t('trigger-command.event-types.backend-task-completed')],
 ['task.failed',{type:'task',status:'failed'},t('trigger-command.event-types.backend-task-failed')],
 ['task.waiting',{type:'task',status:'waiting'},t('trigger-command.event-types.backend-task-waiting-answer')],
 ['task.blocked',{type:'task',status:'blocked'},t('trigger-command.event-types.backend-task-blocked-missing')],
 ['task.cancelled',{type:'task',status:'cancelled'},t('trigger-command.event-types.backend-task-canceled-stop')],
 ['channel-status',{type:'channel-status'},t('trigger-command.event-types.any-channel-state-change')],
 ['channel-status.ready',{type:'channel-status',state:'ready'},t('trigger-command.event-types.channel-ready-after-login')],
 ['channel-status.expired',{type:'channel-status',state:'expired'},t('trigger-command.event-types.channel-login-expired')],
 ['channel-status.send_failed',{type:'channel-status',state:'send_failed'},t('trigger-command.event-types.channel-send-failed')],
 ['channel-status.error',{type:'channel-status',state:'error'},t('trigger-command.event-types.channel-error')],
 ['channel-status.offline',{type:'channel-status',state:'offline'},t('trigger-command.event-types.channel-offline-disabled-removed')],
 ['channel-status.not_configured',{type:'channel-status',state:'not_configured'},t('trigger-command.event-types.channel-configured-signed')],
 ['channel-status.login_pending',{type:'channel-status',state:'login_pending'},t('trigger-command.event-types.channel-waiting-qr-login')],
 ['channel-error',{type:'channel-error'},t('trigger-command.event-types.start-series-channel-read')],
 ['channel-error-still',{type:'channel-error-still'},t('trigger-command.event-types.channel-read-failures-continue')],
 ['channel-recovered',{type:'channel-recovered'},t('trigger-command.event-types.channel-recovered-repeated-read')],
 ['channel-warn',{type:'channel-warn'},t('trigger-command.event-types.channel-warning')],
 ['channel-message-failed',{type:'channel-message-failed'},t('trigger-command.event-types.channel-could-process-message')],
 ['channel-dead',{type:'channel-dead'},t('trigger-command.event-types.channel-stopped-after-too')],
 ['channel-duplicate',{type:'channel-duplicate'},t('trigger-command.event-types.channel-skipped-duplicate-message')],
 ['channel-stopped',{type:'channel-stopped'},t('trigger-command.event-types.channel-stopped')],
];
export const EVENT_MAP=new Map(EVENT_TYPES.map(([name,predicate,hint])=>[name,{name,predicate,hint}]));

/** 事件名 → 人能看的一句；不认识的返回空串（list 里给 event 行标注用）。 */
export function eventNameOfSpec(spec){
 const text=String(spec??'').trim();
 for(const [name,predicate] of EVENT_TYPES){
  if(JSON.stringify(predicate)===text)return name;
 }
 return '';
}

export const TRIGGER_USAGE=[
 t('trigger-command.trigger-usage.usage-alias-also-accepted'),
 t('trigger-command.trigger-usage.trigger-list-list-triggers'),
 t('trigger-command.trigger-usage.trigger-add-every-workspace'),
 t('trigger-command.trigger-usage.trigger-add-cron-workspace'),
 t('trigger-command.trigger-usage.trigger-add-event-type'),
 t('trigger-command.trigger-usage.trigger-off-id-disable'),
 t('trigger-command.trigger-usage.trigger-id-re-enable'),
 t('trigger-command.trigger-usage.trigger-rm-id-delete'),
].join('\n');

/** 「可用事件类型」的紧凑几行：给 list 尾巴和帮助用（太长会刷屏，按组切行）。 */
export function eventTypeLines(){
 const taskOnes=EVENT_TYPES.filter(([name])=>name.startsWith('task')).map(([name])=>name);
 const channelOnes=EVENT_TYPES.filter(([name])=>!name.startsWith('task')).map(([name])=>name);
 return [
  t('trigger-command.event-type-lines.event-types-trigger-add'),
  `  ${taskOnes.join(' · ')}`,
  `  ${channelOnes.join(' · ')}`,
  t('trigger-command.event-type-lines.example-trigger-add-task'),
 ].join('\n');
}

/**
 * 按空白切词，**同时记住每个词在原文里的位置**。
 * 引号语义和 bin/shen.mjs 的 tokenize 一致（引号只是分隔符，本身不算进词里），
 * 多出来的只是 start/end —— goal 要按原文切，不能重新拼。
 */
function scan(text){
 const chars=String(text??'');
 const tokens=[];
 let current='',start=-1,quoted=false,tokenQuoted=false;
 for(let index=0;index<chars.length;index+=1){
  const ch=chars[index];
  if(ch==='"'){
   if(!quoted&&start<0)start=index;
   tokenQuoted=true;
   quoted=!quoted;
   continue;
  }
  if(!quoted&&/\s/.test(ch)){
   if(start>=0)tokens.push({value:current,start,end:index,quoted:tokenQuoted});
   current='';start=-1;tokenQuoted=false;
   continue;
  }
  if(start<0)start=index;
  current+=ch;
 }
 if(start>=0)tokens.push({value:current,start,end:chars.length,quoted:tokenQuoted});
 return {chars,tokens};
}

/** 去掉整段最外面那一对双引号（`/trigger add every 1m ws "我的 目标"`）。 */
function stripOuterQuotes(text){
 const raw=String(text??'').trim();
 if(raw.length>=2&&raw.startsWith('"')&&raw.endsWith('"'))return raw.slice(1,-1).trim();
 return raw;
}

/** 报错要带"怎么改"，所以错误对象多挂一个 hint（打印用）。 */
class TriggerUsageError extends Error{
 constructor(message,hint=''){super(message);this.name='TriggerUsageError';this.hint=hint;}
}

const everyHint=()=>t('trigger-command.every-hint.use-every-every-every');

/**
 * 把一句 `/trigger …` 解析成参数（**纯函数**：不读 DB、不写盘，能单独测）。
 * 不合法一律抛 TriggerUsageError（带 hint），绝不返回"半个参数"。
 */
export function parseTriggerArgs(text){
 const {chars,tokens}=scan(text);
 const words=tokens.map(token=>token.value);
 const sub=String(words[1]||'').toLowerCase();
 // 从第 index 个词开始，把剩下**原文**整段当目标
 const goalFrom=index=>{
  const token=tokens[index];
  if(!token)return '';
  return stripOuterQuotes(chars.slice(token.start));
 };
 if(!sub||sub==='help'||sub==='?')return {action:'help'};
 if(sub==='list'||sub==='ls'){
  if(words.length>2)throw new TriggerUsageError(t('trigger-command.parse-trigger-args.trigger-list-takes-no', {arg1: `${words[2]}`}),TRIGGER_USAGE);
  return {action:'list'};
 }
 if(sub==='add'){
  const kind=String(words[2]||'').toLowerCase();
  if(kind!=='every'&&kind!=='cron'&&kind!=='on'){
   throw new TriggerUsageError(t('trigger-command.parse-trigger-args.trigger-add-expects-every', {arg1: `${words[2]??''}`}),TRIGGER_USAGE);
  }
  let spec='',cursor=0,eventName='';
  if(kind==='every'){
   const raw=words[3];
   if(!raw)throw new TriggerUsageError(t('trigger-command.parse-trigger-args.every-needs-interval-such'),everyHint());
   // 允许用户连 "every" 一起写（引号包住时），也允许只写 30m
   spec=/^every\b/i.test(raw)?raw:`every ${raw}`;
   cursor=4;
  }else if(kind==='cron'){
   const first=words[3];
   if(!first)throw new TriggerUsageError(t('trigger-command.parse-trigger-args.cron-needs-five-fields'),everyHint());
   // 引号包住的整段（"0 9 * * *"）一个词就够；没引号就往后吃满五段
   if(tokens[3]?.quoted||/\s/.test(first)){spec=first;cursor=4;}
   else{
    const parts=words.slice(3,8);
    if(parts.length<5)throw new TriggerUsageError(t('trigger-command.parse-trigger-args.cron-needs-five-fields.2', {arg1: `${parts.length}`, arg2: `${parts.join(' ')}`}),everyHint());
    spec=parts.join(' ');cursor=8;
    // ★ 没引号时 cron **固定往后吃五段**：少写一段就会把工作区也吃进来，
    //   所以这里立刻按 triggers.mjs 的真规则验一遍，并在报错里点明 ——
    //   否则人只看到"缺少工作区"，还以为自己没写工作区（踩过）。
    try{parseTriggerSpec(spec);}catch(error){
     throw new TriggerUsageError(t('trigger-command.parse-trigger-args.arg1-without-quotes-cron', {arg1: `${error.message}`}),everyHint());
    }
   }
  }else{
   const name=String(words[3]||'').trim();
   if(!name){throw new TriggerUsageError(t('trigger-command.parse-trigger-args.needs-event-type'),eventTypeLines());}
   const known=EVENT_MAP.get(name);
   if(!known){
    throw new TriggerUsageError(t('trigger-command.parse-trigger-args.unknown-event-type-name', {name: `${name}`}),eventTypeLines());
   }
   eventName=known.name;
   spec=JSON.stringify(known.predicate);
   cursor=4;
  }
  const workspace=String(words[cursor]||'').trim();
  if(!workspace){
   throw new TriggerUsageError(t('trigger-command.parse-trigger-args.missing-workspace-kind-rule', {kind: `${kind}`, spec: `${spec}`}),TRIGGER_USAGE);
  }
  const goal=goalFrom(cursor+1);
  if(!goal){
   throw new TriggerUsageError(t('trigger-command.parse-trigger-args.missing-goal-supply-nonempty'),TRIGGER_USAGE);
  }
  return {action:'add',kind:kind==='on'?'event':'cron',spec,workspace,goal,eventName};
 }
 if(sub==='rm'||sub==='remove'||sub==='off'||sub==='on'){
  const raw=String(words[2]||'').trim();
  if(!/^\d+$/.test(raw)||Number(raw)<=0){
   throw new TriggerUsageError(t('trigger-command.parse-trigger-args.trigger-sub-needs-numeric', {sub: `${sub}`, raw: `${raw}`}),TRIGGER_USAGE);
  }
  // `on` 在这里是"启用"（`/trigger add on …` 的那个 on 在 add 分支里，不冲突）
  return {action:sub==='rm'||sub==='remove'?'remove':(sub==='off'?'disable':'enable'),id:Number(raw)};
 }
 throw new TriggerUsageError(t('trigger-command.parse-trigger-args.unknown-trigger-subcommand-sub', {sub: `${sub}`}),TRIGGER_USAGE);
}

function humanInterval(ms){
 if(ms%3_600_000===0)return t('trigger-command.human-interval.arg1', {arg1: `${ms/3_600_000}`});
 if(ms%60_000===0)return t('trigger-command.human-interval.arg1-min', {arg1: `${ms/60_000}`});
 if(ms%1_000===0)return t('trigger-command.human-interval.arg1.2', {arg1: `${ms/1_000}`});
 return t('trigger-command.human-interval.ms-ms', {ms: `${ms}`});
}

/** 这条 trigger 下一次会在什么时候（interval 按 last_fired_at||created_at 算，和 triggers.mjs 同一套口径）。 */
function nextFireText(row){
 let parsed=null;
 try{parsed=parseTriggerSpec(row.spec);}catch{return '';}
 if(parsed.type!=='interval')return '';
 const base=Date.parse(row.last_fired_at||row.created_at||'');
 if(Number.isNaN(base))return '';
 return t('trigger-command.next-fire-text.next-run-around-arg1', {arg1: `${new Date(base+parsed.ms).toISOString()}`});
}

function ruleText(row){
 let parsed=null;
 try{parsed=parseTriggerSpec(row.spec);}catch{parsed=null;}
 if(row.kind==='event'){
  const name=eventNameOfSpec(row.spec);
  return name?`event ${name}（${row.spec}）`:`event ${row.spec}`;
 }
 if(parsed?.type==='interval')return t('trigger-command.rule-text.cron-arg1-every-arg2', {arg1: `${row.spec}`, arg2: `${humanInterval(parsed.ms)}`});
 return `cron ${row.spec}`;
}

/**
 * 跑一条 `/trigger …`。
 *
 * @param {string} text 整行原文（含 /trigger）
 * @param {object} knowledge 真 knowledge（只用 addTrigger/listTriggers/updateTrigger/deleteTrigger/workspace/listWorkspaces）
 * @param {function} emit 输出口（终端/微信都走它）
 * @returns {{ok:boolean,action?:string,id?:number}}
 */
export function runTriggerCommand({text,knowledge,emit}){
 const write=typeof emit==='function'?emit:chunk=>process.stdout.write(chunk);
 if(!knowledge||typeof knowledge.listTriggers!=='function'){
  write(t('trigger-command.run-trigger-command.trigger-service-unavailable-knowledge'));
  return {ok:false};
 }
 let parsed=null;
 try{
  parsed=parseTriggerArgs(text);
 }catch(error){
  write(`✖ ${error.message}\n`);
  if(error.hint)write(`\n${error.hint}\n`);
  return {ok:false};
 }

 if(parsed.action==='help'){
  write(`\n${TRIGGER_USAGE}\n\n${eventTypeLines()}\n`);
  return {ok:true,action:'help'};
 }

 // ── list ──────────────────────────────────────────────────────────────────
 if(parsed.action==='list'){
  const rows=knowledge.listTriggers();
  if(!rows.length){
   write(t('trigger-command.run-trigger-command.no-triggers-yet-add'));
   write(t('trigger-command.run-trigger-command.trigger-add-every-backend'));
   write(`${eventTypeLines()}\n`);
   return {ok:true,action:'list'};
  }
  write(t('trigger-command.run-trigger-command.triggers-arg1-total', {arg1: `${rows.length}`}));
  for(const row of rows){
   const enabled=Number(row.enabled)?t('trigger-command.enabled.enabled'):t('trigger-command.enabled.disabled');
   write(`  #${String(row.id).padEnd(4)}${enabled}   ${ruleText(row)}\n`);
   write(t('trigger-command.run-trigger-command.workspace-arg1', {arg1: `${row.workspace}`}));
   write(t('trigger-command.run-trigger-command.goal-arg1', {arg1: `${row.goal}`}));
   const last=row.last_fired_at?`${row.last_fired_at}`:t('trigger-command.last.never-run');
   write(t('trigger-command.run-trigger-command.last-run-last-arg2', {last: `${last}`, arg2: `${row.created_at?t('trigger-command.run-trigger-command.created-arg1', {arg1: `${row.created_at}`}):''}`}));
  }
  write(`\n${eventTypeLines()}\n`);
  return {ok:true,action:'list'};
 }

 // ── add ───────────────────────────────────────────────────────────────────
 if(parsed.action==='add'){
  // 工作区必须**现在就存在**：不然后端要到点派活那一刻才炸，而那时人早忘了这条触发器是谁加的。
  const workspaceRow=typeof knowledge.workspace==='function'?knowledge.workspace(parsed.workspace):null;
  if(!workspaceRow){
   const all=knowledge.listWorkspaces().map(row=>row.id);
   write(t('trigger-command.run-trigger-command.workspace-arg1-does-exist', {arg1: `${parsed.workspace}`}));
   write(t('trigger-command.run-trigger-command.available-workspaces-arg1', {arg1: `${all.length?all.join('、'):t('trigger-command.run-trigger-command.none-create-workspace-first')}`}));
   write(t('trigger-command.run-trigger-command.usage-trigger-add-every'));
   return {ok:false,action:'add'};
  }
  // spec 由 triggers.mjs 自己判——**不在这里另写一份规则**（两份规则早晚对不上）
  if(parsed.kind==='cron'){
   try{
    parseTriggerSpec(parsed.spec);
   }catch(error){
    write(`✖ ${error.message}\n\n  ${everyHint()}\n`);
    return {ok:false,action:'add'};
   }
  }
  let row=null;
  try{
   row=knowledge.addTrigger({kind:parsed.kind,spec:parsed.spec,goal:parsed.goal,workspace:parsed.workspace});
  }catch(error){
   write(t('trigger-command.run-trigger-command.could-add-trigger-arg1', {arg1: `${error.message}`}));
   return {ok:false,action:'add'};
  }
  // 立刻把 id 打出来：后面 /trigger off|on|rm 都要用它
  write(t('trigger-command.run-trigger-command.added-trigger-arg1', {arg1: `${row.id}`}));
  write(t('trigger-command.run-trigger-command.kind-arg1', {arg1: `${row.kind}`}));
  write(t('trigger-command.run-trigger-command.rule-arg1', {arg1: `${ruleText(row)}`}));
  write(t('trigger-command.run-trigger-command.workspace-arg1.2', {arg1: `${row.workspace}`}));
  write(t('trigger-command.run-trigger-command.goal-arg1.2', {arg1: `${row.goal}`}));
  const next=nextFireText(row);
  if(next)write(t('trigger-command.run-trigger-command.next-first-interval-starts', {next: `${next}`}));
  if(workspaceRow.path&&!existsSync(workspaceRow.path)){
   write(t('trigger-command.run-trigger-command.workspace-directory-found-arg1', {arg1: `${workspaceRow.path}`}));
  }
  write(t('trigger-command.run-trigger-command.applies-now-without-restart') + row.id + t('trigger-command.run-trigger-command.remove-trigger-rm') + row.id + '）\n');
  return {ok:true,action:'add',id:row.id};
 }

 // ── off / on / rm ─────────────────────────────────────────────────────────
 const current=knowledge.listTriggers().find(row=>Number(row.id)===Number(parsed.id));
 if(!current){
  write(t('trigger-command.run-trigger-command.no-trigger-arg1-run', {arg1: `${parsed.id}`}));
  return {ok:false,action:parsed.action,id:parsed.id};
 }
 if(parsed.action==='remove'){
  try{
   knowledge.deleteTrigger(parsed.id);
  }catch(error){
   write(t('trigger-command.run-trigger-command.could-remove-trigger-arg1', {arg1: `${error.message}`}));
   return {ok:false,action:'remove',id:parsed.id};
  }
  write(t('trigger-command.run-trigger-command.removed-trigger-arg1-arg2', {arg1: `${parsed.id}`, arg2: `${ruleText(current)}`, arg3: `${current.workspace}`}));
  return {ok:true,action:'remove',id:parsed.id};
 }
 const wanted=parsed.action==='enable';
 if(Boolean(Number(current.enabled))===wanted){
  write(t('trigger-command.run-trigger-command.trigger-arg1-already-arg2', {arg1: `${parsed.id}`, arg2: `${wanted?t('trigger-command.enabled.enabled'):t('trigger-command.enabled.disabled')}`}));
  return {ok:true,action:parsed.action,id:parsed.id};
 }
 let row=null;
 try{
  row=knowledge.updateTrigger(parsed.id,{enabled:wanted});
 }catch(error){
  write(t('trigger-command.run-trigger-command.could-change-trigger-status', {arg1: `${error.message}`}));
  return {ok:false,action:parsed.action,id:parsed.id};
 }
 write(t('trigger-command.run-trigger-command.trigger-arg1-now-arg2', {arg1: `${row.id}`, arg2: `${Number(row.enabled)?t('trigger-command.enabled.enabled'):t('trigger-command.enabled.disabled')}`, arg3: `${ruleText(row)}`, arg4: `${row.workspace}`}));
 return {ok:true,action:parsed.action,id:row.id};
}