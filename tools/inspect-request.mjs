/**
 * 把**一次真实请求的输入**逐块拆开算账。
 *
 * 为什么需要它：判断"提示词该压哪里"之前，先得知道钱花在哪一块。这个脚本抓真实请求体
 * （假模型服务端收下来），按"系统提示词分块 / 工具分组 / 历史 / 本轮消息"逐项给出字符数，
 * 并标出哪些属于**缓存前缀**、哪些是每轮的动态尾巴。
 *
 * 用法：
 *   node tools/inspect-request.mjs             # 空脑库 + 官方资产（首次启动的样子）
 *   node tools/inspect-request.mjs --rich      # 再加：用户记忆 3 条 + 通用技能 1 篇 + 本体工作区 6 篇 + 项目必读
 *   node tools/inspect-request.mjs --json
 */
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const rich=process.argv.includes('--rich');
const asJson=process.argv.includes('--json');
const home=mkdtempSync(join(tmpdir(),'shen2-inspect-'));
const cwd=mkdtempSync(join(tmpdir(),'shen2-inspect-cwd-'));

/** 粗略 token：中日韩 1 字 ≈1 token，其它 4 字符 ≈1 token。 */
function tokens(text){
 const s=String(text||'');
 const cjk=(s.match(/[\u3000-\u9fff\uff00-\uffef]/g)||[]).length;
 return Math.round(cjk+ (s.length-cjk)/4);
}
function chars(text){return String(text||'').length;}

// ① 先把"丰富"数据播进脑库（要在 CLI 启动前写，因为 CLI 会自己开库）
if(rich){
 const {openKnowledge}=await import('../src/knowledge.mjs');
 const knowledge=openKnowledge(home);
 knowledge.remember({title:'回答偏好',summary:'先给结论、少客套、中文回答',body:'用户喜欢直接。'});
 knowledge.remember({title:'作息',summary:'凌晨 1 点后别打扰，早上 9 点上班',body:''});
 knowledge.remember({title:'孩子学校',summary:'实验二小三年级，家长会每月一次',body:''});
 knowledge.skillWrite({name:'通用：PowerShell 中文',summary:'改中文源码时用',body:'不要用 PowerShell 直接写中文源码；改用 Node 读写。'});
 const project=join(home,'workspaces','demo');
 mkdirSync(project,{recursive:true});
 knowledge.addWorkspace({id:'demo',name:'演示项目',path:project});
 knowledge.skillWrite({name:'演示项目：构建',summary:'这个项目怎么构建',body:'先跑 node tools/build.mjs，再看 dist/。',workspace:'demo'});
 knowledge.writeNote(project,'# 演示项目必读\n- 目的：演示\n- 进度：刚起\n- 坑：无\n');
 knowledge.close();
}

// ② 假模型：把请求体收下来
const seen=[];
const server=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 try{seen.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'1',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

mkdirSync(home,{recursive:true});
writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-main',language:'zh-CN'},null,1),'utf8');
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'mock',backend:'mock',
 items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]},null,1),'utf8');
writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');

