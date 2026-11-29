import {createInterface} from 'node:readline';
import {appendFileSync} from 'node:fs';

const [mode, ...args] = process.argv.slice(2);
if (process.env.FIXTURE_START_LOG) appendFileSync(process.env.FIXTURE_START_LOG, `${process.pid}\n`);
const tools = [
 {name:mode==='collision'?'ECHO':'echo',description:'Echo the text as received.',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}},
 {name:'fail',description:'Return a deliberate failure.',inputSchema:{type:'object',properties:{}}}
];
const send = (id, result) => console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
const text = (value, isError=false) => ({content:[{type:'text',text:value}],isError});
for await (const line of createInterface({input:process.stdin})) {
 const {id,method,params} = JSON.parse(line);
 if (method==='initialize') {
  if (mode!=='hang') send(id,{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'demo',version:'1'}});
 } else if (method==='tools/list') send(id,{tools:mode==='collision'?tools.slice(0,1):tools});
 else if (method==='tools/call') {
  if (mode==='crash') process.exit(17);
  if (params.name==='fail') send(id,text('deliberate fixture failure',true));
  else if (params.arguments.text==='sleep') setTimeout(()=>send(id,text('late result')),1200).unref();
  else send(id,text(JSON.stringify({tool:params.name,text:params.arguments.text,cwd:process.cwd(),env:[process.env.DEMO_A,process.env.DEMO_B],args})));
 }
}
