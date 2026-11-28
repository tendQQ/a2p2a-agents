import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createPluginHost} from '../src/plugins/host.mjs';
import {setPluginState} from '../src/plugins/store.mjs';
import {detectWindowsMcp,MCP_CALL_TIMEOUT_MS} from '../src/windows-mcp.mjs';
import {createKernel} from '../src/runtime.mjs';
import {childEnv} from './_test-env.mjs';

/**
 * 用离线 stdio 夹具替代不随包的 Windows vendor；通过兼容插件登记后握手，最后查内核工具名。
 */
const home=mkdtempSync(join(tmpdir(),'shen-wmcp-'));

if(process.platform!=='win32'){
 console.log('SKIP: Windows MCP detection is win32-only.');
 process.exit(0);
}
const vendor=join(home,'isolated-vendor');
mkdirSync(vendor);
writeFileSync(join(vendor,'package.json'),'{"type":"commonjs"}\n');
const entry=join(vendor,'index.js');
writeFileSync(entry,`const {createInterface}=require('node:readline');
const methods={initialize:()=>({protocolVersion:'2024-11-05',serverInfo:{name:'desktop-fixture',version:'1'},capabilities:{tools:{}},instructions:process.cwd()}),
 'tools/list':()=>({tools:[{name:'screenshot',description:'Fixture screenshot tool; no desktop access',inputSchema:{type:'object',properties:{}}}]}),
 ping:()=>({})};
createInterface({input:process.stdin}).on('line',line=>{const {method,id}=JSON.parse(line);if(id!==undefined)console.log(JSON.stringify({jsonrpc:'2.0',id,result:methods[method]?.()??{}}));});`);
assert.equal(detectWindowsMcp({home,root:join(home,'absent'),env:{}}),null);
const detected=detectWindowsMcp({home,root:vendor,env:{}});
assert.deepEqual(detected,{serverName:'windows',transport:'stdio',command:process.execPath,args:[entry],cwd:vendor,
 env:{},toolCallTimeoutMs:60000,failOnStartupError:false,source:'vendored'});

// Load the optional, non-shipping adapter via ordinary user-plugin discovery.
const archive=join(import.meta.dirname,'..','_removed-plugins','mcp-desktop');
const plug=join(home,'plugins','mcp-desktop');
mkdirSync(plug,{recursive:true});
for(const name of ['shen-plugin.json','copy.mjs'])copyFileSync(join(archive,name),join(plug,name));
writeFileSync(join(plug,'index.mjs'),`export {default} from ${JSON.stringify(pathToFileURL(join(archive,'index.mjs')).href)};`);
setPluginState(home,'mcp-desktop',{enabled:true,config:{vendorRoot:vendor}});
const host=createPluginHost({root:home,home});
await host.start();
assert.equal(host.state('mcp-desktop'),'ready',JSON.stringify(host.list()));
const registry=host.mcpServers();
assert.deepEqual(registry,[detected]);
console.log('host.mcpServers():',JSON.stringify(registry));
const [registered]=registry;

/** 极简 MCP stdio 客户端：换行分隔的 JSON-RPC。 */
async function mcpHandshake(server){
 const child=spawn(server.command,server.args,{cwd:server.cwd,env:childEnv({...(server.env||{})}),stdio:['pipe','pipe','pipe'],windowsHide:true});
 let buffer='';
 const pending=new Map();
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
    const {resolve,reject}=pending.get(message.id);
    pending.delete(message.id);
    if(message.error)reject(new Error(message.error.message||JSON.stringify(message.error)));
    else resolve(message.result);
   }
  }
 });
 let stderr='';
 child.stderr.setEncoding('utf8').on('data',text=>{stderr+=text;});
 const fail=error=>{for(const {reject} of pending.values())reject(error);pending.clear();};
 child.once('error',fail);
 child.once('close',code=>fail(Error(`MCP fixture exited ${code}: ${stderr}`)));
 const call=(id,method,params)=>{
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  return new Promise((resolve,reject)=>{
   pending.set(id,{resolve,reject});
   setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error(`MCP 调用超时：${method}`));}},30000).unref?.();
  });
 };
 const notify=(method,params)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params})+'\n');
 try{
  const init=await call(1,'initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'shen',version:'0.1.0'}});
  notify('notifications/initialized',{});
  const list=await call(2,'tools/list',{});
  return {init,tools:(list?.tools||[]).map(tool=>tool.name)};
 }finally{
  try{child.kill();}catch{}
 }
}

try{
 const {init,tools}=await mcpHandshake(registered);
 assert.deepEqual(init,{protocolVersion:'2024-11-05',serverInfo:{name:'desktop-fixture',version:'1'},capabilities:{tools:{}},instructions:vendor});
 console.log('stdio initialize:',JSON.stringify(init));
 assert.deepEqual(tools,['screenshot'],'stdio fixture tool inventory');
 // 单次调用 60 秒到点松手：卡住的宏不能把人一直吊着
 assert.equal(detected.toolCallTimeoutMs,60000,'单次调用超时要保留 60 秒');
 assert.equal(MCP_CALL_TIMEOUT_MS,60000);
 console.log('✔ 单次调用超时 60 秒（到点自动松手）');

 // 挂进内核，确认工具名以 mcp__windows__ 出现
 const kernel=await createKernel({
  models:[{id:'m',baseURL:'http://127.0.0.1:1/v1',model:'x',apiKeyEnv:'K',contextWindow:8192,maxTokens:1024}],
  home,persona:'x',onEvent:()=>{},mcpServers:[registered]});
 try{
  const names=kernel.ctx.get('tools').schemas().map(s=>s.name).filter(n=>n.startsWith('mcp__windows__'));
  assert.deepEqual(names,['mcp__windows__screenshot']);
  console.log('kernel tools:',JSON.stringify(names));
 }finally{await kernel.close();}
 console.log('shen windows-mcp tests: OK');
}finally{
 await host.stopAll();
}
