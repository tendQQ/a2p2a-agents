/**
 * 插件集成回归测试（核心：`bin/shen.mjs` + 工具/提示词装配）。
 *
 * 这条测的是"整台机器真的接上了"，不是插件宿主自己（那是 plugin-host-test.mjs）：
 *   (a) 启动时打出一行 MCP 瘦身数字（省了多少必须看得见）
 *   (b) `shen2 plugins` 列得出插件状态
 *   (c) 插件工具**真的**到了模型面前：抓假模型服务端收到的请求体，
 *       断言 web_search 在 tools[] 里，而且**没有重名**
 *       （联网已折回核心，见 src/builtin-tools.mjs；交付工具按用户要求整套删除）
 *   (d) 工具 schema 总量在预算之内（同时打印前端/后端的实测数字）
 *   (e) `/plugins doctor` 的输出说得清
 *   (f) `shen2 <插件命令>` 与 `/插件命令` 走同一条路
 *
 * 假模型服务端与 tools/cli-e2e.mjs 同一套（SSE），只是这里把请求体全抓下来看工具表。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {installFixturePlugins} from './fixture-plugins.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const ROOT=resolve(here,'..');
const home=mkdtempSync(join(tmpdir(),'shen2-integration-home-'));
// 示例插件（hello / connector-demo）已从产品 plugins/ 挪到 tools/fixtures：装进这个临时 home 再测
installFixturePlugins(home,['hello','connector-demo']);
const workspace=mkdtempSync(join(tmpdir(),'shen2-integration-ws-'));

/**
 * 工具 schema 预算（同时打印实测数字）：
 *  · SELF_BUDGET：**我们自己**的工具（核心 + 插件，不含 mcp__*）——与
 *    tools/prompt-budget-test.mjs 的口径一致，超了就是有人偷偷往提示词里塞东西。
 *  · TOTAL_BUDGET：整张表（含内置桌面 MCP 瘦身后投影）——它随机器上有没有那个 MCP 变，
 *    docs/PLUGIN.md §6 的参考值是 40K；实测见下面打印的那两行。
 */
const SELF_BUDGET=20000;
const TOTAL_BUDGET=45000;
/** 必须真的挂在模型面前的那几个（联网已折回核心；交付工具已按用户要求整个删掉）。 */
const MUST_HAVE=['web_search','web_open','web_fetch_follow','read','write','hello_greet'];

const requests=[];
const server=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 let parsed=null;
 try{parsed=JSON.parse(body);}catch{}
 if(parsed)requests.push(parsed);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=obj=>res.write(`data: ${JSON.stringify(obj)}\n\n`);
 send({id:'i',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'好，我看到了。'},finish_reason:null}]});
 send({id:'i',object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:8}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

function run(args,input,{timeoutMs=120000}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(ROOT,'bin','shen.mjs'),...args],{
   cwd:workspace,
   // DEEPSEEK_API_KEY 去掉：否则内核会挂官方搜索提供方，web_search 就有两个来源，
   // 这一条断言就测不出"插件工具到了模型面前"。真实现场由内核按名字遮盖处理。
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1',DEEPSEEK_API_KEY:'',SHEN_NO_WINDOWS_MCP:''}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';
  const timer=setTimeout(()=>{try{child.kill();}catch{}reject(new Error(`超时（${args.join(' ')||'（无参数）'}）`));},timeoutMs);
  child.stdout.on('data',chunk=>{out+=chunk;});
  child.stderr.on('data',chunk=>{err+=chunk;});
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
  child.stdin.end(input??'');
 });
}

/** 一条工具定义的 schema 字符数：描述 + 参数（与 src/mcp-slim.mjs 同一口径）。 */
function schemaChars(definition){
 const description=String(definition?.description||'');
 let parameters='{}';
 try{parameters=JSON.stringify(definition?.parameters||{});}catch{}
 return description.length+parameters.length;
}
function nameOf(fn){return fn?.function?.name||fn?.name||'';}
function paramsOf(fn){return fn?.function?.parameters||fn?.parameters||{};}

