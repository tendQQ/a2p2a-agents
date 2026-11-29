import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {INDEX_URL,isNewer,validateIndex} from '../src/plugins/market-index.mjs';
import {childEnv} from './_test-env.mjs';

const root=join(import.meta.dirname,'..');
const cli=join(root,'bin','shen.mjs');
const fixture=mkdtempSync(join(tmpdir(),'a2p2a-market-'));
const data=join(fixture,'data');
mkdirSync(data);
const cachePath=join(data,'plugin-index-cache.json');
const bundle=JSON.parse(readFileSync(join(root,'plugins','index.json'),'utf8'));
const remote={...bundle,plugins:bundle.plugins.map(row=>row.id==='driver-echo'?{...row,version:'2.0.0'}:row)};
const mock=join(fixture,'network.mjs');
const browserFiles=[
 ['shen-plugin.json',JSON.stringify({id:'browser-cdp',version:'1.0.0',apiVersion:'1',kinds:['tools'],defaultEnabled:false})],
 ['index.mjs','export default {setup(){throw new Error("install must never run the plugin");}};'],
].map(([path,text])=>{
 const data=Buffer.from(text);
 const sha=createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
 return {path,mode:'100644',type:'blob',size:data.length,sha,content:data.toString('base64')};
});
writeFileSync(mock,`
const remote=${JSON.stringify(remote)};
const browserFiles=${JSON.stringify(browserFiles)};
const indexURL=${JSON.stringify(INDEX_URL)};
const testEtag='W/"fixture-index"';
const original=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
 const address=String(url);
 const repo='https://api.github.com/repos/tendQQ/a2p2a-plugin-browser-cdp/git/';
 if(address.startsWith('https://codeload.github.com/')){
  console.error('[mock] GET '+address);
  return new Response('fixture: codeload unavailable',{status:503});
 }
 if(address.startsWith('https://raw.githubusercontent.com/')){
  console.error('[mock] GET '+address);
  return new Response('fixture: raw unavailable',{status:503});
 }
 if(address.startsWith(repo)){
  console.error('[mock] GET '+address);
  if(opts.redirect!=='error'||!opts.signal)throw new Error('Missing download safeguards');
  if(process.env.MARKET_TEST_MODE!=='install')throw new Error('Unexpected installer request');
  if(address===repo+'trees/HEAD?recursive=1')return Response.json({truncated:false,tree:browserFiles.map(({content,...row})=>row)});
  const file=browserFiles.find(row=>address===repo+'blobs/'+row.sha);
  if(!file)throw new Error('Unexpected blob');
  return Response.json({encoding:'base64',content:file.content});
 }
 const index=address===indexURL;
 const search=address.startsWith('https://api.github.com/search/repositories?');
 if(!index&&!search)return original(url,opts);
 if(opts.redirect!=='error')throw new Error('Redirect policy must be error');
 const mode=process.env.MARKET_TEST_MODE;
 const etag=opts.headers['if-none-match'];
 console.error('[mock] GET '+address+(etag?' If-None-Match: '+etag:''));
 if(mode==='fail')throw new Error('fetch failed');
 if(mode==='timeout'&&index)return new Promise((resolve,reject)=>{
  const keep=setTimeout(()=>reject(new Error('deadline was not applied')),10000);
  opts.signal.addEventListener('abort',()=>{clearTimeout(keep);reject(opts.signal.reason);},{once:true});
 });
 if(search)return Response.json({items:[{full_name:'tendQQ/a2p2a-plugin-new-discovery',description:'Discovery only'},
  {full_name:'other/a2p2a-plugin-other'},{full_name:'tendQQ/a2p2a-plugin-abandoned',archived:true}]});
 switch(mode){
  case '404': return new Response('Not found',{status:404});
  case 'bad': return new Response('broken index {');
  case 'etag': return new Response(null,{status:etag===testEtag?304:400});
  default: return Response.json({encoding:'base64',content:Buffer.from(JSON.stringify(remote)).toString('base64')},{headers:{etag:testEtag}});
 }
};`);

