import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,splitMissing,elapsedText} from '../src/knowledge.mjs';
import {taskTools} from '../src/backend.mjs';

/**
 * 任务字段的语义：**「还差」是机器判的，「备注」是给人看的**。
 *
 * 用户报的问题（A1）：
 *   「还差」栏同时承担了两件事——① 真的还缺什么 ② 想跟人家说的话。
 *   后端天然会往里面写"无，另外有两点留给你决定"，于是**判定规则**把它当成
 *   "还没做完"，干完的活被标成 blocked。光修规则不够，字段语义还是混的。
 *
 * A3：修好规则不等于旧记录就好了——历史里那些假受阻要能给个重判入口。
 * B3：任务没有耗时字段，慢任务完全没法判断。
 */
const home=mkdtempSync(join(tmpdir(),'shen-fields-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-fields-ws-'));
mkdirSync(join(wsRoot,'deliverables'),{recursive:true});

// ---------- ① splitMissing：占位符不算缺项，话要留住 ----------
{
 assert.deepEqual(splitMissing(''),{missing:'',noteToKeep:''},'空就是"没还差"');
 assert.deepEqual(splitMissing('   '),{missing:'',noteToKeep:''});
 for(const placeholder of ['无','没有','暂无','（无）','none','N/A','-','—']){
  assert.equal(splitMissing(placeholder).missing,'',`「${placeholder}」不算缺项`);
 }
 // ★ 用户举的那句原话
 const mixed=splitMissing('无，另外有两点留给你决定');
 assert.equal(mixed.missing,'','"无，另外…"不能算还有缺项（这就是那个 blocked bug 的根）');
 assert.match(mixed.noteToKeep,/另外有两点/,'但这句话不能丢，要挪到备注');
 // 真的还差就得算
 assert.equal(splitMissing('还缺第 3 章的参考文献').missing,'还缺第 3 章的参考文献');
 assert.equal(splitMissing('还缺第 3 章的参考文献').noteToKeep,'','真缺项不该被当成话挪走');
 console.log('  splitMissing：占位符不算缺项、话不丢 ✔');
}

// ---------- ② elapsedText ----------
{
 assert.equal(elapsedText('',''),'','还没开工就没有耗时');
 assert.equal(elapsedText(new Date(Date.now()-30_000).toISOString(),new Date().toISOString()),'30 秒');
 assert.match(elapsedText(new Date(Date.now()-90_000).toISOString(),new Date().toISOString()),/^1 分 30 秒$/);
 assert.match(elapsedText(new Date(Date.now()-3_700_000).toISOString(),new Date().toISOString()),/^1 小时/);
 // 没结束时按"到现在"算
 assert.match(elapsedText(new Date(Date.now()-5000).toISOString(),''),/^[45] 秒$|^5 秒$/);
 console.log('  elapsedText：秒/分/小时 ✔');
}

const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'w',name:'工作区',path:wsRoot});
const finish=()=>taskTools({knowledge,taskId:task.id,workspacePath:wsRoot})[0];
let task=null;
const call=args=>finish().execute(args,{signal:new AbortController().signal});

