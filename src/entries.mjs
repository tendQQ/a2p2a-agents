import {t} from './i18n.mjs';
/**
 * 三个窄入口（C8）：**派单 / 取消 / 回答**。
 *
 * 为什么要有它（用户口径 2026-11-01）：
 *   插件层以前拿到的是整个 `knowledge`（`api.core.knowledge`）—— 那里面有删条目、
 *   写人格、改技能、删工作区、清任务…… 一个网页界面插件本来只需要"看看任务、看看工作区"，
 *   却顺手拿到了一整套能改库的把手。口子开太大，出事时也说不清是谁动的。
 *   现在只给三个对象，每个对象**只暴露那一个动作真正需要的方法**。
 *
 * 这一轮是**重构**：三个入口里的每个方法都只是把调用转发到原来那条路上，
 * 参数、返回值、报错文字都保持原样（既有测试全绿是硬要求）。
 *
 * 拿不到的能力（= 故意不给）：
 *   · 删任务 / 删工作区 / 删条目（removeTask / removeWorkspace / deleteItem…）
 *   · 写人格（writePersona / resetPersona）、写技能（skillWrite / skillUpdate）
 *   · 改记忆、清库、直接摸 db
 * 真需要这些的活儿不该由插件干；插件要新能力，就再加一个**窄入口**，而不是把整个库给它。
 */

const need=(value,message)=>{if(!value)throw new Error(message);return value;};

/**
 * 派单入口：把活交给某个工作区的后端，并且派之前看得见"有哪些工作区、已经有哪些任务"。
 *
 * 为什么带 list / get / workspaces：派单这件事本身就要求看得见这两样
 * （不然只能瞎猜 workspaceId，也报不出"这条活派到哪儿了"）。
 * 它们是**只读**的，而且返回的就是原来 `knowledge.listTasks` / `knowledge.task` /
 * `knowledge.listWorkspaces` 的原始行 —— 不改形状，插件不用跟着改。
 */
export function createDispatchEntry({knowledge,dispatcher}){
 const k=()=>knowledge();
 const d=()=>dispatcher();
 return Object.freeze({
  /** 派活：立刻返回任务记录，后端在后台跑（与 createDispatcher().dispatch 完全同一个口）。 */
  dispatch(payload){
   const target=need(d(),'派单器还没接上（内核起来之后才有）');
   if(typeof target.dispatch!=='function')throw new Error(t('entries.dispatch.dispatcher-does-expose-dispatch'));
   return target.dispatch(payload||{});
  },
  /** 已有任务（只读，原始行）。参数与 knowledge.listTasks 一致：{workspace,limit}。 */
  list(options={}){return need(k(),'脑库还没打开').listTasks(options||{});},
  /** 一条任务（只读，原始行）。 */
  get(id){return need(k(),'脑库还没打开').task(id);},
  /** 已登记的工作区（只读）：只能派给这些。 */
  workspaces(){return need(k(),'脑库还没打开').listWorkspaces();},
 });
}

/**
 * 取消入口：取消一条在跑的任务 / 打断一个会话 / 全部叫停。
 *
 * 三个动作都是**原来就有的**路：
 *   · cancelTask(id) 与前端工具 `task_cancel` 同语义（终态的不动、在跑的打断会话再落 cancelled）
 *   · cancelSession(sid) 就是 `kernel.cancel(sid)`（网页界面那个"打断"用的就是它）
 *   · stopAll() 就是 `/stop` 走的那条（stop.mjs 的 stopAll：打断当前回合 + 取消全部在跑的活）
 */
