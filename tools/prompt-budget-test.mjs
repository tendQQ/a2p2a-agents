/**
 * 预算回归测试：进模型上下文的每一样东西都有硬上限，超了就**当场失败**。
 *
 * 为什么要有这个文件：这次重构的起点就是"上下文被塞满"（实测内置桌面 MCP 的
 * 32 个工具 schema 要 113,130 字符 ≈ 28K token/次请求，而人格只有 710 字符）。
 * 光把数字改小一次没用——没有测试守着，下一个人加工具时又会涨回去。
 *
 * ★ 2026-10-18 这一版修的是**量具本身**，两处"假绿"：
 *   ① 人格：以前在临时 home 里量，`openKnowledge()` 只写内置默认人格（1,197），
 *      用户真实改过的那份（1,404）**根本进不了断言** —— 1,200 的预算贴着 1,197 常年常绿。
 *      现在把 `~/.shen2/persona/*.md` **只读复制**进临时 home，量的是真人格；
 *      本机没有那份文件时明确标注"回落到内置默认"。
 *      并且加了一条**反证**（把人格写到超预算，断言必须红）—— 不许再出现"永远绿"的检查。
 *   ② 插件：临时 home 的 `plugins.json` 是空的，两个会注册工具的内置插件都按
 *      `defaultEnabled:false` 落到 disabled，于是"0 个工具 / 0 段"在 0 上通过。
 *      现在显式打开它们 + 装会注册提示词段的 `hello` 夹具，并断言这些数字**能对账**
 *      （每个工具/段都能追到 `host.list()` 里某个真插件）。
 *
 * 断言：
 *   1. 前端人格（真实那份）≤ 2,200 字符；内置默认人格 ≤ 2,200 且不含中文长段（一律英文短句）
 *   2. 后端人格 ≤ 2,000 字符（实测没超，**不许跟着放宽**）
 *   3. 每个插件的提示词段 ≤ 1,200 字符，所有插件段合计 ≤ 4,000 字符
 *   4. 每个工具：描述 ≤ 120 字符、单个 schema ≤ 900 字符、名字合法、required ⊆ properties
 *   5. 同一侧的工具名不许重复（一个名字两套实现 = 两个真相）
 *   6. 插件工具总量 ≤ 20K 字符（MCP 那 32 个另算，见 tools/mcp-slim-test.mjs）
 */
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createPluginHost} from '../src/plugins/host.mjs';
import {openKnowledge,stablePrompt,backendStablePrompt,FRONTEND_FIXED} from '../src/knowledge.mjs';
import {seedPersona,realPersonaDir,enableBuiltinToolPlugins,installBudgetFixtures} from './_budget-assembly.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const home=mkdtempSync(join(tmpdir(),'shen2-budget-'));

export const BUDGET={
 promptChars:2200,        // 前端人格（用户定：1200 → 2200。原来贴着内置默认 1,197 的绿是假的）
 backendPromptChars:2000, // 后端人格（要带工作区身份与边界；实测 1,941，没超 → 别跟着放宽）
 sectionChars:1200,       // 单个插件提示词段
 sectionsTotal:4000,      // 插件提示词段合计
 toolDescription:120,     // 单个工具描述
 toolSchema:900,          // 单个工具 schema
 pluginToolsTotal:20000,  // 插件工具 schema 合计
};

const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}
/** 预算判定只此一个口子：真实人格要过它，反证用例也要过它（否则"通过"没有意义）。 */
function assertWithinBudget(text,limit,label){
 assert.ok(text.length>0,`${label} 不能是空的`);
 assert.ok(text.length<=limit,
  `${label} 超了 ${text.length-limit} 字符（${text.length} > ${limit}）：提示词要英文短句，理由写进 README`);
}

// —— 装配：真实人格（只读复制）+ 真的内置插件 + 会注册提示词段的夹具插件 ——
const personaSeed=seedPersona(home);
const openedPlugins=enableBuiltinToolPlugins(home);
const fixtures=installBudgetFixtures(home);
const personaLabel=personaSeed.used
 ?`真实人格（只读复制自 ${realPersonaDir()}）`
 :`内置默认人格（本机没有 ${realPersonaDir()}，**真实人格未能量到**）`;

