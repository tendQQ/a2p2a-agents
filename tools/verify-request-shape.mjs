/**
 * 验收工具：把 CLI **真实发出的请求体**抓下来，量清楚模型到底看到了什么。
 *
 * 为什么单独做这一个（而不是塞进别的测试）：这次重构的起点就是"上下文被塞满"，
 * 而唯一可信的度量是"上游真的收到了什么"，不是我们以为自己发了什么。
 *
 * 输出：系统提示词长度、工具数量、每个工具的描述长度、schema 总字符、
 *       重名工具、重复 description（一个名字两套实现 = 两个真相）。
 * 断言：没有重名、关键插件工具在场、schema 总量在预算内。
 *
 * 用法：node tools/verify-request-shape.mjs [--json]
 */
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-shape-home-'));
const workspace=mkdtempSync(join(tmpdir(),'shen2-shape-ws-'));
const asJson=process.argv.includes('--json');
const seen=[];

const server=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 try{seen.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {saveConfig,HOME}=await import('../src/config.mjs');
const {saveKey}=await import('../src/models.mjs');
const {setPluginState}=await import('../src/plugins/store.mjs');
if(HOME!==home)throw new Error(`必须用临时数据目录，实际 ${HOME}`);
saveKey(HOME,'SHEN_API_KEY','mock-key');
saveConfig({baseURL,model:'mock'});
// 人格是**用户可改的中文文档**（2026-10-30）；这条验收量的是"代码里的第三份文档与工具描述
// 是不是英文"，所以给临时 home 预置一份英文人格，免得用户可改部分的中文混进 `han`。
mkdirSync(join(HOME,'persona'),{recursive:true});
writeFileSync(join(HOME,'persona','identity.md'),'# Identity\nYou are Shen. Be brief.\n','utf8');
writeFileSync(join(HOME,'persona','discipline.md'),'# Rules\nReply in Chinese.\n','utf8');

function run(args,input,{timeoutMs=90000}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   cwd:workspace,
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1',SHEN_FORCE_WIZARD:''}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';
  const timer=setTimeout(()=>{child.kill();reject(new Error(`超时（${timeoutMs}ms）`));},timeoutMs);
  child.stdout.on('data',chunk=>{out+=chunk;});
  child.stderr.on('data',chunk=>{err+=chunk;});
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
  child.stdin.end(input);
 });
}

let defaultResult,defaultRequest,result,request;
try{
 defaultResult=await run(['--cli'],'默认状态检查\n/exit\n');
 defaultRequest=seen.at(-1);
 seen.length=0;
 setPluginState(home,'web-search',{enabled:true});
 result=await run(['--cli'],'你好\n/status\n/exit\n');
 request=seen.at(-1);
}finally{await new Promise(resolve=>server.close(resolve));}

if(!request){
 console.error('拿不到请求体——CLI 没有发出任何模型请求');
 console.error(result.out.slice(-1500));
 console.error(result.err.slice(-800));
 process.exit(1);
}

const systemMessage=(request.messages||[]).find(message=>message.role==='system');
const systemText=typeof systemMessage?.content==='string'?systemMessage.content:JSON.stringify(systemMessage?.content??'');
const tools=request.tools||[];
const names=tools.map(tool=>tool.function?.name||tool.name||'');
const defaultNames=(defaultRequest?.tools||[]).map(tool=>tool.function?.name||tool.name||'');
const seenNames=new Set();
const duplicates=[];
for(const name of names){
 if(seenNames.has(name))duplicates.push(name);
 seenNames.add(name);
}
const sizeOf=tool=>JSON.stringify(tool.function?.parameters||tool.parameters||{}).length;
const describeOf=tool=>String(tool.function?.description||tool.description||'');
/** 描述长度门槛：默认 120；例外必须显式列出并说明理由（与 tools/description-lint.mjs 同一套口径）。
 *  · finish_task / run_command 见 description-lint。
 *  · MCP 工具里带 `[SHEN PATCH]` 的**手写操作提示**放宽到 420：那是避坑知识
 *    （优先传 hwnd、别关守卫、误报别乱点），不是废话；瘦身必须整句保留。 */
