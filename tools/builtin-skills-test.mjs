/**
 * 内置技能播种的回归测试。
 *
 * 用户口径（2026-10-17）：「把那个专门做插件的后端删掉——做插件只有前端能做，它能自己测自己；
 * 相关技能继续留着；那个插件删掉。」所以：
 *   · `plugins/plugin-assistant` 不再存在（产品里没有"插件编写助手"插件）
 *   · 六篇写插件手法作为**通用技能**随源码发货（src/builtin-skills/），开库时播种
 *   · 技能**只进索引**（前端稳定前缀里只有 id+标题+一句话，正文按需 skill_get）
 *   · 播种幂等、**不动人改过的正文**、旧工作区专属技能会被挪成通用
 *   · 旧"专用后端"的残留（那条常驻任务 + 空掉的 shen2 工作区登记）会被清掉
 */
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge,stablePrompt,volatileDigest} from '../src/knowledge.mjs';
import {builtinSkills,builtinSkillsDir} from '../src/builtin-skills.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

// ① 产品里不再有那个插件；技能文件在源码里
check('插件目录 plugins/plugin-assistant 已删除',!existsSync(join(root,'plugins','plugin-assistant')));
const files=readdirSync(builtinSkillsDir()).filter(name=>/^\d+.*\.md$/.test(name));
check(`源码里有六篇内置技能（实测 ${files.length}）`,files.length===6,files.join('、'));
const parsed=builtinSkills();
check('六篇都能解析出名字与一句话',
 parsed.length===6&&parsed.every(skill=>skill.name&&skill.summary&&skill.body),
 parsed.map(skill=>skill.name).join('、'));

// ② 开库即播种：全是**通用技能**（workspace=''）
const home=mkdtempSync(join(tmpdir(),'shen-builtin-skills-'));
const knowledge=openKnowledge(home);
const skills=knowledge.skills();
check(`脑库里播了六篇技能（实测 ${skills.length}）`,skills.length===6,skills.map(row=>row.title).join('、'));
check('它们都是**通用技能**（不属于任何工作区）',skills.every(row=>!row.workspace),
 skills.map(row=>`${row.title}[${row.workspace||'通用'}]`).join('、'));
check('播种报告：新建 6 篇',knowledge.builtinSkillSeed().created===6,JSON.stringify(knowledge.builtinSkillSeed()));

// ③ **不进前缀**：前缀只留一行英文指路；索引与正文都用工具取
const prompt=stablePrompt(knowledge);
check('前端稳定前缀里有技能指路（skill_list / skill_get）',
 /Skills: call skill_list for the index, skill_get <id> for the body\./.test(prompt));
for(const skill of parsed){
 check(`「${skill.name}」的索引不在前缀里（用 skill_list 取）`,
  !prompt.includes(skill.name),skill.name);
}
check('技能索引能从 skill_list 拿到',
 knowledge.generalSkills().length===6&&knowledge.generalSkills().every(row=>row.summary&&row.title));
check('正文能按 id 取到（skill_get 那条路）',
 String(knowledge.skillGet(knowledge.generalSkills()[0].id).body||'').length>50);

// ④ 幂等：再开一次库，什么都不新建
knowledge.close();
const again=openKnowledge(home);
check('再开一次库：不重复播种（新建 0 篇）',again.builtinSkillSeed().created===0,JSON.stringify(again.builtinSkillSeed()));
check('再开一次库：技能数还是 6',again.skills().length===6);

// ⑤ 不动人改过的正文；旧工作区专属技能会被挪成通用
const edited=again.skills().find(row=>row.title===parsed[0].name);
again.skillUpdate({id:edited.id,body:'我自己改过的正文。'});
const third=(()=>{again.close();return openKnowledge(home);})();
check('人改过的正文不会被播种覆盖',
 third.skillGet(edited.id).body==='我自己改过的正文。',third.skillGet(edited.id).body);
// 模拟旧状态：把它挂到某个工作区名下 → 重开库应当挪回通用
third.db.prepare("UPDATE items SET workspace='shen2' WHERE id=?").run(edited.id);
third.close();
const fourth=openKnowledge(home);
check('重开脑库后项目技能仍属于 shen2，不会自动提升为通用技能',
 fourth.skillGet(edited.id)?.workspace==='shen2'&&fourth.builtinSkillSeed().moved===0,
 JSON.stringify(fourth.builtinSkillSeed()));

// ⑥ 旧"专用后端"残留被清掉：那条常驻任务 + 空掉的 shen2 工作区登记
fourth.addWorkspace({id:'shen2',name:'深2（本体）',path:join(home,'本体')});
const task=fourth.addTask({workspace:'shen2',goal:'Plugin-writing assistant: read me first',resident:true});
check('（准备）造出旧资产：一条常驻任务 + shen2 工作区',
 Boolean(fourth.task(task.id))&&fourth.workspace('shen2').resident===undefined,
 JSON.stringify({task:task.id}));
check('（准备）那条任务确实在常驻任务摘要里',/Plugin-writing assistant/.test(volatileDigest(fourth)));
fourth.close();
const fifth=openKnowledge(home);
const seed=fifth.builtinSkillSeed();
check('开库时清掉了旧常驻任务',seed.removedTasks>=1,JSON.stringify(seed));
check('任务真的没了',!fifth.task(task.id),JSON.stringify(fifth.taskList({workspace:'shen2'}).map(row=>row.id)));
check('仍有项目技能的 shen2 工作区登记被保留',seed.removedWorkspace===false&&fifth.workspace('shen2')?.id==='shen2'&&fifth.skillGet(edited.id)?.workspace==='shen2',JSON.stringify(seed));

fifth.close();

if(fail.length){
 process.stdout.write(`\nshen2 builtin-skills tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 builtin-skills tests: OK（插件已删、六篇作为通用技能播种、只进索引、幂等、会清理旧后端残留）\n');