async function run(label,mode,args=['plugins','available'],{input='',offline=false,force=false,home=data}={}){
 const start=performance.now();
 const child=spawn(process.execPath,['--import',pathToFileURL(mock).href,cli,...args],{
  cwd:fixture,env:childEnv({A2P2A_HOME:home,SHEN_LANG:'en',SHEN_DEBUG:'1',NO_COLOR:'1',
   MARKET_TEST_MODE:mode,A2P2A_PLUGIN_INDEX_OFFLINE:offline?'1':'0',SHEN_FORCE_WIZARD:force?'1':'0'}),
  windowsHide:true,timeout:25000,
 });
 let out='',err='';
 child.stdout.setEncoding('utf8').on('data',text=>out+=text);
 child.stderr.setEncoding('utf8').on('data',text=>err+=text);
 child.stdin.on('error',()=>{});child.stdin.end(input);
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
 const ms=Math.round(performance.now()-start);
 console.log(`> ${label} | a2p2a ${args.join(' ')}`);
 process.stdout.write(out+err);
 console.log(`[exit ${code}; elapsed ${ms} ms]`);
 return {code,out,err,ms};
}
function expire(){
 const data=JSON.parse(readFileSync(cachePath,'utf8'));
 data.fetchedAt=Date.now()-25*60*60*1000;
 writeFileSync(cachePath,JSON.stringify(data));
}
const listed=result=>[...(result.out.split('Plugin market · ').at(-1)||'').matchAll(/^  ([a-z0-9-]+) —/gm)]
 .map(match=>match[1]).sort();
