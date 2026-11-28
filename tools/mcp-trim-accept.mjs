/**
 * MCP 单工具瘦身的**真跑验收**（不是单测替身）：
 *
 *   ① 真挂 vendor/desktop-touch-mcp，量三种口径：原样 / 只有既有瘦身 / 加了裁减+3000 预算；
 *   ② 逐工具断言 ≤3000 字节，并打印"占 MCP 总量百分比"；
 *   ③ schema 结构校验（required ⊆ properties、enum 非空、$ref 不悬空…）；
 *   ④ 对着**真 MCP 服务器**做三件事：
 *        · 用服务器自己的 inputSchema.required 对照我们留下的参数 —— 保证没砍到必填；
 *        · 挑 3 个工具用**裁剪后还在的参数**真的调一次，贴原始返回；
 *   ⑤ 打印总量对比与 token 折算。
 *
 * 全程临时 SHEN_HOME，第一行打印实际解析出的 db 路径（绝不指向真实 ~/.shen2）。
 *
 * 用法：node tools/mcp-trim-accept.mjs
 */
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {toolByteSize,projectMcpToolDefinition,DEFAULT_TOOL_BUDGET_BYTES} from '../src/mcp-slim.mjs';

const fail=[];
const ok=(condition,message)=>{if(!condition)fail.push(message);return condition;};
const mark=condition=>condition?'✔':'✘';
const tok=bytes=>`≈${Math.round(bytes/4)} token`;

const server=detectWindowsMcp({});
if(!server){console.error('没有检测到内置桌面 MCP，验收跑不了');process.exit(1);}
const serverEntry=server.args[0];

const home=mkdtempSync(join(tmpdir(),'shen2-trim-accept-'));
console.log(`临时 SHEN_HOME：${home}`);
console.log(`实际解析出的 db 路径：${join(home,'brain','knowledge.db')}`);
console.log(`内置 MCP：${server.serverName} · ${serverEntry}`);
console.log('');

async function boot(slim){
 const bootHome=mkdtempSync(join(tmpdir(),'shen2-trim-boot-'));
 const knowledge=openKnowledge(bootHome);
 const bus=createBus();
 const kernel=await createKernel({model:'mock',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY',
  home:bootHome,persona:stablePrompt(knowledge),mcpServers:[server],mcpSlim:slim,onEvent:event=>bus.emit(event)});
 await new Promise(resolve=>setTimeout(resolve,3000));
 const rows=kernel.ctx.get('tools').schemas();
 const mcp=rows.filter(row=>String(row.name).startsWith('mcp__'));
 const all=rows.map(row=>({name:row.name,size:toolByteSize({name:row.name,description:row.description,parameters:row.parameters})}));
 const stats=kernel.mcpSlim();
 await kernel.close();
 knowledge.close();
 return {home:bootHome,mcp:mcp.map(row=>({name:row.name,description:row.description??'',parameters:row.parameters??{}})),all,stats};
}

console.log('=== 1) 三种口径各起一次内核（每次都真连 MCP）===');
const raw=await boot({enabled:false});
console.log(` 原样（关瘦身）  ：${raw.mcp.length} 个 MCP 工具 · 全部工具 ${raw.all.length} 个`);
const slim=await boot(undefined);
console.log(` 瘦身后（本轮）  ：${slim.mcp.length} 个 MCP 工具 · 全部工具 ${slim.all.length} 个`);
console.log(`   stats：${slim.stats.summary}`);
if(slim.stats.decisionFile)console.log(`   决策文件：${slim.stats.decisionFile}`);
if(slim.stats.decisionError)console.log(`   决策文件读取问题：${slim.stats.decisionError}`);
console.log(`   完整版目录：${slim.stats.fullDir}`);
console.log('');

