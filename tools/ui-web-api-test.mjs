import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createPluginHost} from '../src/plugins/host.mjs';
import {setPluginState} from '../src/plugins/store.mjs';
import {createBus} from '../src/bus.mjs';
import {renderPage} from '../plugins/ui-web/page.mjs';
import copy from '../plugins/ui-web/copy.mjs';

const root=join(import.meta.dirname,'..');
const home=mkdtempSync(join(tmpdir(),'a2p2a-ui-api-'));
const probe=createServer();
await new Promise((done,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',done);});
const {port}=probe.address();
await new Promise(done=>probe.close(done));

const bus=createBus();
const messages=[];
let cancelled=0;
const core={bus,session:{id:'api-test'},submit:text=>messages.push(text),cancel:()=>{cancelled++;return true;}};
const host=createPluginHost({root,home,core:()=>core});
const routes=[['GET','/'],['GET','/index.html'],['GET','/state'],['GET','/events'],['POST','/say'],['POST','/cancel']];
const docs=readFileSync(join(root,'docs/API.md'),'utf8');
const source=readFileSync(join(root,'plugins/ui-web/index.mjs'),'utf8');
const keys=Object.keys(copy.en).sort();
const holes=text=>[...text.matchAll(/\{\{\w+\}\}/g)].map(m=>m[0]).sort();
assert.deepEqual(Object.keys(copy['zh-CN']).sort(),keys);
assert.deepEqual([...new Set([...source.matchAll(/['"](plugin\.ui-web\.[^'"]+)['"]/g)].map(m=>m[1]))].sort(),keys);
for(const key of keys)assert.deepEqual(holes(copy.en[key]),holes(copy['zh-CN'][key]),key);
const implemented=[...source.matchAll(/request\.method==='(GET|POST)'&&([^\n{]+)/g)]
 .flatMap(([,method,condition])=>[...condition.matchAll(/path==='([^']+)'/g)].map(([,path])=>[method,path]));
assert.deepEqual(implemented.sort(),[...routes].sort());
assert.deepEqual([...docs.matchAll(/^\| `(GET|POST) ([^`]+)` \|/gm)].map(([,method,path])=>[method,path]),routes);
console.log(`PASS: ${routes.length} routes match the implementation and docs; ${keys.length} keys per language`);

function request(path,options={}){
 return fetch(new URL(path,`http://127.0.0.1:${port}`),{signal:AbortSignal.timeout(5000),...options});
}
try{
 await host.start();
 assert.equal(host.state('ui-web'),'ready');
 assert.equal(host.uis().length,1);
 setPluginState(home,'ui-web',{enabled:true,config:{port,host:'0.0.0.0'}});
 await host.reload('ui-web');
 assert.notEqual(host.state('ui-web'),'ready');
 assert.equal(host.uis().length,0);
 setPluginState(home,'ui-web',{enabled:true,config:{port,host:'127.0.0.1'}});
 await host.reload('ui-web');
 assert.equal(host.state('ui-web'),'ready');
 const ui=host.uis()[0];
 const endpoint=await ui.start();
 assert.equal(new URL(endpoint.url).origin,`http://127.0.0.1:${port}`);
 assert.equal(endpoint.tokenSource,'random');
 assert(!((await ui.start()).url.includes(endpoint.token)));
 const headers={Authorization:`Bearer ${endpoint.token}`};
 for(const [method,path] of routes){
  const denied=await request(path,{method});
  assert.equal(denied.status,401,`${method} ${path}`);
  assert.equal((await denied.json()).ok,false);
 }
 assert.equal((await request('/state?token=wrong')).status,401);
 const page=await fetch(endpoint.url,{signal:AbortSignal.timeout(5000)});
 assert.equal(page.status,200);
 assert.match(page.headers.get('content-type'),/^text\/html/);
 const html=await page.text();
 assert.match(html,/<form[^>]*id="compose"/);
 assert.match(html,/<script>/);
 assert.doesNotMatch(html,/<(?:script|iframe)\b[^>]*\bsrc\s*=|<(?:link|img)\b[^>]*\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i);
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 assert(!html.includes(endpoint.token));
 assert.match(renderPage({title:'<tag>'}),/<title>&lt;tag&gt;<\/title>/);
 assert.equal(await (await request('/index.html',{headers})).text(),html);
 console.log('\n--- GET / HTML (first 30 lines) ---\n'+html.split('\n').slice(0,30).join('\n'));

 const state=await request('/state',{headers});
 assert.equal(state.status,200);
 const snapshot=await state.json();
 assert.equal(snapshot.session.id,'api-test');
 assert.equal(snapshot.core.bus,true);
 assert.equal(snapshot.core.submit,true);
 assert.equal(snapshot.server.host,'127.0.0.1');
 console.log('--- GET /state (authenticated) ---\n'+JSON.stringify(snapshot));
 const sse=await request('/events',{headers});
 assert.match(sse.headers.get('content-type'),/^text\/event-stream/);
 const stream=sse.body.getReader();
 let frames='';
 const readUntil=async pattern=>{
  while(!pattern.test(frames)){
   const {done,value}=await stream.read();assert.equal(done,false);
   frames+=Buffer.from(value).toString('utf8');
  }
 };
 await readUntil(/retry: 2000\n\nevent: snapshot\ndata: .*\n\n/);
 bus.emit({type:'compacted-raw'});bus.emit({type:'api-test',text:'hello'});
 await readUntil(/event: bus\ndata: \{"type":"api-test","text":"hello"\}\n\n/);
 assert.doesNotMatch(frames,/compacted-raw/);
 const say=body=>request('/say',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body});
 assert.deepEqual(await (await say('{"text":" hello ","sessionId":"ignored"}')).json(),{ok:true,submitted:true,session:'api-test'});
 assert.equal((await request('/say',{method:'POST',headers,body:'raw text'})).status,200);
 assert.deepEqual(messages,['hello','raw text']);
 assert.equal((await say('{')).status,400);
 assert.equal((await say('{"text":" "}')).status,400);
 assert.deepEqual(await (await request('/cancel',{method:'POST',headers})).json(),{ok:true,cancelled:true});
 assert.equal(cancelled,1);
 assert.equal((await request('/no-such-path',{headers})).status,404);
 await host.stopAll();
 await assert.rejects(request('/state',{headers}));
 console.log('PASS: default on, loopback only, authentication, static assets, SSE, submit, cancel, shutdown');
}finally{await host.stopAll();}
