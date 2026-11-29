import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge} from '../src/knowledge.mjs';
import {buildFrontendTools} from '../src/frontend-tools.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {createPluginHost} from '../src/plugins/host.mjs';

/** 从真实定义里生成前后端功能清单（不手写，避免对不上）。 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-inv-'));
const knowledge=openKnowledge(home);
const noop=()=>{};
knowledge.addWorkspace({id:'inv',name:'示例',path:home});

const windows=detectWindowsMcp();

// ★ 插件工具必须一起算：联网/办公/读图/交付/浏览器/模型管理/微信都搬进了插件，
//   只列核心清单会漏掉一大半（这份清单的第一要求就是"和运行时一致"）。
const host=createPluginHost({root:join(here,'..'),home,core:()=>({home,knowledge,config:{}}),log:()=>{}});
await host.start();
const pluginFront=host.toolsFor('frontend',{cwd:home});
const pluginBack=host.toolsFor('backend',{cwd:home,workspace:home});

// 前端清单**不再手抄**：调运行时同一个构造函数（src/frontend-tools.mjs），
// 否则加工具时清单会漏（之前就因为手抄漏掉 officeTools，数字对不上）。
const front=[...buildFrontendTools({
 knowledge,home,cwd:home,
 hasWebSearch:()=>false,
 kernel:{reloadModels:noop},
 dispatcher:{dispatch:()=>({})},
 workspacesRoot:home,
 cancelTask:noop,
}),...pluginFront];
// 内置 Windows 组件提供的工具（真的挂上时以 mcp__windows__ 前缀出现在模型手里）
let windowsTools=[];
if(windows){
 try{
  const {spawn}=await import('node:child_process');
  const child=spawn(windows.command,windows.args,{cwd:windows.cwd,env:{...process.env,...(windows.env||{})},stdio:['pipe','pipe','ignore'],windowsHide:true});
  let buffer='';const pending=new Map();
  child.stdout.on('data',chunk=>{
   buffer+=chunk;let index;
   while((index=buffer.indexOf('\n'))>=0){
    const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
    if(!line)continue;
    let message;try{message=JSON.parse(line);}catch{continue;}
    if(message.id!==undefined&&pending.has(message.id)){pending.get(message.id)(message.result);pending.delete(message.id);}
   }
  });
  const call=(id,method,params)=>new Promise(resolve=>{
   child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
   pending.set(id,resolve);
   setTimeout(()=>resolve(null),30000).unref?.();
  });
  await call(1,'initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'shen',version:'1'}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized',params:{}})+'\n');
  const list=await call(2,'tools/list',{});
  windowsTools=(list?.tools||[]).map(item=>({name:`mcp__windows__${item.name}`,description:item.description||''}));
  try{child.kill();}catch{}
 }catch{windowsTools=[];}
}
const back=[...backendTools({workspace:knowledge.listWorkspaces()[0],knowledge,taskId:1,home,hasWebSearch:false}),...pluginBack];

const describe=tool=>String(tool.description||'').split(/[。；\n]|\.\s/)[0].slice(0,60);
const fmt=list=>list.map(tool=>`| \`${tool.name}\` | ${describe(tool)} |`).join('\n');
const out=[
 '# 深 · 功能清单（从真实工具定义生成）','',
 `生成时间：${new Date().toISOString()}`,
 `前端工具 ${front.length} 个（核心 ${front.length-pluginFront.length} + 插件 ${pluginFront.length}）；后端工具 ${back.length} 个（核心 ${back.length-pluginBack.length} + 插件 ${pluginBack.length}）` + (windowsTools.length?`；另加内置 Windows 组件 ${windowsTools.length} 个（工具名带 mcp__windows__ 前缀，前端后端都有）`:''),
 '',
 `插件（${host.list().filter(row=>row.state==='ready').length}/${host.list().length} 就绪）：` + host.list().map(row=>`${row.id}(${row.state})`).join('、'),
 '',
 '> 这份清单是按**当前环境实际挂载什么**生成的，不是设计意图。',
 windows
  ?(windowsTools.length
    ?'> 内置 Windows 组件可用，所以前端**不带**精简浏览器工具（`browser_open/text/…`）——浏览器操控走 `mcp__windows__browser_*`。'
    :'> 内置 Windows 组件已探测到，但这次**没取到它的工具列表**（子进程没起来）。跑 `node tools/windows-mcp-test.mjs` 可验证它到底能不能用。')
  :'> 内置 Windows 组件不可用，所以前端挂着自带的精简浏览器工具。',
 '',
 '## 前端（和你对话的那个）','','| 工具 | 作用 |','|---|---|',fmt(front),'',
 ...(windowsTools.length?['## 内置 Windows 组件（前端与后端都有）','','| 工具 | 作用 |','|---|---|',fmt(windowsTools),'']:[]),
 '## 后端（工作区里干活的）','','| 工具 | 作用 |','|---|---|',fmt(back),'',
 '## 分工',
 '- **缓存前缀**：两边的技能正文、用户记忆、知识索引都在稳定前缀里（技能很少变 → 吃缓存命中）；后端人格不含本次目标，目标走用户那一轮，所以同一工作区反复派活前缀逐字一致。',
 '- **前端只保留"看"后端技能**：`skill_list(workspace=…)` 可按工作区列出后端产出的技能；写技能由后端在自己工作区里做，会记下来源工作区。',
 '- **调研能力只给后端**：`web_search` + `web_search_batch`（批量多组）；前端只留单次小搜索。',
 '- **批量搜索不给前端**：前端要铺开多个方向就直接派活给后端。',
 '- **文件边界**：前端可读当前工作区 + 已登记工作区，但**只写当前工作区**（已登记工作区是后端地盘，只读）；后端只能动自己那一个工作区。',
 '- **项目必读**：后端自己的工作记忆，前端**只读**（避免 last-writer-wins 互相覆盖）。',
].join('\n');
writeFileSync(join(here,'..','功能清单.md'),out,'utf8');
console.log(out);
// ★ 必须收尾：插件宿主会起**外接进程插件**（外接进程型插件），
//   不停它们，这个脚本跑完也不会退出（事件循环被吊住）——踩过一次。
await host.stopAll();
knowledge.close();
