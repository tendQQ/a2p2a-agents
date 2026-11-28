/**
 * 停止口（用户口径 2026-10-30："一个 /stop 杠停就可以了"）。
 *
 * 只做两件事：打断当前前端回合、把在跑/排队/等回答的后端任务全部取消。
 * 抽成模块是为了能真正测到"取消后端任务"这一半（终端里回合进行中敲不进命令，
 * 通道里能；把逻辑放在这里，两边用的是同一个函数）。
 *
 * ★ r62（r61 核验为真：201 条任务时旧活跃任务 kernel.cancel **0 次**）：
 *   以前是 `listTasks({limit:200})` + 前端 filter —— `listTasks` 是
 *   `ORDER BY id DESC LIMIT 200`，**先分页再筛状态**。历史里攒够 200 条已完成之后，
 *   更早的那条 running 永远取不到 → 用户敲 /stop，那条任务还在跑（工具照旧能写文件）。
 *   现在用 knowledge.listActiveTasks()：**先把状态筛进 SQL，再分页**
 *   （limit=0 = 不限条数）。
 */
export function stopAll({kernel,sessionId,knowledge,dispatcher}){
 const interrupted=Boolean(kernel?.interrupt?.(sessionId));
 // 先筛状态再取行；老库/替身对象没有新接口时退回老路（但把 limit 放大，别再现 200 的死角）
 const rows=typeof knowledge?.listActiveTasks==='function'
  ?knowledge.listActiveTasks({statuses:['pending','running','waiting'],limit:0})
  :(typeof knowledge?.listTasks==='function'?knowledge.listTasks({limit:200000}):[]);
 const live=rows.filter(row=>row.status==='pending'||row.status==='running'||row.status==='waiting');
 const cancelled=[];
 for(const row of live){
  if(dispatcher?.cancelDriverTask?.(row,'Stopped by the user')){cancelled.push(row.id);continue;}
  const session=String(row.session_id||row.sessionId||'').trim();
  if(session){try{kernel?.cancel?.(session);}catch{}}
  knowledge.updateTask(row.id,{status:'cancelled',missing:"Stopped by the user"});
  cancelled.push(row.id);
 }
 return {interrupted,cancelled};
}
