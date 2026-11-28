import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-dbg-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-dbg-ws-'));
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;const parsed=JSON.parse(body);
 console.log('[server] messages:',(parsed.messages||[]).map(m=>m.role).join(','));
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 const hasTool=(parsed.messages||[]).some(m=>m.role==='tool');
 if(!hasTool){
  send({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好的，我去查一下。'},finish_reason:null}]});
  send({id:'1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'memory_search',arguments:'{"query":"天气"}'}}]},finish_reason:null}]});
  send({id:'1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:800,completion_tokens:12,prompt_tokens_details:{cached_tokens:640}}});
 }else{
  send({id:'2',choices:[{index:0,delta:{role:'assistant',content:'今天天气是晴。'},finish_reason:null}]});
  send({id:'2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:900,completion_tokens:20,prompt_tokens_details:{cached_tokens:768}}});
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;
process.env.SHEN_HOME=home;
const {saveConfig,HOME}=await import('../src/config.mjs');
const {saveKey}=await import('../src/models.mjs');
saveKey(HOME,'SHEN_API_KEY','mock-key');saveConfig({baseURL,model:'mock'});
const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{cwd:workspace,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
child.stdin.end('今天天气怎么样？\n/exit\n');
await new Promise(r=>child.on('close',r));
console.log('--- stdout ---');console.log(out);
console.log('--- stderr ---');console.log(err.split('\n').filter(l=>!/ExperimentalWarning|trace-warnings/.test(l)).join('\n'));
server.close();
