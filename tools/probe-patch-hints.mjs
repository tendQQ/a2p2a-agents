// 查 MCP 瘦身会不会把 [SHEN PATCH] 操作提示截掉（那些提示是特意加进工具说明的）。
import {spawn} from 'node:child_process';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {projectMcpToolDefinition} from '../src/mcp-slim.mjs';

const server=detectWindowsMcp();
if(!server){console.log('没有内置桌面 MCP，跳过');process.exit(0);}
const child=spawn(server.command,server.args,{cwd:server.cwd,env:{...process.env,...(server.env||{})},stdio:['pipe','pipe','ignore'],windowsHide:true});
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
try{
 await call(1,'initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'probe',version:'1'}});
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized',params:{}})+'\n');
 const list=await call(2,'tools/list',{});
 const withPatch=(list?.tools||[]).filter(tool=>/\[SHEN PATCH\]/.test(tool.description||''));
 console.log(`原始带 [SHEN PATCH] 的工具：${withPatch.length} 个`);
 let lost=0;
 for(const tool of withPatch){
  const slim=projectMcpToolDefinition({name:`mcp__windows__${tool.name}`,description:tool.description,parameters:tool.inputSchema});
  const kept=/\[SHEN PATCH\]/.test(slim.description);
  if(!kept)lost+=1;
  console.log(`  ${tool.name}: 原 ${tool.description.length} → 瘦 ${slim.description.length} · 提示${kept?'保留':'**丢了**'}`);
 }
 console.log(lost?`丢了 ${lost} 个 —— 瘦身把特意加的操作提示截掉了，必须修`:'全部保留');
}finally{
 try{child.kill();}catch{}
}