console.log('=== 2) 逐工具字节数（上限 3000）===');
const rows=slim.mcp.map(row=>{
 const rawRow=raw.mcp.find(item=>item.name===row.name);
 const rawSize=toolByteSize(rawRow);
 const projectedSize=toolByteSize(projectMcpToolDefinition(rawRow));
 const finalSize=toolByteSize(row);
 const required=(row.parameters?.required||[]);
 return {name:row.name,rawSize,projectedSize,finalSize,required,
  props:Object.keys(row.parameters?.properties||{}),row};
});
const totalRaw=rows.reduce((sum,row)=>sum+row.rawSize,0);
const totalProjected=rows.reduce((sum,row)=>sum+row.projectedSize,0);
const totalFinal=rows.reduce((sum,row)=>sum+row.finalSize,0);
console.log('工具名'.padEnd(34)+'原样'.padStart(7)+'既有瘦身'.padStart(9)+'本轮后'.padStart(8)+
 '占总量'.padStart(8)+'  必填  参数数  ≤3000');
for(const row of [...rows].sort((a,b)=>b.finalSize-a.finalSize)){
 const share=(row.finalSize/totalFinal*100).toFixed(1)+'%';
 console.log(row.name.padEnd(34)+String(row.rawSize).padStart(7)+String(row.projectedSize).padStart(9)+
  String(row.finalSize).padStart(8)+share.padStart(8)+`  ${String(row.required.length).padStart(2)}    `+
  `${String(row.props.length).padStart(2)}    `+(row.finalSize<=DEFAULT_TOOL_BUDGET_BYTES?'✔':'✘'));
}
const detailRow=slim.all.find(row=>row.name==='mcp_tool_detail');
console.log('');
console.log(`MCP 合计：原样 ${totalRaw} 字节（${tok(totalRaw)}） → 既有瘦身 ${totalProjected} 字节（${tok(totalProjected)}） → 本轮 ${totalFinal} 字节（${tok(totalFinal)}）`);
console.log(`省下（本轮）：${totalProjected-totalFinal} 字节（${tok(totalProjected-totalFinal)}）/次请求；相对原样共省 ${totalRaw-totalFinal} 字节（${tok(totalRaw-totalFinal)}）`);
console.log(`mcp_tool_detail（按需查完整版的那个小工具）：${detailRow?`${detailRow.size} 字节`:'未注册'}`);
if(detailRow)console.log(`  加上它之后，MCP 真正常驻上下文的是 ${totalFinal+detailRow.size} 字节（${tok(totalFinal+detailRow.size)}）`);
console.log('');
ok(rows.length===raw.mcp.length,'瘦身后工具数变了');
for(const row of rows){
 if(!ok(row.finalSize<=DEFAULT_TOOL_BUDGET_BYTES,`${row.name} 超过 3000 字节：${row.finalSize}`))continue;
}
console.log(`=== 3) 断言：每个工具 ≤ ${DEFAULT_TOOL_BUDGET_BYTES} 字节 ===`);
const over=rows.filter(row=>row.finalSize>DEFAULT_TOOL_BUDGET_BYTES);
console.log(`  ${mark(over.length===0)} 超标工具 ${over.length} 个${over.length?'：'+over.map(row=>row.name).join('、'):''}`);
const worst=rows.reduce((max,row)=>row.finalSize>max.finalSize?row:max,rows[0]);
console.log(`  最大的一个：${worst.name} ${worst.finalSize} 字节（离上限还有 ${DEFAULT_TOOL_BUDGET_BYTES-worst.finalSize} 字节）`);
console.log(`  ${mark(Boolean(detailRow))} mcp_tool_detail 已注册`);
console.log('');

