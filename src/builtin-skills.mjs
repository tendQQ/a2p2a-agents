/**
 * 内置技能（**随源码发货，装进脑库时作为"通用技能"**）。
 *
 * 用户口径（2026-10-17）：做插件这种事**只有前端能做**（它能自己测自己），
 * 所以「插件编写助手」那个专门的插件/后端整套删掉；但**这六篇手法要留着**。
 * 于是技能从"某工作区的专属技能"改成"通用技能"——只进索引（id+标题+一句话），
 * 正文按需 `skill_get <id>` 读，谁都能用。
 *
 * 文件格式（和以前一样，人能直接改）：
 *   `# 名字`            ← 第一行
 *   `SUMMARY: 一句话`   ← 索引里显示的那一行
 *   `---` 之后是正文
 */
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const DIR=join(dirname(fileURLToPath(import.meta.url)),'builtin-skills');

/** 技能文件目录（出问题时让人能直接找到原文）。 */
export function builtinSkillsDir(){return DIR;}

/** 详细地图（本体项目的"哪在哪"）。 */
export function builtinMapPath(){return join(DIR,'map.md');}

function parseSkill(text){
 const lines=String(text).replace(/^\uFEFF/,'').split('\n');
 const name=(lines.find(line=>/^#\s+/.test(line))||'').replace(/^#\s+/,'').trim();
 const summary=(lines.find(line=>line.startsWith('SUMMARY:'))||'').replace(/^SUMMARY:\s*/,'').trim();
 const cut=lines.findIndex(line=>line.trim()==='---');
 const body=cut>=0?lines.slice(cut+1).join('\n').trim():'';
 return {name,summary,body};
}

/** 读出全部内置技能（按文件名排序，顺序稳定）。读不出来就当没有，不阻断启动。 */
export function builtinSkills(){
 try{
  if(!existsSync(DIR))return [];
  return readdirSync(DIR)
   .filter(name=>/^\d+.*\.md$/.test(name))
   .sort()
   .map(name=>({file:name,...parseSkill(readFileSync(join(DIR,name),'utf8'))}))
   .filter(skill=>skill.name&&skill.summary);
 }catch{return [];}
}
