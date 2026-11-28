import {t} from './i18n.mjs';
import {tool,pageProperties,pageArgs} from './tool-helper.mjs';

/** 归属来自宿主装配，不允许工具参数改变调用方身份。未绑定工作区 = 可信前端。 */
export function skillTools({knowledge,workspaceId}){
 if(workspaceId!==undefined&&(typeof workspaceId!=='string'||!workspaceId.trim()))throw new Error(t('learning-tools.skill-tools.backend-skill-tools-require'));
 const backend=workspaceId!==undefined;
 const workspaceProperty={type:'string',description:'Exact workspace filter; empty string selects global skills.'};
 // Backends have no workspace selector, even if a caller bypasses the tool schema.
 const scopeProps=backend?{}:{workspace:workspaceProperty};
 const workspaceFilter=backend?()=>undefined:args=>args.workspace;
 const tools=[
  tool('skill_write',backend?'Save or replace a project skill in this workspace; no step-by-step lists.':'Save or replace a global skill; no step-by-step lists. Use skill_move to assign it.',
   {name:{type:'string'},summary:{type:'string'},body:{type:'string'}},['name','summary'],async args=>{
    if(!backend&&args.workspace!==undefined&&args.workspace!=='')throw new Error(t('learning-tools.tools.frontend-skill-write-creates'));
    return knowledge.skillWrite({name:args.name,summary:args.summary,body:args.body,workspace:workspaceId??''});
   }),
  tool('skill_list',backend?'List visible skills (this workspace and global by default), index only.':'List all skills by default, including projects; index only.',
   {...scopeProps,...pageProperties(knowledge.listPageSize)},[],async (args={})=>knowledge.skills(workspaceFilter(args),workspaceId,
    pageArgs(knowledge.listPageSize,args,knowledge.listPageSize)).map(s=>({id:s.id,name:s.title,summary:s.summary,来自工作区:s.workspace||'（前端/通用）',version:s.version}))),
  tool('skill_get','Read a visible skill body by id',{id:{type:'integer'}},['id'],async args=>knowledge.skillGet(args.id,workspaceId)),
  tool('skill_update',backend?'Update a project skill in this workspace by id or name.':'Update a skill by id or unambiguous name; scope and id stay the same.',
   {id:{type:'integer'},name:{type:'string'},summary:{type:'string'},body:{type:'string'}},[],async args=>{
    if(!backend&&args.workspace!==undefined)throw new Error(t('learning-tools.tools.use-skill-move-change'));
    return knowledge.skillUpdate({id:args.id,name:args.name,summary:args.summary,body:args.body},workspaceId);
   }),
  tool('skill_delete',backend?'Delete a project skill in this workspace by id or name.':'Delete a skill by id or unambiguous name.',
   {id:{type:'integer'},name:{type:'string'}},[],async args=>{
    return knowledge.skillDelete({id:args.id,name:args.name},workspaceId);
   }),
  tool('skill_search','Search visible skills only; multiple words are matched as AND.',
   {query:{type:'string'},...scopeProps,...pageProperties(knowledge.searchPaging)},['query'],async args=>knowledge.search(args.query,{kind:'skill',workspace:workspaceFilter(args),workspaceId,
    ...pageArgs(knowledge.searchPaging,args,knowledge.searchPageSize)})),
 ];
 if(backend){
  for(const cp of tools)cp.parameters.additionalProperties=false;
 }else tools.push(tool('skill_move','Move a skill by id. Use an empty workspace for global or a registered workspace id. Never overwrites.',
  {id:{type:'integer'},workspace:{type:'string'}},['id','workspace'],async args=>knowledge.skillMove({id:args.id,workspace:args.workspace})));
 return tools;
}

/**
 * 项目必读：每工作区一份，落在工作区内的 .shen/must-remember.md，人也能直接改。
 *
 * 为什么默认只读：这份文件是**后端的工作记忆**（它自己边干边记的坑）。
 * 前端和后端都能写同一个文件 → 就是 last-writer-wins：
 * 后端清空后读回来是前端刚写的内容，两边的验证证据互相毁掉。
 * 所以默认 `readOnly:true`（前端用），只有后端才拿写权限。
 *
 * @param workspacePath 字符串（后端固定自己的）或 (args)=>路径（前端按工作区 id 解析）
 * @param readOnly true = 只给 note_read，不给 note_write
 */
export function noteTools({knowledge,workspacePath,readOnly=false}){
 const resolveTarget=args=>typeof workspacePath==='function'?workspacePath(args):workspacePath;
 const read=tool('note_read',"Read a workspace's must-remember note (purpose, progress, current pitfalls); read-only.",
  {workspace:{type:'string'}},[],async args=>{
   const path=resolveTarget(args);
   if(!path)throw new Error(t('learning-tools.read.workspace-arg1-registered', {arg1: `${args?.workspace??''}`}));
   return {path:knowledge.notePath(path),text:knowledge.readNote(path)};
  });
 if(readOnly)return [read];
 return [read,
  tool('note_write',"Overwrite this workspace's must-remember note; over-limit text is rejected, not truncated.",
   {text:{type:'string'}},['text'],async args=>{
    const path=resolveTarget(args);
    if(!path)throw new Error(t('learning-tools.note-tools.workspace-arg1-registered-create', {arg1: `${args?.workspace??''}`}));
    return knowledge.writeNote(path,String(args.text??''));
   }),
 ];
}
