// 一次性探针：量**系统提示词**里到底有没有 MCP 那 5K 字符的说明。
// 做法：起一个假模型服务器，把真实请求体抓下来，比较"挂 MCP / 不挂 MCP"的系统提示词长度。
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';

const server=detectWindowsMcp({});
let seen=[];
const model=createServer(async(req,res)=>{
 let body='';
 for await(const chunk of req)body+=chunk;
 try{seen.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
 send({id:'s',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'s',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>model.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;
process.env.SHEN_API_KEY='mock';

async function run(withMcp){
 const home=mkdtempSync(join(tmpdir(),'shen2-delta-'));
 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',home,
  persona:stablePrompt(knowledge),mcpServers:withMcp&&server?[server]:[],
  mcpSlim:{enabled:true},onEvent:event=>bus.emit(event)});
 seen=[];
 await kernel.createAgent({sessionId:'probe-main',tools:[]});
 await kernel.submit('probe-main','说一句话');
 await new Promise(r=>setTimeout(r,500));
 const req=seen.at(-1)||{};
 const system=(req.messages||[]).find(m=>m.role==='system');
 const text=typeof system?.content==='string'?system.content:JSON.stringify(system?.content??'');
 const toolChars=JSON.stringify(req.tools||[]).length;
 await kernel.close();
 knowledge.close();
 return {systemChars:text.length,toolCount:(req.tools||[]).length,toolChars,text};
}

const off=await run(false);
const on=await run(true);
console.log(`不挂 MCP：系统提示词 ${off.systemChars} 字符 · 工具 ${off.toolCount} 个 / ${off.toolChars} 字符`);
console.log(`挂 MCP  ：系统提示词 ${on.systemChars} 字符 · 工具 ${on.toolCount} 个 / ${on.toolChars} 字符`);
console.log(`差值    ：系统提示词 +${on.systemChars-off.systemChars} 字符 · 工具 +${on.toolChars-off.toolChars} 字符`);
const hit=/desktop|MCP server|windows/i.test(on.text);
console.log(`系统提示词里出现 desktop/MCP/windows 字样：${hit}`);
if(hit){
 const index=on.text.search(/desktop|MCP server|windows/i);
 console.log(`片段：${on.text.slice(Math.max(0,index-120),index+400)}`);
}
await new Promise(r=>model.close(r));
