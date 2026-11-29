import './host-peer-test-setup.mjs';
// Offline acceptance: real CLI/kernel/agents + local model, search and iLink fixtures.
// Run: node tools/config-audit.mjs [case-name ...]. Output & homes use a new OS temp directory.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {appendFileSync,readFileSync,mkdirSync,mkdtempSync,writeFileSync,truncateSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {childEnv} from './_test-env.mjs';

const project=resolve(import.meta.dirname,'..'), root=mkdtempSync(join(tmpdir(),'a2p2a-config-suite-'));
const log=(label,value)=>{const line=label+' '+JSON.stringify(value);console.log(line);appendFileSync(join(root,'events.log'),line+'\n');};
console.log('AUDIT_DIR '+root);
// Config resolves a default HOME on import; isolate the harness itself as well.
const clean=childEnv({A2P2A_HOME:root,SHEN_HOME:root,SHEN_LANG:'en',
 HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,DSH_HOME:root});
for(const key of Object.keys(process.env))if(/^(?:SHEN|A2P2A)_/i.test(key))delete process.env[key];
delete clean.SHEN_DSH_ANCHOR;
Object.assign(process.env,clean);
const routes=new Map(),children=new Set();
function sse(res,content,calls=[]){
 const id='local-fixture';
 const chunk=(delta,finish_reason=null)=>({id,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]});
 const rows=[chunk({role:'assistant',...(content?{content}:{})})];
 if(calls.length)rows.push(chunk({tool_calls:calls.map(([name,args],index)=>({index,id:'call-'+index,type:'function',function:{name,arguments:JSON.stringify(args)}}))}));
 rows.push(chunk({},calls.length?'tool_calls':'stop'));
 res.writeHead(200,{'content-type':'text/event-stream'});
 res.end(rows.map(row=>'data: '+JSON.stringify(row)+'\n\n').join('')+'data: [DONE]\n\n');
}
const json=(res,value,status=200,headers={})=>{res.writeHead(status,{'content-type':'application/json',...headers});res.end(JSON.stringify(value));};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1'), [,name,...parts]=url.pathname.split('/');
  const state=routes.get(name);
  assert.ok(state,req.url);
  const path=parts.join('/');
  const body=[];for await(const chunk of req)body.push(chunk);
  const data=body.length?JSON.parse(Buffer.concat(body).toString()):null;
  if(path==='search'){
   const q=url.searchParams.get('q');state.search.active++;
   state.search.peak=Math.max(state.search.peak,state.search.active);state.search.started.push(q);
   const start=performance.now();
   res.on('close',()=>{state.search.active--;log('SEARCH_WIRE',{name,q,completed:res.writableEnded,ms:Math.round(performance.now()-start)});});
   await sleep(state.searchDelay??500);
   if(!res.destroyed){res.writeHead(200,{'content-type':'text/html'});res.end(Array.from({length:state.searchRows??1},(_,i)=>'<li class="b_algo"><h2><a href="https://fixture.invalid/'+i+'">Result</a></h2></li>').join(''));}
   return;
  }
  if(path.startsWith('page/')){
   const kind=parts[1];
   if(kind==='idle')await sleep(400);
   if(kind==='total'){
    res.writeHead(200,{'content-type':'text/plain'});
    for(let i=0;i<8&&!res.destroyed;i++){res.write('total-chunk\n');await sleep(90);}
    return res.end();
   }
   const chars=kind==='bytes'?(url.searchParams.has('small')?10000:2097153):kind==='text'?(url.searchParams.has('small')?100:50010):14;
   res.writeHead(200,{'content-type':'text/plain'});return res.end('x'.repeat(chars));
  }
  if(path.startsWith('ilink/bot/')){
   if(path.endsWith('getupdates')){await sleep(130);return json(res,{ret:0,get_updates_buf:'buf',msg_list:[]});}
   if(path.endsWith('sendmessage')){state.sent.push(data);log('ILINK_SEND_WIRE',{name,data});}
   return json(res,{ret:0});
  }
  assert.equal(path,'v1/chat/completions');
  if(!data.stream){await sleep(450);return json(res,{choices:[{message:{content:'probe fixture OK'}}]});}
  const messages=data.messages;
  const latest=messages.filter(m=>m.role==='user').at(-1);
  const input=JSON.stringify(latest?.content||'');
  const available=new Set(data.tools?.map(t=>t.function.name));
  const backend=available.has('finish_task');
  const last=messages.at(-1);
  if(last?.role==='tool'){
   const results=messages.slice(messages.findLastIndex(m=>m.role==='assistant')+1).filter(m=>m.role==='tool').map(m=>m.content);
   state.results.push(...results);
   appendFileSync(join(state.home,'raw-tools.ndjson'),JSON.stringify({backend,results})+'\n');
   // Full results for normal values/errors; a head/tail + exact length for repeated text.
   log('TOOL_WIRE',{name,backend,results:results.map(s=>typeof s==='string'&&s.length>10000?{length:s.length,head:s.slice(0,350),tail:s.slice(-220)}:s)});
   if(!backend)return sse(res,'AUDIT_TURN_DONE');
   if(input.includes('QUOTA:'))return quotaResponse(state,res,input,results);
   return sse(res,'',[['finish_task',{summary:'audit backend done'}]]);
  }
  if(input.includes('RELAY_RUN')&&!backend&&state.relayDispatched){
   await sleep(650);state.relayReply=true;return sse(res,'AUDIT_RELAY_TEXT');
  }
  // The frontend wake-up prompt may use an injected user message instead of a new turn.
  if(!backend&&state.relayDispatched&&JSON.stringify(messages).includes('后端任务')){
   await sleep(650);state.relayReply=true;return sse(res,'AUDIT_RELAY_TEXT');
  }
  if(input.includes('RELAY_RUN')&&!backend){state.relayDispatched=true;return sse(res,'',[['task_dispatch',{workspace:'demo',goal:'relay payload'}]]);}
  if(backend&&input.includes('relay payload'))return sse(res,'',[['finish_task',{summary:'audit relay completed'}]]);
  if(input.includes('RETRY_RUN')){
   const i=state.reqs.length;state.reqs.push(Date.now());
   const status=state.retryStatuses[i]??500;
   log('RETRY_WIRE',{name,attempt:i+1,status,headers:state.retryHeaders?.[i],deltaMs:i?state.reqs[i]-state.reqs[i-1]:0});
   if(status===200)return sse(res,'AUDIT_TURN_DONE');
   return json(res,{error:{message:`fixture HTTP ${status}`,type:'fixture'}},status,state.retryHeaders?.[i]);
  }
  if(input.includes('TASK_RUN')&&!backend)return sse(res,'',[['task_dispatch',{workspace:'demo',goal:state.backendGoal}]]);
  if(backend&&input.includes('QUOTA:'))return quotaResponse(state,res,input,[]);
  if(backend&&input.includes('audit batch'))return sse(res,'',[['web_search_batch',{queries:['first','second','third']}]]);
  if(input.includes('FRONT_RUN')&&!backend){
   const index=Number(input.match(/FRONT_RUN_(\d+)/)?.[1]);
   assert.ok(state.actions[index],input);
   return sse(res,'',[state.actions[index]]);
  }
  if(backend)return sse(res,'',[['finish_task',{summary:'audit backend done'}]]);
  return sse(res,'AUDIT_TURN_DONE');
 }catch(error){log('SERVER_FAULT',{url:req.url,error:error.stack});res.destroy();}
});
function quotaResponse(state,res,input,results){
 const goal=input.match(/QUOTA:[a-z]+(?:-[0-9]+)*/)[0];
 const n=state.quota.get(goal)??0;state.quota.set(goal,n+1);
 if(results.some(row=>String(row).includes('limit')||String(row).includes('has reached'))){
  state.refusals.push(...results);return sse(res,'',[['finish_task',{summary:'audit quota rejected'}]]);
 }
 const branch=goal.startsWith('QUOTA:branch'),wide=goal==='QUOTA:wide';
 const may=goal.startsWith('QUOTA:depth')?n===0:
  goal==='QUOTA:child'?n<6:wide?n<5:branch?n<3:false;
 const next=wide?'QUOTA:branch-'+(n+1):branch?goal.replace('branch','leaf')+'-'+(n+1):goal+'-'+(n+1);
 return sse(res,'',[may?['spawn_task',{goal:next}]:['finish_task',{summary:'audit quota done'}]]);
}
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
const base=`http://127.0.0.1:${port}`;
const put=(home,file,row)=>writeFileSync(join(home,file),JSON.stringify(row,null,2));
const originals={outputViaTool:false};
function env(home,extra={}){
 const profile=join(home,'profile');
 mkdirSync(profile,{recursive:true});mkdirSync(join(home,'tmp'),{recursive:true});
 const e=childEnv({A2P2A_HOME:home,SHEN_HOME:home,SHEN_LANG:'en',NO_COLOR:'1',
  HOME:profile,USERPROFILE:profile,APPDATA:profile,LOCALAPPDATA:profile,DSH_HOME:join(home,'dsh'),
  TEMP:join(home,'tmp'),TMP:join(home,'tmp'),NODE_OPTIONS:'',NODE_DISABLE_COMPILE_CACHE:'1',
  SHEN_NO_WINDOWS_MCP:'1',AUDIT_PORT:String(port),...extra});
 delete e.SHEN_DSH_ANCHOR;
 return e;
}
const {openKnowledge}=await import('../src/knowledge.mjs');
const {saveOwner}=await import('../plugins/connector-wechat/store.mjs');
function prep(name,{config={},plugins={},guest=false,processPlugin=false,readyDelay=6000,watchWechat=false,seedWorkspace=false,guestSearch=false}={}){
 const home=join(root,name),cwd=guest?join(root,name+'-work'):join(home,'cwd');mkdirSync(home,{recursive:true});mkdirSync(cwd,{recursive:true});
 const modelKey=guest?'SHEN_FRIEND_KEY_MOCK':'AUDIT_FIXTURE_KEY';
 const origin=base+'/'+name;
 const state={name,home,cwd,origin,results:[],reqs:[],search:{active:0,peak:0,started:[]},sent:[],quota:new Map(),refusals:[]};routes.set(name,state);
 put(home,'config.json',{...(guest?{modelKeys:{[modelKey]:'fixture-only'}}:originals),...config});
 put(home,'models.json',{version:1,frontend:'mock',backend:'mock',items:[{id:'mock',model:'mock',baseURL:origin+'/v1',api:'openai-completions',apiKeyEnv:modelKey,reasoningEffort:'off'}]});
 if(!guest)put(home,'credentials.json',{version:1,keys:{[modelKey]:'fixture-only'}});
 put(home,'plugins.json',{version:1,plugins:Object.fromEntries(Object.entries(plugins).map(([key,enabled])=>[key,{enabled,config:{}}]))});
 if(seedWorkspace){const k=openKnowledge(home);k.addWorkspace({id:'demo',path:cwd,name:'demo'});k.close();}
 if(guest){
  mkdirSync(join(home,'persona'));writeFileSync(join(home,'persona','identity.md'),'Local guest fixture');
  put(home,'permissions.json',{role:'guest',allowedRoots:[cwd],fileWrite:'within-roots-only',shell:{cwd:'within-roots-only',blockedPatterns:[]},disabledPlugins:[],network:{webSearch:guestSearch,webFetch:false},send:{wechat:'deny',email:'queue',upload:'queue'},approvalFile:join(home,'pending-approval.json')});
 }
 if(watchWechat){
  saveOwner(home,'fixture-contact');
  put(home,'wechat.json',{token:'fixture-token',base_url:origin,account_id:'fixture-account'});
 }
 if(processPlugin){
  const dir=join(home,'plugins','audit-proc');mkdirSync(dir,{recursive:true});
  put(dir,'shen-plugin.json',{id:'audit-proc',name:'Audit process',version:'1.0.0',apiVersion:'1',runtime:'process',kinds:['commands'],scope:'both',defaultEnabled:true,command:process.execPath,args:['worker.mjs']});
  writeFileSync(join(dir,'worker.mjs'),`import {createInterface} from 'node:readline';\nfor await(const line of createInterface({input:process.stdin})){\n const m=JSON.parse(line);\n if(m.type==='shutdown')break;\n if(m.type==='init')setTimeout(()=>console.log(JSON.stringify({type:'ready',commands:[{name:'audit-delay'}]})),${readyDelay});\n if(m.type==='command')setTimeout(()=>console.log(JSON.stringify({type:'result',id:m.id,result:'AUDIT_PROCESS_RESULT'})),1450);\n}`);
 }
 return state;
}
function launch(s,args=['--cli'],extra={}){
 const c=spawn(process.execPath,['--import',pathToFileURL(join(import.meta.dirname,'config-audit-preload.mjs')).href,join(project,'bin',args[0]==='guest'?'guest.mjs':'shen.mjs'),...(args[0]==='guest'?args.slice(1):args)],{
  cwd:s.cwd,env:env(s.home,extra),windowsHide:true,stdio:['pipe','pipe','pipe']});
 children.add(c);c.stdin.on('error',()=>{});
 const instance={c,out:'',err:'',exit:new Promise(r=>c.once('close',(code,signal)=>{children.delete(c);r({code,signal});})),send(line){appendFileSync(join(s.home,'stdin.log'),line+'\n');c.stdin.write(line+'\n');}};
 for(const [key,stream] of [['out',c.stdout],['err',c.stderr]]){
  stream.setEncoding('utf8');stream.on('data',v=>{instance[key]+=v;appendFileSync(join(s.home,key+'.log'),v);});
 }
 return instance;
}
async function wait(fn,label,x,ms=12000){
 const end=Date.now()+ms;
 while(Date.now()<end){if(fn())return;if(x?.c.exitCode!==null&&x?.c.exitCode!==undefined)break;await sleep(25);}
 throw Error('Wait failed: '+label+'\n'+(x?.out.slice(-2500)||'')+'\n'+(x?.err.slice(-1000)||''));
}
async function cli(s,callback){
 const x=launch(s,['--cli'],{SHEN_SEARCH_URL:s.origin+'/search',SHEN_ILINK_BASE:s.origin});
 try{await wait(()=>/Mode\s+/.test(x.out),'complete CLI startup',x,38000);await callback(x);}
 finally{x.send('/exit');const exit=await Promise.race([x.exit,sleep(4000,null,{ref:false})]);if(!exit)x.c.kill();log('CLI_EXIT',{name:s.name,exit});if(exit)assert.equal(exit.code,0,x.err);}
}
async function front(s,x){
 for(let i=0;i<s.actions.length;i++){
  const old=s.results.length, count=x.out.split('AUDIT_TURN_DONE').length;
  x.send('FRONT_RUN_'+i);await wait(()=>s.results.length>old&&x.out.split('AUDIT_TURN_DONE').length>count,'frontend tool '+i,x);
  await sleep(180);
 }
}
const cases={};
for(const changed of [false,true]){
 const mode=changed?'override':'default';
 cases['process-'+mode]=async name=>{
  const s=prep(name,{processPlugin:true,config:changed?{processPlugins:{callTimeoutMs:1000,readyTimeoutMs:5000,'audit-proc':{readyTimeoutMs:9000}}}:{}});
  await cli(s,async x=>{
   x.send('/plugins');await wait(()=>/audit-proc/.test(x.out),'plugins list',x);
   x.send('/audit-delay');await wait(()=>changed?/handling command/.test(x.out):x.out.includes('AUDIT_PROCESS_RESULT'),'process command',x);
   assert.match(x.err,changed?/\[timer fixture\] 1000 /:/\[timer fixture\] 300000 /);
  });
 };
 cases['search-'+mode]=async name=>{
  const s=prep(name,{seedWorkspace:true,plugins:{'web-search':true},config:changed?{'web-search':{batchConcurrency:2,requestTimeoutMs:250,batchTimeoutMs:360}}:{}});
  s.backendGoal='audit batch';
  await cli(s,async x=>{
   x.send('TASK_RUN');await wait(()=>s.results.some(v=>String(v).includes('"query":"third"')),'batch output',x);
   const row=JSON.parse(s.results.find(v=>String(v).includes('"query":"third"')));
   assert.equal(s.search.peak,changed?2:1);
   assert.deepEqual(row.results.map(r=>r.query),['first','second','third']);
   if(changed){assert.match(row.results[0].error,/timeout/i);assert.match(row.results[1].error,/timeout/i);assert.match(row.results[2].error,/batch.+360/i);}
   else{assert.deepEqual(row.results.map(r=>r.count),[1,1,1]);assert.match(x.err,/\[deadline fixture\] 20000 /);}
   log('SEARCH_PEAK',{name,...s.search});
  });
 };
 cases['probe-'+mode]=async name=>{
  const s=prep(name,{config:changed?{modelProbe:{timeoutMs:180}}:{}});
  await cli(s,async x=>{
   x.send('/model test mock');await wait(()=>changed?/Connection failed/.test(x.out):/Connection succeeded|Connected/.test(x.out),'model probe',x);
   assert.match(x.err,changed?/\[deadline fixture\] 180 /:/\[deadline fixture\] 30000 /);
  });
 };
 cases['command-'+mode]=async name=>{
  const s=prep(name,{config:changed?{command:{defaultTimeoutMs:1100,maxTimeoutMs:1500}}:{}});
  const command=process.platform==='win32'?'Write-Output STARTED; Start-Sleep -Milliseconds 2150; Write-Output DONE':'echo STARTED; sleep 2.15; echo DONE';
  s.actions=[['run_command',{command}],['run_command',{command,timeoutMs:700000}]];
  await cli(s,async x=>{
   await front(s,x);const result=s.results.map(JSON.parse);
   assert.deepEqual(result.map(r=>r.timedOut),[changed,changed]);
   if(changed){assert.match(result[0].output,/1100/);assert.match(result[1].output,/1500/);}
   else {assert.ok(result.every(r=>r.output.includes('DONE')&&r.exitCode===0));assert.match(x.err,/\[timer fixture\] 120000 /);assert.match(x.err,/\[timer fixture\] 600000 /);}
  });
 };
 cases['pages-'+mode]=async name=>{
  const s=prep(name,{config:changed?{webFetchFollow:{idleTimeoutMs:220,maxResponseBytes:4096,maxTextChars:11,totalTimeoutMs:540}}:{}});
  s.actions=['idle','text','bytes','total'].map(kind=>['web_fetch_follow',{url:`http://203.0.113.19/${name}/page/${kind}`}]);
  // A modified response-size cap must reject a page the original 2 MiB cap accepts.
  s.actions[2][1].url+='?small=1';
  if(changed)s.actions[1][1].url+='?small=1';
  if(!changed)s.actions.push(['web_fetch_follow',{url:`http://203.0.113.19/${name}/page/bytes`}]);
  await cli(s,async x=>{
   await front(s,x);const [idle,text,bytes,total,over]=s.results;
   if(changed){assert.match(idle,/220\s*ms/);assert.equal(JSON.parse(text).text.length,11);assert.match(bytes,/4 KB/);assert.match(total,/timeout/i);}
   else {assert.equal(JSON.parse(idle).bytes,14);assert.equal(JSON.parse(text).text.length,50000);assert.equal(JSON.parse(bytes).bytes,10000);assert.ok(JSON.parse(total).text.length>40);assert.match(over,/2048 KB/);assert.match(x.err,/"idleTimeoutMs":15000/);}
  });
 };
 cases['media-'+mode]=async name=>{
  const s=prep(name,{plugins:{'connector-wechat':true},config:changed?{'connector-wechat':{outboundMediaMaxBytes:1024*1024}}:{}});
  const paths=[join(s.cwd,'two-MiB.bin'),join(s.cwd,'over-20-MiB.bin')];
  paths.forEach((p,i)=>{writeFileSync(p,'');truncateSync(p,i?20971521:2097152);});
  s.actions=paths.map(path=>['wechat_send_file',{path,to:'fixture-contact'}]);
  await cli(s,async x=>{
   await front(s,x);
   if(changed)assert.ok(s.results.every(r=>/too large.*1 MB/i.test(r)),JSON.stringify(s.results));
   else {assert.equal(JSON.parse(s.results[0]).queued,true);assert.match(s.results[1],/too large.*20 MB/i);}
  });
 };
 cases['relay-'+mode]=async name=>{
  const s=prep(name,{watchWechat:true,seedWorkspace:true,plugins:{'connector-wechat':true},config:changed?{delivery:{relayExpiresMs:150}}:{}});
  await cli(s,async x=>{
   x.send('RELAY_RUN');await wait(()=>s.relayReply&&x.out.includes('AUDIT_RELAY_TEXT'),'frontend relay text',x,16000);
   if(!changed)await wait(()=>s.sent.some(m=>JSON.stringify(m).includes('AUDIT_RELAY_TEXT')),'delivered to local iLink',x);
   else await sleep(1400);
   assert.equal(s.sent.filter(m=>JSON.stringify(m).includes('AUDIT_RELAY_TEXT')).length,changed?0:1);
   log('RELAY_WIRE',{name,relayReply:s.relayReply,delayMs:650,sent:s.sent});
  });
 };
 cases['guest-'+mode]=async name=>{
  const wanted=changed?await freePort():7793;
  const s=prep(name,{guest:true,plugins:{'ui-web':true},config:changed?{'ui-web':{port:wanted}}:{}});
  const x=launch(s,['guest','start'],{SHEN_GUEST_HOME:s.home});
  try{
   await wait(()=>x.out.includes('127.0.0.1:'+wanted+'/'),'guest bound port',x);
   const url=x.out.match(/http:\/\/127\.0\.0\.1:\d+\/[^\s]*/)[0];
   const response=await fetch(url);assert.equal(response.status,200);
   log('GUEST_WIRE',{name,port:wanted,status:response.status});
  }finally{x.c.kill();await x.exit;}
 };
 cases['quota-'+mode]=async name=>{
  const s=prep(name,{seedWorkspace:true,config:changed?{spawn:{maxDepth:1,maxChildren:2}}:{}});
  const goals=changed?['depth','child']:['depth','child','wide'];
  await cli(s,async x=>{
   for(const [i,goal] of goals.entries()){
    s.backendGoal='QUOTA:'+goal;
    x.send('TASK_RUN');await wait(()=>s.refusals.length>i,'quota '+goal,x,40000);
    await sleep(250);
   }
   assert.match(String(s.refusals[0]),changed?/DEPTH=1, MAX_DEPTH=1/:/DEPTH=2, MAX_DEPTH=2/);
   assert.match(String(s.refusals[1]),changed?/MAX_CHILDREN=2/:/MAX_CHILDREN=5/);
   if(!changed)assert.match(String(s.refusals[2]),/MAX_TREE=20/);
  });
 };
}
async function freePort(){const p=createServer();await new Promise(r=>p.listen(0,'127.0.0.1',r));const n=p.address().port;await new Promise(r=>p.close(r));return n;}
for(const changed of [false,true])cases['guest-search-'+(changed?'override':'default')]=async name=>{
 const wanted=await freePort();
 const s=prep(name,{guest:true,guestSearch:true,plugins:{'ui-web':true,'web-search':true},config:{'ui-web':{port:wanted},...(changed?{'web-search':{defaultLimit:2,maxLimit:3}}:{})}});
 s.searchRows=22;s.actions=[['web_search',{query:'guest default'}],['web_search',{query:'guest cap',limit:22}]];
 const x=launch(s,['guest','start'],{SHEN_GUEST_HOME:s.home,AUDIT_GUEST_SEARCH:name});
 try{
  await wait(()=>x.out.includes('127.0.0.1:'+wanted+'/'),'guest search startup',x);
  const url=new URL(x.out.match(/http:\/\/127\.0\.0\.1:\d+\/[^\s]*/)[0]);url.pathname='/say';
  for(let i=0;i<s.actions.length;i++){
   const reply=await fetch(url,{method:'POST',body:'FRONT_RUN_'+i});assert.equal(reply.status,200,await reply.text());
  }
  assert.deepEqual(s.results.map(r=>JSON.parse(r).count),changed?[2,3]:[8,20]);
 }finally{x.c.kill();await x.exit;}
};
cases['quota-config-cli']=async name=>{
 const s=prep(name,{seedWorkspace:true});s.backendGoal='QUOTA:depth';
 await cli(s,async x=>{
  x.send('/config set spawn.maxTree 0');
  await wait(()=>x.out.includes('Invalid config spawn.maxTree'),'invalid CLI value rejected',x);
  x.send('/config set spawn.maxTree 4');
  await wait(()=>JSON.parse(readFileSync(join(s.home,'config.json'),'utf8')).spawn?.maxTree===4,'valid CLI value written',x);
 });
 // The dispatcher takes a settings snapshot at startup; start a new complete session.
 await cli(s,async x=>{
  s.backendGoal='QUOTA:wide';x.send('TASK_RUN');await wait(()=>s.refusals.length>0,'quota after config CLI + restart',x);
  assert.match(String(s.refusals[0]),/MAX_TREE=4/);
  x.send('/config unset spawn.maxTree');
  await wait(()=>!JSON.parse(readFileSync(join(s.home,'config.json'),'utf8')).spawn?.maxTree,'quota cleared',x);
 });
};
cases['quota-tree-override']=async name=>{
 const s=prep(name,{seedWorkspace:true,config:{spawn:{maxTree:4}}});s.backendGoal='QUOTA:wide';
 await cli(s,async x=>{x.send('TASK_RUN');await wait(()=>s.refusals.length>0,'quota tree override',x);assert.match(String(s.refusals[0]),/MAX_TREE=4/);});
};
cases['process-historical-boundary']=async name=>{
 const s=prep(name,{processPlugin:true,readyDelay:12000});
 await cli(s,async x=>{x.send('/audit-delay');await wait(()=>x.out.includes('AUDIT_PROCESS_RESULT'),'12s ready succeeds under current default',x);});
};
cases['process-default-expiry']=async name=>{
 const s=prep(name,{processPlugin:true,readyDelay:31000});
 const started=performance.now();
 await cli(s,async x=>{
  x.send('/plugins');await wait(()=>x.out.includes('插件 30 秒内没有回 ready'),'default ready deadline',x);
  const ms=Math.round(performance.now()-started);
  assert.ok(ms>=30000&&ms<38000,String(ms));
  log('READY_DEFAULT_EXPIRY',{name,ms});
 });
};
cases['process-broken']=async name=>{
 const s=prep(name,{processPlugin:true,config:{processPlugins:{readyTimeoutMs:5000}}});
 await cli(s,async x=>{x.send('/plugins');await wait(()=>x.out.includes('插件 5 秒内没有回 ready'),'5 second ready rejected',x);assert.match(x.out,/broken/i);});
};
for(const [mode,statuses,config,headers] of [
 ['default-network',[500,500,500,500,500,500],{},[]],['default-rate',[429,200],{},[]],
 ['override',[500,429,500],{modelRetry:{maxRetries:2,schedules:{network:[140,200],rate:[240,350]},maxRetryAfterMs:650}},[{}, {'retry-after':'2'}]],
 ['override-rate',[429,200],{modelRetry:{schedules:{network:[120],rate:[310],},maxRetryAfterMs:1000}},[]],
])cases['retry-'+mode]=async name=>{
 const s=prep(name,{config});s.retryStatuses=statuses;s.retryHeaders=headers;
 await cli(s,async x=>{
  x.send('RETRY_RUN');await wait(()=>['override','default-network'].includes(mode)?new RegExp('all '+(mode==='override'?2:5)+' automatic retries','i').test(x.out):x.out.includes('AUDIT_TURN_DONE'),'retry result',x,mode==='default-network'?75000:18000);
  assert.equal(s.reqs.length,statuses.length);
  const deltas=s.reqs.slice(1).map((n,i)=>n-s.reqs[i]);
  const expected=mode==='default-network'?[2000,4000,8000,16000,32000]:mode==='default-rate'?[10000]:mode==='override-rate'?[310]:[140,350];
  for(const [i,delay] of expected.entries())assert.ok(deltas[i]>=delay-30&&deltas[i]<=delay+1100,JSON.stringify({deltas,expected}));
 });
};
let failures=0;
try{
 const requested=process.argv.slice(2);
 for(const name of requested.length?requested:Object.keys(cases)){
  try{assert.ok(cases[name],name);await cases[name](name);log('PASS',name);}
  catch(error){failures++;log('FAIL',{name,error:error.stack});}
 }
}finally{
 for(const c of children)c.kill();
 server.closeAllConnections();await new Promise(r=>server.close(r));
}
process.exitCode=failures?1:0;
