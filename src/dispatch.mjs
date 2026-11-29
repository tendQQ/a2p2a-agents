import {CONFIG_DEFAULTS,configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
import {tool} from './tool-helper.mjs';
import {isChildTerminal,spawnSettings,spawnTaskTool} from './spawn-task.mjs';
import {resolve} from 'node:path';
import {backendPrompt,taskTools,taskCompletionFields} from './backend.mjs';
import {workspaceNoteSection} from './knowledge.mjs';
import {basicTools} from './basic-tools.mjs';
import {commandTools} from './command-tools.mjs';
import {builtinToolGroups} from './builtin-tools.mjs';
import {skillTools,noteTools} from './learning-tools.mjs';
import {classifyModelFailure,summarizeFailureSequence} from './model-retry.mjs';
import {endTurnTools} from './send-tool.mjs';
import {loadMcpServers,mergeMcpServers} from './mcp.mjs';
import {BUILTIN_DRIVER,resolveDriverAttachments,validateDriverEvent,validateDriverProbe,validateDriverResult} from './driver.mjs';

/**
 * 插件提示词段 → DSH 系统提示词段。
 *
 * 段名带插件 id（`plugin:<id>#<序号>`），出问题一眼看得出是谁加的。
 * `order` 一律 ≥10：人格/稳定前缀是 order 0，插件段必须排在它**后面** ——
 * 排在前面就会把稳定前缀顶掉，缓存永远命不中（用户口径：缓存命中是钱）。
 * 易变段（项目必读 400 / 任务摘要 500）留在插件段之后，插件段的静态文字照旧进缓存前缀。
 */
export function pluginPromptSections(host,side){
 if(!host||typeof host.promptSectionsFor!=='function')return [];
 return host.promptSectionsFor(side).map((section,index)=>({
  name:`plugin:${section.plugin}#${index}`,
  order:Number(section.order)||50,
  text:section.text,
 }));
}

/**
 * 后端的工具集：核心（干活/文件/命令/收尾/沉淀）**加上**插件工具。
 *
 * 联网 / 办公 / 读图 / 交付都搬进插件了，这里不再抄一份（一侧一个工具名只能出现一次，
 * 内核登记表重名会当场抛错）。插件的工具是**工具工厂**按 (side,cwd) 现算的：
 * 后端每个任务一个工作区，所以必须把这一侧的工作目录交给宿主 —— 写死在插件 setup 里
 * 会让产物落到启动目录（踩过的坑）。
 *
 * @param host 插件宿主（不传就只给核心工具：老调用方/测试照样能用）
 */
export function backendTools({workspace,knowledge,taskId,host,writeLockTimeoutMs=CONFIG_DEFAULTS.writeLockTimeoutMs,guestWebTools=null,onWriteLockWait,depth,spawn,home,kernel}){
 if(typeof workspace?.id!=='string'||!workspace.id.trim())throw new Error(t('dispatch.backend-tools.backend-tools-require-valid'));
 const childTool=spawn?spawnTaskTool(spawn):null;
 const core=[
  // 后端**自己**能把产物搬到交付目录（用户："不要老是让前端去搬"）。
  // 读写范围：整台电脑都能读、能改（用户口径："后端肯定是可以要改外面……哪哪都能改"），
  // **唯一**仍不许写的是别的后端的工作区——那是 last-writer-wins 的坑，用户踩过。
  ...basicTools({cwd:workspace.path,knowledge,home,workspaceId:workspace.id,
   readAnywhere:true,
   writeAnywhere:true,
   // r59：写锁排队上限（同路径撞车排队等，超时才报错）
   writeLockTimeoutMs,onWriteLockWait,
   denyWriteRoots:()=>knowledge.listWorkspaces().map(row=>row.path)}),
  ...commandTools({cwd:workspace.path,depth,home}),
  ...taskTools({knowledge,taskId,workspacePath:workspace.path}),
  ...(childTool?[childTool,tool('child_task_list','Read your own direct children and their recorded outcomes once; this does not wait. Do not poll.',
   {},[],async()=>knowledge.taskFamily(taskId))]:[]),
  ...skillTools({knowledge,workspaceId:workspace.id}),
  ...noteTools({knowledge,workspacePath:workspace.path}),
  ...(guestWebTools?guestWebTools():builtinToolGroups({side:'backend',cwd:workspace.path,home,kernel})),
  // r26：后端不挂 send_message（用户口径：后端不跟人沟通，活通过 finish_task 交回前端）
  ...endTurnTools({channels:()=>host?.channels?.()||[],side:'backend'}),
 ];
 const plugin=host&&typeof host.toolsFor==='function'
  ?host.toolsFor('backend',{cwd:workspace.path,workspace:workspace.path},childTool?{spawnTask:childTool.execute}:{})
  :[];
 return [...core,...plugin];
}

/**
 * r33/R1：上报模型失败**之前**先看库里现在是什么状态 —— 纯函数（不读库、不发事件）。
 *
 * 为什么必须有这道闸（r32 查实，任务 #104）：#89/#91/#92/#93/#94/#95 六条任务
 * 「报告写完、result_path 已落库、文件还在磁盘」，却因为 finish_task 之后那次多余的
 * 收尾请求挂了，被 reportModelFailure **无条件**改成 blocked —— 活干完了却标失败，
 * 占已结束任务的 21%、占全部死亡的 50%。判定只有三种动作：
 *   · append：已经交付（done / waiting）→ **状态一个字都不改**，错误只追加进备注/注意项；
 *     （waiting 也算"已经交出去了"：它把问题已经交给你了，改成 blocked 你看到的就是
 *      "它问了一句然后任务失败"）
 *   · ignore：已经取消 / 已经失败 → 直接返回，不拿上游抖动去改写别处已经下的结论；
 *   · block ：**确实没交付**（pending / running 这类中间态）→ 照旧如实标 blocked。
 * @returns {{action:'append'|'ignore'|'block',status:string,delivered:boolean,why:string}}
 */
export function decideFailureOutcome({current='',resultPath=''}={}){
 const status=String(current||'').trim();
 const hasResult=Boolean(String(resultPath??'').trim());
 if(status==='done')return {action:'append',status,delivered:true,why:'任务已交付（done）'};
 if(status==='waiting')return {action:'append',status,delivered:true,why:'任务在等你回答（waiting）'};
 if(status==='cancelled')return {action:'ignore',status,delivered:hasResult,why:'任务已被取消'};
 if(status==='failed')return {action:'ignore',status,delivered:hasResult,why:'任务已经标过失败'};
 return {action:'block',status,delivered:hasResult,
  why:hasResult?'有结果位置但还没进终态':'还没有任何交付'};
}

/**
 * r33/R3：被单步输出上限截断那一步的**用量** + 一句建议（写进任务备注）。
 * 拿不到 usage 也要说清"拿不到"——留空会让人以为这一步没花钱。
 */
export function truncatedUsageLine(usage){
 const used=usage&&typeof usage==='object'?usage:null;
 if(!used)return '本步 usage：上游没给（拿不到用量）；建议：缩小单步任务 / 提高 maxTokens。';
 const parts=['input','output','total','cacheRead','cacheWrite']
  .filter(key=>Number.isFinite(Number(used[key]))).map(key=>`${key} ${Number(used[key])}`);
 const shown=parts.length?parts.join(' / '):JSON.stringify(used).slice(0,200);
 return `本步 usage：${shown}；建议：缩小单步任务 / 提高 maxTokens（单步输出预算被思考吃光）。`;
}


/**
 * 派活：把大活交给某个工作区的后端。
 * dispatch() 立即返回任务记录，前端马上回话；后端在后台跑，跑完写交付文件并更新任务。
 */
export function createDispatcher({kernel,knowledge,bus,home,resolveBackendModel,resolvePreset,host=null,permissionGuard=null,guestPrompt=null,guestWebTools=null,driverMcpServers=()=>[],
 // ★ r59 两个开关（默认值 = 与 r58 之前完全一样的行为）：
 //   workspaceConcurrency：同一工作区最多并行几个 job，**默认 1（串行）**；
 //     设成 N>1 才允许同一工作区并行 —— 这是给"一个工作区跑多个后端"留的口子。
 //   tailGraceMs / tailMaxWaitMs：补尾巴时"安静多久算真的结束"和"最多等多久"。
 workspaceConcurrency=1,tailGraceMs=600,tailMaxWaitMs=120000,writeLockTimeoutMs=CONFIG_DEFAULTS.writeLockTimeoutMs}){
 const running=new Map();
 const driverRuns=new Map();
 const spawnConfig=spawnSettings(process.env,home);
 const spawnedJobs=new Set();
 knowledge.onChildDone?.(publishChildResult);
 // ★ r62：**轮次（generation）**。一个任务可能跑好几轮：首次 dispatch 一轮，每次
 //   answerTask（回答问题后继续跑）又是一轮。旧轮收尾时**不许**改新轮的状态 ——
 //   r61 实测的事件序列 `running, running, blocked, done` 就是这么来的：旧轮收尾
 //   读到"现在是 running"，以为是"自己没调 finish_task"，于是把**新一轮**标成 blocked。
 //   · activeRounds: taskId → 当前轮 id；
 //   · 所有状态写入 / 事件发出都先过 isStaleRound()；
 //   · running 表的键带轮次，旧轮的 finally 删不到新一轮。
 //   登记不删（一个任务一个字符串）：删掉就等于把旧轮重新当成"当前轮"放进来。
 let roundSeq=0;
 const activeRounds=new Map();
 const openRound=taskId=>{
  const id=`r${++roundSeq}`;
  activeRounds.set(Number(taskId),id);
  return id;
 };
 /** 这一轮还是当前轮吗？没有轮次标识（老调用方/测试直接调）一律当"是"，保持老行为。 */
 const isStaleRound=(taskId,roundId)=>{
  if(!roundId)return false;
  const now=activeRounds.get(Number(taskId));
  return Boolean(now)&&now!==roundId;
 };
 // 工作区 → 串行队列 {items:[待跑],running:bool}（同工作区一次只跑一个；不同工作区并行）
 const workspaceQueues=new Map();

 /**
  * 往某个工作区的队列里排一个活。
  * byPerson=true 插**队首**（人手动的追问不排在自动活后面），否则排队尾（FIFO，老语义）。
  * 队列空着就直接开跑；正在跑就等它结束（串行）。
  */
 /** 同一工作区最多并行几个 job（默认 1 = 与以前完全一致的串行）。算不出来就按 1 处理。 */
 const concurrencyLimit=()=>{
  const value=Math.floor(Number(workspaceConcurrency));
  return Number.isFinite(value)&&value>0?value:1;
 };

 function emitTask(event,spawned=false){
  if(!spawned||!isChildTerminal(event.status))bus.emit(event);
 }

 function publishChildResult(event){
  try{
   const parent=knowledge.task(event.parentId);
   if(parent?.status==='running'&&activeRounds.has(parent.id)&&parent.session_id&&kernel.injectTaskEvent?.(parent.session_id,event)){
    bus.emit(event);
   }
  }catch(error){
   // The outcome is already durable. A closed/racing session must not affect the queue.
   try{process.stderr.write(`[spawn_task] child #${event.childId}: ${error.message}\n`);}catch{}
  }
 }

 function enqueue(workspaceId,job,{byPerson=false}={}){
  let queue=workspaceQueues.get(workspaceId);
  if(!queue){queue={items:[],running:0};workspaceQueues.set(workspaceId,queue);}
  if(byPerson)queue.items.unshift(job);else queue.items.push(job);
  pump(workspaceId);
 }

 /**
  * 队列推进：排到上限就停；跑完（成功/失败/取消都算）接着排下一个。
  * ★ r59：running 从布尔改成**计数**，上限来自 workspaceConcurrency。
  *   默认 1 时行为与以前逐字一致（同一个工作区一次只跑一个 job）；
  *   只有显式设成 N>1 才会并行 —— 本轮不放开生产行为，只把开关做出来并验证它能工作。
  */
 function pump(workspaceId){
  const queue=workspaceQueues.get(workspaceId);
  if(!queue)return;
  const limit=concurrencyLimit();
  while(queue.running<limit&&queue.items.length){
   const job=queue.items.shift();
   queue.running+=1;
    Promise.resolve()
     .then(()=>job.run())
      .catch(error=>{
       // ★ r62：**不许无声吞**。以前这里是 `.catch(()=>{})`：runTask 在落库之前抛的错
       //   （选模、建会话、甚至 knowledge 抖动）会让任务永远停在 pending，0 个事件、
       //   也没人知道为什么。现在：还没进终态就落成明确失败态 + 一条事件，原因照实写。
       const missing=`派活失败：${String(error?.message||error)}`;
       // ★ 这个兜底**自己也不能抛**：进程收尾时 knowledge 可能已经 close()，
       //   在 catch 里再抛就变成 unhandled rejection（实测 tools/exit-test.mjs 会因此 exit 1）。
       //   落不了库就退到 stderr —— 宁可只留一行字，也不能把进程带走。
       try{
        const row=knowledge.task(job.taskId);
        if(row&&(row.status==='pending'||row.status==='running')){
         knowledge.updateTask(job.taskId,{status:'failed',missing});
         emitTask({type:'task',taskId:job.taskId,status:'failed',
          workspace:row.workspace||job.workspaceId,missing},job.spawned);
        }else if(row){
         // 已经是终态（例如取消/交付）：状态一个字不改，但错因要留痕
         emitTask({type:'task',taskId:job.taskId,status:row.status,
          workspace:row.workspace||job.workspaceId,missing},job.spawned);
        }
       }catch(inner){
        try{process.stderr.write(`· 任务 #${job.taskId} 派活失败（落库也失败了：${inner?.message||inner}）：${missing}\n`);}catch{}
       }
      })
     .finally(()=>{
      queue.running=Math.max(0,queue.running-1);
      // ★ r62：按**作业自己的标识**移除。以前用 taskId —— waiting 复活那一轮
      //   （answerTask 又登记了一个同 taskId 的 Promise）会被旧轮的 finally 顺手删掉，
      //   于是 runningCount()=0、waitAll 漏等。键带轮次，删的永远是自己。
      if(job.spawned)spawnedJobs.delete(job.key);
      running.delete(job.key??job.taskId);
      try{job.release?.();}catch{}
      pump(workspaceId);
     });
  }
  if(!queue.running&&!queue.items.length)workspaceQueues.delete(workspaceId);
 }

 /**
  * 解析这次后端任务用哪个模型、什么思考强度：
  * 预设（若有）→ 指定模型 → 工作区默认 → 全局后端默认。
  */
 function pickModel({workspace,modelId,presetName}){
  const preset=presetName&&resolvePreset?resolvePreset(presetName):null;
  const wanted=(preset?.model||'').trim()||(modelId&&String(modelId).trim())||workspace.model||'';
  const allowed=knowledge.workspaceModels(workspace.id);
  if(wanted&&allowed.length&&!allowed.includes(wanted)){
   throw new Error(t('dispatch.pick-model.workspace-arg1-allows-only', {arg1: `${workspace.id}`, arg2: `${allowed.join('、')}`, wanted: `${wanted}`}));
  }
  const resolved=resolveBackendModel?resolveBackendModel(wanted):{route:'shen',name:'',id:wanted};
  return {...resolved,effort:(preset?.effort||'').trim(),preset:preset?.name||''};
 }

 /**
  * 模型调用彻底失败后的**分级上报**（用户口径 2026-11-13）。
  *
  * 重试在 runtime 那层的 `agent/request-error` 挂点上做（src/model-retry.mjs），
  * 三次都用光以后错误会浮到这一层。这里**不许静默**：
  *   1) 任务标 **blocked**（不是 failed）—— 活压根没跑起来，而且重试记录要留着给人看；
  *      failed 语义是"跑起来了但干砸了"，混在一起就分不清是谁的问题。
  *   2) 最后一次的**完整错误**进备注（不截断），missing 只留一句话（missing 非空才是 blocked）。
  *   3) 发一个 task 事件给前端，让它能转述给用户（终端/微信都能看到）。
  * 重试期间任务状态一直是 running：跑到这里才落终态，不会来回跳。
  *
  * ★ r33/R1 加一道闸：**已经交付的终态不许被一次上游抖动覆盖**。进来先读库：
  *   已 done / waiting → 只追加备注 + 注意项，状态一个字不改（decideFailureOutcome）；
  *   已 cancelled / failed → 直接返回；只有"确实没交付"才标 blocked。
  * ★ r33/R1 顺带：missing 里写**整个失败序列**（空响应×5 → 超时×1），不再只留最后一个（#94 的教训）。
  *
  * @param outcome runtime.submit 的返回值 {ok:false,failure:{message,code},failures,sequence,retries,log}
  */
  function reportModelFailure({task,workspace,outcome,model,effort,roundId=null,spawned=false}){
  const failure=outcome?.failure||{message:'（上游没有给出错误正文）',code:'UNKNOWN'};
  const info=classifyModelFailure(failure);
  const log=Array.isArray(outcome?.log)?outcome.log:[];
  const message=String(failure.message||'').trim()||'（上游没有给出错误正文）';
  const oneLine=message.replace(/\s+/g,' ').slice(0,180);
  // r33/R1：一次 submit 里可能连挂好几次，只说最后一个就是误诊（#94 库里写"超时"，真凶是 5 次空响应）
  const sequence=String(outcome?.sequence||'').trim()||summarizeFailureSequence(outcome?.failures);
  const missing=`模型调用失败（${sequence||info.label}）：${oneLine}`;
  const retryLines=log.length
   ?log.map(row=>`  · 第 ${row.attempt}/${row.maxRetries} 次（${row.label}），等 ${Math.round(Number(row.delayMs||0)/100)/10} 秒后重发`)
   :['  · 一次都没重试：这条失败不满足重试条件（4xx/鉴权/额度/配置这类，重试也不会好）'];
  const note=[
   `模型调用失败，已停止自动重试（共重试 ${Number(outcome?.retries)||0} 次）。`,
   '重试记录：',
   ...retryLines,
   `最后错误（${info.code}）：${message}`,
   info.retryable
    ?'结论：上游是可重试的错，但自动重试已经用光——**要人来决定**（再派一次，或换模型/换接口）。'
    :'结论：这是不可重试的错——重试也不会好，要改的是密钥、模型名、接口地址或额度。',
  ].join('\n');
  const before=knowledge.task(task.id);
   if(!before)return null;
   if(spawned&&['blocked','failed','cancelled'].includes(before.status))return before;
   // ★ r62：这一轮已经被新一轮（回答后继续跑）接管 → 这一轮的失败不许写到新一轮头上。
   if(isStaleRound(task.id,roundId))return before;
  const keep=String(before?.note||'').trim();
  const decision=decideFailureOutcome({current:before.status,resultPath:before.result_path});
  // 取消 / 已失败：别拿上游抖动去改写别处已经下的结论（"取消优先"那条不变量的延长线）
  if(decision.action==='ignore')return before;
  if(decision.action==='append'){
   // ★ 终态不许被模型错误回退：状态 / result_path / missing 一个都不动，错误只追加。
   const banner=`（收尾请求失败：${oneLine}，已交付不受影响，状态保持 ${decision.status}）`;
   const attentionKeep=String(before?.attention||'').trim();
   const attentionLine=`收尾请求失败（${sequence||info.code}）：${oneLine}——交付已完成（${decision.status}），状态不改；上游抖动不影响已写的文件与结果位置。`;
   knowledge.updateTask(task.id,{
    note:keep?`${keep}\n\n${banner}\n${note}`:`${banner}\n${note}`,
    attention:attentionKeep?`${attentionKeep}\n${attentionLine}`:attentionLine,
   });
   emitTask({type:'task',taskId:task.id,status:decision.status,workspace:workspace?.id||task.workspace,
    model,effort,missing:String(before?.missing||''),note:banner,delivered:true,
    error:message,code:info.code,sequence,retries:Number(outcome?.retries)||0},spawned);
   return knowledge.task(task.id);
  }
  knowledge.updateTask(task.id,{status:'blocked',missing,note:keep?`${keep}\n\n${note}`:note});
  emitTask({type:'task',taskId:task.id,status:'blocked',workspace:workspace?.id||task.workspace,
   model,effort,missing,error:message,code:info.code,sequence,retries:Number(outcome?.retries)||0},spawned);
  return knowledge.task(task.id);
 }

 /**
  * ★ r59：补尾巴。`kernel.submit()` 在 **turn/end** 就返回了，可"这一轮的工具"可能还在跑：
  *   finish_task 收尾、steer 撞收尾被内核塞进 next-turn 自开一轮、waiting 复活……这些全在队列之外。
  *   r58 实测：队列放行之后仍有 3 对双方同时调工具（#108 尾轮与 #109 重叠 49 秒）。
  *
  * 这里在 submit 返回后继续盯着这个会话，直到「没有在跑的工具 + 会话 idle」**并且**安静满
  * tailGraceMs，才让队列放行下一个 job。两路观察：
  *   · 会话事件 tool/call、tool/result 计数 = 还有几个工具没 settle（内核把两者都记进会话日志）；
  *   · agent.status === 'running' = 它在跑（含被 followup/steer 自开的新一轮）。
  * 观察不到（替身内核没有 agent()）就直接跳过，保持老行为（既有单测的替身内核都走这条）。
  */
 const tailStats={waits:0,timeouts:0,lastMs:0,lastStatus:'',skipped:0};
 async function settleTail(sessionId){
  if(typeof kernel.agent!=='function'){tailStats.skipped+=1;return {skipped:true};}
  const agentOf=()=>{try{return kernel.agent(sessionId);}catch{return null;}};
  const graceMs=Math.max(0,Number(tailGraceMs)||0);
  const maxWaitMs=Math.max(graceMs,Number(tailMaxWaitMs)||120000);
  let pending=0;
  const off=bus.on(event=>{
   if(event?.type!=='session'||event.sessionId!==sessionId)return;
   const kind=String(event.event?.type||'');
   if(kind==='tool/call')pending+=1;
   else if(kind==='tool/result')pending=Math.max(0,pending-1);
  });
  const startedAt=Date.now();
  let quietSince=0;
  tailStats.waits+=1;
  try{
   for(;;){
    const status=String(agentOf()?.status||'');
    tailStats.lastStatus=status;
    const busy=status==='running'||pending>0;
    if(!busy){
     if(!quietSince)quietSince=Date.now();
     if(Date.now()-quietSince>=graceMs)return {settled:true,elapsedMs:Date.now()-startedAt,pending,status};
    }else{
     quietSince=0;
    }
    if(Date.now()-startedAt>=maxWaitMs){
     tailStats.timeouts+=1;
     return {settled:false,timedOut:true,elapsedMs:Date.now()-startedAt,pending,status};
    }
    await new Promise(resolve=>setTimeout(resolve,40));
   }
  }finally{
   tailStats.lastMs=Date.now()-startedAt;
   off();
  }
 }

 /** The empty stored value (or an explicit dsh override) selects the existing backend. */
 function validateDriverSelection(id){
  if(typeof id!=='string'||!id.trim())throw new TypeError('driver must be a non-empty string (use dsh for the built-in backend)');
  if(id===BUILTIN_DRIVER)return '';
  if(permissionGuard)throw new Error('External drivers are not available in guest mode');
  if(!host?.driver?.(id))throw new Error('Driver "'+id+'" is not loaded; check /plugins');
  return id;
 }

 function abortDriverTask(id){
  const controller=driverRuns.get(Number(id));
  if(!controller)return false;
  controller.abort();
  return true;
 }

 function cancelDriverTask(task,missing='被用户取消'){
  if(!task.driver)return false;
  if(!['pending','running','waiting'].includes(knowledge.task(task.id)?.status))return false;
  knowledge.updateTask(task.id,{status:'cancelled',missing});
  abortDriverTask(task.id);
  bus.emit({type:'task',taskId:task.id,status:'cancelled',workspace:task.workspace,driver:task.driver});
  return true;
 }

 async function runDriverTask(task,workspace,attachments,roundId){
  const id=task.driver;
  const controller=new AbortController();
  const {signal}=controller;
  const current=()=>!signal.aborted&&!isStaleRound(task.id,roundId)&&knowledge.task(task.id);
  if(current()?.status!=='pending')return;
  const emit=status=>bus.emit({type:'task',taskId:task.id,status,workspace:workspace.id,driver:id});
  const active=()=>current()?.status==='running';
  const workspacePath=resolve(workspace.path);
  driverRuns.set(task.id,controller);
  let outcome;
  let eventsOpen=false;
  try{
   knowledge.updateTask(task.id,{status:'running'});
   emit('running');
   if(!active())return;
   // Resolve again at the head of the queue: never start a disabled or broken driver.
   const driver=host?.driver?.(id);
   if(!driver)outcome={status:'blocked',missing:'Driver "'+id+'" is no longer loaded; check /plugins'};
   else{
    const probe=driver.probe?validateDriverProbe(await driver.probe(),id):{ok:true};
    if(!active())return;
    if(host?.driver?.(id)!==driver)outcome={status:'blocked',missing:'Driver "'+id+'" changed during probe; dispatch again'};
    else if(!probe.ok)outcome={status:'blocked',missing:probe.reason?.trim()||('Driver "'+id+'" is not ready (probe returned ok:false)')};
    else{
     // Only drivers declaring MCP support get server specs (which may contain credentials).
     const mcpConfig=driver.capabilities.mcp
      ?structuredClone(mergeMcpServers(loadMcpServers(resolve(workspacePath,'.shen'),{cwd:workspacePath}),driverMcpServers())):[];
     eventsOpen=true;
     outcome=validateDriverResult(await driver.run({
      goal:current().goal,workspacePath,note:knowledge.readNote(workspacePath),preset:task.driver_preset,
      mcpConfig,attachments:[...attachments],signal,
      onEvent(event){
       if(!eventsOpen||!active())return;
       const {type:kind,...fields}=validateDriverEvent(event,id);
       bus.emit({type:'driver-event',kind,...fields,taskId:task.id,workspace:workspace.id,driver:id});
      },
     }),id);
    }
   }
  }catch(error){
   outcome={status:'failed',note:'Driver "'+id+'": '+String(error?.message||error)};
  }finally{
   eventsOpen=false;
   driverRuns.delete(task.id);
  }
  if(!active())return;
  const {resultPath,human,finalMissing}=taskCompletionFields(workspacePath,outcome);
  let status=outcome.status==='failed'?'failed':finalMissing?'blocked':'done';
  let note=human;
  if(outcome.status==='blocked'&&!finalMissing){
   status='failed';
   note=[human,'Driver "'+id+'" run(): blocked requires a genuine missing item'].filter(Boolean).join('\n');
  }
  knowledge.updateTask(task.id,{status,resultPath,note,missing:finalMissing,driverUsage:outcome.usage});
  emit(status);
  return knowledge.task(task.id);
 }

 async function runTask(task,workspace,goal,modelId,presetName,roundId=null,depth=0){
  const spawned=depth>0;
  const sessionId=`shen-backend-${workspace.id}-${task.id}`;
  // ★ r62：选模必须在 try 里算（see 下面 try 的第一行）。这里只留声明。
  let picked=null;
  let lastText='';
  // r33/R3：下面兜底那段要读"这一轮怎么结束的"，所以 outcome 提到 try 外面
  let outcome=null;
  const off=bus.on(event=>{
   if(event.type!=='session'||event.sessionId!==sessionId)return;
   if(event.event?.type!=='assistant/message')return;
   const parts=(event.event.data?.message?.content??[]).filter(b=>b.type==='text').map(b=>b.text);
   if(parts.length)lastText=parts.join('\n');
  });
  const emit=event=>emitTask(event,spawned);
  try{
   // ★ r62：选模放进 try（以前在 try 外面）。允许模型一变 / resolveBackendModel 一抛，
   //   异常就落进 pump 的 `.catch(()=>{})` 被无声吞掉 —— 任务永远 pending、0 个事件
   //   （r61 实测：入队后改允许模型，400 ms 后仍是 pending、submit 0 次）。
   picked=pickModel({workspace,modelId,presetName});
   // ★ 取消竞态（用户口径 2026-10-17，另一模型指出）：在"会话正在创建"这段窗口里点取消，
   //   旧的 task_cancel 拿不到 session_id，取消落空，任务会继续跑到底。
   //   所以创建前后、提交前各查一次状态；已取消就立刻收拾，绝不提交。
   const cancelled=()=>knowledge.task(task.id)?.status==='cancelled';
   const stopped=()=>cancelled()||(spawned&&!['pending','running'].includes(knowledge.task(task.id)?.status));
   if(stopped())return knowledge.task(task.id);
   if(permissionGuard)permissionGuard.scoped(workspace.path);
   await kernel.createAgent({
    sessionId,
    cwd:workspace.path,
    modelEntry:picked.entry,
    effort:picked.effort,
    route:picked.entry?undefined:picked.route,
    modelName:picked.entry?undefined:(picked.name||undefined),
    // 人格走**段落**（唯一段名、order 0）：createAgent 的 persona 参数注册的内核保留段名
    // `deployment:persona-prefix` 已被全局占用，用它会当场报重名（每条任务都起不来）。
    // 后端人格是稳定的（不含目标），目标走用户那一轮 → 同工作区反复派活吃满缓存。
    sections:[
     // 后端人格同样**每轮现读**（技能索引会变；人格文件只影响前端那份）
    {name:'shen:backend-persona',order:0,text:guestPrompt||(()=>backendPrompt({workspace,knowledge})),interpolate:false},
     // 插件提示词段排在人格之后（静态文字，进缓存前缀）
     ...pluginPromptSections(host,'backend'),
     // 项目必读走靠后的动态段：后端改它不会作废前面的缓存前缀
     ...(!permissionGuard?[workspaceNoteSection({workspace,knowledge})]:[]),
    ],
    // 插件工具按**这个任务的工作区**现算：交付/读图都写到工作区里，不写启动目录
    ...(!permissionGuard?{meta:{DEPTH:depth}}:{}),
    tools:[...backendTools({workspace,knowledge,taskId:task.id,host,writeLockTimeoutMs,guestWebTools,home,kernel,
     ...(!permissionGuard?{depth,spawn:args=>spawnChild(task.id,workspace.id,args)}:{}),
     onWriteLockWait:({path,position,waitedMs})=>{
      // 已有 warning 出口同时在终端和网页展示；不伪造任务状态或触发微信完成通知。
      bus.emit({type:'warning',code:'SHEN_WRITE_LOCK_WAIT',taskId:task.id,workspace:workspace.id,sessionId,
       path,position,waitedMs,
       message:'后端 #'+task.id+' 正在等写锁（等候队列第 '+position+' 位，已等 '+(waitedMs/1000).toFixed(1)+' 秒）：'+JSON.stringify(path)});
     },
    }),...(permissionGuard?.tools()||[])],
   });
   if(stopped()){
    // 会话建好了才点的取消：把会话收掉，绝不提交
    try{await kernel.closeAgent?.(sessionId);}catch{}
    emit({type:'task',taskId:task.id,status:'cancelled',workspace:workspace.id});
    return knowledge.task(task.id);
   }
   knowledge.updateTask(task.id,{status:'running',sessionId});
   emit({type:'task',taskId:task.id,status:'running',workspace:workspace.id,model:picked.id,effort:picked.effort});
   // 提交前最后一道：刚写进 running 的这一瞬间也可能被取消
   if(stopped()){
    try{await kernel.closeAgent?.(sessionId);}catch{}
    emit({type:'task',taskId:task.id,status:'cancelled',workspace:workspace.id});
    return knowledge.task(task.id);
   }
   // pending 阶段可追加目标：会话创建也可能耗时，必须在提交前现读。
   outcome=await kernel.submit(sessionId,knowledge.task(task.id).goal);
   // 模型调用失败（自动重试用光）：标 blocked + 完整错误进备注 + 通知前端，别静默死掉
   if(outcome&&outcome.ok===false){
     return reportModelFailure({task,workspace,outcome,model:picked.id,effort:picked.effort,roundId,spawned});
   }
  }catch(error){
   // **取消优先**：task_cancel 已经把状态写成 cancelled，
   // 取消过程中再抛的错（HTTP 被 abort、会话刚好被释放…）不能把它盖回 failed——
   // 否则用户点了"取消"，看到的却是"执行失败"。这条不变量由 cancel-e2e 覆盖。
   const after=knowledge.task(task.id);
   if(after?.status==='cancelled'){
    emit({type:'task',taskId:task.id,status:'cancelled',workspace:workspace.id});
    return after;
   }
   // ★ r62：已被新一轮接管 → 旧轮的异常不是新一轮的结论，不许写。
   if(isStaleRound(task.id,roundId))return knowledge.task(task.id);
   if(spawned&&(!after||isChildTerminal(after.status)))return after;
   knowledge.updateTask(task.id,{status:'failed',missing:`执行失败：${error.message}`});
   emit({type:'task',taskId:task.id,status:'failed',missing:error.message});
   return knowledge.task(task.id);
  }finally{
   off();
  }
  // ★ r59：回合结束 ≠ 工具结束 —— 先等这个会话真正安静（见 settleTail），再判状态。
  //   以前就是在这里直接读状态：尾轮里的 finish_task 还没跑完，任务可能已经被写成 blocked。
  await settleTail(sessionId);
  // ★ r62：`isStaleRound()` = 这一轮已经被新一轮（回答后继续跑）接管。
  //   旧轮收尾**一个字都不许改新轮**：r61 实测这里把新一轮标成 blocked，
  //   前端收到假警报、`running` 表也被删错（waitAll 漏等）。
  if(!isStaleRound(task.id,roundId)){
   const current=knowledge.task(task.id);
   if(current.status==='running'||current.status==='pending'){
    // ★ 后端没调用 finish_task 就**不许**标 done（用户口径 2026-10-17：
    //   "未调用 finish_task、甚至没有正文，也会被兜底标为 done" —— 那是在替它假装交付成功）。
    //   如实标 blocked：还差 = 它没给交付说明/结果位置；有正文就留在备注里，不丢。
    const text=String(lastText||'').trim();
    if(outcome?.turnEnd?.kind==='max-tokens'){
     // ★ r33/R3：**max-tokens 当一等公民**。真死因是"单步输出预算被思考吃光"，不是"没交作业"。
     //   #102 就是这么被误诊的：第 17 步 88,787 字符全是思维链、正文只剩 40 字，被截断 →
     //   以前这里一律写「后端没有调用 finish_task」，于是没人知道它其实是被掐断的。
     const usageLine=truncatedUsageLine(outcome?.usage);
     knowledge.updateTask(task.id,{
      status:'blocked',
      missing:'回合被单步输出上限截断（max-tokens）：单步输出预算被思考吃光，正文没写完，收尾工具没来得及调',
      note:text?`${text}\n${usageLine}`:usageLine,
     });
    }else{
     knowledge.updateTask(task.id,{
      status:'blocked',
      missing:'后端没有调用 finish_task：没有交付说明，也没报告结果位置',
      ...(text?{note:text}:{}),
     });
    }
   }
   emit({type:'task',taskId:task.id,status:knowledge.task(task.id).status,model:picked.id,effort:picked.effort});
  }
  return knowledge.task(task.id);
 }

 /**
  * 立即返回，不等后端做完。preset 省略时用工作区默认模型、全局后端默认。
  *
  * byPerson（可选）：人手动追问 → 插到同工作区队列的**队首**（C5）。
  * origin（可选）：这活是谁派的。触发器派活用 `trigger:<id>`；byPerson 且留空时记 'person'。
  * ★ 以前没有这个口子：触发器往这里塞 origin / triggerContext，多给的键被**静默丢掉**，
  *   于是"触发派出去的活"在任务表里跟人派的一模一样，出问题查不出是谁干的。
  *   现在落到 tasks.origin（见 knowledge.addTask）。
  */
 function dispatch({workspaceId,goal,modelId,presetName,resident=false,origin='',byPerson=false,driver,attachments}){
  const workspace=knowledge.workspace(workspaceId);
  if(!workspace)throw new Error(t('dispatch.dispatch.no-workspace-named-workspace-id', {workspaceId: `${workspaceId}`}));
  if(permissionGuard)permissionGuard.scoped(workspace.path);
  const driverId=validateDriverSelection(driver===undefined?(workspace.driver||BUILTIN_DRIVER):driver);
  if(!driverId&&attachments!==undefined&&(!Array.isArray(attachments)||attachments.length)){
   throw new Error('task_dispatch attachments require an external driver');
  }
  const files=driverId?resolveDriverAttachments(attachments,resolve(workspace.path)):[];
  const preset=driverId?String(presetName??'').trim():'';
  const picked=driverId?{id:'',effort:'',preset}:pickModel({workspace,modelId,presetName});
  // resident：用户说"这活是常驻的"就带上 → 它会一直留在常驻任务列表里
  // byPerson：人手动追问。origin 留空时记 'person'，出问题能一眼看出这条是人插进来的。
  const who=String(origin||(byPerson?'person':''));
  const task=knowledge.addTask({workspace:workspaceId,goal,model:picked.id,resident:Boolean(resident),
   origin:who,...(driverId?{driver:driverId,driverPreset:preset,inputs:files}:{})});
   // Dispatch follows workspaceConcurrency (default 1); it is not the write lock.
   // The task returns immediately; concurrent write tools use an independent FIFO.
   // C5: human requests enter at the head of the dispatch queue.
   let release=null;
   const promise=new Promise(resolve=>{release=resolve;});
   // ★ r62：这一轮开张（generation）；running 的键带轮次 ——
   //   旧轮 finally 只能删掉自己那条，不会把"回答后复活"那一轮的登记顺手删掉。
   const roundId=openRound(task.id);
   const key=`${task.id}#${roundId}`;
   running.set(key,promise);
   enqueue(workspace.id,{
    taskId:task.id,
    key,
    run:()=>driverId?runDriverTask(task,workspace,files,roundId):runTask(task,workspace,String(goal),modelId,presetName,roundId),
    release,
   },{byPerson:Boolean(byPerson)});
  const ahead=byPerson&&workspaceQueues.get(workspace.id)?.running?1:0;
  return {taskId:task.id,workspace:workspace.id,model:picked.id,effort:picked.effort,preset:picked.preset,status:'pending',...(driverId?{driver:driverId}:{}),
   ...(byPerson?{byPerson:true,queuedBehindRunning:ahead===1}:{}),
   note:byPerson?'已派给后端（人的追问，插到队首；做完会来通知）。':'已派给后端（异步跑；做完会来通知）。'};
 }

 function spawnChild(parentId,parentWorkspaceId,{goal,workspace:target,model}){
  if(spawnConfig.error)throw new Error(spawnConfig.error);
  const workspaceId=target??parentWorkspaceId;
  const workspace=knowledge.workspace(workspaceId);
  if(!workspace)throw new Error(`spawn_task: unknown workspace ID ${JSON.stringify(workspaceId)}; use an exact registered ID.`);
  const picked=pickModel({workspace,modelId:model});
  if(model&&picked.id!==model.trim())throw new Error(`spawn_task: unknown model ID ${JSON.stringify(model)}.`);
  const {task,depth}=knowledge.addSpawnedTask({parentId,workspace:workspaceId,goal,model:picked.id,limits:spawnConfig.limits});
  const roundId=openRound(task.id);
  const key=`${task.id}#${roundId}`;
  const {promise,resolve:release}=Promise.withResolvers();
  running.set(key,promise);
  spawnedJobs.add(key);
  enqueue(workspaceId,{taskId:task.id,key,spawned:true,
   run:()=>runTask(task,workspace,goal,picked.id,undefined,roundId,depth),release});
  return {taskId:task.id,queued:true};
 }

 /**
  * 回答一条 **waiting** 的任务（后端用 finish_task.ask 挂起问的问题）：
  * 把答案提交回**同一个后端会话**，任务继续跑，不需要重新派活。
  */
 async function answerTask(taskId,answer){
  const task=knowledge.task(taskId);
  if(!task)throw new Error(t('dispatch.answer-task.no-task-task-id', {taskId: `${taskId}`}));
  if(permissionGuard)permissionGuard.workspacePath(task.workspace,knowledge);
  if(task.status!=='waiting'){
   throw new Error(t('dispatch.answer-task.not-waiting', {taskId: `${taskId}`, arg2: `${task.status}`}));
  }
  const sessionId=String(task.session_id||'').trim();
  if(!sessionId)throw new Error(t('dispatch.answer-task.task-task-id-has-no', {taskId: `${taskId}`}));
  const spawned=Boolean(knowledge.isSpawnedTask?.(task.id));
  const text=String(answer??'').trim();
  if(!text)throw new Error(t('dispatch.answer-task.answer-cannot-empty'));
  // ★ r62：回答后继续跑 = **新一轮**。先换 generation，再写状态：
  //   提问那一轮（旧轮）当时可能还在 settleTail 里收尾；它收尾时读到的"现在是 running"
  //   其实是这一轮刚写进去的。不换轮次，旧轮就会把新一轮标成 blocked
  //   （r61 实测事件序列 running, running, blocked, done）。
  const roundId=openRound(task.id);
  knowledge.updateTask(task.id,{status:'running',missing:''});
  bus.emit({type:'task',taskId:task.id,status:'running',workspace:task.workspace});
  /** 已取消就返回那一行（给"提交前重查"用），否则 null。 */
  const cancelledRow=()=>{
   const row=knowledge.task(task.id);
   return row?.status==='cancelled'?row:null;
  };
  /**
   * ★ r59：答案也要**进队列**（以前这里直接 submit，完全不排队 —— r58 台账里
   *   "waiting 未关区间 48 条（#106/#125）"就是它：复活的那一轮和同工作区别的任务同时跑）。
   *   进队列之后：同工作区前面还有活就等它跑完，再把这个答案提交回同一个会话。
   */
  const resume=async()=>{
   // ★ r62：**提交前重新查状态**。取消可能发生在"排进队列"之后、"轮到它跑"之前，
   //   以前这里照样 submit —— 已取消的任务又提交了一轮回答（r61 实测提交 1 次）。
   //   红线是"取消后不再派发"，所以这里必须重查：cancelled 就一个字都不提交。
   const cancelledTask=cancelledRow();
   if(cancelledTask)return cancelledTask;
   if(isStaleRound(task.id,roundId))return knowledge.task(task.id);
   let outcome=null;
   try{outcome=await kernel.submit(sessionId,text);}
   catch(error){
    const after=knowledge.task(task.id);
    if(after?.status==='cancelled')return after;
    if(isStaleRound(task.id,roundId))return knowledge.task(task.id);
    if(spawned&&(!after||isChildTerminal(after.status)))return after;
    knowledge.updateTask(task.id,{status:'failed',missing:`执行失败：${error.message}`});
    emitTask({type:'task',taskId:task.id,status:'failed',workspace:task.workspace,missing:error.message},spawned);
    return knowledge.task(task.id);
   }
   // 同上：答完继续跑时模型又挂了，一样要标 blocked + 上报（不许当成"没调 finish_task"）
   if(outcome&&outcome.ok===false){
    return reportModelFailure({task,workspace:knowledge.workspace(task.workspace),outcome,model:task.model,roundId,spawned});
   }
   // ★ r59：答案这一轮的工具也可能还在跑（尾轮），等它真停下来再判状态
   await settleTail(sessionId);
   // ★ r62：只判**自己这一轮**。被别人接管了就闭嘴（状态和事件都不许动）。
   if(!isStaleRound(task.id,roundId)){
    const current=knowledge.task(task.id);
    if(current.status==='running'){
     knowledge.updateTask(task.id,{status:'blocked',missing:'后端收到回答后没有调用 finish_task'});
    }
    emitTask({type:'task',taskId:task.id,status:knowledge.task(task.id).status,workspace:task.workspace},spawned);
   }
   return knowledge.task(task.id);
  };
  let release=null;
  const promise=new Promise(resolve=>{release=resolve;});
  // ★ r62：running 表按**作业自己的标识**（任务 + 轮次）登记 —— 旧轮 finally 删不到新一轮。
  const key=`${task.id}#${roundId}`;
  running.set(key,promise);
  if(spawned)spawnedJobs.add(key);
  enqueue(task.workspace,{taskId:task.id,key,run:resume,release,spawned});
  return {taskId:task.id,status:'running',
   note:'答案已排进同一个工作区的队列（前面还有活就等它跑完），随后提交回同一个会话继续跑'};
 }

 /** 补充最多 20 条，每条最多 4000 个 Unicode 字符；终态一律拒绝。
  * 只调整后续行动，不回滚已写文件；waiting 复用 answerTask 的原有恢复逻辑。
  */
 async function steerTask(taskId,text,{interrupt=false}={}){
  const {maxSteers,maxSteerCodePoints}=knowledge.taskLimits||configDefaults('tasks');
  const task=knowledge.task(taskId);
  if(!task)throw new Error(t('dispatch.answer-task.no-task-task-id', {taskId: `${taskId}`}));
  if(!['pending','running','waiting'].includes(task.status))throw new Error(t('dispatch.steer-task.task-task-id-has-ended', {taskId: `${taskId}`, arg2: `${task.status}`}));
  if(typeof text!=='string'||!text.trim())throw new Error(t('dispatch.steer-task.additional-instructions-cannot-empty'));
  if(Array.from(text).length>maxSteerCodePoints)throw new Error(t('dispatch.steer-task.additional-instructions-may-contain',{maxSteerCodePoints:maxSteerCodePoints.toLocaleString('en-US')}));
  if(typeof interrupt!=='boolean')throw new Error(t('dispatch.steer-task.interrupt-must-boolean'));
  if(Number(task.steer_count||0)>=maxSteers)throw new Error(t('dispatch.steer-task.task-can-receive-most',{maxSteers}));
  if(task.status==='running'&&task.driver)throw new Error('This driver does not support steering while running');
  if(task.status==='running'&&(!task.session_id||typeof kernel.steer!=='function'))throw new Error(t('dispatch.steer-task.running-task-has-no'));
  knowledge.recordTaskSteer(task.id,text);
  try{
   if(task.status==='pending')return {taskId:task.id,status:'pending',note:'补充已拼进 goal，首次提交时一并发送'};
   if(task.status==='waiting')return {...await answerTask(task.id,text),via:'answerTask'};
   const result=kernel.steer(task.session_id,text,{interrupt});
   return {taskId:task.id,status:'running',...result,note:'补充已进入同一会话；后续步骤可见，不回滚文件'};
  }catch(error){knowledge.undoTaskSteer(task.id);throw error;}
 }

 const taskStatus=id=>knowledge.task(id);
 // The old snapshot still drains ordinary dispatches; also drain descendants enqueued by those jobs.
 const waitAll=async()=>{
  const results=await Promise.allSettled([...running.values()]);
  while(spawnedJobs.size){
   results.push(...await Promise.allSettled([...spawnedJobs].map(key=>running.get(key))));
  }
  return results;
 };
 const runningCount=()=>running.size;
 return {dispatch,taskStatus,waitAll,runningCount,answerTask,steerTask,validateDriverSelection,abortDriverTask,cancelDriverTask,
  // r59：给验收/观测用 —— 并行上限到底是多少、尾轮等了多久、有没有超时
  concurrencyLimit,tailStats:()=>({...tailStats})};
}
