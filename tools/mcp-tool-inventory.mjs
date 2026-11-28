/**
 * 逐工具量体积：把**真的**内置桌面 MCP 挂上，导出每个工具的序列化字节数。
 *
 * 为什么要逐工具（而不是只看总量）：用户口径是「单个工具的 schema ≤3000 字节」，
 * 总量小不代表没有单点膨胀——一个 20K 的工具就能顶掉别的 6 个。
 *
 * 输出两种口径：
 *   raw  = 关掉瘦身（原样注册，模型真会收到的那份）
 *   slim = 现有瘦身链（描述取第一句 + 投影 schema）
 * 每个都同时给 `param`（parameters 单独序列化）和 `bytes`（{name,description,parameters} 整份）。
 *
 * 用法：node tools/mcp-tool-inventory.mjs [--json]
 */
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';

const asJson=process.argv.includes('--json');
const server=detectWindowsMcp({});
if(!server){console.error('没有检测到内置桌面 MCP，量不了');process.exit(1);}

const bytesOf=value=>Buffer.byteLength(typeof value==='string'?value:JSON.stringify(value??{}),'utf8');
const shapeOf=row=>{
 const definition={name:row.name,description:row.description??'',parameters:row.parameters??{}};
 return {param:bytesOf(row.parameters??{}),desc:bytesOf(row.description??''),bytes:bytesOf(definition)};
};

async function measure(slim){
 const home=mkdtempSync(join(tmpdir(),'shen2-inventory-'));
 process.stdout.write(`临时 SHEN_HOME：${home}\n`);
 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({model:'mock',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY',
  home,persona:stablePrompt(knowledge),mcpServers:[server],mcpSlim:slim,onEvent:event=>bus.emit(event)});
 await new Promise(resolve=>setTimeout(resolve,3000));
 const rows=kernel.ctx.get('tools').schemas().filter(row=>String(row.name).startsWith('mcp__'));
 const tools=rows.map(row=>({name:row.name,description:row.description??'',parameters:row.parameters??{},
  ...shapeOf(row)}));
 const stats=kernel.mcpSlim();
 await kernel.close();
 knowledge.close();
 return {tools,stats};
}

const raw=await measure({enabled:false});
const slim=await measure(undefined);
const rawMap=new Map(raw.tools.map(row=>[row.name,row]));
const table=slim.tools.map(row=>{
 const rawRow=rawMap.get(row.name)||{bytes:0,param:0,desc:0,description:'',parameters:{}};
 return {name:row.name,rawBytes:rawRow.bytes,rawParam:rawRow.param,rawDesc:rawRow.desc,
  slimBytes:row.bytes,slimParam:row.param,slimDesc:row.desc,
  over3000:row.bytes>3000,
  properties:Object.keys(row.parameters?.properties||{}),
  required:Array.isArray(row.parameters?.required)?row.parameters.required:[],
  description:row.description,parameters:row.parameters,rawDescription:rawRow.description,
  rawParameters:rawRow.parameters};
});
const totalRaw=table.reduce((sum,row)=>sum+row.rawBytes,0);
const totalSlim=table.reduce((sum,row)=>sum+row.slimBytes,0);
for(const row of table){
 row.shareOfRaw=totalRaw?Math.round(row.rawBytes/totalRaw*1000)/10:0;
}

if(asJson){
 console.log(JSON.stringify({tools:table,totalRaw,totalSlim,
  instructions:{before:raw.stats.instructionsBefore,after:slim.stats.instructionsAfter}},null,1));
} else {
 console.log(`临时 SHEN_HOME（raw）：${'(见上)'}`);
 console.log(`工具数：${table.length}`);
 console.log(`总量：raw ${totalRaw} 字节（≈${Math.round(totalRaw/4)} token）→ 既有瘦身 ${totalSlim} 字节（≈${Math.round(totalSlim/4)} token）`);
 const over=table.filter(row=>row.over3000);
 console.log(`超过 3000 字节的工具：${over.length} / ${table.length}`);
 console.log('');
 console.log('name'.padEnd(34)+'rawBytes'.padStart(10)+'rawParam'.padStart(10)+'rawDesc'.padStart(9)+
  'slimBytes'.padStart(11)+'占raw%'.padStart(8)+'  超3000');
 for(const row of [...table].sort((a,b)=>b.rawBytes-a.rawBytes)){
  console.log(row.name.padEnd(34)+String(row.rawBytes).padStart(10)+String(row.rawParam).padStart(10)+
   String(row.rawDesc).padStart(9)+String(row.slimBytes).padStart(11)+
   (row.shareOfRaw+'%').padStart(8)+'  '+(row.over3000?'★ 超':''));
 }
 const dump=process.env.SHEN_MCP_DUMP;
 if(dump){
  writeFileSync(dump,JSON.stringify({tools:table,totalRaw,totalSlim},null,1),'utf8');
  console.log(`\n逐工具明细已写入：${dump}`);
 }
}
