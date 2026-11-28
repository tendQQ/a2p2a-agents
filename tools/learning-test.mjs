import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {skillTools,noteTools} from '../src/learning-tools.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-learn-'));
const ws=mkdtempSync(join(tmpdir(),'shen-learn-ws-'));
const knowledge=openKnowledge(home);
const [skillWrite,skillList,skillGet]=skillTools({knowledge});
const [noteRead,noteWrite]=noteTools({knowledge,workspacePath:ws});
const call=(tool,args)=>tool.execute(args,{signal:new AbortController().signal});

// 1. 技能：准入要名字 + 一句话“有什么用”
await assert.rejects(()=>call(skillWrite,{name:'只有名字'}),/名字和一句话/);
const saved=await call(skillWrite,{name:'PowerShell 中文乱码',summary:'改中文源码时用',body:'不要用 PowerShell 的 Get-Content/Set-Content 改中文源码，会吃掉引号；改用 Node 读写。'});
assert.equal(saved.title,'PowerShell 中文乱码');

// 2. 禁止流水线
await assert.rejects(()=>call(skillWrite,{name:'部署流程',summary:'上线用',body:'第 1 步：拉代码\n第 2 步：重启'}),/流水线/);

// 3. 同名字再写 = 版本 +1，不是新条目
const again=await call(skillWrite,{name:'PowerShell 中文乱码',summary:'改中文源码时用',body:'补充：改完要重新跑一次测试。'});
assert.equal(again.version,2,'同名字重写必须升版本');
assert.equal(knowledge.skills().filter(row=>row.title===saved.title).length,1,'同名字不能变成两条技能');

// 4. 技能**不进前缀**（连索引都不进）：前缀只留一行指路，索引与正文都按需用工具取
//    用户口径（2026-10-16 索引可查 → 2026-10-17 收紧）：内置中文技能索引一行 ~400 字符会把预算顶爆，
//    而且破"前缀一律英文"。所以：前缀只说"用 skill_list / skill_get"，内容用工具拿。
const prompt=stablePrompt(knowledge);
assert.match(prompt,/Skills: call skill_list for the index, skill_get <id> for the body\./,'前缀要有一行技能指路');
assert.ok(!/PowerShell 中文乱码/.test(prompt),'技能索引**不进**前缀（用 skill_list 取）');
assert.ok(!/补充：改完要重新跑一次测试/.test(prompt),'技能**正文**更不许进前缀（按需读）');
assert.equal(stablePrompt(knowledge),prompt,'前缀必须逐字稳定，否则缓存命中不了');
const index=await call(skillList,{});
assert.ok(JSON.stringify(index).includes('PowerShell 中文乱码'),'skill_list 要能列出技能名（索引在这里）');
const full=await call(skillGet,{id:saved.id});
assert.equal(full.version,2);
assert.match(full.body,/补充：改完要重新跑一次测试/,'正文按需读得到（skill_get），同名字重写要替换正文并升版本');
assert.equal((await call(skillList))[0].name,'PowerShell 中文乱码');

// 5. 项目必读：落盘在工作区里、超上限拒写不截断
const note='项目目的：验证必读。\n改动到哪：刚建好。\n当前的坑：还没踩到。';
const written=await call(noteWrite,{text:note});
assert.equal(written.saved,true);
assert.ok(written.left>=0);
const read=await call(noteRead,{});
assert.equal(read.text,note);
assert.match(read.path,/must-remember\.md$/);
assert.ok(read.path.startsWith(ws),'必读必须落在该工作区内部');

const tooBig='x'.repeat(3000);
await assert.rejects(()=>call(noteWrite,{text:tooBig}),/超了.*上限/);
assert.equal((await call(noteRead,{})).text,note,'拒写之后旧内容必须原样保留，不能被截断');

// 6. 只属于本项目的坑不该进技能
assert.ok(!stablePrompt(knowledge).includes(note),'项目必读不能混进稳定前缀');
console.log('shen learning tests: OK');
knowledge.close();
