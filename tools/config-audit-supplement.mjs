// Supplementary offline acceptance for the two comparison boundaries that need a
// historical artifact or a typed adapter. Does not use a live provider.
import assert from 'node:assert/strict';
import {copyFileSync,cpSync,mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Socket} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';

const root=mkdtempSync(join(tmpdir(),'a2p2a-config-supplement-'));
console.log('AUDIT_DIR '+root);
for(const key of Object.keys(process.env))if(/^(?:SHEN|A2P2A)_/i.test(key))delete process.env[key];
for(const key of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','DSH_HOME','TEMP','TMP','SHEN_HOME','A2P2A_HOME'])process.env[key]=root;
process.env.SHEN_LANG='en';
Socket.prototype.connect=function(){throw Error('config audit supplement: no sockets');};
const log=(tag,value)=>console.log(tag+' '+JSON.stringify(value));
const project=join(import.meta.dirname,'..');
const {spawnSettings}=await import('../src/spawn-task.mjs');
const {loadConfig,validateConfigFile}=await import('../src/config.mjs');
writeFileSync(join(root,'config.json'),JSON.stringify({spawn:{maxDepth:1,maxChildren:2,maxTree:4}}));
const inherited=spawnSettings({SHEN_SPAWN_MAX_DEPTH:' ',SHEN_SPAWN_MAX_CHILDREN:' 003 '},root);
assert.deepEqual(inherited.limits,{MAX_DEPTH:1,MAX_CHILDREN:3,MAX_TREE:4});
const invalid=spawnSettings({SHEN_SPAWN_MAX_TREE:'-1'},root);
assert.match(invalid.error,/spawn_task disabled.*SHEN_SPAWN_MAX_TREE/);
assert.throws(()=>validateConfigFile({spawn:{maxTree:0}}),/Invalid config spawn.maxTree/);
writeFileSync(join(root,'config.json'),JSON.stringify({spawn:{maxTree:0}}));
assert.equal(loadConfig(root).spawn.maxTree,null);
const invalidFile=spawnSettings({},root);
assert.match(invalidFile.error,/spawn_task disabled.*config.json/);
log('SPAWN_RESOLVER',{inherited,invalid,invalidFile});

// Capture the actual historical checked-in worker implementation. Copy the locale
// dependencies alongside it instead of changing imports in the backup.
const archive=join(root,'legacy','plugins');mkdirSync(archive,{recursive:true});
copyFileSync(join(project,'src','plugins','external.mjs.bak-before-timeout'),join(archive,'external.mjs'));
copyFileSync(join(project,'src','i18n.mjs'),join(archive,'..','i18n.mjs'));
cpSync(join(project,'src','copy'),join(archive,'..','copy'),{recursive:true});
const {ExternalPlugin}=await import(pathToFileURL(join(archive,'external.mjs')).href);
const dir=join(root,'plugin');mkdirSync(dir);
writeFileSync(join(dir,'worker.mjs'),`import {createInterface} from 'node:readline';\nfor await(const line of createInterface({input:process.stdin})){const m=JSON.parse(line);if(m.type==='shutdown')break;if(m.type==='init')setTimeout(()=>console.log(JSON.stringify({type:'ready'})),12000);}`);
const manifest={id:'audit-proc',dir,command:process.execPath,args:['worker.mjs'],kinds:['commands']};
const history=new ExternalPlugin({manifest,home:root});
const at=performance.now();
try{await assert.rejects(history.start(),error=>{log('HISTORIC_READY',{ms:Math.round(performance.now()-at),state:history.status,error:error.message});return /10 秒内没有回 ready/.test(error.message);});}
finally{await history.stop();}

// Stock pi-ai does not forward HTTP Retry-After. Prove cap wiring at the real
// DSH error boundary with an adapter returning typed providerRetryAfterMs, not
// a mock retry function or shortened timers. Abort the 180s default after capture.
const {createKernel}=await import('../src/runtime.mjs');
const {loadDsh}=await import('../src/dsh-loader.mjs');
const {LlmAdapter}=await loadDsh('dsh-llm');
for(const changed of [false,true]){
 const home=join(root,changed?'typed-override':'typed-default');mkdirSync(home);
 writeFileSync(join(home,'config.json'),JSON.stringify(changed?{modelRetry:{maxRetries:1,schedules:{network:[100],rate:[220]},maxRetryAfterMs:650}}:{}));
 const seen=[];
 const model={id:'mock',model:'mock',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'AUDIT_FIXTURE_KEY',reasoningEffort:'off'};
 const kernel=await createKernel({home,models:[model],onEvent:event=>{if(event.type==='model-retry')log('TYPED_RETRY_EVENT',event);}});
 class Fixture extends LlmAdapter{
  async *stream(){seen.push(performance.now());yield {type:'finish',reason:{kind:'error',failure:{code:'RATE_LIMIT',message:'fixture typed RATE_LIMIT',providerRetryAfterMs:200000}}};}
 }
 const registration=kernel.ctx.llm.registerAdapter(['typed-fixture'],new Fixture());
 const originalTimeout=globalThis.setTimeout;
 const timers=[];
 globalThis.setTimeout=function(callback,ms,...args){
  if(new Error().stack.split('\n')[2].includes('model-retry.mjs'))timers.push(ms);
  return originalTimeout(callback,ms,...args);
 };
 try{
  const sessionId='cap-'+changed;
  await kernel.createAgent({sessionId,cwd:home,route:'typed-fixture',modelName:'mock'});
  const outcome=kernel.submit(sessionId,'typed probe');
  if(!changed){for(let i=0;!timers.length&&i<100;i++)await sleep(20);kernel.cancel(sessionId);}
  const result=await outcome;
  log('TYPED_CAP_RAW',{changed,timers,attemptCount:seen.length,result});
  assert.deepEqual(timers,changed?[650]:[180000]);
  assert.equal(seen.length,changed?2:1);
  const gapMs=seen.length>1?Math.round(seen[1]-seen[0]):null;
  if(changed)assert.ok(gapMs>=640&&gapMs<=1350,String(gapMs));
  log('TYPED_CAP',{changed,timers,attemptCount:seen.length,gapMs,ok:result.ok});
 }finally{globalThis.setTimeout=originalTimeout;registration();await kernel.close();}
}
