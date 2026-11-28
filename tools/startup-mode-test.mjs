import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {childEnv} from './_test-env.mjs';

// Optional, pre-existing native PTY. Never install anything from this test.
const pty=process.env.STARTUP_TEST_PTY
 ?createRequire(import.meta.url)(resolve(process.env.STARTUP_TEST_PTY)):null;
const cli=join(import.meta.dirname,'..','bin','shen.mjs');
const sandbox=mkdtempSync(join(process.env.STARTUP_TEST_DIR||tmpdir(),'startup-mode-'));
const preload=join(sandbox,'preload.mjs');
writeFileSync(preload,`import {Interface} from 'node:readline/promises';
if(process.env.STARTUP_TEST_NO_STDIN){
 Object.defineProperty(process,'stdin',{get(){throw new Error('STDIN_ACCESSED');}});
}
// Observe actual SIGINT delivery without replacing its handler.
if(process.env.STARTUP_TEST_SIGNAL){
 process.on('SIGINT',()=>console.log('TEST_SIGNAL SIGINT process'));
 const emit=Interface.prototype.emit;
 Interface.prototype.emit=function(event,...args){
  if(event==='SIGINT')console.log('TEST_SIGNAL SIGINT readline');
  return emit.call(this,event,...args);
 };
}
const realFetch=globalThis.fetch;
globalThis.fetch=(input,...args)=>{
 const url=new URL(input?.url||input);
 if(url.hostname!=='127.0.0.1')throw new Error('External network forbidden in test: '+url.origin);
 return realFetch(input,...args);
};`);

