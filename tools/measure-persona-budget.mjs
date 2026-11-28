/**
 * 量具：真实人格到底占多少字符、超预算多少、超在哪几块（B3）。
 *
 * ★ 为什么需要它：`tools/prompt-budget-test.mjs` 量的是**内置默认人格**（它在临时 home 里开库，
 *   `ensurePersonaFiles()` 只写默认文件），而本机用户改过的 `~/.shen2/persona/*.md` 根本不在那条路上 ——
 *   于是"默认 1,197 字符贴 1,200 预算"常年常绿，真实人格早就超了也没人知道。这个工具专门量真实的那份。
 *
 * 纪律：
 *   · **只看数字，不做决策**：不改预算常量、不改人格文件、不写任何会让 npm test 变红的断言；
 *   · **只读**：人格文件只做"复制到临时 home"，原件一个字节都不动；
 *   · 预算数字**从 prompt-budget-test.mjs 里读**，固定行为条数**从 knowledge.mjs 里数** ——
 *     不在这个文件里抄第二份（抄了就迟早两个真相）。
 *
 * 用法：node tools/measure-persona-budget.mjs
 */
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPluginHost} from '../src/plugins/host.mjs';
import {openKnowledge,stablePrompt,backendStablePrompt} from '../src/knowledge.mjs';
import {seedPersona,realPersonaDir,enableBuiltinToolPlugins,installBudgetFixtures} from './_budget-assembly.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const pad=(text,width)=>String(text).padStart(width);

/** 预算数字只有一个来源：prompt-budget-test.mjs。读不到就直接报错，不许猜。 */
function readBudgets(){
 const code=readFileSync(join(here,'prompt-budget-test.mjs'),'utf8');
 const pick=name=>{
  const match=code.match(new RegExp(`${name}\\s*:\\s*(\\d+)`));
  if(!match)throw new Error(`prompt-budget-test.mjs 里找不到 ${name} 的预算值`);
  return Number(match[1]);
 };
 return {frontend:pick('promptChars'),backend:pick('backendPromptChars'),
  section:pick('sectionChars'),sectionsTotal:pick('sectionsTotal')};
}

