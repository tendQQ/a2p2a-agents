import {configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
// r22：只诊断、只通知；绝不改任务 status，也不取消会话。
const defaults=configDefaults('watchdog');
export const STALL_MINUTES=defaults.stallMinutes;
export const WATCHDOG_INTERVAL_MS=defaults.scanIntervalMs;
const MINUTE_MS=60_000;
const MARKER='[r22-watchdog]';

/** 纯判定：取现成活动字段中最新的有效时间；零事件时由创建/开工时间兜底。 */
export function assessTask(task,{now=Date.now(),sessionAlive=null,stallMinutes=STALL_MINUTES}={}){
 const stamps=[task.touched_at,task.updated_at,task.started_at,task.created_at]
  .map(value=>Date.parse(value||'')).filter(Number.isFinite);
 const lastEventMs=stamps.length?Math.max(...stamps):null;
 const silentMs=lastEventMs===null?null:Math.max(0,now-lastEventMs);
 const stalled=task.status==='running'&&silentMs!==null&&silentMs>stallMinutes*MINUTE_MS;
 return {id:task.id,workspace:task.workspace,lastEventAt:lastEventMs===null?'未知':new Date(lastEventMs).toISOString(),
  silentMinutes:silentMs===null?null:Math.floor(silentMs/MINUTE_MS),stalled,
  sessionAlive,orphan:stalled&&sessionAlive!==true};
}

export function reconciliationLines(rows,stallMinutes=STALL_MINUTES){
 const orphans=rows.filter(row=>row.orphan);
 return [t('watchdog.reconciliation-lines.task-check-arg1-running', {arg1: `${rows.length}`, arg2: `${orphans.length}`, STALL_MINUTES: `${stallMinutes}`}),
  orphans.length?orphans.map(row=>t('watchdog.reconciliation-lines.arg1-arg2-last-event', {arg1: `${row.id}`, arg2: `${row.workspace}`, arg3: `${row.lastEventAt}`, arg4: `${row.silentMinutes}`, arg5: `${row.sessionAlive===false?t('watchdog.reconciliation-lines.process'):t('watchdog.reconciliation-lines.status-unknown')}`})).join('\n'):t('watchdog.reconciliation-lines.no-tasks-appear-have')];
}

/** knowledge.db / kernel.agent 都是现有活口；不接 task_notifications。（r37 起不再碰通知等级） */
export function createWatchdog({knowledge,notify,hasSession=()=>null,now=Date.now,
 log=line=>process.stdout.write(line+'\n'),onError=error=>process.stderr.write(`[watchdog] ${error.message}\n`),
 setIntervalFn=setInterval,clearIntervalFn=clearInterval,stallMinutes=STALL_MINUTES,scanIntervalMs=WATCHDOG_INTERVAL_MS}){
 let timer=null,stopped=false;
 const reported=new Set();
 const running=()=>knowledge.db.prepare("SELECT * FROM tasks WHERE status='running' ORDER BY id").all();
 function inspect(task){
  let alive=null;
  try{const value=hasSession(task.session_id);if(typeof value==='boolean')alive=value;}catch{/* 判不了按时间算 */}
  return assessTask(task,{now:now(),sessionAlive:alive,stallMinutes});
 }
 function reconcile(){
  const rows=running().map(inspect);
  for(const line of reconciliationLines(rows,stallMinutes))log(line);
  return rows;
 }
 function scan(){
  if(stopped)return [];
  const results=[];
  for(const task of running()){
   const row=inspect(task);results.push(row);
   if(!row.stalled||reported.has(task.id)||String(task.attention||'').includes(MARKER))continue;
   const text=`${MARKER} 疑似卡死 #${task.id} / ${task.workspace} / 最后事件时间 ${row.lastEventAt} / 已静默 ${row.silentMinutes} 分钟；仅报告，status 保持 running，请人工核查。`;
   try{
    // r37：分级已删除（用户口径 2026-11-14）—— 看门狗不再挑等级，直接播报；
    //   「叫不叫用户」由前端自己决定，不是监控程序决定。
    notify({taskId:task.id,workspace:task.workspace,text});
    // 只追加诊断；不能走 updateTask（它会刷新 touched_at / updated_at）。
    knowledge.db.prepare("UPDATE tasks SET attention=CASE WHEN attention='' THEN ? ELSE attention||char(10)||? END WHERE id=? AND status='running'")
     .run(text,text,task.id);
    reported.add(task.id);
    log(`[watchdog] ${text}（已叫醒前端）`);
   }catch(error){onError(error);}
  }
  return results;
 }
 // 内核真实 session 事件更新已有 touched_at；扫描/诊断本身不算活动。
 function recordActivity(event){
  if(stopped||event?.type!=='session'||!event.sessionId)return;
  knowledge.db.prepare("UPDATE tasks SET touched_at=? WHERE status='running' AND session_id=?")
   .run(new Date(now()).toISOString(),String(event.sessionId));
 }
 function start(){
  if(timer!==null)return;
  stopped=false;
  timer=setIntervalFn(()=>{try{scan();}catch(error){onError(error);}},scanIntervalMs);
  timer.unref?.();
 }
 function stop(){stopped=true;if(timer!==null)clearIntervalFn(timer);timer=null;}
 return {reconcile,scan,recordActivity,start,stop};
}
