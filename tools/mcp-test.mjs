import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {loadMcpServers} from '../src/mcp.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-mcp-'));

// ---------- 配置校验 ----------
const mcpConfig=[{serverName:'fake',transport:'stdio',command:process.execPath,args:[join(here,'fake-mcp-server.mjs')],cwd:here}];
writeFileSync(join(home,'mcp.json'),JSON.stringify(mcpConfig));
const servers=loadMcpServers(home);
assert.equal(servers.length,1);
assert.equal(servers[0].transport,'stdio');
assert.equal(servers[0].failOnStartupError,true);
writeFileSync(join(home,'mcp.json'),JSON.stringify([{serverName:'坏 名字'}]));
assert.throws(()=>loadMcpServers(home),/serverName/);
writeFileSync(join(home,'mcp.json'),JSON.stringify([{serverName:'x',transport:'streamable-http'}]));
assert.throws(()=>loadMcpServers(home),/缺少 url/);
writeFileSync(join(home,'mcp.json'),JSON.stringify(mcpConfig));

// ---------- 真连外部 MCP 进程 ----------
const model=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'s',choices:[{index:0,delta:{role:'assistant',content:'好的。'},finish_reason:null}]});
 send({id:'s',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>model.listen(0,'127.0.0.1',r));

const knowledge=openKnowledge(home);
const bus=createBus();
const warnings=[];
bus.on(e=>{if(e.type==='warning')warnings.push(e.message);});
const kernel=await createKernel({model:'mock',baseURL:`http://127.0.0.1:${model.address().port}/v1`,apiKeyEnv:'SHEN_API_KEY',home,persona:stablePrompt(knowledge),mcpServers:servers,onEvent:e=>bus.emit(e)});
process.env.SHEN_API_KEY='mock';

try{
 const names=kernel.ctx.get('tools').schemas().map(s=>s.name);
 assert.ok(names.includes('fake_echo'),`MCP 工具没有注册：${names.filter(n=>n.startsWith('fake_')).join(',')||'(无)'}`);
 assert.ok(warnings.some(w=>/已连接 MCP/.test(w)),'应当报告 MCP 已连接');
 console.log('shen mcp test: OK');
}finally{
 await kernel.close();
 knowledge.close();
 await new Promise(r=>model.close(r));
}
