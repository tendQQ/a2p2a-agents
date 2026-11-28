import {configDefaults} from './config.mjs';
import {t} from './i18n.mjs';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tool,pageArgs} from './tool-helper.mjs';

/** 前端用的工作区/派活工具：只负责登记工作区和把活交出去，不自己干大活。 */
export function workspaceTools({knowledge,dispatcher,workspacesRoot,cancelTask,presetsApi={}}){
 const pageSize=knowledge.taskLimits?.listPageSize??configDefaults('tasks').listPageSize;
 return [
  tool('workspace_add','Register a workspace (one workspace = one backend); missing path creates a folder under the workspaces root.',
   {id:{type:'string'},name:{type:'string'},path:{type:'string'},note:{type:'string'},model:{type:'string'},models:{type:'array',items:{type:'string'}},driver:{type:'string'}},['id'],async args=>{
    const id=String(args.id).trim();
    let path=args.path?String(args.path):join(workspacesRoot,id.replace(/[^\w\u4e00-\u9fa5-]+/g,'-'));
    path=resolve(path);
    const driver=args.driver===undefined?'':dispatcher.validateDriverSelection(args.driver);
    mkdirSync(path,{recursive:true});
    const row=knowledge.addWorkspace({id,name:args.name||id,path,note:args.note||'',model:args.model?String(args.model):'',models:args.models||[],driver});
    return {workspace:row.id,path:row.path,可用模型:knowledge.workspaceModels(row.id),默认模型:row.model||t('workspace-tools.workspace-tools.uses-backend-default'),created:true,...(row.driver?{driver:row.driver}:{})};
   }),
  tool('workspace_set_driver','Set a workspace default driver. Use dsh to restore built-in model dispatch.',
   {workspace:{type:'string'},driver:{type:'string'}},['workspace','driver'],async args=>{
    const driver=dispatcher.validateDriverSelection(args.driver);
    const row=knowledge.setWorkspaceDriver(String(args.workspace),driver);
    return {workspace:row.id,driver:row.driver||'dsh'};
   }),
  tool('workspace_set_model','Set the backend default model of one workspace.',
   {workspace:{type:'string'},model:{type:'string'}},['workspace'],async args=>{
    const row=knowledge.setWorkspaceModel(String(args.workspace),args.model?String(args.model):'');
    return {workspace:row.id,默认模型:row.model||'（跟随后端默认）'};
   }),
  tool('workspace_set_models','Set the models a workspace may use; the frontend picks only from these.',
   {workspace:{type:'string'},models:{type:'array',items:{type:'string'}}},['workspace','models'],async args=>{
    const row=knowledge.setWorkspaceModels(String(args.workspace),args.models||[]);
    return {workspace:row.id,可用模型:knowledge.workspaceModels(row.id),默认模型:row.model||'（跟随后端默认）'};
   }),
  tool('workspace_list','List workspaces (= backends) with their model sets and task counts.',
   {},[],async()=>knowledge.listWorkspaces().map(w=>({
    id:w.id,name:w.name,path:w.path,
    可用模型:knowledge.workspaceModels(w.id),
    默认模型:w.model||'（跟随后端默认）',
    ...(w.driver?{driver:w.driver}:{}),
    tasks:knowledge.countWorkspaceTasks(w.id)}))),
  tool('task_dispatch','Dispatch asynchronously. driver overrides the workspace default; dsh uses the built-in model. resident=true pins it.',
   {workspace:{type:'string'},goal:{type:'string'},model:{type:'string'},preset:{type:'string',description:'An external driver interprets its own preset names.'},driver:{type:'string'},attachments:{type:'array',items:{type:'string'},description:'Local file paths for an external driver.'},resident:{type:'boolean'}},['workspace','goal'],
   async args=>dispatcher.dispatch({workspaceId:String(args.workspace),goal:String(args.goal),
    modelId:args.model?String(args.model):'',presetName:args.preset?String(args.preset):'',resident:Boolean(args.resident),
    driver:args.driver,attachments:args.attachments,
    // ★ C5：这个工具只有一个调用者——接到人话的前端。所以它派出去的活都按"人手动追问"处理：
    //   插到同工作区队列的队首，不排在自动活（触发器/常驻）后面干等。
    byPerson:true})),
  tool('workspace_remove','Remove a workspace registration and its task records; files on disk are kept.',
   {workspace:{type:'string'}},['workspace'],async args=>knowledge.removeWorkspace(String(args.workspace))),
  tool('task_cancel','Cancel a running backend task; stops it immediately.',
   {id:{type:'integer'}},['id'],async args=>{
    const task=knowledge.task(Number(args.id));
    if(!task)throw new Error(t('workspace-tools.workspace-tools.no-task-id-arg1', {arg1: `${args.id}`}));
    // ★ failed 也是终态：它已经跑完了（失败了），再"取消"只会把失败原因盖成"被用户取消"。
    if(['done','blocked','cancelled','failed'].includes(task.status))return {task:task.id,status:task.status,note:'这个任务已经不在跑了'};
    if(dispatcher?.cancelDriverTask?.(task))return {task:task.id,status:'cancelled'};
    cancelTask?.(task.session_id||task.sessionId||'');
    knowledge.updateTask(task.id,{status:'cancelled',missing:'被用户取消'});
    return {task:task.id,status:'cancelled'};
   }),
  tool('task_steer','Supplementary instructions for a pending/running/waiting task; interrupt=true aborts the current step, then resumes it.',
   {id:{type:'integer'},text:{type:'string'},interrupt:{type:'boolean',default:false}},['id','text'],async args=>{
    return dispatcher.steerTask(Number(args.id),args.text,{interrupt:args.interrupt??false});
   }),
  tool('task_answer','Answer a task waiting for clarification; continues the same backend session.',
   {id:{type:'integer'},answer:{type:'string'}},['id','answer'],async args=>{
    if(typeof dispatcher?.answerTask!=='function')throw new Error(t('workspace-tools.workspace-tools.dispatcher-does-expose-answer-task'));
    return dispatcher.answerTask(Number(args.id),String(args.answer||''));
   }),
  tool('task_delete','Delete one task record; deliverable files are kept.',
   {id:{type:'integer'}},['id'],async args=>knowledge.removeTask(Number(args.id))),
  tool('task_recheck','Re-judge old blocked tasks with the current rules; their missing text moves to note. dryRun only previews.',
   {dryRun:{type:'boolean'}},[],
   async args=>knowledge.recheckTasks({dryRun:args.dryRun===true})),
  tool('task_list',`List ${pageSize} latest tasks by default, including finished. Page with limit/offset; resident=true shows pinned tasks.`,
   {workspace:{type:'string'},resident:{type:'boolean'},
    limit:{type:'integer',description:`1–${pageSize} (default ${pageSize}).`,default:pageSize},offset:{type:'integer',description:'Nonnegative row offset.',default:0}},[],
   async args=>knowledge.taskList({workspace:args.workspace?String(args.workspace):'',resident:Boolean(args.resident),
    ...pageArgs(true,args,pageSize),includePage:true})),
  tool('task_get','Show one task in detail, with its direct children and their completion events.',
   {id:{type:'integer'}},['id'],async args=>{
    const task=knowledge.task(Number(args.id));
    return task?{...task,...knowledge.taskFamily?.(task.id)}:{found:false};
   }),
  tool('task_resident','Mark a task as resident (kept in your task list) or not; default is not resident.',
   {id:{type:'integer'},resident:{type:'boolean'}},['id'],
   async args=>knowledge.setTaskResident?knowledge.setTaskResident(Number(args.id),args.resident!==false):{changed:false,note:'这一版没有常驻标记'}),
  tool('preset_list',"List the user's thinking presets: name, when to use, model, effort.",
   {},[],async()=>(presetsApi.list?.()||[]).map(item=>({名字:item.name,什么时候用:item.note||'（没写）',模型:item.model||'（跟随后端默认）',思考强度:item.effort||'（上游默认）'}))),
  tool('preset_add','Add a thinking preset (normally defined by the user).',
   {name:{type:'string'},note:{type:'string'},model:{type:'string'},effort:{type:'string'}},['name'],
   async args=>({已新增:presetsApi.add?.(args)?.length??0,预设:await Promise.resolve(presetsApi.list?.()||[])})),
  tool('preset_remove','Remove one thinking preset by name.',
   {name:{type:'string'}},['name'],async args=>({已删除:args.name,剩下:(presetsApi.remove?.(String(args.name))||[]).map(item=>item.name)})),
 ];
}