const indexedIds=bundle.plugins.map(row=>row.id).sort();
const skipWizard='s\ns\ns\ns\ns\n';
try{
 assert.deepEqual(validateIndex(bundle).plugins.map(row=>row.id).sort(),indexedIds);
 assert.throws(()=>validateIndex({...bundle,plugins:[...bundle.plugins,bundle.plugins[0]]}));
 assert.throws(()=>validateIndex({...bundle,plugins:[{...bundle.plugins[0],repo:'other/a2p2a-plugin-browser-cdp'}]}));
 assert.equal(isNewer('1.10.0','1.9.99'),true);
 assert.equal(isNewer('2.0.0','2.0.0-rc.1'),true);
 assert.equal(isNewer('2.0.0-rc.2','2.0.0-rc.11'),false);
 assert.equal(isNewer('2.0.0+two','2.0.0+one'),false);

 const offline=await run('offline startup', 'fail',['--cli'],{input:skipWizard+'/plugins available\n/exit\n',force:true,offline:true});
 assert.equal(offline.code,0);
 assert.deepEqual(listed(offline),indexedIds);
 assert.doesNotMatch(offline.err,/\[mock\]/);
 assert.match(offline.out,/\[2\/5\] Feature plugins[\s\S]*browser-cdp/);
 assert.ok(!existsSync(cachePath));

 const ready=await run('startup exits without waiting for pending network','timeout',['--cli'],{input:skipWizard+'/status\n/exit\n',force:true});
 assert.equal(ready.code,0);
 assert.match(ready.err,/\[mock\] GET https:\/\/api\.github\.com\/repos\/tendQQ\/a2p2a-agents\/contents/);
 assert.match(ready.out,/已配置密钥数/);
 assert.ok(ready.ms<4800,`startup waited ${ready.ms} ms`);

 const bad=await run('broken remote JSON', 'bad');
 assert.equal(bad.code,0);
 assert.deepEqual(listed(bad),indexedIds);
 assert.match(bad.err,/via=api.*Invalid GitHub JSON/);
 assert.match(bad.err,/via=builtin result=fallback/);

 const first=await run('REMOTE FIXTURE 200', 'ok');
 assert.equal(first.code,0);
 assert.match(first.err,/HTTP 200, ETag: W\/"fixture-index"/);
 assert.ok(existsSync(cachePath));
 assert.match(first.out,/installed v1\.0\.0, update available/);
 assert.match(first.out,/Repositories awaiting review[\s\S]*tendQQ\/a2p2a-plugin-new-discovery/);
 assert.doesNotMatch(first.out,/a2p2a-plugin-other|abandoned/);
 const stored=JSON.parse(readFileSync(cachePath,'utf8'));
 console.log(`CACHE FILE ${cachePath} ETag=${stored.etag} fetchedAt=${new Date(stored.fetchedAt).toISOString()}`);
 assert.equal(stored.etag,'W/"fixture-index"');

 const second=await run('second startup within TTL', 'fail',['plugins','market']);
 assert.equal(second.code,0);
 assert.match(second.err,/TTL hit.*no HTTP requests/);
 assert.doesNotMatch(second.err,/\[mock\]/);
 const discovery=await run('discovery is not an install source','fail',['plugins','install','new-discovery']);
 assert.notEqual(discovery.code,0);
 assert.match(discovery.err,/not in the official install index/);
 assert.doesNotMatch(discovery.err,/\[mock\]/);

 expire();
 const fresh=await run('expired TTL and ETag revalidation', 'etag');
 assert.equal(fresh.code,0);
 assert.match(fresh.err,/If-None-Match: W\/"fixture-index"/);
 assert.match(fresh.err,/HTTP 304/);
 assert.ok(JSON.parse(readFileSync(cachePath,'utf8')).fetchedAt>stored.fetchedAt-1000);

 expire();
 for(const mode of ['404','fail','timeout']){
  const fallback=await run('expired remote '+mode,mode);
  assert.equal(fallback.code,0);
  assert.deepEqual(listed(fallback),indexedIds);
  assert.match(fallback.err,/using cached index/);
  assert.match(fallback.out,/v2\.0\.0/);
  if(mode==='timeout'){
   assert.match(fallback.err,/timeout after 5000 ms/);
   assert.ok(fallback.ms>=4900&&fallback.ms<9000,`timeout elapsed ${fallback.ms} ms`);
  }
  assert.ok(Date.now()-JSON.parse(readFileSync(cachePath,'utf8')).fetchedAt>24*60*60*1000);
 }
 const untrusted=await run('untrusted source','fail',['plugin','install','github:another-user/a2p2a-plugin-driver-echo']);
 assert.equal(untrusted.code,1);
 assert.match(untrusted.err,/Untrusted plugin source/);
 assert.doesNotMatch(untrusted.err,/\[mock\]/);
 assert.ok(!existsSync(join(data,'plugins')));

 writeFileSync(cachePath,'{broken cache');
 const corrupt=await run('offline startup with corrupt cache','fail',['--cli'],{input:skipWizard+'/plugins available\n/exit\n',force:true,offline:true});
 assert.equal(corrupt.code,0);
 assert.deepEqual(listed(corrupt),indexedIds);
 assert.equal((corrupt.err.match(/warning \(plugin-index-cache\.json\)/g)||[]).length,1);
 assert.match(corrupt.out,/built-in index/);
 const settingsHome=join(fixture,'settings');
 const cancel=await run('settings cancel install','fail',['settings'],{force:true,offline:true,home:settingsHome,
  input:'plugins\ndownload\nbrowser-cdp\n1\n__back\nback\nback\n'});
 assert.equal(cancel.code,0);
 assert.match(cancel.out,/Download plugins[\s\S]*Source: tendQQ\/a2p2a-plugin-browser-cdp/);
 assert.doesNotMatch(cancel.err,/Unexpected installer request|\[mock\] GET/);
 assert.ok(!existsSync(join(settingsHome,'plugins','browser-cdp')));
 const chosen=await run('settings confirm install','install',['settings'],{force:true,offline:true,home:settingsHome,
  input:'plugins\ndownload\nbrowser-cdp\nconfirm\n__back\nback\nback\n'});
 assert.equal(chosen.code,0);
 assert.match(chosen.out,/Downloading browser-cdp[\s\S]*Verifying browser-cdp[\s\S]*Installed browser-cdp v1\.0\.0[\s\S]*Restart to enable it/);
 assert.ok(existsSync(join(settingsHome,'plugins','browser-cdp','shen-plugin.json')));
 const wizardHome=join(fixture,'wizard');
 const picked=await run('setup select install','install',['setup'],{force:true,offline:true,home:wizardHome,input:'s\ny\ns\ns\ns\ns\n'});
 assert.equal(picked.code,0);
 assert.match(picked.out,/\[2\/5\] Feature plugins[\s\S]*Source: tendQQ\/a2p2a-plugin-browser-cdp[\s\S]*Installed browser-cdp v1\.0\.0/);
 assert.ok(existsSync(join(wizardHome,'plugins','browser-cdp','index.mjs')));
 console.log('PASS: offline startup, bounded refresh, ETag, TTL, fallbacks, update badge, install trust, settings and first-run install');
}finally{rmSync(fixture,{recursive:true,force:true,maxRetries:5});}