const child=spawn(process.execPath,[join(root,'bin','shen.mjs')],{
 cwd,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),
 stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='';
child.stdout.on('data',chunk=>{out+=chunk;});
child.stderr.on('data',chunk=>{out+=chunk;});

async function waitForRequest(ms=60000){
 const started=Date.now();
 while(Date.now()-started<ms){
  if(seen.length)return true;
  if(child.exitCode!==null)return false;
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 return false;
}

child.stdin.write('你好\n');
const got=await waitForRequest();
child.stdin.write('/exit\n');
await new Promise(resolve=>setTimeout(()=>{try{child.kill();}catch{}resolve();},300));
await new Promise(resolve=>server.close(resolve));

if(!got){
 console.error('没抓到请求体；CLI 输出尾部：');
 console.error(out.slice(-1500));
 process.exit(1);
}

const request=seen.at(-1);
const messages=request.messages||[];
const systemMessage=messages.find(message=>message.role==='system');
const systemText=typeof systemMessage?.content==='string'?systemMessage.content:JSON.stringify(systemMessage?.content??'');
const history=messages.filter(message=>message.role!=='system').slice(0,-1);
const lastMessage=messages.at(-1);
const lastText=typeof lastMessage?.content==='string'?lastMessage.content:JSON.stringify(lastMessage?.content??'');
const tools=request.tools||[];
const toolName=tool=>tool.function?.name||tool.name||'';
const toolChars=tool=>JSON.stringify(tool).length;
const groupOf=name=>{
 if(name.startsWith('mcp__'))return 'MCP（桌面 32 个）';
 if(/^(read|write|list_files|allowed_roots|run_command|memory_|skill_|note_|workspace_|task_|preset_|finish_task)/.test(name))return '核心工具';
 return '插件工具';
};

const blocks=systemText.split(/\n\n+/).map(block=>({
 chars:chars(block),
 head:block.split('\n')[0].slice(0,60),
 kind:/^Known user memory/.test(block)?'脑库·常驻记忆'
  :/^Skills \(/.test(block)?'技能正文（通用/专属）'
  :/^Knowledge index/.test(block)?'知识索引'
  :/^Project must-read/.test(block)?'项目必读（动态段）'
  :/^Resident tasks/.test(block)?'常驻任务摘要（动态段）'
  :/^plugin:/.test(block)?'插件提示词段'
  :'人格正文',
}));

const byGroup={};
for(const tool of tools){
 const key=groupOf(toolName(tool));
 byGroup[key]=byGroup[key]||{count:0,chars:0};
 byGroup[key].count+=1;
 byGroup[key].chars+=toolChars(tool);
}
const biggest=tools.map(tool=>({name:toolName(tool),chars:toolChars(tool),group:groupOf(toolName(tool))})).sort((a,b)=>b.chars-a.chars).slice(0,10);

const report={
 home,cwd,rich,
 systemPromptChars:chars(systemText),
 systemPromptTokens:tokens(systemText),
 systemBlocks:blocks,
 historyMessages:history.length,
 historyChars:history.reduce((sum,message)=>sum+chars(typeof message.content==='string'?message.content:JSON.stringify(message.content)),0),
 lastUserMessageChars:chars(lastText),
 tools:{total:tools.length,totalChars:tools.reduce((sum,tool)=>sum+toolChars(tool),0),byGroup,biggest},
 totals:{
  messagesChars:JSON.stringify(messages).length,
  requestChars:JSON.stringify(request).length,
  requestTokens:tokens(JSON.stringify(request)),
 },
};

if(asJson){console.log(JSON.stringify(report,null,2));}
else{
 console.log(`\n===== 一次前端请求的输入构成（${rich?'丰富数据':'空脑库 + 官方资产'}）=====`);
 console.log(`系统提示词：${report.systemPromptChars} 字符 ≈ ${report.systemPromptTokens} token`);
 console.log('  分块：');
 for(const block of blocks)console.log(`    ${String(block.chars).padStart(5)}  [${block.kind}] ${block.head}`);
 console.log(`历史消息：${report.historyMessages} 条 / ${report.historyChars} 字符`);
 console.log(`本轮用户消息：${report.lastUserMessageChars} 字符`);
 console.log(`工具：${tools.length} 个 / ${report.tools.totalChars} 字符 ≈ ${tokens(JSON.stringify(tools))} token（整个 tools 字段，含 name/description 外壳）`);
 for(const [key,value] of Object.entries(byGroup))console.log(`    ${String(value.count).padStart(3)} 个 / ${String(value.chars).padStart(6)} 字符  ${key}`);
 console.log('  最大的 10 个工具：');
 for(const tool of biggest)console.log(`    ${String(tool.chars).padStart(6)}  ${tool.name}  [${tool.group}]`);
 console.log(`整个请求体：${report.totals.requestChars} 字符 ≈ ${report.totals.requestTokens} token`);
 console.log(`（其中 messages 部分 ${report.totals.messagesChars} 字符）`);
 console.log(`\n缓存视角：稳定前缀 = 人格 + 脑库常驻记忆 + 通用技能 + 知识索引；`);
 console.log(`          动态段 = 项目必读(order 400) + 常驻任务(order 500) + 时间戳(本轮用户消息里)`);
 console.log(`          工具表在请求里是独立字段（tools），与 messages 分开计。`);
}
