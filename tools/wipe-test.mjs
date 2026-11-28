/**
 * 一键清空（从零测试的根本）的回归。
 *
 * 用户口径（2026-10-17）："再加一个删除所有的配置的一个代码。这个是我之后从零测试的根本。"
 * 要求：真能清干净，但**绝不能误删**——路径不合法/不像深的数据目录/没确认，一律拒绝。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describeWipe,wipeHome,wipeSummary} from '../src/wipe.mjs';

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

// 造一个"像深的数据目录"的 home
const root=mkdtempSync(join(tmpdir(),'shen-wipe-'));
const home=join(root,'.shen2');
mkdirSync(join(home,'brain'),{recursive:true});
mkdirSync(join(home,'sessions'),{recursive:true});
mkdirSync(join(home,'persona'),{recursive:true});
writeFileSync(join(home,'config.json'),'{"version":1}','utf8');
writeFileSync(join(home,'models.json'),'{"version":1,"items":[]}','utf8');
writeFileSync(join(home,'credentials.json'),'{"version":1,"keys":{}}','utf8');
writeFileSync(join(home,'wechat.json'),'{"token":"t"}','utf8');
writeFileSync(join(home,'brain','knowledge.db'),'x','utf8');

// ① 描述：列出会删什么
const info=describeWipe(home);
check('describeWipe 能列出会删的项',info.ok&&info.entries.includes('config.json')&&info.entries.includes('brain'),
 JSON.stringify(info));
check('wipeSummary 说人话（目标 + 会删几项）',/目标：/.test(wipeSummary(home))&&/会删掉 7 项/.test(wipeSummary(home)),
 wipeSummary(home));

// ② 安全：不确认不许删
assert.throws(()=>wipeHome(home),/没有确认/);
check('没确认 → 拒绝删除（文件还在）',existsSync(join(home,'config.json')));

// ③ 安全：路径不像数据目录 → 拒绝
const foreign=mkdtempSync(join(tmpdir(),'shen-foreign-'));
writeFileSync(join(foreign,'important.txt'),'别删我','utf8');
assert.throws(()=>wipeHome(foreign,{confirm:true}),{message:`这个目录非空，但不含 a2p2a 数据文件，拒绝删除：${foreign}`});
check('不像数据目录的路径 → 拒绝（重要文件没被删）',existsSync(join(foreign,'important.txt')));

// ④ 安全：名字对但内容完全陌生 → 拒绝
const shifty=join(root,'.shen2-look');
mkdirSync(shifty,{recursive:true});
writeFileSync(join(shifty,'readme.md'),'x','utf8');
assert.throws(()=>wipeHome(shifty,{confirm:true}),{message:`这个目录非空，但不含 a2p2a 数据文件，拒绝删除：${shifty}`});
check('空壳但内容陌生 → 拒绝',existsSync(join(shifty,'readme.md')));

// ⑤ 路径太浅 → 拒绝
assert.throws(()=>wipeHome('C:\\shen2',{confirm:true}),/路径太浅|看起来不像/);
check('太浅的路径 → 拒绝',true);

// ⑥ 真删：确认后清干净
const result=wipeHome(home,{confirm:true});
check('确认后真的删干净（目录空了）',result.ok&&existsSync(home)&&readdirSync(home).length===0,
 `ok=${result.ok} 剩余=${existsSync(home)?readdirSync(home).join(','):'（目录也没了）'}`);
check('删完如实报告删了几项',result.deleted===7,`deleted=${result.deleted} names=${(result.deletedNames||[]).join(',')}`);
check('删完 describeWipe 报空',describeWipe(home).entries.length===0);

if(fail.length){
 process.stdout.write(`\nshen2 wipe tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 wipe tests: OK（能清干净；路径不合法/不像数据目录/没确认一律拒绝）\n');
