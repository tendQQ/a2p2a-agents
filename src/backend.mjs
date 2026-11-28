/** 后端人格：稳定部分（不含本次目标）由 knowledge.backendStablePrompt 生成，目标走用户那一轮。 */
export {backendStablePrompt as backendPrompt} from './knowledge.mjs';

import {mkdirSync,writeFileSync,statSync,readdirSync} from 'node:fs';
import {join,resolve,isAbsolute} from 'node:path';
import {splitMissing} from './knowledge.mjs';

function slug(text){
 const ascii=String(text).replace(/[^\w\u4e00-\u9fa5]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
 return ascii||'task';
}

/** 兜底落盘：后端没调用收尾工具时，把正文写进工作区的 deliverables/。 */
export function writeDeliverable(workspacePath,goal,{body,missing=''}){
 const dir=join(workspacePath,'deliverables');
 mkdirSync(dir,{recursive:true});
 const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
 const file=join(dir,`${stamp}-${slug(goal)}.md`);
 const text=[
  `# ${goal}`,'',`- 时间：${new Date().toISOString()}`,`- 工作区：${workspacePath}`,
  missing?`- 还差：${missing}`:'- 还差：（无）','---','',String(body||'').trim()||'（后端没有留下正文）','',
 ].join('\n');
 writeFileSync(file,text,'utf8');
 return file;
}

/**
 * r33/R2：让 finish_task 像 end_turn 一样**把回合关掉**。
 *
 * 内核侧：工具的 `execute(args,exec)` 拿到的那只 exec 上有 `concludeTurn()`
 * （dsh-tools lib/index.js:3155），调用之后 `createSuccessResult` 会给结果打上
 * `concludesTurn:true`（:3563/:3569），dsh-agent-loop 的 runGroup 读到它就
 * `return {kind:'completed'}`（index.js:573/:1155）——**这一轮到此为止，不再发请求**。
 *
 * 为什么必须这样：6 条任务死在"finish_task 之后那唯一一次请求"上（r32 报告 A.3）。
 * 拿不到 exec（单测直接调用、别处手搓的工具表）就安静跳过，绝不因此让工具报错。
 */
function conclude(exec){
 try{exec?.concludeTurn?.();}catch{}
}

// Both native finish_task and a driver result use the same ledger normalization.
export function taskCompletionFields(workspacePath,args){
 const rawMissing=String(args.missing||'').trim();
 const raw=String(args.resultPath||'').trim();
 // 相对路径按本工作区算；绝对路径原样收（任务可以在外面动手）
 const resultPath=raw?(isAbsolute(raw)?resolve(raw):resolve(workspacePath,raw)):'';
 // ★ 核对：报出来的位置必须真的存在。
 // 踩过的坑：后端自述"已交付桌面并用 Get-Item 验证"，桌面其实什么都没有——
 // 假成功比直接失败更危险，所以这里由系统替它验一遍。
 let verified=null;
 if(resultPath){
  try{
   const stat=statSync(resultPath);
   if(stat.isDirectory()){
    let items=0;
    try{items=readdirSync(resultPath).length;}catch{}
    verified={exists:true,kind:'目录',items};
   }else if(stat.isFile()){
    verified={exists:true,kind:'文件',bytes:stat.size,mtime:stat.mtime.toISOString()};
   }else{
    verified={exists:true,kind:'其它'};
   }
  }catch{verified={exists:false};}
 }
 const claimFailed=Boolean(resultPath)&&verified?.exists!==true;
 // ★ 「还差」必须是机器能判的：把"其实是想说的话"从这一栏里摘出去（摘出来的话进备注，不丢）。
 //   以前这里直接拿整串判 blocked，于是"无，另外有两点留给你决定"把干完的活标成了受阻。
 const {missing:realMissing,noteToKeep}=splitMissing(rawMissing);
 const human=[String(args.summary||'').trim(),String(args.note||'').trim(),noteToKeep].filter(Boolean).join('\n');
 const finalMissing=claimFailed?`结果位置不存在：${resultPath}`:realMissing;
 return {resultPath,verified,claimFailed,realMissing,noteToKeep,human,finalMissing};
}

export function taskTools({knowledge,taskId,workspacePath}){
 return [{
  name:'finish_task',
  description:'Finish the task; call once. missing = truly absent items; human notes in note; ask = question, task waits.',
  parameters:{type:'object',properties:{
   resultPath:{type:'string'},missing:{type:'string'},note:{type:'string'},
   summary:{type:'string'},resident:{type:'boolean'},
   // ★ 澄清（用户口径 2026-10-17，另一模型指出"后端永远不能提问"）：
   //   填了 ask 就是**挂起等用户回答**，不是完成；用户回答后任务在**同一个会话**里继续。
   ask:{type:'string'}},
   required:['summary']},
  output:{schema:{},render:(_a,v)=>[{type:'text',text:JSON.stringify(v)}]},
  isConcurrencySafe:()=>false,
  async execute(args,exec){
   const {resultPath,verified,claimFailed,realMissing,noteToKeep,human,finalMissing}=taskCompletionFields(workspacePath,args);
   // ★ 后端要人拍板：填 ask = 挂起（waiting），**不是**完成、也不是 blocked。
   //   用户回答后由前端把答案提交回同一个会话继续跑（见 dispatch.answerTask）。
   const ask=String(args.ask||'').trim();
   if(ask&&!claimFailed&&!realMissing){
    // 问题要能被用户看见：放进备注（带「问：」前缀），状态 waiting、missing 保持空（不是受阻）
    const noteWithQuestion=[human,`问：${ask}`].filter(Boolean).join('\n');
    knowledge.updateTask(taskId,{status:'waiting',resultPath,missing:'',note:noteWithQuestion});
    // ★ r33/R2：**自己结束回合**（照抄 end_turn 的写法，内核 dsh-tools:1389 认这个标记）。
    //   以前 finish_task 只是"记了一笔"，回合还开着 → 内核为了一个已经不存在的理由再发一次请求；
    //   那一次请求挂掉（空响应/超时/上下文撑爆）就把刚落的 done/waiting 降级成 blocked
    //   —— #89/#91/#92/#93/#94/#95 六条都是这么死的。提问时同样该收尾：等人回答期间本来就不该继续跑，
    //   用户答完由 dispatch.answerTask 走 kernel.submit 的 followup 重新唤醒（与回合是否结束无关）。
    conclude(exec);
    return {recorded:true,status:'waiting',ask,note:'挂起等回答；回答后续跑同一个会话。'};
   }
   const status=finalMissing?'blocked':'done';
   knowledge.updateTask(taskId,{status,resultPath,missing:finalMissing,note:human});
   // ★ r33/R2：同上——交付（或如实报"还差"）之后**这一轮就该结束**，不再多走一步。
   conclude(exec);
   const resident=Boolean(args.resident);
   if(resident&&knowledge.setTaskResident)knowledge.setTaskResident(taskId,true);
   return {recorded:true,status,resultPath,verified,常驻:resident,
    ...(noteToKeep?{movedToNote:true}:{})};
  },
 }];
}