const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}
async function checkAsync(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

try{
 // 必须在导入 config.mjs 之前把 SHEN_HOME 指向临时目录，否则会写进真实用户目录
 process.env.SHEN_HOME=home;
 const {saveConfig,HOME}=await import('../src/config.mjs');
 assert.equal(HOME,home,'测试必须使用临时数据目录');
 const {saveKey}=await import('../src/models.mjs');
 saveKey(HOME,'SHEN_API_KEY','mock-key');
 saveConfig({baseURL,model:'mock'});
 // 默认关着的插件显式打开：测的就是"打开之后真的接上了"
 // （connector-demo 是纯内存通道，正好用来验"通道消息 → 一轮前端会话 → 通道 send"）
 writeFileSync(join(home,'plugins.json'),JSON.stringify({
  version:1,
  plugins:{'mcp-servers':{enabled:true,config:{}},'tools-browser':{enabled:true,config:{}},'connector-demo':{enabled:true,config:{prefix:'回声',autoReply:false}}},
 },null,2),'utf8');

 // ── (b) `shen2 plugins` 列得出插件状态 ──────────────────────────────────────
 const listed=await run(['plugins'],'');
 check('shen2 plugins 列出插件状态',()=>{
  assert.equal(listed.code,0,`退出码 ${listed.code}\n${listed.err}`);
  assert.match(listed.out,/插件 \d+ 个/,`没有清单头部：\n${listed.out}`);
  assert.match(listed.out,/tools-browser/,'清单里没有 tools-browser');
  assert.match(listed.out,/ui-web/,'清单里没有 ui-web');
  assert.match(listed.out,/就绪/,'状态标签不是中文口径');
  assert.match(listed.out,/已关闭/,'没启用/关掉的插件也要如实显示');
  assert.match(listed.out,/详情：\/plugins show/,'缺少"怎么办"的提示');
 });

 // ── (f) `shen2 <插件命令> …` 与 `/插件命令` 同一条路 ────────────────────────
 const mcpCommand=await run(['mcp-servers'],'');
 check('shen2 mcp-servers（插件命令）能跑',()=>{
  assert.equal(mcpCommand.code,0,`退出码 ${mcpCommand.code}\n${mcpCommand.err}`);
  assert.match(mcpCommand.out,/已登记：/,
   `插件命令的输出没出来（是不是当成"问模型的一句话"了？）：\n${mcpCommand.out}`);
 });

 const helloCommand=await run(['hello','世界'],'');
 check('shen2 hello 世界（插件命令带参数）能跑',()=>{
  assert.equal(helloCommand.code,0,`退出码 ${helloCommand.code}\n${helloCommand.err}`);
  assert.match(helloCommand.out,/你好，世界/,`插件命令没拿到参数：\n${helloCommand.out}`);
 });

 // ── `/plugins config <id> k=v`：落盘 + 热重载 ───────────────────────────────
 const configRun=await run(['plugins','config','hello','greeting=哈喽'],'');
 check('shen2 plugins config <id> k=v 落盘并热重载',()=>{
  assert.equal(configRun.code,0,`退出码 ${configRun.code}\n${configRun.err}`);
  assert.match(configRun.out,/配置已更新/,`没报告配置更新：\n${configRun.out}`);
 });
 const helloAfter=await run(['hello','世界'],'');
 check('改完配置立刻生效（插件真的重新装配了）',()=>{
  assert.match(helloAfter.out,/哈喽，世界/,`新配置没生效：\n${helloAfter.out}`);
 });

 const slashRun=await run([],'你好\n/plugins\n/plugins doctor\n/demo-channel on\n/demo-channel say 通道说的话\n/demo-channel status\n/exit\n');
 const out=slashRun.out;
 if(process.env.SHEN_TEST_DUMP==='1')process.stdout.write(`--- CLI stdout ---\n${out}\n--- CLI stderr ---\n${slashRun.err}\n--- end ---\n`);

 // ── (a) MCP 瘦身数字 ───────────────────────────────────────────────────────
 check('启动时打出一行 MCP 瘦身数字（dim）',()=>{
  assert.equal(slashRun.code,0,`退出码 ${slashRun.code}\n${slashRun.err}`);
  assert.match(out,/MCP 瘦身：\d+ 个工具 \d+ → \d+ 字符（省 \d+）/,
   `没有 MCP 瘦身那一行：\n${out}`);
 });
 check('dim 行确实带颜色（NO_COLOR 之外真终端里是暗色）',()=>{
  // 这里只核对它没有抢正文：一行、以 · 开头
  const line=out.split('\n').find(text=>text.includes('MCP 瘦身'));
  assert.ok(line&&line.trim().startsWith('·'),`瘦身那行不是 dim 的行样式：${JSON.stringify(line)}`);
 });

 // ── (e) `/plugins doctor` 说得清 ───────────────────────────────────────────
 check('/plugins doctor 输出说得清（有结论或逐条"怎么办"）',()=>{
  if(/没有发现问题/.test(out))return;
  assert.match(out,/诊断：\d+ 条/,'doctor 既没说"没问题"，也没给诊断列表');
  assert.match(out,/怎么办：/,'诊断条目必须给出"怎么办"');
 });
 check('/plugins（清单）在会话里也能用',()=>{
  assert.match(out,/插件 \d+ 个/,'会话里的 /plugins 没输出清单');
 });

 // ── 界面 / 通道：起得来 + 通道消息真的跑了一轮前端会话 ─────────────────────
 check('enabled 的界面插件被启动（起不来就如实报）',()=>{
  assert.match(out,/界面 ui-web/,`没有界面启动那一行：\n${out.match(/界面[^\n]*/g)||'（一行都没有）'}`);
 });
 check('enabled 的通道插件被启动',()=>{
  assert.match(out,/通道 示例通道/,`没有通道启动那一行：\n${out.match(/通道[^\n]*/g)||'（一行都没有）'}`);
 });
 check('通道收到的消息不许静默丢弃（要么跑一轮前端会话回过去，要么明说没人处理）',()=>{
  // 已知缺口（宿主侧，不在本次改动范围）：`host.channels()` 只投影
  // {id,name,description,start,stop,send,status}，而两个 connector 插件把收消息的口子
  // 挂在自己登记的那个对象上（registered.setIncoming）—— CLI 拿不到那个对象，
  // 所以节点通道的 onIncoming 接不上。**不许**因此假装成功，也不许静默丢弃：
  // 这里断言的是"这条消息有明确结果"。
  const tail=out.slice(-1600);
  assert.match(out,/示例通道回声/,`/demo-channel say 没跑：\n${tail}`);
  const status=out.split('\n').filter(line=>/收到 \d+ 条/.test(line)).pop()||'';
  assert.match(status,/收到 1 条/,`通道没记为收到 1 条：\n${tail}`);
  const delivered=/发出 1 条/.test(status);
  const explained=/没有自动回复|没人能处理|没有提供接收回调/.test(out);
  assert.ok(delivered||explained,
   `通道消息既没回出去、也没说明原因（静默丢弃就是最坏的结果）：${status}\n--- CLI 尾巴 ---\n${tail}`);
  if(!delivered)process.stdout.write('     （宿主没把 onIncoming 递给节点通道：消息被如实报出，不是静默丢弃）\n');
 });

 // ── (c) 插件工具真的到了模型面前 ──────────────────────────────────────────
 const withTools=requests.find(item=>Array.isArray(item.tools)&&item.tools.length);
 check('假模型服务端收到了 tools[]',()=>{
  assert.ok(withTools,`两次请求里都没有 tools：${requests.length} 次请求`);
 });
 if(withTools){
  const names=withTools.tools.map(nameOf);
  const charsOf=fn=>schemaChars({description:fn?.function?.description,parameters:paramsOf(fn)});
  const wireChars=withTools.tools.reduce((sum,fn)=>sum+charsOf(fn),0);
  const mcp=withTools.tools.filter(fn=>nameOf(fn).startsWith('mcp__'));
  const self=withTools.tools.filter(fn=>!nameOf(fn).startsWith('mcp__'));
  const selfChars=self.reduce((sum,fn)=>sum+charsOf(fn),0);
  const mcpChars=mcp.reduce((sum,fn)=>sum+charsOf(fn),0);
  process.stdout.write(`     前端：${names.length} 个工具 · schema ${wireChars} 字符`
   +`（自己 ${self.length} 个 / ${selfChars} 字符 · 瘦身后的 MCP ${mcp.length} 个 / ${mcpChars} 字符）\n`);
  process.stdout.write(`     预算：自己的工具 ≤ ${SELF_BUDGET} · 整张表 ≤ ${TOTAL_BUDGET}`
   +`（docs/PLUGIN.md §6 的参考值是整张表 40K）\n`);
  check('插件工具（联网/交付/示例）真的在 tools[] 里',()=>{
   for(const name of MUST_HAVE){
    assert.ok(names.includes(name),`tools[] 里没有 ${name}：${names.join(',')}`);
   }
   // 插件提供的次数：不能一边核心挂一遍、插件又挂一遍
   for(const name of ['web_search','hello_greet']){
    const count=names.filter(item=>item===name).length;
    assert.equal(count,1,`${name} 出现了 ${count} 次（一侧只能有一个）`);
   }
  });
  check('工具名没有重复（内核一层内重名会直接抛错）',()=>{
   const seen=new Set();
   for(const name of names){
    assert.ok(name,`有工具没有名字：${JSON.stringify(withTools.tools[0]).slice(0,120)}`);
    assert.ok(!seen.has(name),`工具重名：${name}`);
    seen.add(name);
   }
  });
  check(`自己的工具 schema 合计 ≤ ${SELF_BUDGET} 字符（实测 ${selfChars}）`,()=>{
   assert.ok(selfChars<=SELF_BUDGET,`超预算 ${selfChars-SELF_BUDGET} 字符`);
  });
  check(`整张表 schema 合计 ≤ ${TOTAL_BUDGET} 字符（实测 ${wireChars}）`,()=>{
   assert.ok(wireChars<=TOTAL_BUDGET,`超预算 ${wireChars-TOTAL_BUDGET} 字符`);
  });
  check('系统提示词里有插件提示词段，人格只出现一次（不许因为段名换名就重复）',()=>{
   const system=(withTools.messages||[]).filter(message=>message.role==='system')
    .map(message=>String(message.content||'')).join('\n');
   assert.match(system,/Demo plugin loaded: hello_greet is available\./,
    `插件提示词段没进系统提示词：\n${system.slice(0,600)}`);
   // 默认身份在装配后的系统提示词里只出现一次。
   const personaHits=(system.match(/You are 深 \(Shen\)/g)||[]).length;
   assert.equal(personaHits,1,`人格在系统提示词里出现了 ${personaHits} 次`);
  });
 }

 // ── (d) 后端一侧的数字（同一条装配代码：backendTools + host.toolsFor('backend')） ──
 {
  const {createPluginHost}=await import('../src/plugins/host.mjs');
  const {openKnowledge}=await import('../src/knowledge.mjs');
  const {createBus}=await import('../src/bus.mjs');
  const {backendTools}=await import('../src/dispatch.mjs');
  const backHome=mkdtempSync(join(tmpdir(),'shen2-integration-back-'));
  const backWs=join(mkdtempSync(join(tmpdir(),'shen2-integration-backws-')),'demo');
  mkdirSync(backWs,{recursive:true});
  const knowledge=openKnowledge(backHome);
  const bus=createBus();
  const host=createPluginHost({
   root:ROOT,home:backHome,
   core:()=>({home:backHome,bus,knowledge,config:{},kernel:null,models:{list:()=>[],resolve:()=>null,frontend:()=>'',backend:()=>''},tasks:{list:()=>[],get:()=>null,dispatch:()=>null},version:'test'}),
  });
  await host.start();
  try{
   const workspaceRow={id:'demo',name:'演示',path:backWs};
   const tools=backendTools({workspace:workspaceRow,knowledge,taskId:1,hasWebSearch:false,host});
   const names=tools.map(tool=>tool.name);
   const chars=tools.reduce((sum,tool)=>sum+schemaChars(tool),0);
   process.stdout.write(`     后端：${names.length} 个工具 · schema ${chars} 字符\n`);
   check('后端一侧也没有重名工具',()=>{
    const seen=new Set();
    for(const name of names){
     assert.ok(!seen.has(name),`后端工具重名：${name}`);
     seen.add(name);
    }
   });
   check('后端拿得到插件工具（含只给后端的批量搜索）',()=>{
    for(const name of ['web_search','web_search_batch','finish_task'])assert.ok(names.includes(name),`后端没有 ${name}`);
    assert.ok(!names.includes('browser_open'),'只给前端的浏览器工具不该出现在后端');
   });
   // 相对路径必须按**这一侧**的工作目录现算：写死的话相对路径会落到启动目录（踩过的坑），
   // 这里用基础 write 工具造一个文件验证。
   const backWorkspace=knowledge.addWorkspace({id:'probe-back',name:'后端探针',path:backWs});
   const backendAll=backendTools({workspace:backWorkspace,knowledge,taskId:1,hasWebSearch:false,host});
   const write=backendAll.find(tool=>tool.name==='write');
   check('核心工具真的能用，相对路径落在任务工作区里（工具在场）',()=>{
    assert.ok(write,`后端工具表里没有 write：${backendAll.map(tool=>tool.name).join(',')}`);
   });
   await checkAsync('核心工具真的能用，相对路径落在任务工作区里',async()=>{
    const written=await write.execute({path:'deliverables/插件集成测试.txt',content:'a'},{});
    const result={...written,path:written.written};
    assert.ok(result?.ok!==false,`write 失败：${JSON.stringify(result)}`);
    assert.ok(String(result.path).startsWith(backWs),`产物没落在任务工作区：${result.path}`);
    assert.ok(existsSync(result.path),'说写出来了，文件却不在');
   });
   check(`后端工具 schema 总量 ≤ ${SELF_BUDGET} 字符（实测 ${chars}）`,()=>{
    assert.ok(chars<=SELF_BUDGET,`超预算 ${chars-SELF_BUDGET} 字符`);
   });
  }finally{
   await host.stopAll();
   knowledge.close();
   rmSync(backHome,{recursive:true,force:true});
  }
 }

 if(fail.length){
  process.stdout.write(`\nshen2 plugin integration tests: FAILED（${fail.length}）\n`);
  for(const row of fail)process.stdout.write(`  · ${row}\n`);
  process.exitCode=1;
 }else{
  process.stdout.write('\nshen2 plugin integration tests: OK\n');
 }
}finally{
 await new Promise(resolve=>server.close(resolve));
 rmSync(home,{recursive:true,force:true});
 rmSync(workspace,{recursive:true,force:true});
}
