import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {basicTools} from '../src/basic-tools.mjs';
import {commandTools} from '../src/command-tools.mjs';
import {skillTools,noteTools} from '../src/learning-tools.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

/**
 * 缺陷清单回归：
 *  · 记忆/技能/工作区要能删
 *  · 任务要能取消、要能删记录
 *  · 前端要能按绝对路径读到后端工作区里的产物
 *  · 命令默认不乱码
 *  · note_write 报错要说人话
 */
const home=mkdtempSync(join(tmpdir(),'shen-del-'));
const frontRoot=mkdtempSync(join(tmpdir(),'shen-del-front-'));
const backRoot=mkdtempSync(join(tmpdir(),'shen-del-back-'));
const otherRoot=mkdtempSync(join(tmpdir(),'shen-del-other-'));

const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'proj',name:'项目',path:backRoot});
const frontTools=Object.fromEntries(basicTools({cwd:frontRoot,knowledge,extraRoots:()=>knowledge.listWorkspaces().map(row=>row.path)}).map(t=>[t.name,t]));
const [skillWrite]=skillTools({knowledge});
const [,noteWrite]=noteTools({knowledge,workspacePath:args=>{const row=knowledge.workspace(String(args?.workspace||''));return row?row.path:'';}});
const cancelled=[];
const wsTools=Object.fromEntries(workspaceTools({knowledge,dispatcher:{dispatch:()=>({taskId:1})},workspacesRoot:home,cancelTask:sid=>cancelled.push(sid)}).map(t=>[t.name,t]));
const call=(tool,args)=>tool.execute(args,{signal:new AbortController().signal});

try{
 // ---------- 1. 记忆 / 技能 能删 ----------
 knowledge.remember({title:'测试记忆',summary:'临时'});
 const id=knowledge.search('测试记忆')[0].id;
 assert.equal((await call(frontTools.memory_delete,{id})).deleted,true,'记忆要能按 id 删');
 assert.equal(knowledge.search('测试记忆').length,0);

 knowledge.remember({title:'残留A',summary:'测试残留'});
 knowledge.remember({title:'残留B',summary:'测试残留'});
 const purged=await call(frontTools.memory_purge,{kind:'user',keyword:'残留'});
 assert.equal(purged.deleted.length,2,'要能按关键字批量清残留');
 assert.equal(knowledge.userMemory().length,0);

 const skillBaseline=knowledge.skills().length;   // 内置通用技能会占几篇，断言用相对数
 await call(skillWrite,{name:'临时技能',summary:'待删',body:'约束：无'});
 const skillId=knowledge.skills().find(row=>row.title==='临时技能').id;
 const [skillDelete]=skillTools({knowledge}).filter(t=>t.name==='skill_delete');
 assert.equal((await call(skillDelete,{id:skillId})).deleted,true,'技能要能按 id 删');
 assert.equal(knowledge.skills().length,skillBaseline,'删掉自己的那篇后，数量回到基线');
 await call(skillWrite,{name:'再一个',summary:'待删',body:'约束：无'});
 await call(skillDelete,{name:'再一个'});
 assert.ok(!knowledge.skills().some(row=>row.title==='再一个'),'技能要能按名字删');

 // ---------- 2. 工作区能删（文件不动）----------
 const marker=join(backRoot,'产物.txt');
 writeFileSync(marker,'后端写的');
 const removed=await call(wsTools.workspace_remove,{workspace:'proj'});
 assert.equal(removed.deleted,true);
 assert.equal(knowledge.workspace('proj'),null,'登记要没了');
 assert.ok(existsSync(marker),'删登记不能删文件');
 assert.equal(knowledge.listTasks({workspace:'proj'}).length,0,'它名下的任务记录要一起清');

 // ---------- 3. 任务能取消、能删记录 ----------
 knowledge.addWorkspace({id:'proj2',name:'项目2',path:backRoot});
 const task=knowledge.addTask({workspace:'proj2',goal:'会跑歪的活',sessionId:'shen-backend-proj2-1'});
 knowledge.updateTask(task.id,{status:'running'});
 const cancelledResult=await call(wsTools.task_cancel,{id:task.id});
 assert.equal(cancelledResult.status,'cancelled');
 assert.deepEqual(cancelled,['shen-backend-proj2-1'],'取消要真的打断那个后端会话');
 assert.equal(knowledge.task(task.id).status,'cancelled');
 assert.match(knowledge.task(task.id).missing,/取消/);
 const alreadyDone=await call(wsTools.task_cancel,{id:task.id});
 assert.equal(alreadyDone.status,'cancelled','已经取消的任务再点一次不能炸');
 assert.equal((await call(wsTools.task_delete,{id:task.id})).deleted,true,'任务记录要能删');
 assert.equal(knowledge.task(task.id),null);

 // ---------- 4. 绝对路径：允许的根内可以读，范围外拒绝 ----------
 writeFileSync(join(backRoot,'交付.md'),'后端结果正文');
 const read=await call(frontTools.read,{path:join(backRoot,'交付.md')});
 assert.match(read.text,/后端结果正文/,'前端必须能按绝对路径读工作区产物');
 const listed=await call(frontTools.list_files,{path:backRoot});
 assert.ok(listed.entries.some(item=>item.name==='交付.md'));
 const roots=await call(frontTools.allowed_roots,{});
 assert.ok(roots.roots.includes(backRoot),'已登记工作区要在允许根里');
 writeFileSync(join(otherRoot,'秘密.txt'),'不该被读到');
 await assert.rejects(()=>call(frontTools.read,{path:join(otherRoot,'秘密.txt')}),/不在允许范围内/,'范围外必须拒绝');
 await assert.rejects(()=>call(frontTools.read,{path:join(frontRoot,'..','..','windows','win.ini')}),/不在允许范围内/);
 // 相对路径仍然按工作区根算
 writeFileSync(join(frontRoot,'本地.txt'),'本地');
 assert.match((await call(frontTools.read,{path:'本地.txt'})).text,/本地/);

 // ---------- 5. 命令默认不乱码 ----------
 const [runCommand]=commandTools({cwd:frontRoot});
 const echo=await call(runCommand,{command:'Write-Output "shell 正常 中文 OK"'});
 assert.equal(echo.exitCode,0,echo.output);
 assert.match(echo.output,/shell 正常 中文 OK/,`中文不能乱码：${JSON.stringify(echo.output)}`);

 // ---------- 6. note_write 报错要说人话 ----------
 await assert.rejects(()=>call(noteWrite,{workspace:'不存在的工作区',text:'x'}),/还没登记.*workspace_add/,
  'note_write 对未登记工作区必须给出可操作的提示');

 console.log('shen delete/cancel/path tests: OK');
}finally{
 knowledge.close();
}
