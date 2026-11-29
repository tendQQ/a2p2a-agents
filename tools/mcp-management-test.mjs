import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {childEnv} from './_test-env.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {openKnowledge} from '../src/knowledge.mjs';

const root=mkdtempSync(join(tmpdir(),'a2p2a-mcp-management-'));
const home=join(root,'home'),cwd=join(root,'cwd');
mkdirSync(home);mkdirSync(cwd);
const cli=resolve(import.meta.dirname,'../bin/shen.mjs');
const fixture=join(import.meta.dirname,'external-mcp-fixture.mjs');
const retired=['mcp_list','mcp_add','mcp_remove','mcp_test'];
const sentinel='fixture-secret-SHOULD-NOT-BE-LOGGED-d495';
const missing=join(cwd,'does-not-exist.exe');
const leaking=join(cwd,'reject-init.mjs');
const startLog=join(cwd,'fixture-starts.txt');
writeFileSync(leaking,`import {createInterface} from 'node:readline';
 for await(const line of createInterface({input:process.stdin})){
  const {id}=JSON.parse(line);
  process.stderr.write(process.env.MCP_SENTINEL+'\\n');
  if(id!==undefined)console.log(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32000,message:'fixture refused: '+process.env.MCP_SENTINEL}}));
 }`);

const requests=new Map();
const service=createServer(async(req,res)=>{
 if(req.url!=='/v1/chat/completions'){res.writeHead(404).end();return;}
 let raw='';for await(const chunk of req)raw+=chunk;
 const request=JSON.parse(raw),user=request.messages.findLast(row=>row.role==='user')?.content;
 const label=typeof user==='string'?user:user?.map(part=>part.text).join('');
 requests.set(label,request.tools.map(row=>row.function.name));
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=(delta,finish_reason)=>res.write(`data: ${JSON.stringify({id:`local-${requests.size}`,choices:[{index:0,delta,finish_reason}]})}\n\n`);
 send({role:'assistant',content:`mock completed: ${label}`},null);
 send({},'stop');
 res.end('data: [DONE]\n\n');
});
const cliEnv=childEnv({A2P2A_HOME:home,HOME:home,USERPROFILE:home,SHEN_LANG:'en',SHEN_API_KEY:'fake',NO_COLOR:'1'});
await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
try{
 writeFileSync(join(home,'config.json'),JSON.stringify({language:'en',baseURL:`http://127.0.0.1:${service.address().port}/v1`,model:'mock'}));
 writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{'connector-wechat':{enabled:false}}}));
 const stdio=`--stdio "${process.execPath}"`;
 const batches=[
  [[], 'baseline'],
  [[`/mcp add managed ${stdio} --cwd . --env "FIXTURE_START_LOG=${startLog}" --env "MCP_SENTINEL=${sentinel}" -- "${fixture}" main`], 'after add'],
  [['/mcp list','/mcp test managed','/mcp-servers'], 'after test'],
  [['/mcp remove managed','/mcp list','/mcp-servers'], 'after remove'],
  [[`/mcp add broken --stdio "${missing}"`,`/mcp add broken ${stdio} -- "${fixture}" main`,
    `/mcp add leaking ${stdio} --env "MCP_SENTINEL=${sentinel}" -- "${leaking}"`,
    '/mcp test leaking','/mcp remove leaking'], 'after failures'],
 ];
 const cliResult=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[cli,'--cli'],{cwd,env:cliEnv,windowsHide:true,stdio:'pipe'});
  let stdout='',stderr='',next=0;
  const timer=setTimeout(()=>{child.kill();reject(Error(`CLI timeout after ${next} batches`));},40000);
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({code,stdout,stderr});});
  child.stdout.setEncoding('utf8').on('data',chunk=>{
   stdout+=chunk;
   if(!next&&!/Mode\s+cli/.test(stdout))return;
   if(next&&!stdout.includes(`mock completed: ${batches[next-1]?.[1]}`))return;
   if(next<batches.length){
    const [commands,label]=batches[next++];
    child.stdin.write([...commands,label].join('\n')+'\n');
   }else if(next===batches.length){next++;child.stdin.end('/exit\n');}
  });
  child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
 });
 assert.ok(!JSON.stringify(cliResult).includes(sentinel),'CLI stdout/stderr must not contain the env value');
 console.log('RAW INTERACTIVE STDOUT\n'+cliResult.stdout);
 console.log('RAW INTERACTIVE STDERR\n'+cliResult.stderr);
 assert.equal(cliResult.code,0,cliResult.stdout+'\n'+cliResult.stderr);
 const baseline=requests.get('baseline');
 const sorted=items=>items.toSorted();
 const knowledge=openKnowledge(home);
 let backend;
 try{backend=backendTools({home,knowledge,workspace:{id:'demo',path:cwd},taskId:1}).map(tool=>tool.name);}
 finally{knowledge.close();}
 for(const names of [backend,...requests.values()])for(const name of retired)assert.ok(!names.includes(name),name);
 assert.equal(requests.size,batches.length);
 const withMcp=sorted([...baseline,'managed_echo','managed_fail']);
 assert.deepEqual(sorted(requests.get('after add')),withMcp);
 assert.deepEqual(sorted(requests.get('after test')),withMcp,'probe must not register a second copy');
 assert.deepEqual(sorted(requests.get('after remove')),sorted(baseline));
 assert.deepEqual(sorted(requests.get('after failures')),sorted(baseline));
 assert.equal(readFileSync(startLog,'utf8').trim().split(/\r?\n/).length,2,'live connection and test are separate');
 const afterAdd=cliResult.stdout.split('mock completed: baseline')[1].split('mock completed: after add')[0];
 const afterTest=cliResult.stdout.split('mock completed: after add')[1].split('mock completed: after test')[0];
 const afterRemove=cliResult.stdout.split('mock completed: after test')[1].split('mock completed: after remove')[0];
 assert.match(afterAdd,/Added managed[\s\S]*MCP managed: 2 tools \(\d+ ms\)[\s\S]*"managed_echo"[\s\S]*"managed_fail"[\s\S]*next model request/);
 assert.match(afterTest,/managed · stdio · connected · 2/);
 assert.match(afterTest,/MCP managed: 2 tools \(\d+ ms\)[\s\S]*^  "echo"\r?\n  "fail"/m);
 assert.match(afterTest,/Registered 1 MCP server\(s\): managed \(stdio\)[\s\S]*managed · connected/);
 assert.match(afterRemove,/Configuration removed and tools unloaded[\s\S]*No user MCP servers configured[\s\S]*No MCP servers configured/);
 assert.match(cliResult.stdout,/Added broken[\s\S]*does-not-exist\.exe.*ENOENT[\s\S]*Saved the configuration, but no tools are registered now/);
 assert.match(cliResult.stdout,/already exists\. Configured or active names: broken/);
 assert.match(cliResult.stdout,/Added leaking[\s\S]*fixture refused: \[REDACTED\]/);
 assert.match(cliResult.stdout,/Error:.*fixture refused: \[REDACTED\]/);
 const config=JSON.parse(readFileSync(join(home,'mcp.json'),'utf8'));
 assert.deepEqual(config.map(row=>row.serverName),['broken']);
 assert.equal(config[0].command,missing,'failed attach persists and collision does not overwrite');
 const sessionFiles=readdirSync(join(home,'sessions'),{recursive:true}).filter(name=>name.endsWith('.jsonl'));
 assert.ok(sessionFiles.length,'session privacy assertion must inspect actual files');
 for(const name of sessionFiles)assert.ok(!readFileSync(join(home,'sessions',name),'utf8').includes(sentinel),name);
 const execute=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd,env:cliEnv,encoding:'utf8',timeout:10000});
 const rejected=execute('mcp','test','broken');
 assert.equal(rejected.status,1);
 assert.match(rejected.stdout+rejected.stderr,/does-not-exist\.exe.*ENOENT/);
 const removed=execute('mcp','remove','broken');
 assert.equal(removed.status,0);
 assert.match(removed.stdout,/Configuration removed; the server will not load on the next app start/);
 assert.deepEqual(JSON.parse(readFileSync(join(home,'mcp.json'),'utf8')),[]);
 const audit=readFileSync(join(home,'mcp-audit.jsonl'),'utf8');
 assert.ok(!audit.includes(sentinel));
 const lines=audit.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 assert.ok(lines.every(row=>row.source==='slash'));
 assert.deepEqual(lines.map(row=>[row.event,row.serverName,row.phase]),[
  ['mcp_add','managed','before-write'],['mcp_remove','managed','before-write'],
  ['mcp_add','broken','before-write'],['mcp_add','broken','rejected'],
  ['mcp_add','leaking','before-write'],['mcp_remove','leaking','before-write'],
  ['mcp_remove','broken','before-write'],
 ]);
 assert.deepEqual(lines[0].envKeys,['FIXTURE_START_LOG','MCP_SENTINEL']);
 assert.deepEqual(lines[4].envKeys,['MCP_SENTINEL']);
 console.log('RAW AUDIT\n'+audit.trimEnd());
 console.log('PASS: management tools absent; slash lifecycle, diagnostics and audit preserved');
} finally{await new Promise(resolve=>service.close(resolve));}