const ALLOW={finish_task:160,run_command:140,end_turn:160};
const limitOf=(name,description='')=>(/^mcp__/.test(String(name))&&String(description).includes('[SHEN PATCH]'))?420:(ALLOW[name]||120);
const schemaChars=tools.reduce((sum,tool)=>sum+sizeOf(tool),0);
const descChars=tools.reduce((sum,tool)=>sum+describeOf(tool).length,0);
const tooLong=names.filter((name,index)=>describeOf(tools[index]).length>limitOf(name,describeOf(tools[index])));
const han=(systemText.match(/[\u4e00-\u9fa5]/g)||[]).length;

const report={
 exitCode:result.code,
 systemPromptChars:systemText.length,
 systemPromptHan:han,
 toolCount:tools.length,
 schemaChars,
 descChars,
 duplicates,
 tooLong,
 defaultProbe:{exitCode:defaultResult.code,requestCaptured:Boolean(defaultRequest),web_search:defaultNames.includes('web_search')},
 expectedTools:{web_search:names.includes('web_search')},
 mcpTools:names.filter(name=>name.startsWith('mcp__')).length,
 names:names.slice().sort(),
};

if(asJson){
 console.log(JSON.stringify(report,null,2));
}else{
 console.log(`CLI 退出码：${result.code}`);
 console.log(`系统提示词：${report.systemPromptChars} 字符（中文汉字 ${han} 个）`);
 console.log(`工具：${report.toolCount} 个 · schema ${schemaChars} 字符（≈${Math.round(schemaChars/4)} token）· 描述共 ${descChars} 字符`);
 console.log(`其中 MCP 工具：${report.mcpTools} 个`);
 console.log(`重名工具：${duplicates.length?duplicates.join('、'):'无'}`);
 console.log(`描述超过门槛（默认 120，例外见 ALLOW）：${tooLong.length?tooLong.join('、'):'无'}`);
 console.log(`默认状态：${JSON.stringify(report.defaultProbe)}`);
 console.log(`关键工具在场：${Object.entries(report.expectedTools).map(([k,v])=>`${k}=${v?'有':'缺'}`).join(' · ')}`);
 const verbose=tools.map((tool,index)=>{
  const description=describeOf(tool);
  return {name:names[index],chars:description.length,han:(description.match(/[\u4e00-\u9fa5]/g)||[]).length,
   limit:limitOf(names[index],description)};
 }).filter(row=>row.chars>row.limit||row.han>0)
  .sort((a,b)=>b.chars-a.chars);
 console.log(`描述超门槛或含中文的工具：${verbose.length} 个`);
 for(const row of verbose)console.log(`   ${String(row.chars).padStart(4)} 字符 · 中文 ${String(row.han).padStart(3)} 字 · ${row.name}`);
 if(result.code!==0){
  console.log('--- CLI 输出尾部 ---');
  console.log(result.out.slice(-1200));
  console.log(result.err.slice(-600));
 }
}

let failed=false;
function require(condition,message){
 if(condition)return;
 console.error(`✘ ${message}`);
 failed=true;
}
require(result.code===0,'CLI 退出码不是 0');
// 用户口径：命令行不能只显示前端 —— 启动与 /status 都要能看见后端
require(/·\s*前端模型\s+\S+/.test(result.out)&&/·\s*后端模型\s+\S+/.test(result.out),
 '启动时没有同时报出前端与后端模型');
require(/"后端模型"/.test(result.out),'/status 里没有后端模型');
require(/"后端活动轨道"/.test(result.out),'/status 里没有后端活动轨道的开关状态');
require(duplicates.length===0,`工具重名：${duplicates.join('、')}`);
require(defaultResult.code===0&&Boolean(defaultRequest)&&defaultNames.includes('memory_list'),'默认态必须捕获到真实请求和核心工具');
require(!report.defaultProbe.web_search,'默认状态不应发送 web_search');
require(report.expectedTools.web_search,'启用后必须发送 web_search');
require(tooLong.length===0,`有工具描述超过各自门槛：${tooLong.join('、')}`);
require(schemaChars<60000,`工具 schema 总量 ${schemaChars} 字符，超出预算 60000`);
require(han<=30,`系统提示词里有 ${han} 个汉字（应当英文）`);

if(failed){
 console.error('\nrequest shape verification: FAILED');
 process.exit(1);
}
console.log('\nrequest shape verification: OK');
