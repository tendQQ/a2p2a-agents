import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createServer as netServer} from 'node:net';
import {connect} from './index.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const above=path.resolve(here,'../..');
const root=fs.existsSync(path.join(above,'src','host-api.mjs'))?above:path.dirname(above);
const hostTestModule=name=>import(pathToFileURL(path.join(root,'src',name)).href);
const home=fs.mkdtempSync(path.join(process.env.R25_CDP_TEST_ROOT||tmpdir(),'shen-browser-cdp-'));
process.env.SHEN_HOME=home;
process.env.SHEN_DSH_ANCHOR||=path.join(root,'node_modules/@deepseek-ai/dsh/package.json');
console.log('SHEN_HOME',home);
console.log('DB_PATH',path.join(home,'brain','knowledge.db'));
const {openKnowledge}=await hostTestModule('knowledge.mjs');const knowledge=openKnowledge(home);
assert.ok(fs.existsSync(path.join(home,'brain','knowledge.db')));knowledge.close();
const {createPluginHost}=await hostTestModule('plugins/host.mjs');
const {findBrowser}=await hostTestModule('browser.mjs');
const {createKernel}=await hostTestModule('runtime.mjs');
const require=createRequire(process.env.SHEN_DSH_ANCHOR);
const {assertObjectJsonSchema,assertSupportedJsonSchema}=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tools')));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const reserve=netServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
const profile=path.join(home,'independent profile');
const payload=Buffer.from('r25 browser cdp real disk upload\n','utf8');const file=path.join(home,'真实-upload.txt');fs.writeFileSync(file,payload);
const download=Buffer.from('r25 download bytes\n','utf8');let requests=0,wire=null;
const http=createServer(async(req,res)=>{
 if(req.url==='/v1/chat/completions'){
  let body='';for await(const chunk of req)body+=chunk;wire=JSON.parse(body);
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify({id:'test',choices:[{index:0,delta:{role:'assistant',content:'Done.'},finish_reason:null}]})+'\n\ndata: '+JSON.stringify({id:'test',choices:[{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');return;
 }
 if(req.url==='/file'){
  requests++;res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="r25-download.txt"','content-length':download.length});res.write(download.subarray(0,4));setTimeout(()=>res.end(download.subarray(4)),200);return;
 }
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><title>r25 CDP fixture</title><input id="upload" type="file"><a id="download" href="/file" download>download</a>');
});await new Promise(r=>http.listen(0,'127.0.0.1',r));
const configs={};for(const id of fs.readdirSync(path.join(root,'plugins')))configs[id]={enabled:false,config:{}};
configs['browser-cdp']={config:{port,userDataDir:profile}}; // defaultEnabled must be honored.
fs.writeFileSync(path.join(home,'plugins.json'),JSON.stringify({version:1,plugins:configs}));
const host=createPluginHost({root,home});let child,observer,kernel;
try{
 await host.start();const row=host.list().find(x=>x.id==='browser-cdp');assert.equal(row.state,'ready',JSON.stringify(row));
 const tools=host.toolsFor('frontend',{cwd:home});assert.deepEqual(tools.map(x=>x.name),['browser_cdp']);assert.deepEqual(host.toolsFor('backend'),[]);
 const tool=tools[0];assert.ok(tool.description.length<=120);assertSupportedJsonSchema(tool.parameters);assertObjectJsonSchema(tool.parameters);
 const allowed=new Set(['type','properties','required','enum']);
 function keywords(schema){for(const [k,v] of Object.entries(schema)){assert.ok(allowed.has(k),`unsupported keyword: ${k}`);if(k==='properties')for(const x of Object.values(v))keywords(x);}}keywords(tool.parameters);
 console.log('HOST frontend=browser_cdp backend=0 A=0 defaultEnabled=true');
 process.env.R25_CDP_KEY='local-test';
 kernel=await createKernel({models:[{id:'check',baseURL:`http://127.0.0.1:${http.address().port}/v1`,model:'m',apiKeyEnv:'R25_CDP_KEY',contextWindow:8192,maxTokens:1024}],home,persona:'Test.',onEvent:()=>{}});
 await kernel.createAgent({sessionId:'browser-cdp-schema',cwd:home,route:'check',modelName:'m',tools});
 await kernel.submit('browser-cdp-schema','Check schema.');
 const definition=wire?.tools?.find(x=>x.function?.name==='browser_cdp')?.function;assert.ok(definition);assertObjectJsonSchema(definition.parameters);assertSupportedJsonSchema(definition.parameters);
 const bytes=Buffer.byteLength(JSON.stringify(definition),'utf8');assert.ok(bytes<=600,`${bytes} > 600`);
 console.log('WIRE_FUNCTION',JSON.stringify(definition));console.log('WIRE_FUNCTION_BYTES',bytes,'DESCRIPTION_CHARS',tool.description.length);
 if(process.env.R25_CDP_EVIDENCE)fs.writeFileSync(process.env.R25_CDP_EVIDENCE,JSON.stringify(wire,null,2));
 await kernel.close();kernel=null;
 const exe=findBrowser();assert.ok(exe,'Browser executable required');
 child=spawn(exe,[`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'--headless=new','--no-first-run','--no-default-browser-check',`http://127.0.0.1:${http.address().port}/`],{stdio:'ignore',windowsHide:true});
 child.on('error',error=>console.error('BROWSER_SPAWN',error));
 console.log('BROWSER',JSON.stringify({pid:child.pid,port,profile,exe,enableAutomation:false}));
 for(let i=0;i<100;i++){try{observer=await connect(port);break;}catch{await delay(100);}}assert.ok(observer,'CDP must start');
 const targets=await observer.send('Target.getTargets');const tab=targets.targetInfos.find(x=>x.type==='page');assert.ok(tab);
 const attached=await observer.send('Target.attachToTarget',{targetId:tab.targetId,flatten:true});
 const evaluate=async expression=>{const r=await observer.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},attached.sessionId);assert.ok(!r.exceptionDetails,JSON.stringify(r));return r.result.value;};
 for(let i=0;i<50;i++){if(await evaluate('!!document.querySelector("#upload")'))break;await delay(100);}
 const call=args=>tool.execute({...args,tabId:tab.targetId},{signal:new AbortController().signal});
 const missing=await call({action:'upload',path:file,selector:'#missing'});assert.equal(missing.ok,false);console.log('MISSING_SELECTOR',JSON.stringify(missing));
 const up=await call({action:'upload',path:file,selector:'#upload'});assert.equal(up.ok,true,JSON.stringify(up));
 const browserFile=await evaluate('(()=>{const f=document.querySelector("#upload").files[0];return {name:f.name,size:f.size}})()');
 assert.deepEqual(browserFile,{name:path.basename(file),size:fs.statSync(file).size});console.log('UPLOAD',JSON.stringify({tool:up,page:browserFile,disk:{name:path.basename(file),size:fs.statSync(file).size}}));
 const directory=path.join(home,'downloads');
 const d=await call({action:'download',path:directory,selector:'#download'});assert.equal(d.ok,true,JSON.stringify(d));assert.equal(d.state,'completed');assert.equal(path.dirname(d.path),directory);assert.deepEqual(fs.readFileSync(d.path),download);console.log('DOWNLOAD_CLICK',JSON.stringify(d));
 const armed=await call({action:'download',path:directory});assert.equal(armed.state,'armed',JSON.stringify(armed));console.log('DOWNLOAD_ARM',JSON.stringify(armed));
 const duplicate=await call({action:'download',path:directory});assert.equal(duplicate.ok,false);console.log('DUPLICATE_DOWNLOAD',JSON.stringify(duplicate));
 // A separate CDP connection simulates B triggering the link after our tool has returned.
 await evaluate('document.querySelector("#download").click()');
 let polled;for(let i=0;i<100;i++){polled=await call({action:'download'});if(polled.state==='completed')break;await delay(50);}
 assert.equal(polled.state,'completed',JSON.stringify(polled));assert.equal(path.dirname(polled.path),directory);assert.deepEqual(fs.readFileSync(polled.path),download);assert.equal(requests,2);console.log('DOWNLOAD_POLL',JSON.stringify(polled));
 configs['browser-cdp'].config.userDataDir=path.join(home,'wrong-profile');fs.writeFileSync(path.join(home,'plugins.json'),JSON.stringify({version:1,plugins:configs}));await host.reload('browser-cdp');
 const rejected=await host.toolsFor('frontend')[0].execute({action:'close'},{});assert.equal(rejected.ok,false);assert.match(rejected.error,/ownership mismatch/);console.log('WRONG_PROFILE_REJECTED',JSON.stringify(rejected));await observer.send('Browser.getVersion');
 configs['browser-cdp'].config.userDataDir=profile;fs.writeFileSync(path.join(home,'plugins.json'),JSON.stringify({version:1,plugins:configs}));await host.reload('browser-cdp');
 const fresh=host.toolsFor('frontend',{cwd:home})[0];
 const pending=await fresh.execute({action:'download',path:directory,tabId:tab.targetId},{});assert.equal(pending.state,'armed');
 await host.reload('browser-cdp'); // must dispose the active retained socket without closing the browser.
 console.log('RELOAD_ARMED_DOWNLOAD disposed; browser alive',JSON.stringify(await observer.send('Browser.getVersion')));
 const closed=await host.toolsFor('frontend')[0].execute({action:'close'},{});assert.equal(closed.ok,true,JSON.stringify(closed));
 await assert.rejects(fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(1000)}));console.log('CLOSE',JSON.stringify(closed),'PORT_GONE=true');
 console.log('browser-cdp tests: OK');
}finally{
 await kernel?.close();await host.stopAll();
 if(observer){try{await observer.send('Browser.close');}catch{}observer.close();}
 if(child&&child.exitCode===null){await Promise.race([new Promise(r=>child.once('exit',r)),delay(3000)]);if(child.exitCode===null)child.kill();}
 http.closeAllConnections();await new Promise(r=>http.close(r));
}