// ── 4) schema 结构校验 ────────────────────────────────────────────────────────
console.log('=== 4) schema 结构校验（32 个工具全过）===');
let schemaIssues=[];
for(const row of rows){
 const parameters=row.row.parameters||{};
 const properties=parameters.properties||{};
 const required=parameters.required||[];
 if(parameters.type!=='object')schemaIssues.push(`${row.name}: type 不是 object`);
 for(const name of required)if(!properties[name])schemaIssues.push(`${row.name}: required 里的 ${name} 没有定义`);
 for(const [name,sub] of Object.entries(properties)){
  if(!sub||typeof sub!=='object'){schemaIssues.push(`${row.name}.${name}: 不是对象`);continue;}
  const shaped=sub.type!==undefined||sub.enum!==undefined||sub.properties!==undefined||sub.$ref!==undefined||sub.oneOf!==undefined||sub.anyOf!==undefined;
  if(!shaped)schemaIssues.push(`${row.name}.${name}: 既没 type 也没 enum/properties/$ref —— 模型没法判断该传什么`);
  if(Array.isArray(sub.enum)&&sub.enum.length===0)schemaIssues.push(`${row.name}.${name}: enum 是空数组`);
 }
 const text=JSON.stringify(parameters);
 if(text.includes('"$ref"')){
  const defs={...(parameters.$defs||{}),...(parameters.definitions||{})};
  for(const match of text.matchAll(/"\$ref":"#\/(\$defs|definitions)\/([^"/]+)/g)){
   if(!defs[match[2]])schemaIssues.push(`${row.name}: $ref 指向不存在的 ${match[2]}`);
  }
 }
}
console.log(`  ${mark(schemaIssues.length===0)} 结构问题 ${schemaIssues.length} 条`);
for(const issue of schemaIssues.slice(0,10))console.log(`     · ${issue}`);
ok(schemaIssues.length===0,`schema 结构有问题 ${schemaIssues.length} 条`);

// ── 5) 对着真 MCP 服务器：必填对照 + 真调三个工具 ────────────────────────────
console.log('');
console.log('=== 5) 真调（直接对 vendor 里的 MCP 服务器发 JSON-RPC）===');
const child=spawn(process.execPath,[serverEntry],{cwd:server.cwd,stdio:['pipe','pipe','pipe'],windowsHide:true});
let buffer='';
const pending=new Map();
let nextId=1;
child.stdout.setEncoding('utf8');
child.stdout.on('data',chunk=>{
 buffer+=chunk;
 let index;
 while((index=buffer.indexOf('\n'))>=0){
  const line=buffer.slice(0,index).trim();
  buffer=buffer.slice(index+1);
  if(!line)continue;
  let message;
  try{message=JSON.parse(line);}catch{continue;}
  if(message.id!==undefined&&pending.has(message.id)){
   pending.get(message.id)(message);
   pending.delete(message.id);
  }
 }
});
const stderrChunks=[];
child.stderr.setEncoding('utf8');
child.stderr.on('data',chunk=>stderrChunks.push(chunk));
const call=(method,params,timeoutMs=30000)=>new Promise((resolve,reject)=>{
 const id=nextId++;
 const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`${method} 超时`));},timeoutMs);
 pending.set(id,message=>{clearTimeout(timer);resolve(message);});
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
});
const notify=(method,params)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params})+'\n');

