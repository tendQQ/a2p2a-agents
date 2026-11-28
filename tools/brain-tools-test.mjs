import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {basicTools} from '../src/basic-tools.mjs';
import {skillTools} from '../src/learning-tools.mjs';

/**
 * B7：脑库要能**列全量**。用户原话："有 skill_list，但没有 memory_list ——
 *     我核对'脑库有没有被写'时，只能靠 memory_search 猜关键字。"
 * B6：技能要能**改**。用户原话："写错了只能删了重建。这次修 #17 就是删+建
 *     （id 幸运地复用回 17，但这是巧合不是保证）。"
 */
const home=mkdtempSync(join(tmpdir(),'shen-brain-'));
const knowledge=openKnowledge(home);
const call=(tool,args)=>tool.execute(args,{signal:new AbortController().signal});
const pick=(tools,name)=>tools.find(item=>item.name===name);

try{
 const basic=basicTools({cwd:home,knowledge});
 const skills=skillTools({knowledge});

 // ---------- B7：memory_list ----------
 {
  const list=pick(basic,'memory_list');
  assert.ok(list,'必须有 memory_list（不然只能靠 memory_search 猜关键字）');

  const write=pick(basic,'memory_write');
  const get=pick(basic,'memory_get');
  const saved=await call(write,{title:'称呼',summary:'用户喜欢被叫"兄弟"',body:'first'});
  assert.equal(saved.saved,true);
  assert.ok(Number.isInteger(saved.id)&&saved.id>0);
  assert.equal((await call(get,{id:saved.id})).body,'first');
  await call(write,{title:'another temporary memory',summary:'distract last insert'});
  const updated=await call(write,{title:'称呼',summary:'用户喜欢被叫"兄弟"',body:'updated'});
  assert.equal(updated.id,saved.id,'upsert returns its own row ID, not last inserted row');
  assert.equal((await call(get,{id:saved.id})).body,'updated');
  await call(pick(basic,'memory_delete'),{kind:'user',title:'another temporary memory'});
  knowledge.remember({title:'时区',summary:'东八区',body:''});
  await call(pick(skills,'skill_write'),{name:'中文落盘',summary:'改中文源码别用 PowerShell',body:'约束：用 Node 读写。'});

  const all=await call(list,{});
  assert.ok(all.总数>=3,`要列出全部条目，实际 ${all.总数}`);
  assert.deepEqual(Object.keys(all).sort(),['总数','全部类型计数','条目'].sort());
  const row=all.条目.find(item=>item.id===saved.id);
  assert.deepEqual(Object.keys(row),['id','类型','标题','摘要','版本','来源工作区','更新时间']);
  const schema={name:list.name,description:list.description,parameters:list.parameters};
  for(const key of [...Object.keys(all),...Object.keys(row)])assert.ok(schema.description.includes(key),`Missing return key: ${key}`);
  console.log('memory_list schema:',JSON.stringify(schema));
  console.log('memory_list response:',JSON.stringify(all));
  const types=all.条目.map(item=>item.类型);
  assert.ok(types.includes('user'),'要能看到 user 记忆');
  assert.ok(types.includes('skill'),'要能看到技能');
  assert.equal(all.全部类型计数.user,2,`类型计数要对：${JSON.stringify(all.全部类型计数)}`);
  assert.ok(all.条目.every(item=>item.id&&item.标题),'每条都要有 id 与标题（才能拿去 memory_get）');

  // 只要某一类（脑库里现在还会有内置通用技能，所以按"全部都是 skill"断言，不写死条数）
  const onlySkill=await call(list,{kind:'skill'});
  assert.ok(onlySkill.条目.length>=1,'kind 过滤要生效');
  assert.ok(onlySkill.条目.every(item=>item.类型==='skill'),'kind 过滤要生效：返回的全是 skill');
  assert.equal(onlySkill.条目[0].类型,'skill');
  // 空结果不是错误
  const none=await call(list,{kind:'不存在的类型'});
  assert.equal(none.总数,0,'过滤不到就是 0，不该报错');
  console.log('  B7 memory_list：全量 / 分类 / 计数 ✔');
 }

 // ---------- B6：skill_update ----------
 {
  const write=pick(skills,'skill_write');
  const update=pick(skills,'skill_update');
  const get=pick(skills,'skill_get');
  assert.ok(update,'必须有 skill_update（不然写错了只能删了重建）');

  const created=await call(write,{name:'Word 中文路径',summary:'打开中文路径……',body:'约束：真的原因是进程状态不稳。'});
  const originalId=created.id;

  // 只改 body：summary 与 id 都不能被动
  const patched=await call(update,{id:originalId,body:'约束：Word COM 打不开中文路径——**仅一次未复现**，怀疑是进程状态不稳。'});
  assert.equal(patched.id,originalId,'★ id 必须保持不变（删重建会换 id，那只是侥幸复用）');
  assert.equal(patched.version,2,`改一次版本要 +1，实际 ${patched.version}`);
  assert.deepEqual(patched.改了什么,['body'],'只报改了 body');
  const after=await call(get,{id:originalId});
  assert.match(after.body,/仅一次未复现/,'正文要真的改了');
  assert.equal(after.summary,created.summary,'没让改的字段一律不许动');

  // 按名字改也行
  const byName=await call(update,{name:'Word 中文路径',summary:'中文路径出问题先看进程状态，别急着下结论'});
  assert.equal(byName.id,originalId,'按名字改也要落到同一条');
  assert.equal((await call(get,{id:originalId})).summary,'中文路径出问题先看进程状态，别急着下结论');

  // 流水线照样要拦（写的时候拦，改的时候也要拦）
  await assert.rejects(()=>call(update,{id:originalId,body:'第 1 步 打开 Word\n第 2 步 等等'}),/流水线/,
   '改正文也要过同一道准入，不能绕过');

  // 找不到要说人话
  await assert.rejects(()=>call(update,{name:'根本没有这个技能'}),/没有叫/,'按名字找不到要明说');
  await assert.rejects(()=>call(update,{id:999999}),/没有编号为 999999 的技能/,'按 id 找不到要明说');
  // 把摘要改成空
  await assert.rejects(()=>call(update,{id:originalId,summary:'  '}),/summary/,'把摘要改成空要拒绝');
  console.log('  B6 skill_update：id 不变 / 只改给的项 / 准入不绕 / 报错说人话 ✔');
 }

 // ---------- 改完在列表里能看到新版本 ----------
 {
  const listed=await call(pick(skills,'skill_list'),{});
  // 脑库里还有内置通用技能（6 篇），所以只看"这两个测试技能在不在"，不写死总数
  assert.ok(listed.length>=2,`至少要有两个测试技能，实际 ${listed.length}`);
  const word=listed.find(item=>item.name==='Word 中文路径');
  assert.ok(word,'改过的技能还在列表里');
  assert.equal(word.version,3,`改两次后版本应当是 3，实际 ${word.version}`);
  console.log('  改完在列表里能看到新版本 ✔');
 }

 console.log('shen brain-tools tests: OK（脑库能列全量；技能能改不用删）');
}finally{
 knowledge.close();
}
