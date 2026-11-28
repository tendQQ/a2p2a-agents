/**
 * C7 回归：人格修订号 + "新默认比你多了什么"。
 *
 * 用户口径（任务书）："人格文件带内容 hash 当修订号；启动时若内置默认变了，
 * 提示'新默认比你多了什么'（**只提示，绝不覆盖**）"。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-c7-'));
console.log(`临时 SHEN_HOME：${home}`);
const personaDir=join(home,'persona');
const identityFile=join(personaDir,'identity.md');
const revFile=join(personaDir,'.revision.json');

const fail=[];
const check=(name,fn)=>{
 try{fn();console.log(`  ✔ ${name}`);}
 catch(error){fail.push(`${name}: ${error.message}`);console.log(`  ✘ ${name}\n     ${error.message}`);}
};

// ── ① 首次打开：每个段一个修订号，落台账 ────────────────────────────────────
const first=openKnowledge(home);
const rev1=first.personaRevision();
console.log(`  首次修订号：${rev1.files.map(row=>`${row.name}=${row.rev}`).join(' · ')}`);
check('首次打开就给出每个段的修订号（8 位 hash）',()=>{
 assert.equal(rev1.files.length,2);
 for(const row of rev1.files)assert.ok(/^[0-9a-f]{8}$/.test(row.rev),`修订号格式不对：${row.rev}`);
});
check('首次打开不提示任何东西（没有"上次"可比）',()=>{
 assert.equal(rev1.notice,'');
});
check('修订台账落盘（persona/.revision.json）',()=>{
 assert.ok(existsSync(revFile),'没有 .revision.json');
 const stored=JSON.parse(readFileSync(revFile,'utf8'));
 assert.ok(stored.files.identity.builtinHash&&stored.files.identity.fileHash,'台账里要有两个 hash');
 assert.ok(stored.files.identity.at,'台账要带时间');
});
first.close();

// ── ② 用户改过文件 + 内置默认"变了"（把台账里的 builtinHash 改成别的）──────────
const mine='# Identity\nYou are 深. The boss is <OWNER>. Be blunt.\n';
writeFileSync(identityFile,mine,'utf8');
const stored=JSON.parse(readFileSync(revFile,'utf8'));
stored.files.identity.builtinHash='deadbeef';        // 假装"上次见到的内置默认"是另一版
writeFileSync(revFile,JSON.stringify(stored,null,1),'utf8');
const second=openKnowledge(home);
const rev2=second.personaRevision();
console.log(`  第二次提示：\n${rev2.notice.split('\n').map(line=>'    '+line).join('\n')}`);
check('★ 内置默认变了 → 提示"新默认比你多了这些"',()=>{
 assert.ok(/内置人格默认「identity」更新了/.test(rev2.notice),`实际：${rev2.notice||'（空）'}`);
 assert.ok(/新默认比你多了这些/.test(rev2.notice));
 assert.ok(/\+ /.test(rev2.notice),'要真的列出新增的句子（+ 开头）');
});
check('★ 提示里写明"你的文件没动"（绝不覆盖）',()=>{
 assert.ok(/你的文件没动/.test(rev2.notice));
 assert.equal(readFileSync(identityFile,'utf8'),mine,'用户的文件被改了！');
});
check('提示里给出"想换就 reset"的路子（换不换由人定）',()=>{
 assert.ok(/\/persona reset identity/.test(rev2.notice));
});
check('修订号还是用户文件那份（不是内置的）',()=>{
 const row=rev2.files.find(item=>item.name==='identity');
 assert.equal(row.edited,true,'要认出这份被改过');
 assert.notEqual(row.rev,row.builtinRev,'用户文件与内置默认的修订号不该相同');
});
check('台账已记下新的内置默认 hash（下次不再重复喊）',()=>{
 const after=JSON.parse(readFileSync(revFile,'utf8'));
 assert.notEqual(after.files.identity.builtinHash,'deadbeef');
});
second.close();

// ── ③ 再打开一次：同一版默认不该再唠叨 ──────────────────────────────────────
const third=openKnowledge(home);
check('同一版内置默认只提示一次（不重复唠叨）',()=>{
 assert.equal(third.personaRevision().notice,'');
});
third.close();

// ── ④ 用户没改过（文件 == 内置默认）时不该提示 ──────────────────────────────
const home2=mkdtempSync(join(tmpdir(),'shen-c7b-'));
console.log(`临时 SHEN_HOME（第④组）：${home2}`);
const a=openKnowledge(home2);a.close();
const revFile2=join(home2,'persona','.revision.json');
const stored2=JSON.parse(readFileSync(revFile2,'utf8'));
stored2.files.discipline.builtinHash='cafebabe';
writeFileSync(revFile2,JSON.stringify(stored2,null,1),'utf8');
const b=openKnowledge(home2);
check('文件就是内置默认（没改过）时不提示（上游会按既有规则直接升级）',()=>{
 assert.equal(b.personaRevision().notice,'');
});
b.close();

// ── ⑤ 人格文件的修订号会随内容变 ────────────────────────────────────────────
const home3=mkdtempSync(join(tmpdir(),'shen-c7c-'));
console.log(`临时 SHEN_HOME（第⑤组）：${home3}`);
const c1=openKnowledge(home3);
const revBefore=c1.personaRevision().files.find(row=>row.name==='identity').rev;
c1.writePersona('identity','# Identity\nYou are 深. 简短。\n');
c1.close();
const c2=openKnowledge(home3);
const revAfter=c2.personaRevision().files.find(row=>row.name==='identity').rev;
c2.close();
check('改了内容 → 修订号跟着变',()=>{
 assert.notEqual(revBefore,revAfter,`${revBefore} → ${revAfter}`);
});

if(fail.length){
 console.log(`\nshen2 persona-revision tests: FAILED（${fail.length}）`);
 for(const row of fail)console.log('  · '+row);
 process.exit(1);
}
console.log('\nshen2 persona-revision tests: OK（修订号可查；内置默认变了只提示、不覆盖）');