const requests=[];
const server=createServer(async(req,res)=>{
 if(req.url.startsWith('/ilink/bot/')){
  for await(const _ of req)void _;
  const expired=String(req.headers.authorization||'').includes('expired-test-token');
  if(req.url.endsWith('/getupdates'))await sleep(20);
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify(expired?{errcode:-14,errmsg:'session timeout'}:{ret:0,get_updates_buf:'mock',msg_list:[]}));
  return;
 }
 let body='';for await(const chunk of req)body+=chunk;
 const data=JSON.parse(body);
 requests.push(data.messages);
 const last=data.messages.filter(m=>m.role==='user').at(-1)?.content;
 const answer=JSON.stringify(last).includes('remember startup marker')?'persisted mock reply':'resumed mock reply';
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=delta=>res.write(`data: ${JSON.stringify({id:'mock',choices:[{index:0,...delta}]})}\n\n`);
 send({delta:{role:'assistant',content:answer},finish_reason:null});
 send({delta:{},finish_reason:'stop'});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

function home(name,{channel,behavior='ready',enabled=true,key=true}={}){
 const dir=join(sandbox,name);mkdirSync(dir);
 writeFileSync(join(dir,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'startup-test',outputViaTool:false}));
 writeFileSync(join(dir,'models.json'),JSON.stringify({version:1,frontend:'mock',backend:'mock',items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'TEST_MODEL_KEY'}]}));
 if(key)writeFileSync(join(dir,'credentials.json'),JSON.stringify({version:1,keys:{TEST_MODEL_KEY:'mock'}}));
 if(channel){
  const plugin=join(dir,'plugins','connector-mock');mkdirSync(plugin,{recursive:true});
  writeFileSync(join(plugin,'shen-plugin.json'),JSON.stringify({id:'connector-mock',version:'1.0.0',apiVersion:'1',runtime:'node',kinds:['channel'],scope:'both',defaultEnabled:enabled}));
  writeFileSync(join(plugin,'index.mjs'),`import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
export default {setup(api){
 let state='offline',timer,cursor=0,receive;
 const input=join(api.core.home,'mock-inbox.ndjson');
 api.registerChannel({id:${JSON.stringify(channel)},
 status:()=>({state,configured:state!=='not_configured',${channel==='wechat'?"loggedIn:state==='ready'":""}}),
 ${behavior==='unwired'?'':'onMessage(incoming){receive=incoming;},'}
 start(){
  ${behavior==='fail'?"state='ready';throw new Error('mock connection refused');":behavior==='pending'?"state='connecting';return {state};":''}
  state=${JSON.stringify(channel==='wechat'?'ready':'connected')};
  timer=setInterval(()=>{
   if(!existsSync(input))return;
   const lines=readFileSync(input,'utf8').trim().split('\\n');
   while(cursor<lines.length){
    const text=JSON.parse(lines[cursor++]);
    void receive({text,sender:'mock-peer'});
   }
  },20);
  return {state};
 },
 stop(){clearInterval(timer);console.log('MOCK_STOP '+state);state='offline';},
 send({to,text}){console.log('MOCK_REPLY '+JSON.stringify({to,text}));return {ok:true};}
 });
}};`);
 }
 return dir;
}
function inject(dir,...messages){writeFileSync(join(dir,'mock-inbox.ndjson'),messages.map(JSON.stringify).join('\n')+'\n');}
function env(dir,ext={}){
 const out=childEnv({A2P2A_HOME:dir,SHEN_HOME:dir,SHEN_LANG:'en',NO_COLOR:'1',
  NODE_OPTIONS:'--no-warnings',NODE_DISABLE_COMPILE_CACHE:'1',...ext});
 delete out.TEST_MODEL_KEY;
 return out;
}
const children=new Set();
function launch(label,dir,args=[],{terminal=false,noStdin=false,signal=false,extraEnv={}}={}){
 const config={cwd:dir,env:env(dir,{...(noStdin?{STARTUP_TEST_NO_STDIN:'1'}:{}),...(signal?{STARTUP_TEST_SIGNAL:'1'}:{}),...extraEnv})};
 const argv=['--import',pathToFileURL(preload).href,cli,...args];
 const child=terminal?pty.spawn(process.execPath,argv,{...config,cols:180,rows:50,name:'xterm-256color'}):
  spawn(process.execPath,argv,{...config,stdio:['pipe','pipe','pipe'],windowsHide:true});
 children.add(child);
 let output='',stderr='',exit;
 function record(code,signal){exit={code,signal};children.delete(child);}
 if(terminal){child.onData(data=>{output+=data;});child.onExit(({exitCode,signal})=>record(exitCode,signal));}
 else{
  child.stdout.setEncoding('utf8').on('data',chunk=>{output+=chunk;});
  child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
  child.stdin.on('error',()=>{});
  child.on('close',record);
 }
 const text=()=>output.replace(/\x1b\][^\x07]*\x07/g,'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
 async function until(predicate){
  for(let i=0;i<400;i++){
   if(predicate())return;
   if(exit)break;
   await sleep(25);
  }
  throw Error(`${label}: condition not met; exit=${JSON.stringify(exit)}\n${output}\n${stderr}`);
 }
 return {text,until,write:value=>terminal?child.write(value.replace(/\r?\n/g,'\r')):child.stdin.write(value),
  end:()=>child.stdin.end(),
  sigint:()=>terminal?child.write('\x03'):child.kill('SIGINT'),
  async done(expected=0){
   await until(()=>exit);
   console.log(`\n--- ${label} | exit=${exit.code} signal=${exit.signal||'none'} ---`);
   process.stdout.write(output.endsWith('\n')?output:output+'\n');
   if(stderr)process.stderr.write(stderr);
   assert.equal(exit.code,expected,label);
   if(expected===0)assert.equal(stderr,'',label);
   if(!terminal)assert.doesNotMatch(output,/\x1b/);
   assert.doesNotMatch(text(),/STDIN_ACCESSED|AbortError|ERR_USE_AFTER_CLOSE|On exit, \d+ active handles/);
  },
 };
}
const modeChannel=/^ {6}Mode +channel\r?$/m;
const modeCli=/^ {6}Mode +cli\r?$/m;
const prompt=/(?:^|[\r\n])You ›(?: |[\r\n]|$)/;
const waitFor=(child,re)=>child.until(()=>re.test(child.text()));
const requireNoPrompt=child=>assert.doesNotMatch(child.text(),prompt);
try{
 const dir=home('ready-wechat',{channel:'wechat'});
 const c=launch('ready WeChat; no stdin getter access, pipe input and EOF ignored, normal message and channel /exit',dir,[],{noStdin:true});
 await waitFor(c,modeChannel);
 await waitFor(c,/Channels +wechat \(ready\)/);
 c.write('/help\n/exit\n');c.end();
 inject(dir,'remember startup marker');
 await waitFor(c,/MOCK_REPLY .*persisted mock reply/);
 requireNoPrompt(c);
 assert.doesNotMatch(c.text(),/Available commands|Startup options/);
 inject(dir,'remember startup marker','/exit');
 await c.done();
 assert.match(c.text(),/MOCK_REPLY .*Stopping\./);
 assert.match(c.text(),/MOCK_STOP ready/);
 console.log('PASS: stdin getter threw on any access, process ignored both pipe commands and EOF, and replied via mock transport');

 const fallback=launch('no channel; /help and /exit',home('no-channel'),[],{terminal:!!pty});
 await waitFor(fallback,modeCli);
 await waitFor(fallback,/Channels +none/);
 if(pty)await waitFor(fallback,prompt);
 fallback.write('/help\r\n');
 await waitFor(fallback,/Startup options/);
 fallback.write('/exit\r\n');
 await fallback.done();

 for(const flags of [['--cli'],['--headless','--cli'],['--cli','--headless']]){
  const forced=launch(`ready WeChat; ${flags.join(' ')} forces CLI`,home('override-'+flags.join('-'),{channel:'wechat'}),flags,{terminal:!!pty});
  await waitFor(forced,modeCli);
  assert.match(forced.text(),/wechat \(ready\)/);
  if(pty)await waitFor(forced,prompt);
  forced.write('/exit\r\n');
  await forced.done();
 }
 for(const [behavior,state] of [['pending','connecting'],['fail','error'],['unwired','unavailable']]){
  const child=launch(`enabled ${behavior} connector falls back to CLI`,home(behavior,{channel:'qq',behavior}));
  await waitFor(child,modeCli);
  assert.ok(child.text().includes(`qq (${state})`));
  child.write('/exit\n');await child.done();
 }
 if(pty||process.platform!=='win32'){
  const expired=home('expired-wechat');
  writeFileSync(join(expired,'plugins.json'),JSON.stringify({version:1,plugins:{'connector-wechat':{enabled:true}}}));
  writeFileSync(join(expired,'wechat.json'),JSON.stringify({token:'expired-test-token',base_url:baseURL.replace(/\/v1$/,''),account_id:'mock'}));
  const stale=launch('bundled WeChat; expired token from loopback iLink falls back to CLI',expired);
  await waitFor(stale,modeCli);
  assert.match(stale.text(),/wechat \(login expired\)/);
  stale.write('/exit\n');await stale.done();
  const signedOut=home('signed-out-wechat');
  writeFileSync(join(signedOut,'plugins.json'),JSON.stringify({version:1,plugins:{'connector-wechat':{enabled:true}}}));
  const off=launch('bundled WeChat; enabled but signed out falls back to CLI',signedOut);
  await waitFor(off,modeCli);
  assert.match(off.text(),/wechat \(not signed in\)/);
  off.write('/exit\n');await off.done();
  for(const [name,args,channel] of [['headless-no-channel',['--headless'],null],['ready-qq',[],'qq'],['cli-sigint',[],null]]){
   const dir=home(name,{channel,key:name!=='headless-no-channel'});
   const child=launch(`${name}; actual Ctrl+C/SIGINT`,dir,args,{terminal:!!pty,noStdin:name!=='cli-sigint',signal:true});
   await waitFor(child,name==='cli-sigint'?modeCli:modeChannel);
   if(name==='cli-sigint'){
    if(pty)await waitFor(child,prompt);
    child.write('remember startup marker\r\n');
    await waitFor(child,/persisted mock reply/);
    if(pty)await child.until(()=>prompt.test(child.text().slice(child.text().lastIndexOf('persisted mock reply'))));
   }else{
    requireNoPrompt(child);
    await sleep(500);
    if(channel){inject(dir,'remember startup marker');await waitFor(child,/MOCK_REPLY .*persisted mock reply/);}
   }
   child.sigint();await child.done();
   assert.match(child.text(),/TEST_SIGNAL SIGINT/);
   if(channel||name==='cli-sigint'){
    assert.ok(readdirSync(join(dir,'sessions'),{recursive:true}).some(name=>/jsonl|ndjson/i.test(name)));
    // Reopen the same session without replaying the mock connector's inbox.
    if(channel)writeFileSync(join(dir,'plugins.json'),JSON.stringify({version:1,plugins:{'connector-mock':{enabled:false}}}));
    const resumed=launch(`${name}; same session resumed after SIGINT`,dir,['--cli']);
    await waitFor(resumed,modeCli);
    resumed.write('resume persisted marker\n');
    await waitFor(resumed,/resumed mock reply/);
    resumed.write('/exit\n');await resumed.done();
    assert.ok(JSON.stringify(requests.at(-1)).includes('remember startup marker'),'prior input is present after reopening');
    assert.ok(JSON.stringify(requests.at(-1)).includes('persisted mock reply'),'prior output is present after reopening');
    console.log('PASS: previous user and assistant messages were present after reopening the same session');
   }
  }
 }else console.log('SKIP: Windows Ctrl+C and real TTY require STARTUP_TEST_PTY to point to a local node-pty package');
 const apiDir=home('cli-with-ui-web');
 const probe=createServer();
 await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
 const port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const token='fixture-only-token';
 writeFileSync(join(apiDir,'plugins.json'),JSON.stringify({version:1,plugins:{'ui-web':{enabled:true,config:{port,token}}}}));
 const api=launch('bundled ui-web starts with the CLI without being treated as a channel',apiDir,['--cli']);
 await waitFor(api,modeCli);
 assert.ok(api.text().includes(`http://127.0.0.1:${port}/?token=${token}`));
 const state=await fetch(`http://127.0.0.1:${port}/state`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(5000)});
 assert.equal(state.status,200);
 assert.equal((await state.json()).session.id,'startup-test');
 api.write('/exit\n');await api.done();
 await assert.rejects(fetch(`http://127.0.0.1:${port}/state`,{signal:AbortSignal.timeout(1000)}));
 for(const [lang,columns] of [['zh-CN',40],['en',40],['en',96]]){
  const dir=home('banner-'+lang+'-'+columns);
  const child=launch(`raw banner ${lang}, COLUMNS=${columns}`,dir,['--cli'],{
   extraEnv:{SHEN_LANG:lang,COLUMNS:String(columns),NO_COLOR:lang==='en'?'':'1'},
  });
  const zh=lang==='zh-CN';
  await waitFor(child,zh?/^ {6}模式 +cli\r?$/m:modeCli);
  child.write('/exit\n');await child.done();
  const lines=child.text().split(/\r?\n/);
  const start=lines.findIndex(line=>line.endsWith('a2p2a-agents v0.1.0'));
  assert.ok(start>=0);
  const banner=lines.slice(start,start+9);
  assert.match(banner[0],/^ {2}◉◌ +a2p2a-agents v0\.1\.0$/);
  assert.equal(banner[0].length,columns);
  const visibleCells=line=>[...line].reduce((size,ch)=>size+(/\p{Script=Han}/u.test(ch)?2:1),0);
  banner.forEach(line=>assert.ok(visibleCells(line)<=columns,line));
  const labels=zh?['模型','会话','工作区','工具','记忆','通道','模式']:['Model','Session','Workspace','Tools','Memories','Channels','Mode'];
  assert.deepEqual(banner.slice(2).map(line=>line.trim().split(/ {2,}/)[0]),labels);
 }
 for(const lang of ['zh-CN','en']){
  const dir=home('help-'+lang);
  const result=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,cli,'--help'],{
   cwd:dir,env:env(dir,{SHEN_LANG:lang,STARTUP_TEST_NO_STDIN:'1'}),encoding:'utf8',timeout:5000});
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stderr,'');
  assert.match(result.stdout,lang==='en'?/Startup options.*--cli.*--headless/:/启动选项.*--cli.*--headless/);
  console.log(`\n--- --help ${lang} | exit=${result.status} ---\n${result.stdout}`);
 }
 console.log(`PASS: startup modes (${pty?'native PTY + pipes':'pipes'})`);
}finally{
 for(const child of children)child.kill();
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
}
// Some Windows node-pty versions retain a ConPTY worker after child onExit.
// All child exits are already verified; flush the captured output before ending the harness.
await new Promise(resolve=>process.stdout.write('',resolve));
if(pty&&process.platform==='win32')process.exit(0);