const knowledge=openKnowledge(home);
const bus={on:()=>()=>{},emit(){}};
const logs=[];
const host=createPluginHost({root,home,core:()=>({home,bus,knowledge,config:{}}),
 log:(level,message)=>logs.push(`${level} ${message}`)});
// ★ 必须**先装配再量**：官方资产（插件编写助手）是装配时播种的，
//   在它之前量等于量了个空脑库 —— 那份"绿"是假的（真踩过：967 vs 实际 1306）。
await host.start();
const persona=stablePrompt(knowledge);

// 对照：同一个代码路径 + 全新的空 home = 内置默认人格（"随包发出去的那份"）
const defaultHome=mkdtempSync(join(tmpdir(),'shen2-budget-default-'));
const defaultKnowledge=openKnowledge(defaultHome);
const defaultPersona=stablePrompt(defaultKnowledge);
defaultKnowledge.close();

const frontend=host.toolsFor('frontend',{cwd:home});
const backend=host.toolsFor('backend',{cwd:home,workspace:home});
const frontendSections=host.promptSectionsFor('frontend');
const backendSections=host.promptSectionsFor('backend');
// scope:'both' 的段在两侧都会返回，合计按**去重后**算（不然同一段算两遍）
const sections=[...new Map([...frontendSections,...backendSections].map(row=>[`${row.plugin}\u0000${row.text}`,row])).values()];
const schemaChars=tool=>JSON.stringify(tool.parameters||{}).length;
const sectionsChars=sections.reduce((sum,row)=>sum+row.text.length,0);
const pluginRows=host.list();
/** 工具名 → 插件 id：用来证明"这个数字来自真插件"，而不是硬编码/空跑。 */
const ownerOf=new Map();
for(const row of pluginRows)for(const name of row.tools)ownerOf.set(name,row.id);
const stateOf=id=>{
 const row=pluginRows.find(item=>item.id===id);
 return row?`${id} ${row.state}（${row.tools.length} 工具）`:`${id} 不存在`;
};

process.stdout.write(`\n  人格来源：${personaLabel}\n`);
for(const row of personaSeed.rows){
 process.stdout.write(`    ${row.name}.md：${row.copied?`${row.chars} 字符 / ${row.bytes} 字节 ← ${row.from}`:'（没有这个文件，用内置默认）'}\n`);
}
process.stdout.write(`  核心提示词 ${persona.length} 字符（预算 ${BUDGET.promptChars}）· 内置默认人格 ${defaultPersona.length} 字符（对照）\n`);
process.stdout.write(`  插件装配：临时 home + 显式开启 ${openedPlugins.join(' / ')} + 夹具 ${fixtures.join(' / ')}\n`);
for(const id of [...openedPlugins,...fixtures])process.stdout.write(`    ${stateOf(id)}\n`);
for(const row of pluginRows){
 if(openedPlugins.includes(row.id)||fixtures.includes(row.id))continue;
 if(row.state!=='ready')continue;
 process.stdout.write(`    ${row.id} ${row.state}（${row.tools.length} 工具：只声明 MCP 服务器/界面，不注册工具 → 这是真 0）\n`);
}
process.stdout.write(`  前端工具 ${frontend.length} 个 / ${frontend.reduce((s,t)=>s+schemaChars(t),0)} 字符 · 后端工具 ${backend.length} 个 / ${backend.reduce((s,t)=>s+schemaChars(t),0)} 字符\n`);
process.stdout.write(`  插件提示词段 ${sections.length} 段（前端 ${frontendSections.length} / 后端 ${backendSections.length}，去重后）/ ${sectionsChars} 字符`+
 `${sections.length?'':'—— 0 段的原因见下面那条"源码里没有内置插件注册提示词段"'}\n`);
