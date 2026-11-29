import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {childEnv} from './_test-env.mjs';

const temp=mkdtempSync(join(tmpdir(),'external-mcp-'));
const home=join(temp,'home'), cwd=join(temp,'empty'), serverCwd=join(temp,'fixture cwd');
for (const dir of [home,cwd,serverCwd]) mkdirSync(dir);
const cli=resolve(import.meta.dirname,'../bin/shen.mjs'), fixture=join(import.meta.dirname,'external-mcp-fixture.mjs');
const env=childEnv({A2P2A_HOME:home,HOME:home,USERPROFILE:home,SHEN_LANG:'en',SHEN_API_KEY:'fixture',NO_COLOR:'1'});
function run(args,{input,live}={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[cli,...args],{cwd,env,windowsHide:true,stdio:'pipe'});
  let stdout='',stderr='';
  const timer=setTimeout(()=>{child.kill();reject(Error(`CLI timeout: ${stdout}\n${stderr}`));},30000);
  child.on('error',reject);
  child.on('close',code=>{clearTimeout(timer);resolve({stdout,stderr,code});});
  child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;live?.(child,stdout);});
  child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
  if (!live) child.stdin.end(input);
 });
}
function evidence(label,result,code=0) {
 console.log(`\n$ ${label} [exit ${result.code}]\n${result.stdout.trimEnd()}`);
 assert.equal(result.code,code,result.stderr);
 return result.stdout;
}
const models=[];
const tools=[{name:'ping',description:'Loopback HTTP ping.',inputSchema:{type:'object',properties:{}}}];
const starts={http:0,deletes:0};
const calls={
 'stdio success':['demo_echo',{text:'fixture echo'}],
 'stdio failure':['demo_fail',{}],
 'collision':['demo_echo_2',{text:'collision'}],
 'call timeout':['demo_echo',{text:'sleep'}],
 'process exit':['crash_echo',{text:'trigger'}],
 'HTTP success':['loop_ping',{}]
};
const server=createServer(async(req,res)=>{
 let body='';
 for await (const chunk of req) body+=chunk;
 if (req.url==='/mcp') {
  if (req.headers['x-fixture']!=='verified') {res.writeHead(401);res.end();return;}
  if (req.method==='DELETE') {starts.deletes++;res.writeHead(204);res.end();return;}
  if (req.method==='GET') {res.writeHead(405);res.end();return;}
  const {id,method}=JSON.parse(body);
  if (id===undefined) {res.writeHead(202);res.end();return;}
  let result,error;
  if (method==='initialize') {
   const session=`fixture-${++starts.http}`;
   res.setHeader('mcp-session-id',session);
   result={protocolVersion:'2025-03-26',serverInfo:{name:'loopback',version:'1'},capabilities:{tools:{}}};
  } else if (method==='tools/list') result={tools};
  else if (method==='tools/call') result={content:[{type:'text',text:'pong from loopback'}]};
  else error={code:-32601,message:'Method not found'};
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})}));
  return;
 }
 if (req.url!=='/v1/chat/completions') {res.writeHead(404);res.end();return;}
 const request=JSON.parse(body);
 const user=request.messages.findLast(row=>row.role==='user')?.content;
 const label=typeof user==='string'?user:user?.map(part=>part.text).join('');
 const result=request.messages.at(-1)?.role==='tool'?request.messages.at(-1):null;
 models.push({label,tools:request.tools,result});
 const send=(delta,finish_reason)=>res.write(`data: ${JSON.stringify({id:`mock-${models.length}`,choices:[{index:0,delta,finish_reason}]})}\n\n`);
 res.writeHead(200,{'content-type':'text/event-stream'});
 if (calls[label]&&!result) {
  const [name,args]=calls[label];
  send({role:'assistant',tool_calls:[{index:0,id:`call-${models.length}`,type:'function',function:{name,arguments:JSON.stringify(args)}}]},null);
  send({},'tool_calls');
 } else {
  send({role:'assistant',content:`mock completed: ${label}`},null);
  send({},'stop');
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const json=(file,value)=>writeFileSync(join(home,file),JSON.stringify(value),'utf8');
const startLog=join(home,'crash-starts.log');
try {
 const help=evidence('a2p2a --help (clean cwd and temporary HOME)',await run(['--help']));
 assert.match(help,/\/mcp.*test/);
 json('config.json',{language:'en',baseURL:`${base}/v1`,model:'mock'});
 json('plugins.json',{version:1,plugins:{'connector-wechat':{enabled:false},'mcp-servers':{enabled:false}}});
 const add=async(name,...args)=>evidence(`a2p2a mcp add ${name}`,await run(['mcp','add',name,...args]));
 await add('demo','--stdio',process.execPath,fixture,'main','--cwd',serverCwd,'--env','DEMO_A=a=b','--env','DEMO_B=two words','--','--cwd','literal value');
 await add('DEMO','--stdio',process.execPath,fixture,'collision');
 await add('loop','--url',`${base}/mcp`);
 const entries=JSON.parse(readFileSync(join(home,'mcp.json'),'utf8'));
 const demo=entries.find(s=>s.serverName==='demo');
 assert.deepEqual(demo.args,[fixture,'main','--cwd','literal value']);
 assert.deepEqual(demo.env,{DEMO_A:'a=b',DEMO_B:'two words'});
 assert.equal(demo.cwd,serverCwd);
 demo.toolCallTimeoutMs=250;
 const http=entries.find(s=>s.serverName==='loop');
 http.transport='http';
 http.headers={'X-Fixture':'verified'};
 entries.push(
  {serverName:'missing',transport:'stdio',command:join(cwd,'nonexistent-fixture.exe')},
  {serverName:'hang',transport:'stdio',command:process.execPath,args:[fixture,'hang'],startupTimeoutMs:400},
  {serverName:'crash',transport:'stdio',command:process.execPath,args:[fixture,'crash'],env:{FIXTURE_START_LOG:startLog}}
 );
 json('mcp.json',entries);
 assert.match(evidence('a2p2a mcp test demo',await run(['mcp','test','demo'])),/2 tools \(\d+ ms\)[\s\S]*"echo"[\s\S]*"fail"/);
 assert.match(evidence('a2p2a mcp test missing',await run(['mcp','test','missing']),1),/nonexistent-fixture\.exe.*ENOENT/);
 assert.match(evidence('a2p2a mcp test hang',await run(['mcp','test','hang']),1),/initialize.*timed out/);
 assert.match(evidence('a2p2a mcp test loop',await run(['mcp','test','loop'])),/1 tools \(\d+ ms\)[\s\S]*"ping"/);
 assert.deepEqual(starts,{http:1,deletes:1},'isolated HTTP probe closed its own session');
 let submitted=false,checked=false,drivenCrashes=0,done=false;
 const live=await run(['--cli'],{live(child,out){
  if (!submitted&&/Mode\s+cli/.test(out)) {
   submitted=true;
   child.stdin.write('/mcp test demo\nstdio success\nstdio failure\ncollision\ncall timeout\nordinary after timeout\nHTTP success\n');
  }
  if (submitted&&!checked&&out.includes('mock completed: HTTP success')) {
   checked=true;
   child.stdin.write('process exit\nordinary after exit\n');
   // Startup errors exhaust their two retries. The crash server reconnects;
   // we drive two further crashes below in the same CLI process.
  }
  const connections=out.match(/Connected to MCP: crash/g)?.length??0;
  if (checked && connections>drivenCrashes) {
   drivenCrashes++;
   child.stdin.write('process exit\n');
  }
  if (!done && ['crash','missing','hang'].every(name=>out.includes(`mcp-client(${name}): unavailable after 2 retries`))) {
   done=true;
   child.stdin.end('/mcp-servers\nordinary after reconnect exhaustion\n/exit\n');
  }
 }});
 const out=evidence('a2p2a --cli (slash probe, model tool calls, /mcp-servers)',live);
 assert.match(out,/MCP demo: 2 tools/);
 assert.match(out,/tool name collision: demo_echo -> demo_echo_2/);
 assert.match(out,/crash · unavailable — MCP process exited \(17\)/);
 assert.match(out,/missing · unavailable — handshake: .*ENOENT/);
 assert.match(out,/hang · unavailable — handshake: .*timed out/);
 assert.match(out,/ordinary after timeout/);
 assert.match(out,/ordinary after exit/);
 assert.match(out,/ordinary after reconnect exhaustion/);
 assert.equal(readFileSync(startLog,'utf8').trim().split(/\r?\n/).length,3);
 const request=models.find(row=>row.label==='stdio success'&&!row.result);
 const names=request.tools.map(row=>row.function?.name??row.name);
 assert.equal(new Set(names).size,names.length);
 const excerpt=request.tools.filter(row=>['demo_echo','demo_fail','demo_echo_2','loop_ping'].includes(row.function?.name??row.name));
 assert.equal(excerpt.length,4);
 console.log(`MODEL REQUEST TOOL COUNT: ${request.tools.length}`);
 console.log('MODEL REQUEST TOOL EXCERPT:',JSON.stringify(excerpt,null,2));
 if (process.argv[2]) {
  mkdirSync(process.argv[2],{recursive:true});
  writeFileSync(join(process.argv[2],'model-tools.json'),JSON.stringify(request.tools,null,2)+'\n');
 }
 const results=label=>models.filter(row=>row.label===label&&row.result).map(row=>row.result);
 for (const label of Object.keys(calls)) console.log('MODEL TOOL RESULT',label,JSON.stringify(results(label)));
 assert.deepEqual(JSON.parse(results('stdio success')[0].content),{tool:'echo',text:'fixture echo',cwd:serverCwd,env:['a=b','two words'],args:['--cwd','literal value']});
 assert.equal(JSON.parse(results('collision')[0].content).tool,'ECHO');
 assert.match(results('stdio failure')[0].content,/deliberate fixture failure/);
 assert.match(results('call timeout')[0].content,/tools\/call timed out after 250 ms/);
 assert.equal(results('process exit').length,3);
 for (const row of results('process exit')) assert.match(row.content,/process exited \(17\)/);
 assert.equal(results('HTTP success')[0].content,'pong from loopback');
 assert.ok(!models.findLast(row=>row.label==='ordinary after reconnect exhaustion').tools.some(row=>row.function?.name==='crash_echo'));
 assert.deepEqual(starts,{http:2,deletes:2});
 console.log('PASS: kernel MCP config, tool registration and model round trips, bounded reconnect, and isolated stdio/HTTP probes');
} finally {
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
}
