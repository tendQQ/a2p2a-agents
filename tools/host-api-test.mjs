import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as api from 'a2p2a-agents/host';
import {createPluginHost} from '../src/plugins/host.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {pluginRow,setPluginState} from '../src/plugins/store.mjs';

const root=mkdtempSync(join(tmpdir(),'a2p2a-host-contract-'));
const home=join(root,'profile');
const id='host-api-fixture';
const dir=join(home,'plugins',id);
mkdirSync(dir,{recursive:true});
writeFileSync(join(dir,'package.json'),'{"name":"a2p2a-plugin-host-api-fixture","type":"module"}');
writeFileSync(join(dir,'shen-plugin.json'),JSON.stringify({id,apiVersion:'1',kinds:['tools','commands','channel'],config:{probe:{type:'integer',default:1}}}));
writeFileSync(join(dir,'index.mjs'),`
import {tool,spawnTask,readPluginConfig,writePluginConfig,listWorkspaces,log} from 'a2p2a-agents/host';
export function setup(api){
 api.registerCommand({name:'host-probe',run:({patch})=>{
  log(api,'info','probe',{stage:'command'});
  return {saved:patch?writePluginConfig(api,patch):readPluginConfig(api),workspaces:listWorkspaces(api),active:api.config.probe};
 }});
 api.registerChannel({id:'host-probe',status:()=>({state:'ready'}),send:async({text})=>({ok:true,to:text})});
 api.registerTool(tool('host_spawn_probe','Fixture for task-bound capability.',{},[],(args,exec)=>spawnTask(exec,args)));
 api.registerToolFactory(()=>[tool('host_factory_probe','Fixture for factory task context.',{},[],(args,exec)=>spawnTask(exec,args))]);
}
`);
setPluginState(home,'other-plugin',{enabled:false,config:{untouched:true}});
const workspaces=[{id:'fixture',path:root}];
const logs=[];
const host=createPluginHost({root,home,listWorkspaces:()=>workspaces,log:(...record)=>logs.push(record)});
try{
 await host.start();assert.equal(host.state(id),'ready');
 assert.deepEqual(host.runCommand('host-probe',{}),{saved:{},workspaces,active:1});
 const current=host.runCommand('host-probe',{patch:{probe:2}});assert.equal(current.active,1);assert.deepEqual(current.saved,{probe:2});
 current.workspaces[0].id='changed';assert.equal(workspaces[0].id,'fixture');
 assert.deepEqual(pluginRow(home,'other-plugin').config,{untouched:true});
 assert.deepEqual(logs.at(-1),['info','[host-api-fixture] probe',{pluginId:id,fields:{stage:'command'}}]);
 assert.equal(await host.reload(id),'ready');assert.equal(host.runCommand('host-probe',{}).active,2);
 assert.equal(api.resolvePluginSettings(id,{home}).probe,2);
 const remove=api.registerCopyCatalog(id,{'zh-CN':{'plugin.host-api-fixture.test':'字 {{who}}'},en:{'plugin.host-api-fixture.test':'Hello {{who}}'}});
 const key='plugin.host-api-fixture.test';assert.equal(api.t(key,{who:'X'}),api.language()==='zh-CN'?'字 X':'Hello X');remove();assert.equal(api.t(key),key);
 assert.equal((await api.sendMessage({channel:'host-probe',text:'recipient'},{channels:host.channels})).sent,true);
 assert.throws(()=>api.httpRequest('https://example.com',{timeoutMs:0}),/timeoutMs/);
 assert.throws(()=>api.httpRequest('https://example.com',{maxHops:11}),/maxHops/);
 await assert.rejects(api.httpRequest('http://127.0.0.1/'),/non-public|private|内网/i);
 const signal=AbortSignal.abort(Error('cancelled immediately'));
 await assert.rejects(api.httpRequest('https://example.com',{signal}),/cancelled immediately/);
 const table=token=>backendTools({workspace:workspaces[0],knowledge:{},taskId:token,host,home,
  spawn:args=>({taskId:token,queued:true,goal:args.goal})});
 const a=table(11),b=table(22);
 for(const name of ['host_spawn_probe','host_factory_probe']){
  const fa=a.find(x=>x.name===name),fb=b.find(x=>x.name===name);
  assert.deepEqual(await fa.execute({goal:'A'}),{taskId:11,queued:true,goal:'A'});
  assert.deepEqual(await fb.execute({goal:'B'}),{taskId:22,queued:true,goal:'B'});
  assert.match((await fa.execute({goal:'bad',depth:1})).error,/depth/);
  assert.match((await fa.execute({goal:'cancel'},{signal})).error,/cancelled/);
 }
 const front=host.toolsFor('frontend').find(row=>row.name==='host_spawn_probe');
 assert.match((await front.execute({goal:'not allowed'})).error,/no active backend task/);
 console.log('PASS: host config isolation/reload, workspace snapshot, structured logging, catalog lifecycle, send semantics, bounded HTTP, task-bound dispatch and factory cache isolation.');
}finally{await host.stopAll();}