if(sections.length)process.stdout.write(`    ${sections.map(row=>`${row.plugin}(${row.text.length})`).join('、')}\n`);
for(const line of logs)process.stdout.write(`    · ${line}\n`);
process.stdout.write('\n');

check(`前端人格 ≤ ${BUDGET.promptChars} 字符 —— ${personaLabel}，实测 ${persona.length}`,()=>{
 assertWithinBudget(persona,BUDGET.promptChars,'前端人格');
});

check('反证：人格写到超预算，这条预算检查必须红（永远绿的检查等于没有）',()=>{
 const fakeHome=mkdtempSync(join(tmpdir(),'shen2-budget-fake-'));
 try{
  mkdirSync(join(fakeHome,'persona'),{recursive:true});
  writeFileSync(join(fakeHome,'persona','identity.md'),`I am Shen. ${'This line exists only to blow the budget. '.repeat(60)}`);
  writeFileSync(join(fakeHome,'persona','discipline.md'),'Be brief.');
  const fakeKnowledge=openKnowledge(fakeHome);
  const fake=stablePrompt(fakeKnowledge);
  fakeKnowledge.close();
  assert.ok(fake.length>BUDGET.promptChars,
   `假人格只有 ${fake.length} 字符，没超过预算 ${BUDGET.promptChars} —— 这条反证白做（把假人格写长点）`);
  let message='';
  try{assertWithinBudget(fake,BUDGET.promptChars,'假人格');}
  catch(error){message=error.message;}
  assert.match(message,/超了/,`假人格 ${fake.length} 字符必须被判超预算，可是检查没红 —— 预算检查是假的`);
 }finally{rmSync(fakeHome,{recursive:true,force:true});}
});

check(`内置默认人格 ≤ ${BUDGET.promptChars} 字符（实测 ${defaultPersona.length}）`,()=>{
 assertWithinBudget(defaultPersona,BUDGET.promptChars,'内置默认人格');
});

check('内置默认模板仍用原有英文短句',()=>{
 const han=(defaultPersona.match(/[\u4e00-\u9fa5]/g)||[]).length;
 assert.ok(han<=20,`默认提示词有 ${han} 个汉字`);
});

check('代码铁律仍然是英文（代码里的第三份文档，短、稳、省）',()=>{
 const han=(FRONTEND_FIXED.join('\n').match(/[\u4e00-\u9fa5]/g)||[]).length;
 assert.equal(han,0,`固定行为里有 ${han} 个汉字：${FRONTEND_FIXED.join(' / ')}`);
});

check(`后端人格 ≤ ${BUDGET.backendPromptChars} 字符且也是英文`,()=>{
 knowledge.addWorkspace({id:'budget-ws',name:'预算测试',path:home});
 const prompt=backendStablePrompt({workspace:knowledge.workspace('budget-ws'),knowledge});
 assert.ok(prompt.length<=BUDGET.backendPromptChars,`后端人格 ${prompt.length} 字符`);
 const han=(prompt.match(/[\u4e00-\u9fa5]/g)||[]).length;
 assert.ok(han<=30,`后端人格里有 ${han} 个汉字——应当英文`);
 process.stdout.write(`     后端人格 ${prompt.length} 字符 / 预算 ${BUDGET.backendPromptChars}\n`);
});

check('插件装配真的量到了东西（工具和提示词段都不是 0）',()=>{
 assert.ok(frontend.length>0,'前端工具 0 个：装配没量到任何插件工具，下面的预算断言会变成空跑');
 assert.ok(backend.length>0,'后端工具 0 个：同上');
 assert.ok(sections.length>0,'提示词段 0 段：没有插件注册段时，"单段/合计"预算是空跑（见源码检查那条）');
});