try{
 // ---------- ③ finish_task：话写进「还差」→ 不算受阻，话进备注 ----------
 {
  writeFileSync(join(wsRoot,'交付.md'),'正文');
  task=knowledge.addTask({workspace:'w',goal:'写一份报告'});
  knowledge.updateTask(task.id,{status:'running'});
  const result=await call({
   summary:'报告写完了',
   resultPath:'交付.md',
   missing:'无，另外有两点留给你决定：要不要加封面、要不要拆成两册。',
  });
  assert.equal(result.status,'done',
   `干完了就该是 done（原来"无，…"会被整串当成缺项 → blocked）：${JSON.stringify(result)}`);
  const row=knowledge.task(task.id);
  assert.equal(row.status,'done');
  assert.equal(row.missing,'','「还差」栏要是空的（机器判有效）');
  assert.match(row.note,/报告写完了/,'summary 要进备注');
  assert.match(row.note,/另外有两点/,'从「还差」栏里摘出来的话也要进备注，不能丢');
  assert.equal(result.movedToNote,true,'要说明"那句话挪到备注了"（结构化字段，不写长句）');
  console.log('  「无，另外…」不再把干完的活标成受阻，话挪进备注 ✔');
 }

 // ---------- ④ finish_task：真的还差才算 blocked ----------
 {
  task=knowledge.addTask({workspace:'w',goal:'写第二份报告'});
  knowledge.updateTask(task.id,{status:'running'});
  const result=await call({summary:'只写了一半',resultPath:'交付.md',missing:'还缺第 3 章的参考文献'});
  assert.equal(result.status,'blocked','真的还差就该是 blocked');
  const row=knowledge.task(task.id);
  assert.equal(row.missing,'还缺第 3 章的参考文献','真缺项要原样留在「还差」栏');
 }

 // ---------- ⑤ finish_task：note 是自由文本，进备注不进还差 ----------
 {
  task=knowledge.addTask({workspace:'w',goal:'写第三份报告'});
  knowledge.updateTask(task.id,{status:'running'});
  const result=await call({summary:'写完了',resultPath:'交付.md',note:'建议下次用别的模板；我保留了两种方案的对比。'});
  assert.equal(result.status,'done','note 里的话不该影响判定');
  const row=knowledge.task(task.id);
  assert.equal(row.missing,'');
  assert.match(row.note,/建议下次用别的模板/,'note 要进备注');
  console.log('  真缺项 → blocked；note 自由文本 → 备注 ✔');
 }

 // ---------- ⑥ B3：耗时字段 ----------
 {
  task=knowledge.addTask({workspace:'w',goal:'一个会跑一会儿的活'});
  const created=knowledge.task(task.id);
  assert.equal(created.started_at,'','还没开工时不该有开工时间');
  knowledge.updateTask(task.id,{status:'running'});
  const running=knowledge.task(task.id);
  assert.ok(running.started_at,`进 running 要记开工时间：${JSON.stringify(running)}`);
  assert.equal(running.finished_at,'','还没收工就不该有收工时间');
  const startedAt=running.started_at;
  // 重复更新不能把开工时间覆盖掉
  knowledge.updateTask(task.id,{status:'running',note:'再来一次'});
  assert.equal(knowledge.task(task.id).started_at,startedAt,'重复更新不许把开工时间算乱');
  knowledge.updateTask(task.id,{status:'done'});
  const done=knowledge.task(task.id);
  assert.ok(done.finished_at,'终态要记收工时间');
  assert.equal(done.started_at,startedAt,'收工不许动开工时间');
  const listed=knowledge.taskList({workspace:'w'}).find(item=>item.编号===task.id);
  assert.ok(listed.耗时&&listed.耗时!=='（还没开工）',`台账要显示耗时，实际 ${JSON.stringify(listed.耗时)}`);
  console.log(`  耗时字段：${listed.耗时} ✔`);
 }

 // ---------- ⑦ A3：按新规则重判历史记录 ----------
 {
  // 造两条"其实做完了但被标成 blocked"的历史记录（模拟旧规则写下的）
  const legacy1=knowledge.addTask({workspace:'w',goal:'旧记录：其实做完了'});
  knowledge.updateTask(legacy1.id,{status:'blocked',missing:'无，另外有两点留给你决定'});
  const legacy2=knowledge.addTask({workspace:'w',goal:'旧记录：真的没做完'});
  knowledge.updateTask(legacy2.id,{status:'blocked',missing:'还缺第 3 章'});
  const legacy3=knowledge.addTask({workspace:'w',goal:'旧记录：纯占位'});
  knowledge.updateTask(legacy3.id,{status:'blocked',missing:'（无）'});

  // 先试跑：只看不改
  const preview=knowledge.recheckTasks({dryRun:true});
  assert.ok(preview.改写>=2,`试跑要能找出该改的（实际 ${preview.改写}）`);
  assert.equal(knowledge.task(legacy1.id).status,'blocked','试跑不能真改');

  const applied=knowledge.recheckTasks();
  assert.equal(knowledge.task(legacy1.id).status,'done','"无，另外…"的旧记录要改回 done');
  assert.equal(knowledge.task(legacy3.id).status,'done','纯占位"（无）"也要改回 done');
  assert.equal(knowledge.task(legacy2.id).status,'blocked','真的还差的不许动');
  assert.equal(knowledge.task(legacy2.id).missing,'还缺第 3 章','真缺项不许被清掉');
  assert.match(knowledge.task(legacy1.id).note,/另外有两点/,'旧记录里的那句话要保住');
  assert.ok(applied.明细.every(item=>item.编号&&item.原因),'要返回改了哪些、为什么');
  // 再跑一次应当是 0：没有可改的了（幂等）
  assert.equal(knowledge.recheckTasks().改写,0,'再跑一遍不该重复改');
  console.log(`  A3 重判：改写 ${applied.改写} 条，真缺项不动，幂等 ✔`);
 }

 console.log('shen task-fields tests: OK（还差=机器判 / 备注=给人看 / 有耗时 / 旧记录能重判）');
}finally{
 knowledge.close();
}