/** 代码里固定行为有几条（数数组里以引号开头的行；不猜、不抄）。 */
function countFixedEntries(name){
 const code=readFileSync(join(root,'src','knowledge.mjs'),'utf8');
 const start=code.indexOf(`const ${name}=[`);
 if(start<0)throw new Error(`knowledge.mjs 里找不到 ${name}`);
 const end=code.indexOf('\n];',start);
 if(end<0)throw new Error(`${name} 的数组结尾找不到`);
 return code.slice(start,end).split('\n').filter(line=>/^\s*'/.test(line)).length;
}


/**
 * 前端稳定前缀（stablePrompt）逐块拆账。
 * 组成见 src/knowledge.mjs：身份 + 纪律 + FRONTEND_FIXED 每条 + 记忆 + 技能指路 + 知识索引，
 * 用 '\n\n' join。固定行为那几条没导出 → 用**残差法**算它（总数 − 已知块 − 分节符）。
 */
function measureFrontend(home,fixedCount){
 const knowledge=openKnowledge(home);
 const prompt=stablePrompt(knowledge);
 const identity=knowledge.readPersona('identity');
 const discipline=knowledge.readPersona('discipline');
 const memory=knowledge.userMemory();
 const index=knowledge.index();
 const skillLine=(prompt.match(/^Skills: .*(?=\n|$)/m)||[''])[0];
 const memoryChars=memory.length?`Known user memory:\n${memory.map(x=>`${x.title}：${x.summary}`).join('\n')}`.length:0;
 const indexChars=index.length?`Knowledge index (read the body with memory_get):\n${index.map(x=>`#${x.id} ${x.title}｜${x.summary}`).join('\n')}`.length:0;
 const blocks=2+fixedCount+(memoryChars?1:0)+(skillLine.length?1:0)+(indexChars?1:0);
 const separators=2*(blocks-1);
 const knownChars=identity.length+discipline.length+skillLine.length+memoryChars+indexChars;
 const fixedChars=prompt.length-knownChars-separators;
 knowledge.close();
 return {total:prompt.length,identity:identity.length,discipline:discipline.length,
  skill:skillLine.length,memory:memoryChars,index:indexChars,fixed:fixedChars,
  blocks,separators,fixedCount};
}

/** 后端稳定前缀（backendStablePrompt）同样的拆法：身份行 + BACKEND_FIXED + 记忆 + 技能指路 + 知识索引。 */
function measureBackend(home,fixedCount){
 const knowledge=openKnowledge(home);
 let workspace=knowledge.listWorkspaces().find(row=>row.id==='measure-persona');
 if(!workspace)workspace=knowledge.addWorkspace({id:'measure-persona',name:'量具临时工作区',path:home});
 const prompt=backendStablePrompt({workspace,knowledge});
 const memory=knowledge.userMemory();
 const index=knowledge.index();
 const skillLine=(prompt.match(/^Skills: .*(?=\n|$)/m)||[''])[0];
 const identityLine=(prompt.match(/^You are the backend of .*(?=\n|$)/m)||[''])[0];
 const memoryChars=memory.length?`Long-term memory you may use:\n${memory.map(x=>`${x.title}：${x.summary}`).join('\n')}`.length:0;
 const indexChars=index.length?`Knowledge index (read the body with memory_get):\n${index.map(x=>`#${x.id} ${x.title}｜${x.summary}`).join('\n')}`.length:0;
 const blocks=1+fixedCount+(memoryChars?1:0)+(skillLine.length?1:0)+(indexChars?1:0);
 const separators=2*(blocks-1);
 const knownChars=identityLine.length+skillLine.length+memoryChars+indexChars;
 knowledge.close();
 return {total:prompt.length,identityLine:identityLine.length,skill:skillLine.length,
  memory:memoryChars,index:indexChars,fixed:prompt.length-knownChars-separators,
  blocks,separators,fixedCount};
}

const budgets=readBudgets();
const frontendFixedCount=countFixedEntries('FRONTEND_FIXED');
const backendFixedCount=countFixedEntries('BACKEND_FIXED');
const realDir=realPersonaDir();

process.stdout.write('\n=== 人格预算实测（真实文件，只读复制）===\n');
process.stdout.write(`  预算来源：tools/prompt-budget-test.mjs → 前端 ≤ ${budgets.frontend} 字符 · 后端 ≤ ${budgets.backend} 字符\n`);
process.stdout.write(`  固定行为条数：FRONTEND_FIXED ${frontendFixedCount} 条 · BACKEND_FIXED ${backendFixedCount} 条（数自 src/knowledge.mjs）\n`);
process.stdout.write(`  真实人格目录：${realDir}\n`);

// ① 真实人格（复制到临时 home）
const realHome=mkdtempSync(join(tmpdir(),'shen2-persona-real-'));
const copied=seedPersona(realHome,realDir).rows;
if(!copied.some(row=>row.copied)){
 process.stdout.write('  ⚠ 本机没有 ~/.shen2/persona/*.md：下面量到的就是内置默认值（等于 prompt-budget-test 的口径）\n');
}
for(const row of copied){
 process.stdout.write(`  ${row.name}.md：${row.copied?`${row.chars} 字符 / ${row.bytes} 字节 ← ${row.from}`:'（没有这个文件，用内置默认）'}\n`);
}
process.stdout.write('  （文件字符数按原样数；进提示词时首尾空白会被 readPersona 修掉，所以表里可能差 1~2 个字符）\n');
const real=measureFrontend(realHome,frontendFixedCount);

// ② 内置默认人格（对照：确认量具本身没算错 —— 这个数应当等于 prompt-budget-test 印的那个）
const defaultHome=mkdtempSync(join(tmpdir(),'shen2-persona-default-'));
const base=measureFrontend(defaultHome,frontendFixedCount);

const rows=[
 ['人格 identity（~/\.shen2/persona/identity.md）','identity',base.identity,real.identity],
 ['人格 discipline（~/\.shen2/persona/discipline.md）','discipline',base.discipline,real.discipline],
 [`代码固定行为（FRONTEND_FIXED ${frontendFixedCount} 条，残差法）`,'fixed',base.fixed,real.fixed],
 ['常驻记忆（user memory）','memory',base.memory,real.memory],
 ['技能指路一行','skill',base.skill,real.skill],
 ['知识索引','index',base.index,real.index],
];
process.stdout.write('\n  前端稳定前缀（stablePrompt）逐块对比：\n');
process.stdout.write(`    ${'块'.padEnd(48)}${pad('内置默认',10)}${pad('真实人格',10)}${pad('差',10)}\n`);
for(const [label,,baseChars,realChars] of rows){
 const delta=realChars-baseChars;
 process.stdout.write(`    ${label.padEnd(48)}${pad(baseChars,10)}${pad(realChars,10)}${pad(delta>0?`+${delta}`:delta,10)}\n`);
}
process.stdout.write(`    ${'合计（join 之后，含分节符）'.padEnd(48)}${pad(base.total,10)}${pad(real.total,10)}${pad(real.total-base.total>0?`+${real.total-base.total}`:real.total-base.total,10)}\n`);
process.stdout.write(`    （块数 ${base.blocks} / ${real.blocks}，分节符 ${base.separators} / ${real.separators}：每两段之间 2 个换行）\n`);

const over=real.total-budgets.frontend;
process.stdout.write(`\n  前端：真实 ${real.total} 字符 / 预算 ${budgets.frontend} → ${over>0?`超了 ${over} 字符`:`还剩 ${-over} 字符`}\n`);
process.stdout.write(`  对照：内置默认 ${base.total} 字符（${base.total<=budgets.frontend?'在预算内':'也超了'}）—— 这一行是量具自检：\n`);
process.stdout.write('        prompt-budget-test.mjs 印的"核心提示词"就是它，两个数不一致说明量具口径跑偏了。\n');
if(over>0){
 const contributions=rows.map(([label,,baseChars,realChars])=>({label,delta:realChars-baseChars}))
  .filter(row=>row.delta>0).sort((a,b)=>b.delta-a.delta);
 process.stdout.write(`  超出的 ${over} 字符从哪来（按块的差值排）：\n`);
 for(const row of contributions)process.stdout.write(`    +${row.delta}  ${row.label}\n`);
}else{
 process.stdout.write('  没有超出，所以没有"超出段落"可列。\n');
}

// ③ 后端稳定前缀
const realBackend=measureBackend(realHome,backendFixedCount);
const baseBackend=measureBackend(defaultHome,backendFixedCount);
const backendOver=realBackend.total-budgets.backend;
process.stdout.write(`\n  后端稳定前缀（backendStablePrompt）：真实 ${realBackend.total} 字符 / 预算 ${budgets.backend} → ${backendOver>0?`超了 ${backendOver} 字符`:`还剩 ${-backendOver} 字符`}\n`);
process.stdout.write(`    其中：身份行 ${realBackend.identityLine} · 固定行为（${backendFixedCount} 条，残差法）${realBackend.fixed} · 记忆 ${realBackend.memory} · 技能指路 ${realBackend.skill} · 知识索引 ${realBackend.index} · 分节符 ${realBackend.separators}\n`);
process.stdout.write(`    对照：内置默认 ${baseBackend.total} 字符（差 ${realBackend.total-baseBackend.total>0?`+${realBackend.total-baseBackend.total}`:realBackend.total-baseBackend.total}）\n`);

// ④ 插件提示词段（**不在** 1,200 那笔预算里，另算：单段 ≤ sectionChars、合计 ≤ sectionsTotal）
// 装配口径必须和 tools/prompt-budget-test.mjs 一样，否则两边印的数对不上：
// 临时 home 的 plugins.json 是空的 → 会注册工具的内置插件全落到 disabled（上一轮"0 个"的真原因），
// 再装一个会注册提示词段的 hello 夹具（产品里没有任何内置插件注册段）。
enableBuiltinToolPlugins(realHome);
installBudgetFixtures(realHome);
const knowledge=openKnowledge(realHome);
const bus={on:()=>()=>{},emit(){}};
const host=createPluginHost({root,home:realHome,core:()=>({home:realHome,bus,knowledge,config:{}}),log:()=>{}});
try{
 await host.start();
 const perScope=[['frontend',host.promptSectionsFor('frontend')],['backend',host.promptSectionsFor('backend')]];
 // scope:'both' 的段两侧都会返回 → 去重后算合计（同一段算两遍会把预算算虚）
 const sections=[...new Map(perScope.flatMap(([,rows])=>rows).map(row=>[`${row.plugin}\u0000${row.text}`,row])).values()];
 const totalChars=sections.reduce((sum,row)=>sum+row.text.length,0);
 // 工具：进模型上下文的另一大块（MCP 那 32 个由 mcp-slim-test / probe-real-mcp-size 另量）
 const schemaChars=tool=>JSON.stringify(tool.parameters||{}).length;
 const frontTools=host.toolsFor('frontend',{cwd:realHome});
 const backTools=host.toolsFor('backend',{cwd:realHome,workspace:realHome});
 const frontSchema=frontTools.reduce((sum,tool)=>sum+schemaChars(tool),0);
 const backSchema=backTools.reduce((sum,tool)=>sum+schemaChars(tool),0);
 process.stdout.write(`\n  插件工具：前端 ${frontTools.length} 个 / schema ${frontSchema} 字符（≈${Math.round(frontSchema/4)} token）· 后端 ${backTools.length} 个 / schema ${backSchema} 字符（≈${Math.round(backSchema/4)} token）\n`);
 const heaviest=[...sections].sort((a,b)=>b.text.length-a.text.length).slice(0,5);
 process.stdout.write(`\n  插件提示词段（另一笔预算：单段 ≤ ${budgets.section}、合计 ≤ ${budgets.sectionsTotal}）：${sections.length} 段 / ${totalChars} 字符\n`);
 for(const row of heaviest)process.stdout.write(`    ${pad(row.text.length,6)}  ${row.plugin}\n`);
 for(const row of host.list()){
  if(!row.tools.length)continue;
  process.stdout.write(`    ${row.id}：${row.state}，${row.tools.length} 个工具\n`);
 }
 if(!sections.length){
  process.stdout.write('     ⚠ 0 段是**真值**：产品里没有任何内置插件注册提示词段（`registerPromptSection` 只出现在宿主\n');
  process.stdout.write('        和 tools/fixtures/plugins/hello 这个夹具里）。夹具没装上就量不到段，别当成装配失败。\n');
 }
}catch(error){
 process.stdout.write(`\n  ⚠ 插件提示词段量不到：${error.message}\n`);
}finally{
 try{await host.stopAll?.();}catch{}
 knowledge.close();
}

process.stdout.write('\n  结论只给数字，不做决定：超预算怎么处理（砍人格 / 抬预算 / 拆段）由用户定。\n\n');
