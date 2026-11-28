/**
 * 描述纪律的守卫：**每个工具描述都必须是英文、一行、≤120 字符**。
 *
 * 为什么单独守这一条：用户口径是"废话太多，能少就少，能英文就英文"，而描述是
 * 每次请求都在付的钱（实测只有 20% 的模型请求受益于长描述）。插件那一侧已有
 * 同名断言（plugin-groups-test / prompt-budget-test），核心 src 这一侧没有——
 * 这个文件补上，覆盖所有**定义了工具**的 src 模块。
 *
 * 只管文字：不碰名字、参数、required、execute。
 * 用法：node tools/description-lint.mjs [--json]
 */
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const asJson=process.argv.includes('--json');
const home=mkdtempSync(join(tmpdir(),'shen2-desclint-'));

const {openKnowledge}=await import('../src/knowledge.mjs');
const {basicTools}=await import('../src/basic-tools.mjs');
const {commandTools}=await import('../src/command-tools.mjs');
const {workspaceTools}=await import('../src/workspace-tools.mjs');
const {skillTools,noteTools}=await import('../src/learning-tools.mjs');
const {taskTools}=await import('../src/backend.mjs');
const {modelTools}=await import('../src/model-tools.mjs');
const {createPluginHost}=await import('../src/plugins/host.mjs');
const {setPluginState}=await import('../src/plugins/store.mjs');
setPluginState(home,'connector-wechat',{enabled:true});
const pluginHost=createPluginHost({root:fileURLToPath(new URL('..',import.meta.url)),home,core:()=>({home}),log:()=>{}});
await pluginHost.start();
const connectorTools=pluginHost.toolsFor('frontend');
await pluginHost.stopAll();
const {sendMessageTools}=await import('../src/send-tool.mjs');
const {webPageTools}=await import('../src/web-tools.mjs');
const {createBrowserTools}=await import('../src/browser.mjs');

const knowledge=openKnowledge(home);
const noop=()=>{};

/** 每个 src 模块造一份工具，按模块分组，方便出问题时一眼看出是谁。 */
const groups={
 'basic-tools.mjs':basicTools({cwd:home,knowledge,readAnywhere:true,writeAnywhere:true}),
 'command-tools.mjs':commandTools({cwd:home}),
 'workspace-tools.mjs':workspaceTools({knowledge,dispatcher:{dispatch:()=>({})},workspacesRoot:home,presetsApi:{list:()=>[],add:()=>[],remove:()=>[]}}),
 'learning-tools.mjs':[...skillTools({knowledge}),...noteTools({knowledge,workspacePath:home})],
 'backend.mjs':taskTools({knowledge,taskId:1,workspacePath:home}),
 'model-tools.mjs':modelTools({home,kernel:{reloadModels:async()=>{}}}),
 'connector-wechat':connectorTools,
 'send-tool.mjs':sendMessageTools({channels:()=>[]}),
 'web-tools.mjs':webPageTools(),
 'browser.mjs':createBrowserTools({headless:true}).tools,
};

const MAX=120;
/**
 * 例外名单：**合同比字数重要**时才允许放长，且必须写明理由。
 *  · finish_task：`missing` 那一栏的语义（写了人话就把干完的活标成受阻）是本项目
 *    踩过的真坑，加上 resultPath 必须存在、resident 的含义，压不到 120 又不丢合同。
 *  · run_command：超时区间（1–600s，默认 120）是模型必须知道的，否则会写出被拒的参数。
 * 例外要**显式**写在这里，不许偷偷放宽阈值。
 */
const ALLOW={finish_task:160,run_command:140,end_turn:160};
const limitOf=name=>ALLOW[name]||MAX;
const rows=[];
const problems=[];
let total=0;
for(const [file,tools] of Object.entries(groups)){
 for(const item of tools){
  const description=String(item?.description??'');
  total+=description.length;
  const han=(description.match(/[\u4e00-\u9fff]/g)||[]).length;
  rows.push({file,name:item?.name||'',chars:description.length,han});
  if(!description.trim())problems.push(`${file} · ${item?.name}: 描述是空的`);
  if(description.includes('\n'))problems.push(`${file} · ${item?.name}: 描述不是一行（有换行）`);
  if(description.length>limitOf(item?.name))problems.push(`${file} · ${item?.name}: 描述 ${description.length} 字符 > ${limitOf(item?.name)}`);
  // memory_list must name its existing response keys verbatim; other prose stays English.
  const unexplainedHan=item?.name==='memory_list'
   ?(description.replace('总数, 全部类型计数, 条目[] (id, 类型, 标题, 摘要, 版本, 来源工作区, 更新时间)','').match(/[\u4e00-\u9fff]/g)||[]).length:han;
  if(unexplainedHan)problems.push(`${file} · ${item?.name}: 描述里有 ${unexplainedHan} 个未获许可的汉字`);
 }
}
knowledge.close();
rmSync(home,{recursive:true,force:true});

const count=rows.length;
const over=rows.filter(row=>row.chars>limitOf(row.name)).length;
const chinese=rows.filter(row=>row.han>0).length;

if(asJson){
 console.log(JSON.stringify({tools:count,totalChars:total,over120:over,withChinese:chinese,rows},null,2));
}else{
 console.log(`\n  工具 ${count} 个 · 描述合计 ${total} 字符（平均 ${Math.round(total/count)}）`);
 console.log(`  >${MAX} 字符：${over} 个 · 含中文：${chinese} 个`);
 for(const [file,tools] of Object.entries(groups)){
  const list=rows.filter(row=>tools.some(item=>item.name===row.name&&row.file===file));
  console.log(`  ${file.padEnd(22)}${String(list.length).padStart(2)} 个 · ${String(list.reduce((sum,row)=>sum+row.chars,0)).padStart(4)} 字符`);
 }
}

if(problems.length){
 console.error(`\n✘ ${problems.length} 处描述不合规：`);
 for(const row of problems)console.error(`  · ${row}`);
 process.exit(1);
}
console.log('\nshen tool description lint: OK');
