// 一次性测量：**真的**内置桌面 MCP（vendor/desktop-touch-mcp）挂上前后的 schema 字符数。
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';

const server=detectWindowsMcp({});
if(!server){console.log('没有检测到内置桌面 MCP');process.exit(0);}
console.log(`内置 MCP：${server.serverName} · ${server.args?.[0]}`);

async function measure(slim){
 const home=mkdtempSync(join(tmpdir(),'shen2-measure-'));
 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({model:'mock',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY',
  home,persona:stablePrompt(knowledge),mcpServers:[server],mcpSlim:slim,onEvent:event=>bus.emit(event)});
 await new Promise(resolve=>setTimeout(resolve,2500));
 const rows=kernel.ctx.get('tools').schemas();
 const mcp=rows.filter(row=>row.name.startsWith('mcp__'));
 const chars=mcp.reduce((sum,row)=>sum+JSON.stringify(row.parameters||{}).length+String(row.description||'').length,0);
 const stats=kernel.mcpSlim();
 await kernel.close();
 knowledge.close();
 return {count:mcp.length,chars,stats,total:rows.length,
  totalChars:rows.reduce((sum,row)=>sum+JSON.stringify(row.parameters||{}).length+String(row.description||'').length,0)};
}

const off=await measure({enabled:false});
const on=await measure(undefined);
const tok=n=>Math.round(n/4);
console.log(`\n不瘦身：MCP ${off.count} 个工具 · schema ${off.chars} 字符（≈${tok(off.chars)} token）· 全部工具 ${off.total} 个 / ${off.totalChars} 字符（≈${tok(off.totalChars)} token）`);
console.log(`瘦身后：MCP ${on.count} 个工具 · schema ${on.chars} 字符（≈${tok(on.chars)} token）· 全部工具 ${on.total} 个 / ${on.totalChars} 字符（≈${tok(on.totalChars)} token）`);
console.log(`省下：${off.chars-on.chars} 字符（≈${tok(off.chars-on.chars)} token/次请求）`);
console.log(`提示词说明：${on.stats.instructionsBefore} → ${on.stats.instructionsAfter} 字符`);
console.log(`摘录：${on.stats.summary||''}`);