check('工具与提示词段的归属能在 host.list() 里对账（说明这些数字来自真插件）',()=>{
 assert.ok(pluginRows.length>0,'host.list() 是空的——插件宿主没装配起来');
 const orphans=[...frontend,...backend].map(tool=>tool.name).filter(name=>!ownerOf.has(name));
 assert.deepEqual(orphans,[],`这些工具追不到任何插件：${orphans.join('、')}`);
 for(const row of sections){
  assert.ok(pluginRows.some(item=>item.id===row.plugin),`提示词段追不到插件：${row.plugin}`);
 }
 const declared=pluginRows.filter(row=>row.tools.length>0);
 assert.ok(declared.length>0,'没有任何插件自报工具——那就没有"来自真插件"可言');
 process.stdout.write(`     自报工具的插件：${declared.map(row=>`${row.id}×${row.tools.length}`).join('、')}\n`);
});

check('「内置插件不注册提示词段」是事实，不是装配失败（源码里没有内置插件调 registerPromptSection）',()=>{
 const hits=[];
 const base=join(root,'plugins');
 for(const entry of readdirSync(base,{withFileTypes:true}).filter(item=>item.isDirectory())){
  for(const file of readdirSync(join(base,entry.name)).filter(name=>name.endsWith('.mjs'))){
   if(readFileSync(join(base,entry.name,file),'utf8').includes('registerPromptSection')){
    hits.push(`${entry.name}/${file}`);
   }
  }
 }
 assert.deepEqual(hits,[],`内置插件开始注册提示词段了：${hits.join('、')}（那这条检查和 README 的段数都要跟着改）`);
});

check(`每个插件提示词段 ≤ ${BUDGET.sectionChars} 字符`,()=>{
 for(const row of sections){
  assert.ok(row.text.length<=BUDGET.sectionChars,`${row.plugin} 的段 ${row.text.length} 字符`);
 }
});

check(`插件提示词段合计 ≤ ${BUDGET.sectionsTotal} 字符`,()=>{
 const total=sections.reduce((sum,row)=>sum+row.text.length,0);
 assert.ok(total<=BUDGET.sectionsTotal,`合计 ${total} 字符`);
});

check(`每个工具描述 ≤ ${BUDGET.toolDescription} 字符`,()=>{
 for(const tool of [...frontend,...backend]){
  assert.ok(tool.description.length<=BUDGET.toolDescription,`${tool.name}: ${tool.description.length} 字符`);
 }
});

check(`单个工具 schema ≤ ${BUDGET.toolSchema} 字符`,()=>{
 for(const tool of [...frontend,...backend]){
  assert.ok(schemaChars(tool)<=BUDGET.toolSchema,`${tool.name}: ${schemaChars(tool)} 字符`);
 }
});

check('工具名合法、required 都在 properties 里',()=>{
 for(const tool of [...frontend,...backend]){
  assert.ok(/^[a-z][a-z0-9_]{2,40}$/.test(tool.name),`名字不合法：${tool.name}`);
  assert.equal(tool.parameters.type,'object',`${tool.name} 的 parameters.type 必须是 object`);
  for(const key of tool.parameters.required||[]){
   assert.ok(Object.prototype.hasOwnProperty.call(tool.parameters.properties||{},key),`${tool.name} 的 required 里有未声明的参数：${key}`);
  }
 }
});

check('同一侧的工具名不重复（不许一个名字两套实现）',()=>{
 for(const [scope,list] of [['frontend',frontend],['backend',backend]]){
  const seen=new Set();
  for(const tool of list){
   assert.ok(!seen.has(tool.name),`${scope} 侧工具名重复：${tool.name}`);
   seen.add(tool.name);
  }
 }
});

check(`插件工具 schema 合计 ≤ ${BUDGET.pluginToolsTotal} 字符`,()=>{
 const total=frontend.reduce((sum,tool)=>sum+schemaChars(tool),0);
 assert.ok(frontend.length>0,'前端工具 0 个，这条合计没有意义');
 assert.ok(total<=BUDGET.pluginToolsTotal,`前端合计 ${total} 字符（比预算多 ${total-BUDGET.pluginToolsTotal}）`);
});

await host.stopAll();
knowledge.close();
rmSync(home,{recursive:true,force:true});
rmSync(defaultHome,{recursive:true,force:true});

if(fail.length){
 process.stdout.write(`\nshen2 prompt budget tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 prompt budget tests: OK\n');
