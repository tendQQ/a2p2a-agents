// Verify the actual npm tarball, not the source checkout or staging directory.
// node tools/bundle-smoke.mjs <tgz> [graph.json] [evidence-directory]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundledPlugins, externalPlugins } from './release-manifest-test.mjs';

const [tarball,graphFile,evidenceDir,mode] = process.argv.slice(2);
const staged=mode==='--stage-sdk';
if (!tarball) throw Error('Usage: node tools/bundle-smoke.mjs <tgz> [graph.json] [evidence-directory]');
const dir=mkdtempSync(join(tmpdir(),'a2p2a-official-release-'));
const root=staged?resolve(tarball):join(dir,'package'), home=join(dir,'profile'), data=join(home,'.a2p2a'), workspace=join(dir,'work');
const backend=join(dir,'backend');
const kernel=join(root,'vendor/kernel/node_modules');
const evidence=evidenceDir && resolve(evidenceDir);
if(evidence) mkdirSync(evidence,{recursive:true});
const log=(file,body)=>{if(evidence)writeFileSync(join(evidence,file),body);};
const json=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n');
if(!staged){
 const extract=spawnSync('tar',['-xf',resolve(tarball),'-C',dir],{encoding:'utf8',windowsHide:true});
 assert.equal(extract.status,0,extract.stderr||String(extract.error));
}
for(const p of [home,data,workspace,backend]) mkdirSync(p,{recursive:true});
for(const key of Object.keys(process.env)) if(!/^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|PROGRAMFILES(?:\(X86\))?|PROCESSOR_ARCHITECTURE|OS|SYSTEMDRIVE)$/i.test(key))delete process.env[key];
Object.assign(process.env,{HOME:home,USERPROFILE:home,APPDATA:join(home,'AppData/Roaming'),LOCALAPPDATA:join(home,'AppData/Local'),TMP:dir,TEMP:dir,SHEN_API_KEY:'mock',A2P2A_PLUGIN_INDEX_OFFLINE:'1',SHEN_LANG:'en',SHEN_NO_BROWSER:'1',NO_COLOR:'1',NODE_DISABLE_COMPILE_CACHE:'1'});
assert.equal(homedir(),home);
assert.ok(!process.env.SHEN_DSH_ANCHOR);
function* entries(base){for (const e of readdirSync(base,{withFileTypes:true})){const p=join(base,e.name);assert.ok(!e.isSymbolicLink(),p);if(e.isDirectory())yield*entries(p);else yield p;}}
const paths=[...entries(root)].map(p=>relative(root,p).split(sep).join('/'));
const packageFiles=paths.filter(p=>/(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/.test(p)||/^src\/kernel\/[^/]+\/package\.json$/.test(p));
const deepseek=packageFiles.filter(p=>p.startsWith('src/kernel/'));
const stray=paths.filter(p=>p.split('/').includes('@deepseek-ai')); 
assert.deepEqual(stray,[]);
assert.ok(deepseek.length>12);
for(const p of deepseek)assert.ok(existsSync(join(root,p,'..','LICENSE')),p);
assert.ok(!existsSync(join(root,'vendor/desktop-touch-mcp')));
for(let current=dir;;){assert.ok(!existsSync(join(current,'node_modules','@deepseek-ai')),current);const next=resolve(current,'..');if(next===current)break;current=next;}
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
for(const name of ['dependencies','optionalDependencies','bundledDependencies','peerDependencies'])assert.deepEqual(Object.keys(pkg[name]??{}),[],name);
assert.ok(!existsSync(join(root,'node_modules')));
const licenses=readFileSync(join(root,'THIRD-PARTY-LICENSES.md'),'utf8');
assert.match(licenses,/^## LGPL-3\.0-or-later components/m);
assert.match(licenses,/^## .*Provenance/m);
assert.match(licenses,/src\/mcp-bridge\/LICENSE/);
assert.ok(licenses.split(/\r?\n/).some(line=>line.includes('`src/kernel/dsh-agent-loop`')&&line.includes('[LICENSES/MIT.txt](LICENSES/MIT.txt)')),'reviewed disclosure links agent-loop MIT text');
assert.deepEqual(readFileSync(join(root,'src/kernel/dsh-agent-loop/LICENSE')),readFileSync(join(root,'LICENSES/MIT.txt')));
assert.ok(existsSync(join(root,'src/mcp-bridge/LICENSE')));
console.log('Legal blocks: LGPL and provenance; original LICENSE for each of '+deepseek.length+' inlined packages.');
assert.deepEqual(readdirSync(join(root,'plugins')).sort(),['index.json',...bundledPlugins].sort());
const index=JSON.parse(readFileSync(join(root,'plugins','index.json'),'utf8')).plugins;
for(const [bundled,ids] of [[true,bundledPlugins],[false,externalPlugins]]){
 assert.deepEqual(index.filter(row=>row.bundled===bundled).map(row=>row.id).sort(),ids);
}
assert.equal(pkg.engines.node,'>=22.5');
assert(!Object.hasOwn(pkg,'os')&&!Object.hasOwn(pkg,'cpu'));
for(const file of packageFiles)assert.ok(file.startsWith('src/kernel/')||file.startsWith('vendor/kernel/node_modules/'),file);
if(graphFile){
 const graph=JSON.parse(readFileSync(graphFile,'utf8'));
 assert.deepEqual(packageFiles.sort(),graph.packages.map(p=>p.path+'/package.json').sort());
 let checked=0;
 for(const [file,sha] of Object.entries(graph.hashes)){
  assert.equal(createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),sha,file);checked++;
 }
 console.log(`Extracted dependency tree: ${packageFiles.length} instances, ${checked} file hashes match the stage.`);
}
console.log(`Package: ${root}\nHOME: ${home}\nA2P2A data: ${data}\nSHEN_DSH_ANCHOR: unset\nNODE_PATH: unset`);

// Check package-only Node resolution throughout execution. Even a machine with
// a preinstalled DSH/npm global cache cannot make this smoke test pass by luck.
const guard=join(dir,'isolation.mjs');
writeFileSync(guard,`import assert from 'node:assert/strict';
import { registerHooks, isBuiltin } from 'node:module';
import { realpathSync } from 'node:fs';
import { relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Socket } from 'node:net';
const root=realpathSync(${JSON.stringify(root)});
registerHooks({resolve(spec, context, next){
 const result=next(spec,context);
 if(result.url.startsWith('file:') && context.parentURL && !isBuiltin(spec)){
  const file=fileURLToPath(result.url);
  const rel=relative(root,realpathSync(file));
  assert.ok(!isAbsolute(rel)&&rel.split(sep)[0]!=='..','external module resolution: '+spec+' → '+file);
 }
 return result;
}});
const connect=Socket.prototype.connect;
Socket.prototype.connect=function(...args){
 const options=Array.isArray(args[0]) ? args[0][0] : args[0];
 const host=typeof options==='object' ? options.host : args[1];
 assert.equal(host,'127.0.0.1','Only the mock endpoint on 127.0.0.1 is allowed');
 assert.equal(String(typeof options==='object' ? options.port : options),process.env.A2P2A_SMOKE_PORT,'Only the mock endpoint port is allowed');
 return connect.apply(this,args);
};\n`);
const run=(entry,args,input='',cwd=workspace)=>new Promise((fulfill,reject)=>{
 const child=spawn(process.execPath,['--permission','--allow-fs-read=*',`--allow-fs-write=${dir}`,'--allow-worker','--allow-child-process','--allow-addons','--import',pathToFileURL(guard).href,entry,...args],{cwd,env:process.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 let out='',err='';child.stdout.setEncoding('utf8').on('data',x=>out+=x);child.stderr.setEncoding('utf8').on('data',x=>err+=x);
 const timer=setTimeout(()=>{child.kill();reject(Error(`Timed out: ${entry} ${args.join(' ')}\n${out}\n${err}`));},90000);
 child.stdin.on('error',()=>{});child.stdin.end(input);
 child.on('error',reject);child.on('close',code=>{clearTimeout(timer);fulfill({code,out,err});});
});
function show(name,cmd,result){
 const output=`> ${cmd}\n${result.out}\n[stderr]\n${result.err || '(empty)\n'}[exit ${result.code}]\n`;
 console.log(output);log(name+'.raw.log',output);assert.equal(result.code,0,output);assert.doesNotMatch(result.err,/Cannot find (?:package|module)|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/i);
}
const cli=join(root,'bin/shen.mjs');
const market=await run(cli,['plugins','available']);
show('market',`node "${cli}" plugins available (offline)`,market);
const marketIds=[...market.out.matchAll(/^  ([a-z0-9-]+) —/gm)].map(match=>match[1]).sort();
assert.deepEqual(marketIds,[...bundledPlugins,...externalPlugins].sort());

const scripts=join(root,'vendor/kernel');
// ESM and CJS public entrypoints resolve from the kernel cwd, without writing to the stage.
const probe=`import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
for(const [name,key] of [['openai','OpenAI'],['@anthropic-ai/sdk','Anthropic'],['@google/genai','GoogleGenAI']]){
 const esm=await import(name),cjs=require(name);
 assert.equal(typeof esm[key],'function',name);
 assert.equal(typeof cjs[key],'function',name);
 console.log('ESM import + CJS require OK: '+name+' ('+key+')');
}
let bedrock=await import('@aws-sdk/client-bedrock-runtime');
assert.equal(typeof bedrock.BedrockRuntimeClient,'function');
console.log('ESM import OK: @aws-sdk/client-bedrock-runtime');
const sharp=require('sharp');
const png=await sharp({create:{width:2,height:2,channels:3,background:'#008866'}}).png().toBuffer();
assert.equal(png.readUInt32BE(16),2);
console.log('sharp native win32/x64 PNG: '+png.length+' bytes');
`;
show('sdk-imports',`(cwd: ${scripts}) node --input-type=module --eval <SDK/native import checks>`,await run('--input-type=module',['--eval',probe],'',scripts));
if(!staged){
 const dualProbe=`import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loadDsh } from '../../src/dsh-loader.mjs';
const req=createRequire(import.meta.url);
const cjs=req('../../src/kernel/schemastery/lib/index.cjs');
const esm=await import('../../src/kernel/schemastery/lib/index.mjs');
assert.equal(typeof cjs.string(),'function');
assert.equal(typeof esm.default.string(),'function');
for(const name of ['dsh-scope','dsh-timeout','schemastery'])assert.ok(await loadDsh(name));
console.log('Inlined schemastery CJS and ESM resolve and run; all 3 compatibility entries load.');
`;
 show('inline-exports',`(cwd: ${scripts}) node --input-type=module --eval <inline CJS/ESM and compatibility checks>`,await run('--input-type=module',['--eval',dualProbe],'',scripts));
 for(const arg of ['--help','--version']){
  const result=await run(cli,[arg]);show(arg.slice(2),`node "${cli}" ${arg}`,result);
  if(arg==='--help')assert.match(result.out,/a2p2a/i);
  else assert.match(result.out,new RegExp(`^a2p2a ${RegExp.escape(pkg.version)}(?:\\s|$)`,'m'));
 }
 const inventory=join(root,'plugin-inventory-smoke.mjs');
 writeFileSync(inventory,`import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOME } from './src/config.mjs';
import { createPluginHost, discoverPlugins } from './src/plugins/host.mjs';
const root=import.meta.dirname, home=HOME;
assert.equal(home,${JSON.stringify(data)});
assert.equal(existsSync(join(home,'plugins.json')),false);
const {plugins,errors}=discoverPlugins({root,home});
assert.deepEqual(errors,[]);
const ids=[...plugins.keys()].sort();
assert.deepEqual(ids,${JSON.stringify(bundledPlugins)});
const host=createPluginHost({root,home,core:()=>({home})});
await host.start();
try{
 for(const id of ids){
  const {dir,source,manifest}=plugins.get(id);
  const enabled=id==='ui-web';
  assert.equal(source,'builtin');assert.equal(manifest.defaultEnabled,enabled,id);
  const state=host.state(id);
  assert.equal(state,enabled?'ready':'disabled',id);
  if(manifest.runtime==='node'){
   const mod=await import(pathToFileURL(join(dir,manifest.entry)).href);
   assert.ok(mod.default||mod,id);
  }else{assert.equal(manifest.runtime,'process',id);assert.ok(existsSync(join(dir,manifest.entry)),id);}
  console.log(id+' '+source+' defaultEnabled='+enabled+' state='+state+' entry=OK');
 }
}finally{await host.stopAll();}
`);
 show('plugins',`node "${inventory}"`,await run(inventory,[]));
 const fixture=join(dir,'mcp-fixture.mjs');
 writeFileSync(fixture,`import {createInterface} from 'node:readline';
for await (const line of createInterface({input:process.stdin,terminal:false})) {
 const {id,method,params}=JSON.parse(line);
 if(id===undefined)continue;
 const results={initialize:{protocolVersion:params?.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'pack-local-fixture',version:'1'}},'tools/list':{tools:[{name:'ping',description:'A local offline fixture.',inputSchema:{type:'object',properties:{}}}]},'tools/call':{content:[{type:'text',text:'CORE_MCP_PONG'}]}};
 process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(Object.hasOwn(results,method)?{result:results[method]}:{error:{code:-32601,message:'Method not found'}})})+'\\n');
}
`);
 const mcpProbe=join(root,'mcp-registration-smoke.mjs');
 writeFileSync(mcpProbe,`import assert from 'node:assert/strict';
import { createKernel } from './src/runtime.mjs';
import { HOME } from './src/config.mjs';
const mcpServers=[{serverName:'fixture',transport:'stdio',command:process.execPath,args:[${JSON.stringify(fixture)}]}];
const k=await createKernel({home:HOME,mcpServers,baseURL:'http://127.0.0.1:1/v1',model:'deepseek-mock'});
try{const name='fixture_ping';
 assert.ok(k.ctx.tools.get(name),name);
 console.log('Core MCP stdio registered '+name+' without a bundled MCP plugin');
}finally{await k.close();}
`);
 show('mcp',`node "${mcpProbe}"`,await run(mcpProbe,[]));
 const listed=await run(cli,['plugin','list']);
 show('plugin-list','a2p2a plugin list',listed);
 const listedIds=[...listed.out.matchAll(/^  ([a-z][a-z0-9-]*) — /gm)].map(match=>match[1]).sort();
 assert.match(listed.out,/\[bundled\]/);
 assert.deepEqual(listedIds,bundledPlugins);

}

const requests=[];
const firstPrompt='PACK_FRONTEND_FIRST_8f86: dispatch the fixture task.';
const nextPrompt='PACK_FRONTEND_RESTART_803e: recall the first turn.';
const goal='PACK_BACKEND_GOAL_b954: verify persistence.';
const backendReply='PACK_BACKEND_DONE_a6ce';
const ledgerSummary='PACK_BACKEND_RECEIPT_298e';
const firstReply='PACK_OPENAI_AGENT_LOOP_OK';
const resumedReply='PACK_FRONTEND_HISTORY_RESTORED';
const resumedBackendReply='PACK_BACKEND_HISTORY_RESTORED';
const backendProbe='PACK_BACKEND_RESTART_949b';
const has=(messages,role,value)=>messages.some(m=>m.role===role&&JSON.stringify(m.content).includes(value));
let phase='first',serverError;
const server=createServer(async(req,res)=>{
 try{
  let raw='';for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw), messages=body.messages;
  const command=messages.filter(m=>m.role==='user').at(-1)?.content;
  const backendCall=has(messages,'user',goal);
  const tool=messages.findLast(m=>m.role==='tool');
  requests.push({phase,url:req.url,authorization:req.headers.authorization,body});
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=(delta,finish_reason,extra={})=>res.write(`data: ${JSON.stringify({id:'official-fixture',object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}],...extra})}\n\n`);
  const answer=text=>{send({role:'assistant',content:text},null);send({},'stop',{usage:{prompt_tokens:100,completion_tokens:8}});};
  const call=(id,name,args)=>{
   assert.ok(body.tools.some(t=>t.function.name===name),name);
   send({role:'assistant',tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},null);
   send({},'tool_calls');
  };
  if(phase==='backend-resume'){
   assert.ok(backendCall&&messages.some(m=>m.role==='assistant'&&m.tool_calls?.some(t=>t.id==='pack_finish'))&&has(messages,'user',backendProbe));
   answer(resumedBackendReply);
  }else if(phase==='restart'&&JSON.stringify(command).includes(nextPrompt)){
   assert.ok(has(messages,'user',firstPrompt)&&has(messages,'assistant',firstReply));
   answer(resumedReply);
  }else if(backendCall){
   if(tool?.tool_call_id==='pack_finish') answer(backendReply);
   else call('pack_finish','finish_task',{summary:ledgerSummary,resultPath:'deliverables/fixture.txt'});
  }else if(phase==='first'&&JSON.stringify(command).includes(firstPrompt)){
   if(tool?.tool_call_id==='pack_dispatch'||tool?.tool_call_id==='pack_memory')answer(firstReply);
   else if(staged)call('pack_memory','memory_search',{query:'isolated official-release smoke'});
   else call('pack_dispatch','task_dispatch',{workspace:'fixture',goal});
  }else answer('PACK_NOTIFICATION_ACK');
  res.end('data: [DONE]\n\n');
 }catch(error){serverError=error;res.destroy();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
try{
 const port=server.address().port;process.env.A2P2A_SMOKE_PORT=String(port);
 const baseURL=`http://127.0.0.1:${port}/v1`;
 const uiPortProbe=createServer();
 await new Promise((ok,fail)=>{uiPortProbe.once('error',fail);uiPortProbe.listen(0,'127.0.0.1',ok);});
 const uiPort=uiPortProbe.address().port;
 await new Promise((ok,fail)=>uiPortProbe.close(error=>error?fail(error):ok()));
 json(join(data,'config.json'),{baseURL,model:'deepseek-mock',language:'en','ui-web':{port:uiPort},outputViaTool:false,modelRetry:{maxRetries:0}});
 if(!staged){
  const seed=join(root,'seed-workspace.mjs');
  writeFileSync(seed,`import {openKnowledge} from './src/knowledge.mjs';
import {HOME} from './src/config.mjs';
const k=openKnowledge(HOME);
try{k.addWorkspace({id:'fixture',name:'Offline fixture',path:${JSON.stringify(backend)}});}finally{k.close();}
`);
  mkdirSync(join(backend,'deliverables'));
  writeFileSync(join(backend,'deliverables/fixture.txt'),'Local receipt.\n');
  show('seed',`node "${seed}"`,await run(seed,[]));
 }
 if(!staged){
  const input='/plugins list\n/exit\n';
  const listed=await run(cli,['--cli'],input);
  show('slash-plugins-list',`node "${cli}" --cli [input: /plugins list, /exit]`,listed);
  assert.ok(listed.out.includes(`UI ui-web http://127.0.0.1:${uiPort}/`),'packaged UI must listen');
  const ids=[...listed.out.matchAll(/^\s+\S+ ([a-z][a-z0-9-]*)\s+\[bundled\]/gm)].map(match=>match[1]).sort();
  assert.deepEqual(ids,bundledPlugins);
  assert.match(listed.out,/connector-wechat[^\n]*disabled/i);
  assert.match(listed.out,/ui-web[^\n]*ready/i);
  for(const id of externalPlugins)assert.ok(!listed.out.includes(id),id);
 }
 const turn=await run(cli,['--cli'],firstPrompt+'\n/exit\n');
 show('turn',`node "${cli}" --cli [input: ${firstPrompt}, /exit]`,turn);
 if(serverError)throw serverError;
 assert.match(turn.out,new RegExp(firstReply));
 const first=requests.find(r=>has(r.body.messages,'user',firstPrompt)&&!r.body.messages.some(m=>m.role==='tool'))?.body;
 assert.ok(first);
 const names=first.tools.map(t=>t.function.name);
 assert.equal(new Set(names).size,names.length);
 const callId=staged?'pack_memory':'pack_dispatch';
 assert.ok(requests.some(r=>r.body.messages.some(m=>m.role==='tool'&&m.tool_call_id===callId)));
 assert.ok(names.includes(staged?'memory_search':'task_dispatch'));
 if(!staged){
  assert.ok(requests.some(r=>has(r.body.messages,'user',goal)&&r.body.tools.some(t=>t.function.name==='finish_task')));
  assert.match(turn.out,/finish_task.*PACK_BACKEND_RECEIPT_298e/);
  assert.match(turn.out,/#1 done/i);
 }
 log('tools-export.raw.json',JSON.stringify(first.tools,null,2)+'\n');
 const wire=`HTTP requests before restart: ${requests.length}; model=${first.model}\nTool result observed in next wire request: ${callId}\nTool table exported: ${names.length} tools\n${names.join(', ')}\n`;
 console.log(wire);log('turn-wire.raw.log',wire);
 if(!staged){
  phase='restart';
  const second=await run(cli,['--cli'],'/tasks 1\n'+nextPrompt+'\n/exit\n');
  show('restart',`node "${cli}" --cli [input: /tasks 1, ${nextPrompt}, /exit]`,second);
  if(serverError)throw serverError;
  assert.match(second.out,new RegExp(goal));
  assert.match(second.out,new RegExp(resumedReply));
  phase='backend-resume';
  const resume=join(root,'resume-task-session.mjs');
  writeFileSync(resume,`import assert from 'node:assert/strict';
import {HOME} from './src/config.mjs';
import {openKnowledge} from './src/knowledge.mjs';
import {createKernel} from './src/runtime.mjs';
const k=openKnowledge(HOME);let task;
try{task=k.task(1);assert.equal(task.status,'done');}finally{k.close();}
assert.equal(task.session_id,'shen-backend-fixture-1');
console.log(JSON.stringify({taskId:task.id,status:task.status,sessionId:task.session_id,goal:task.goal}));
const kernel=await createKernel({home:HOME,baseURL:${JSON.stringify(baseURL)},model:'deepseek-mock'});
try{
 await kernel.createAgent({sessionId:task.session_id,cwd:${JSON.stringify(backend)},resume:true});
 const result=await kernel.submit(task.session_id,${JSON.stringify(backendProbe)});
 assert.notEqual(result?.ok,false);console.log(JSON.stringify(result));
}finally{await kernel.close();}
`);
  show('backend-resume',`node "${resume}"`,await run(resume,[]));
  if(serverError)throw serverError;
  const persisted=requests.find(r=>r.phase==='backend-resume');
  assert.ok(persisted);
  const backendHistory=persisted.body.messages.filter(m=>['user','assistant'].includes(m.role)).map(m=>({role:m.role,content:m.content,...(m.tool_calls?{tool_calls:m.tool_calls}:{})}));
  const frontHistory=requests.find(r=>r.phase==='restart'&&has(r.body.messages,'user',nextPrompt)).body.messages.filter(m=>['user','assistant'].includes(m.role)).map(m=>({role:m.role,content:m.content,...(m.tool_calls?{tool_calls:m.tool_calls}:{})}));
  const histories=JSON.stringify({frontend:frontHistory,backend:backendHistory},null,2)+'\n';
  console.log(histories);log('session-wire.raw.json',histories);
 }
 assert.ok(requests.every(r=>r.url==='/v1/chat/completions'&&r.authorization==='Bearer mock'&&r.body.model==='deepseek-mock'));
}finally{await new Promise(ok=>server.close(ok));}
console.log(`PASS: offline ${staged?'SDK trim stage':'tarball'} smoke (${basename(tarball)})`);
