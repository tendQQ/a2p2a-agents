/**
 * 工具分组回归测试（**折回核心之后**的口径）。
 *
 * 背景（用户口径 2026-10-17）：
 *   · 「你拆太散了」→ 联网 / 读图 / 办公文件 / 模型管理 **折回核心**（见 src/builtin-tools.mjs）；
 *   · 交付工具**整套删掉**（"不要那套乱七八糟的技能，我之后要放 002、004 怎么办"）；
 *   · 示例插件搬去 tools/fixtures（这里用 hello/connector-demo 夹具）。
 * 所以这份测试现在管两件事：
 *   (a) **核心**里那几组的清单与 scope 对不对（批量搜索只给后端、模型管理只给前端…）
 *   (b) 还留在插件里的那些（桌面 MCP / 用户 MCP / 精简浏览器）行为不变
 *
 * ★ 纪律：一侧一个工具名只能出现一次；描述英文一行 ≤120；schema 合法。
 * 宿主与 src 一律不改，只断言它们现在的行为。
 */
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createPluginHost} from '../src/plugins/host.mjs';
import {setPluginState} from '../src/plugins/store.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {buildFrontendTools} from '../src/frontend-tools.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {installFixturePlugins} from './fixture-plugins.mjs';

const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}
async function checkAsync(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const home=mkdtempSync(join(tmpdir(),'shen2-groups-home-'));
// 示例插件不再放在产品 plugins/ 里：夹具装进**这个临时 home 的 plugins/**（与用户手写插件同一条发现路径）
installFixturePlugins(home,['hello','connector-demo']);

// DSH 自己的 schema 校验器（有就再用它过一遍，那才是模型接口真正会做的检查；没有就只做手工检查）
let assertObjectJsonSchema=null;
try{
 const {createRequire}=await import('node:module');
 const {pathToFileURL}=await import('node:url');
 const anchor=process.env.SHEN_DSH_ANCHOR||join(ROOT,'node_modules','@deepseek-ai','dsh','package.json');
 const require=createRequire(anchor);
 const dshTools=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tools')).href);
 if(typeof dshTools.assertObjectJsonSchema==='function')assertObjectJsonSchema=dshTools.assertObjectJsonSchema;
}catch{/* 找不到就不做强校验，不假装成功 */}

// 用户配置：**两种传输都要能登记**（stdio 与 streamable-http；早先这里把 http 跳过是过期的自我限制）
writeFileSync(join(home,'mcp.json'),JSON.stringify([
 {serverName:'files',transport:'stdio',command:process.execPath,args:['server.mjs']},
 {serverName:'remote-http',transport:'streamable-http',url:'http://127.0.0.1:9/mcp'},
],null,2),'utf8');
// tools-browser 清单里 defaultEnabled=false：这里显式打开，测的就是启用后的样子
// （mcp-servers 现在默认开，这里不用再开）
setPluginState(home,'tools-browser',{enabled:true});

const knowledge=openKnowledge(home);
const bus=createBus();
const logs=[];
const core={
 home,bus,knowledge,
 models:{list:()=>[],resolve:()=>null,frontend:'',backend:''},
 submit:async()=>{},cancel(){},
 tasks:{list:()=>[],get:()=>null,dispatch:()=>null},
 plugins:null,version:'test',
};
const host=createPluginHost({root:ROOT,home,core:()=>core,log:(level,message)=>logs.push(`${level} ${message}`)});

await host.start();
const rows=()=>Object.fromEntries(host.list().map(row=>[row.id,row]));
const desktop=detectWindowsMcp();

const BROWSER=['browser_open','browser_text','browser_click','browser_type','browser_eval','browser_screenshot','browser_close'];
// 折回核心的两组
const WEB=['web_search','web_open','web_fetch_follow'];
const BATCH='web_search_batch';
const MODELS=['model_list','model_add','model_update','model_remove','model_use'];

/** 还留在插件里的（示例插件已搬走，这里只测"插件"这一层） */
const EXPECT={
 // 桌面 MCP 在场 → 按冲突规则 0 个工具（下面还有一条 force 强开的用例）
 'tools-browser':{frontend:desktop?[]:BROWSER,backend:[]},
 'mcp-desktop':{frontend:[],backend:[]},
 'mcp-servers':{frontend:[],backend:[]},
};

process.stdout.write(`（内置桌面 MCP：${desktop?`有（${desktop.source}）`:'没有'}；平台 ${process.platform}）\n`);

// ── 1. 插件的装配状态 ───────────────────────────────────────────────────────
await checkAsync('还留在插件里的都被发现并装配到期望状态',async()=>{
 for(const id of Object.keys(EXPECT)){
  const row=rows()[id];
  assert.ok(row,`没发现插件 ${id}（目录或清单有问题？doctor：${JSON.stringify(host.doctor().filter(item=>String(item.what).includes(id)))}）`);
  const want=id==='mcp-desktop'?(desktop?'ready':'broken'):'ready';
  assert.equal(row.state,want,`${id} 的状态是 ${row.state}（期望 ${want}）：${row.detail}`);
 }
});

// ── 2. 插件工具清单与 scope ─────────────────────────────────────────────────
await checkAsync('插件工具清单与前后端可见性都在预期内',async()=>{
 const front=new Set(host.toolsFor('frontend').map(tool=>tool.name));
 const back=new Set(host.toolsFor('backend').map(tool=>tool.name));
 for(const [id,expect] of Object.entries(EXPECT)){
  const registered=rows()[id].tools;
  const wanted=[...new Set([...expect.frontend,...expect.backend])].sort();
  assert.deepEqual([...registered].sort(),wanted,
   `${id} 登记的工具是 [${registered.join(',')}]，期望 [${wanted.join(',')}]`);
  for(const name of registered){
   assert.equal(front.has(name),expect.frontend.includes(name),`${name} 是否该给前端不对（插件 ${id}）`);
   assert.equal(back.has(name),expect.backend.includes(name),`${name} 是否该给后端不对（插件 ${id}）`);
  }
 }
 assert.ok(front.has('hello_greet')||!rows().hello,'宿主里别的插件不受影响');
});

// ── 3. 折回核心的两组：清单 / scope / 预算 ─────────────────────────────────
const noop=()=>{};
const coreFront=buildFrontendTools({knowledge,home,cwd:home,hasWebSearch:()=>false,
 kernel:null,dispatcher:{dispatch:()=>({})},workspacesRoot:home,cancelTask:noop});
const probeWs=knowledge.addWorkspace({id:'probe-ws',name:'探针工作区',path:join(home,'probe-ws')});
const coreBack=backendTools({workspace:probeWs,knowledge,taskId:1,hasWebSearch:false});

/** 逐条工具做合规检查（schema 合法 + 描述英文一行 ≤120 + 有 execute）。 */
function assertToolSpec(spec,who){
 const parameters=spec.parameters;
 assert.equal(parameters?.type,'object',`${who}: parameters.type 必须是 object`);
 assert.ok(parameters.properties&&typeof parameters.properties==='object'&&!Array.isArray(parameters.properties),
  `${who}: properties 必须是对象`);
 assert.ok(Array.isArray(parameters.required),`${who}: required 必须是数组，实际 ${JSON.stringify(parameters.required)}`);
 for(const key of parameters.required){
  assert.equal(typeof key,'string',`${who}: required 里必须是字符串`);
  assert.ok(Object.prototype.hasOwnProperty.call(parameters.properties,key),`${who}: required 里的 ${key} 没在 properties 里声明`);
 }
 const description=spec.description;
 assert.equal(typeof description,'string',`${who}: 描述必须是字符串`);
 assert.ok(description.trim().length>0,`${who}: 描述不能为空`);
 assert.ok(description.length<=120,`${who}: 描述太长（${description.length} > 120）：${description}`);
 assert.ok(!description.includes('\n'),`${who}: 描述必须只有一行`);
 assert.ok(!/[\u4e00-\u9fff]/.test(description),`${who}: 描述必须是英文，实际：${description}`);
 assert.equal(typeof spec.execute,'function',`${who}: 缺 execute`);
 if(assertObjectJsonSchema){
  try{assertObjectJsonSchema(parameters);}
  catch(error){assert.fail(`${who}: DSH 校验器判定 schema 不合法 —— ${error.message}`);}
 }
}

await checkAsync('核心·联网：基础三个两侧都有，批量搜索**只给后端**',async()=>{
 const front=coreFront.map(tool=>tool.name);
 const back=coreBack.map(tool=>tool.name);
 for(const name of WEB){
  assert.ok(front.includes(name),`前端没有 ${name}`);
  assert.ok(back.includes(name),`后端没有 ${name}`);
 }
 assert.ok(back.includes(BATCH),`后端没有 ${BATCH}`);
 assert.ok(!front.includes(BATCH),`${BATCH} 不该给前端（调研用的重工具）`);
});

await checkAsync('核心·模型管理：**只给前端**',async()=>{
 const front=coreFront.map(tool=>tool.name);
 const back=coreBack.map(tool=>tool.name);
 for(const name of MODELS){
  assert.ok(front.includes(name),`前端没有 ${name}`);
  assert.ok(!back.includes(name),`${name} 不该给后端`);
 }
});

await checkAsync('核心这几组：无重名、schema 与描述全部合规',async()=>{
 // 只查**折回核心的这几组**：核心别的工具（如 run_command 130 字符）各有 lint 例外表，
 // 那是 tools/description-lint.mjs 的职责，不在这里一刀切。
 const folded=new Set([...WEB,BATCH,...MODELS]);
 for(const [who,list] of [['前端',coreFront],['后端',coreBack]]){
  const mine=list.filter(tool=>folded.has(tool.name));
  const names=mine.map(tool=>tool.name);
  const dups=names.filter((name,index)=>names.indexOf(name)!==index);
  assert.deepEqual(dups,[],`${who}工具重名：${dups.join('、')}`);
  for(const tool of mine)assertToolSpec(tool,`${who}/${tool.name}`);
 }
 const foldCount=[...new Set([...coreFront,...coreBack].map(tool=>tool.name))].filter(name=>folded.has(name)).length;
 assert.equal(foldCount,WEB.length+1+MODELS.length,
  `折回核心的工具数不对：${foldCount}`);
 process.stdout.write(`     （折回核心 ${foldCount} 个工具，schema 与描述全部合规${assertObjectJsonSchema?'，DSH 校验器也过了':'，本机没找到 DSH 校验器'}）\n`);
});

// ── 4. 内置桌面 MCP ─────────────────────────────────────────────────────────
await checkAsync('mcp-desktop 声明出 serverName=windows 的 MCP 服务器',async()=>{
 const names=host.mcpServers().map(row=>row.serverName);
 if(!desktop){
  process.stdout.write('     （本机没有内置桌面 MCP：非 win32 或 SHEN_NO_WINDOWS_MCP=1；插件按预期 broken）\n');
  assert.ok(!names.includes('windows'),`不该声明 windows：${names.join(',')}`);
  return;
 }
 const server=host.mcpServers().find(row=>row.serverName==='windows');
 assert.ok(server,`已声明的 MCP 只有：${names.join(',')||'（无）'}`);
 assert.equal(server.command,desktop.command,`command 不对：${server.command}`);
 assert.deepEqual(server.args,desktop.args,`args 不对：${JSON.stringify(server.args)}`);
});

// ── 5. 用户 mcp.json（**多服务器 + 两种传输**） ──────────────────────────────
await checkAsync('用户 mcp.json：stdio 与 streamable-http **都登记**',async()=>{
 const rows=host.mcpServers();
 const names=rows.map(row=>row.serverName);
 assert.ok(names.includes('files'),`stdio 的 files 没被登记：${names.join(',')}`);
 assert.ok(names.includes('remote-http'),`streamable-http 的 remote-http 没被登记：${names.join(',')}`);
 const http=rows.find(row=>row.serverName==='remote-http');
 assert.equal(http.transport,'streamable-http',`传输不对：${http.transport}`);
 assert.equal(http.url,'http://127.0.0.1:9/mcp',`url 没带过去：${http.url}`);
 const stdio=rows.find(row=>row.serverName==='files');
 assert.equal(stdio.transport,'stdio',`传输不对：${stdio.transport}`);
 assert.ok(stdio.command,`stdio 的 command 丢了`);
});
await checkAsync('多个服务器互不影响：工具名按服务器前缀区分',async()=>{
 // 内置桌面 MCP（windows）与用户自己的两个，同时在册
 const names=host.mcpServers().map(row=>row.serverName);
 assert.ok(names.includes('windows')||!desktop,`内置桌面 MCP 不见了：${names.join(',')}`);
 assert.ok(names.filter(name=>['files','remote-http'].includes(name)).length===2,
  `用户自己的两个服务器没同时在册：${names.join(',')}`);
 let out='';
 await host.runCommand('mcp-servers',{args:[],write:text=>{out+=String(text);}});
 assert.ok(out.includes('files')&&out.includes('remote-http'),`mcp-servers 命令没列全：${out}`);
 assert.ok(out.includes('stdio')&&out.includes('streamable-http'),`命令要报出各自的传输：${out}`);
});

// ── 6. 浏览器冲突规则 ───────────────────────────────────────────────────────
if(desktop){
 await checkAsync('桌面 MCP 在场 → 浏览器工具不挂，并留下说明原因',async()=>{
  assert.equal(rows()['tools-browser'].state,'ready','插件本身还是 ready，只是 0 个工具');
  assert.deepEqual(rows()['tools-browser'].tools,[],'不该挂任何浏览器工具');
  assert.ok(!host.toolsFor('frontend').some(tool=>tool.name.startsWith('browser_')),'前端不该看到 browser_*');
  assert.ok(logs.some(line=>line.includes('不挂浏览器工具')),`跳过时必须打日志：${logs.join(' | ')}`);
 });
 await checkAsync('config.force=true → 强开浏览器工具（前端可见、后端不可见）',async()=>{
  setPluginState(home,'tools-browser',{config:{force:true}});
  assert.equal(await host.reload('tools-browser'),'ready');
  const names=rows()['tools-browser'].tools;
  assert.equal(names.length,BROWSER.length,`强开后工具数不对：${names.join(',')||'（空）'}`);
  const front=new Set(host.toolsFor('frontend').map(tool=>tool.name));
  const back=new Set(host.toolsFor('backend').map(tool=>tool.name));
  for(const name of BROWSER){
   assert.ok(front.has(name),`${name} 应该在前端`);
   assert.ok(!back.has(name),`${name} 不该在后端`);
  }
  assert.ok(logs.some(line=>line.includes('force=true')),`强开时要警告：${logs.join(' | ')}`);
 });
}else{
 await checkAsync('没有桌面 MCP → 浏览器工具直接挂在前端',async()=>{
  assert.deepEqual([...rows()['tools-browser'].tools].sort(),[...BROWSER].sort());
  assert.ok(host.toolsFor('frontend').some(tool=>tool.name==='browser_open'));
 });
}

// ── 7. 模型工具不谎报（现在是核心工具） ─────────────────────────────────────
await checkAsync('模型工具：登记照做，内核句柄不可达时如实说"要重启才生效"',async()=>{
 const add=coreFront.find(tool=>tool.name==='model_add');
 assert.ok(add,'核心前端的 model_add 没了');
 const value=await add.execute({id:'probe',baseURL:'https://example.invalid/v1',model:'probe-model'});
 assert.ok(value&&typeof value==='object',`model_add 返回值不对：${JSON.stringify(value)}`);
 assert.equal(value.已生效,false,`不该谎报已生效：${JSON.stringify(value)}`);
 assert.ok(String(value.note||'').includes('重启'),`note 要说明重启后生效：${value.note}`);
 const written=JSON.parse(readFileSync(join(home,'models.json'),'utf8'));
 assert.ok(written.items.some(item=>item.id==='probe'),'登记表里应该真的有 probe');
 const list=await coreFront.find(tool=>tool.name==='model_list').execute({});
 assert.ok(list.模型.some(item=>item.id==='probe'),'model_list 应该看得到 probe');
});

// ── 8. 宿主诊断 ────────────────────────────────────────────────────────────
await checkAsync('doctor 里没有插件的问题（mcp-desktop 缺件时除外）',async()=>{
 const bad=host.doctor().filter(row=>row.level!=='info')
  .filter(row=>Object.prototype.hasOwnProperty.call(EXPECT,row.what))
  .filter(row=>!(row.what==='mcp-desktop'&&!desktop));
 assert.deepEqual(bad,[],`doctor 报了问题：${JSON.stringify(bad)}`);
});

await host.stopAll();
knowledge.close();

process.stdout.write(`\n临时 HOME：${home}\n`);
rmSync(home,{recursive:true,force:true});

if(fail.length){
 process.stdout.write(`\nshen2 plugin groups tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 plugin groups tests: OK\n');