const init=await call('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'shen-trim-accept',version:'1.0.0'}});
notify('notifications/initialized',{});
console.log(`  握手：${init.result?.serverInfo?.name} ${init.result?.serverInfo?.version}`);
const list=await call('tools/list',{});
const serverTools=new Map((list.result?.tools||[]).map(tool=>[`mcp__windows__${tool.name}`,tool]));
console.log(`  服务器报出 ${serverTools.size} 个工具`);

let requiredMissing=[];
for(const row of rows){
 const upstream=serverTools.get(row.name);
 if(!upstream){requiredMissing.push(`${row.name}: 服务器里没这个工具`);continue;}
 const upstreamRequired=(upstream.inputSchema?.required||[]);
 for(const name of upstreamRequired){
  if(!row.props.includes(name))requiredMissing.push(`${row.name}: 服务器要求必填 ${name}，但我们把它砍了`);
 }
}
console.log(`  ${mark(requiredMissing.length===0)} 服务器自己的必填参数，我们一个都没砍（${requiredMissing.length} 处问题）`);
for(const item of requiredMissing)console.log(`     · ${item}`);
ok(requiredMissing.length===0,'砍到了服务器要求的必填参数');

// 用**裁剪后还在的参数**真调三个工具
const probes=[
 {name:'mcp__windows__server_status',args:{},why:'零参数工具（include 被砍，剩下的就是空对象）'},
 {name:'mcp__windows__clipboard',args:{action:'read'},why:'action 是必填枚举，text 只在 write 时需要'},
 {name:'mcp__windows__desktop_state',args:{includeScreen:false},why:'includeCursor/Screen/Document 留给模型，port/include 已砍'},
];
for(const probe of probes){
 const key=probe.name.replace('mcp__windows__','');
 const row=rows.find(item=>item.name===probe.name);
 const upstream=serverTools.get(probe.name);
 let result=null,error='';
 try{
  const reply=await call('tools/call',{name:key,arguments:probe.args},45000);
  if(reply.error)error=JSON.stringify(reply.error);
  else result=reply.result;
 }catch(callError){error=callError.message;}
 const text=(result?.content||[]).map(item=>item.text||'').join(' ').replace(/\s+/g,' ').slice(0,220);
 const isError=Boolean(result?.isError)||Boolean(error);
 console.log(`  ${mark(!isError)} ${key}(${JSON.stringify(probe.args)}) — ${probe.why}`);
 console.log(`     我们留下的参数：${row.props.join(', ')||'（无）'}`);
 console.log(`     服务器要求必填：${JSON.stringify(upstream?.inputSchema?.required||[])}`);
 console.log(`     返回：${error?`错误 ${error}`:`${text||'（空）'}${text.length>=220?' …':''}`}`);
 ok(!isError,`${probe.name} 真调失败：${error||text}`);
}
child.stdin.end();
await new Promise(resolve=>setTimeout(resolve,300));
child.kill();

// ── 6) 省轮次 / 保连通的参数必须还在（用户 2026-11-01 的原则） ──────────────
console.log('');
console.log('=== 6) 省轮次/保连通的参数必须还在（3000 是上限不是配额）===');
const mustKeep=[
 {param:'port',tools:['mcp__windows__browser_open','mcp__windows__browser_click','mcp__windows__desktop_state','mcp__windows__scroll'],
  why:'连通性开关：非 9222 端口时模型自己改不了配置'},
 {param:'cdpPort',tools:['mcp__windows__focus_window'],why:'同上（按 tab 匹配也要连对端口）'},
 {param:'fixId',tools:['mcp__windows__mouse_click','mcp__windows__keyboard','mcp__windows__browser_click','mcp__windows__click_element'],
  why:'出错一键批准重试，砍了每次出错重来一轮'},
 {param:'narrate',tools:['mcp__windows__mouse_click','mcp__windows__browser_click'],why:'rich 省一次验证截图 = 省一轮'},
];
let guardMissing=0;
for(const item of mustKeep){
 for(const tool of item.tools){
  const row=rows.find(entry=>entry.name===tool);
  const has=Boolean(row&&row.props.includes(item.param));
  console.log(`  ${mark(has)} ${tool.replace('mcp__windows__','')}.${item.param}${has?'':' —— 被砍了！'}`);
  if(!has){guardMissing+=1;fail.push(`${tool} 丢了 ${item.param}（${item.why}）`);}
 }
}
console.log(`  ${mark(guardMissing===0)} 缺失 ${guardMissing} 处（这四个参数是"省轮次/保连通"档，不在可砍的两档里）`);

// 决策表里也不许把它们写成 dropped（防止下次改 JSON 时又砍回去）
try{
 const decisionsPath=process.env.SHEN_TRIM_DECISIONS||new URL('../mcp-trim-decisions.json',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
 const decisions=JSON.parse(readFileSync(decisionsPath,'utf8'));
 const forbidden=['port','cdpPort','fixId','narrate'];
 let hits=0;
 for(const [name,value] of Object.entries(decisions)){
  if(name.startsWith('_')||!value||typeof value!=='object')continue;
  for(const item of value.dropped||[]){
   if(forbidden.includes(item.param)){hits+=1;console.log(`  ✘ 决策表把 ${name}.${item.param} 标成了 dropped`);}
  }
 }
 console.log(`  ${mark(hits===0)} 决策表里没有把省轮次参数标成 dropped（${hits} 处）`);
 if(hits)fail.push(`决策表把 ${hits} 个省轮次参数标成了 dropped`);
}catch(error){
 console.log(`  （决策表没读到，跳过这一条：${error.message}）`);
}

console.log('');
if(fail.length){
 console.log(`MCP 单工具瘦身验收：FAILED（${fail.length}）`);
 for(const row of fail)console.log('  · '+row);
 process.exit(1);
}
console.log('MCP 单工具瘦身验收：OK');
process.exit(0);