export function createCancelEntry({knowledge,kernel,dispatcher=()=>null,stopAll}){
 const k=()=>knowledge();
 const kk=()=>kernel();
 return Object.freeze({
  /** 一条任务（只读，原始行）：取消前先看清楚它在什么状态。 */
  task(id){return need(k(),'脑库还没打开').task(id);},
   /** 还在跑的（pending / running / waiting）：取消前给人看"会停掉哪些"。 */
   live(){
    // ★ r62：走 listActiveTasks（状态筛进 SQL），不再 listTasks({limit:200}) + 前端 filter ——
    //   后者先分页再筛，历史攒够 200 条之后老活跃任务会被漏掉。
    const store=need(k(),'脑库还没打开');
    const rows=(typeof store.listActiveTasks==='function'
     ?store.listActiveTasks({statuses:['pending','running','waiting'],limit:0})
     :store.listTasks({limit:200000}))||[];
    return rows.filter(row=>row.status==='pending'||row.status==='running'||row.status==='waiting');
   },
  /**
   * 取消一条任务。语义与前端工具 task_cancel **一字不差**：
   * 已经是终态（done/blocked/cancelled）就如实说"不在跑了"，不假装取消成功。
   */
  cancelTask(id){
   const store=need(k(),'脑库还没打开');
   const task=store.task(Number(id));
   if(!task)throw new Error(t('entries.cancel-task.no-task-id-id', {id: `${id}`}));
   // ★ 与前端工具 task_cancel 同一份语义：failed 也是终态（跑完了，只是失败了），
   //   "取消"它只会把失败原因盖成"被用户取消"。
   if(['done','blocked','cancelled','failed'].includes(task.status)){
    return {task:task.id,status:task.status,note:'这个任务已经不在跑了'};
   }
   if(dispatcher()?.cancelDriverTask?.(task))return {task:task.id,status:'cancelled'};
   try{kk()?.cancel?.(task.session_id||task.sessionId||'');}catch{}
   store.updateTask(task.id,{status:'cancelled',missing:'被用户取消'});
   return {task:task.id,status:'cancelled'};
  },
  /** 只打断一个会话（不碰任务表）：网页界面 / 通道叫停用。 */
  cancelSession(sessionId){
   const id=String(sessionId||'').trim();
   if(!id)return false;
   const result=kk()?.cancel?.(id);
   return result===undefined?true:Boolean(result);
  },
  /** 全部叫停：与 `/stop` 同一条实现（不许另写一套）。 */
  stopAll(){
   if(typeof stopAll!=='function')throw new Error(t('entries.stop-all.entry-point-does-support'));
   return stopAll();
  },
 });
}

/**
 * 回答入口：回答一条在等人回答（status=waiting）的任务。
 *
 * 提交回的是**同一个后端会话**（见 dispatch.answerTask），不是重新派活。
 * waiting() 只给"哪些任务在等人回答"，不给任务正文以外的任何东西。
 */
export function createAnswerEntry({knowledge,dispatcher}){
 const k=()=>knowledge();
 const d=()=>dispatcher();
 return Object.freeze({
  answer(taskId,text){
   const target=need(d(),'调度器还没接上（内核起来之后才有）');
   if(typeof target.answerTask!=='function')throw new Error(t('entries.answer.dispatcher-does-expose-answer-task'));
   return target.answerTask(Number(taskId),String(text??''));
  },
  /** 在等人回答的任务（只读；只给回答这件事需要的那几列）。 */
   /** 在等人回答的任务（只读；只给回答这件事需要的那几列）。 */
   waiting(){
    // ★ r62：同 live()：状态筛进 SQL，别让 200 条历史把老的 waiting 挤出去。
    const store=need(k(),'脑库还没打开');
    const rows=(typeof store.listActiveTasks==='function'
     ?store.listActiveTasks({statuses:['waiting'],limit:0})
     :store.listTasks({limit:200000}))||[];
    return rows.filter(row=>row.status==='waiting')
     .map(row=>({id:row.id,workspace:row.workspace,goal:row.goal,missing:row.missing||'',updated_at:row.updated_at}));
   },
  /** 一条任务（只读，原始行）。 */
  task(id){return need(k(),'脑库还没打开').task(id);},
 });
}

/**
 * 一次建好三个入口。依赖一律用**取值函数**传（`()=>knowledge` 这种）：
 * 宿主/插件可能在派单器之前就拿到 core，那时 dispatcherRef 还是 null ——
 * 用取值函数就不会把 null 焊死在入口里（与 api.core 的活口同一个道理）。
 */
export function createNarrowEntries({knowledge,dispatcher,kernel,stopAll}={}){
 return {
  dispatchEntry:createDispatchEntry({knowledge,dispatcher}),
  cancelEntry:createCancelEntry({knowledge,kernel,dispatcher,stopAll}),
  answerEntry:createAnswerEntry({knowledge,dispatcher}),
 };
}
