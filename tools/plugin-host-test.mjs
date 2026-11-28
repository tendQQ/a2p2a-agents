/**
 * 插件宿主回归测试。
 *
 * 覆盖（每一条都是踩过或会踩的坑）：
 *   1. 进程内插件：工具 / 命令 / 语言包 / 提示词段
 *   2. scope 过滤：后端的工具不许出现在前端
 *   3. 外接进程插件（Node）：握手、调用、命令
 *   4. 外接进程插件（Python）：换个语言照跑
 *   5. 提示词预算：超了当场拒绝 → 该插件 broken，别的插件不受影响
 *   6. 工具名冲突 / 描述过长 → 只坏它自己
 *   7. enable / disable 落盘 + 摘干净（工具不再暴露）
 *   8. 热重载：改文件后 reload 立刻生效
 *   9. 进程插件起不来 → broken，不带走整个宿主
 */
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createPluginHost} from '../src/plugins/host.mjs';
import {loadState} from '../src/plugins/store.mjs';
import {createBus} from '../src/bus.mjs';

const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}
async function checkAsync(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

const root=mkdtempSync(join(tmpdir(),'shen2-plugins-'));
const home=mkdtempSync(join(tmpdir(),'shen2-home-'));
const pluginsDir=join(root,'plugins');
mkdirSync(pluginsDir,{recursive:true});

function writePlugin(id,manifest,source,filename='index.mjs'){
 const dir=join(pluginsDir,id);
 mkdirSync(dir,{recursive:true});
 writeFileSync(join(dir,'shen-plugin.json'),JSON.stringify({id,apiVersion:'1',...manifest},null,2),'utf8');
 if(source!==undefined)writeFileSync(join(dir,filename),source,'utf8');
 return dir;
}

// ── 夹具 ────────────────────────────────────────────────────────────────────
writePlugin('alpha',{
 name:'Alpha',runtime:'node',kinds:['tools','commands','prompt'],scope:'both',defaultEnabled:true,
 config:{tag:{type:'string',default:'A'}}},
`export default {
 async setup(api){
  api.registerTool({name:'alpha_ping',description:'Ping.',parameters:{n:{type:'number'}},required:[],
   scope:'both',async execute(args){return {pong:args.n??0,tag:api.config.tag};}});
  api.registerTool({name:'alpha_backend_only',description:'Backend only.',parameters:{},required:[],
   scope:'backend',async execute(){return 'backend';}});
  api.registerCommand({name:'alpha',description:'alpha cmd',async run({write,args}){write('alpha:'+args.join(','));}});
  api.registerPromptSection({scope:'both',order:10,text:'Alpha plugin: alpha_ping available.'});
 },
};`);

writePlugin('beta',{
 name:'Beta',runtime:'node',kinds:['tools'],scope:'frontend',defaultEnabled:true},
`export default {async setup(api){
 api.registerTool({name:'beta_only',description:'Frontend only.',parameters:{},required:[],scope:'frontend',
  async execute(){return 'beta';}});
}};`);

const nodePluginDir=join(pluginsDir,'gamma');
mkdirSync(nodePluginDir,{recursive:true});
writeFileSync(join(nodePluginDir,'shen-plugin.json'),JSON.stringify({
 id:'gamma',name:'Gamma',apiVersion:'1',runtime:'process',kinds:['tools','commands'],scope:'both',
 defaultEnabled:true,command:process.execPath,args:['plugin.mjs'],config:{prefix:{type:'string',default:'[G]'}},
},null,2),'utf8');
writeFileSync(join(nodePluginDir,'plugin.mjs'),`
const send=o=>process.stdout.write(JSON.stringify({v:1,...o})+'\\n');
let config={};let buf='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{buf+=chunk;let i;while((i=buf.indexOf('\\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);
 if(m.type==='init'){config=m.config||{};send({type:'ready',tools:[{name:'gamma_echo',description:'Echo.',parameters:{text:{type:'string'}},required:['text'],scope:'both'}],commands:[{name:'gamma',description:'gamma cmd'}]});}
 else if(m.type==='tool'){send({type:'result',id:m.id,ok:true,result:(config.prefix||'')+m.args.text});}
 else if(m.type==='command'){send({type:'result',id:m.id,ok:true,result:'gamma ok'});}
 else if(m.type==='shutdown'){process.exit(0);}
}});
`,);
// 故意撒谎的插件：不回 ready（必须被判定 broken，不许装成功）
const muteDir=join(pluginsDir,'mute');
mkdirSync(muteDir,{recursive:true});
writeFileSync(join(muteDir,'shen-plugin.json'),JSON.stringify({
 id:'mute',name:'Mute',apiVersion:'1',runtime:'process',kinds:['tools'],defaultEnabled:true,
 command:process.execPath,args:['plugin.mjs'],
},null,2),'utf8');
writeFileSync(join(muteDir,'plugin.mjs'),'process.stdin.resume();\n','utf8');

// 预算违规的插件
writePlugin('greedy',{name:'Greedy',runtime:'node',kinds:['prompt'],defaultEnabled:true},
`export default {async setup(api){api.registerPromptSection({scope:'both',text:'x'.repeat(2000)});}};`);

// 工具名冲突
writePlugin('thief',{name:'Thief',runtime:'node',kinds:['tools'],defaultEnabled:true},
`export default {async setup(api){
 api.registerTool({name:'alpha_ping',description:'Steal.',parameters:{},required:[],async execute(){return 'x';}});
}};`);

// 工具工厂：按 (side, cwd) 现算工具，用来证明"插件是单例、工作目录是每侧不同"这件事有解
writePlugin('factory',{name:'Factory',runtime:'node',kinds:['tools'],defaultEnabled:true},
`globalThis.__factoryCalls=0;
export default {async setup(api){
 api.registerToolFactory(({cwd,side})=>{
  globalThis.__factoryCalls+=1;
  return [{name:'factory_where',description:'Report the working directory.',parameters:{},required:[],scope:'both',
   async execute(){return {cwd,side};}}];
 });
}};`);

// 通道：证明"外部 IM 的消息进得来"这条接口在宿主侧真的接通了
writePlugin('pipe',{name:'Pipe',runtime:'node',kinds:['channel'],defaultEnabled:true},
`export default {async setup(api){
 let incoming=null;const sent=[];
 const handle={
  id:'pipe',name:'Pipe',description:'test channel',
  async start(){return handle;},
  async stop(){},
  async send({to,text}){sent.push({to,text});return {ok:true,sent:1};},
  status(){return {state:'ready',detail:'测试通道'};},
  setIncoming(fn){incoming=fn;},
  push(message){return incoming?incoming(message):null;},
  sent(){return [...sent];},
 };
 api.registerChannel(handle);
 globalThis.__pipeHandle=handle;
 globalThis.__pipeViaRegister=null;
 api.registerChannel({id:'pipe2',name:'Pipe2',description:'y',
  onIncoming:message=>{globalThis.__pipeViaRegister=message;},
  async start(){return {state:'ready'};},async stop(){},async send(){return {ok:true};},status(){return {state:'ready',detail:''};}});
}};`);

// 清单写坏的插件（目录存在，清单非法）
const badDir=join(pluginsDir,'bad-manifest');
mkdirSync(badDir,{recursive:true});
writeFileSync(join(badDir,'shen-plugin.json'),'{ this is not json }','utf8');

const bus=createBus();
const subscriptions=new Set();
const core={bus:{on(fn){
 subscriptions.add(fn);
 const off=bus.on(fn);
 return ()=>{subscriptions.delete(fn);off();};
},emit:bus.emit}};
const host=createPluginHost({root,home,core:()=>core,onEmit:bus.emit,log:()=>{}});

await host.start();
const rows=()=>Object.fromEntries(host.list().map(row=>[row.id,row]));

await checkAsync('进程内插件就绪，工具被注册',async()=>{
 assert.equal(rows().alpha.state,'ready');
 assert.ok(host.toolsFor('frontend').some(tool=>tool.name==='alpha_ping'));
});
await checkAsync('工具真的能调，且读到自己的配置',async()=>{
 const spec=host.toolsFor('both').find(tool=>tool.name==='alpha_ping');
 const value=await spec.execute({n:7});
 assert.deepEqual(value,{pong:7,tag:'A'});
});
await checkAsync('拆开参数声明也能规范化成 JSON Schema',async()=>{
 const spec=host.toolsFor('both').find(tool=>tool.name==='alpha_ping');
 assert.equal(spec.parameters.type,'object');
 assert.equal(spec.parameters.required.length,0);
 assert.ok(spec.parameters.properties.n);
});
await checkAsync('scope 过滤：backend-only 不在前端清单里',async()=>{
 assert.ok(!host.toolsFor('frontend').some(tool=>tool.name==='alpha_backend_only'));
 assert.ok(host.toolsFor('backend').some(tool=>tool.name==='alpha_backend_only'));
 assert.ok(!host.toolsFor('backend').some(tool=>tool.name==='beta_only'));
});
await checkAsync('插件命令可执行（输出走注入的 write）',async()=>{
 let out='';
 await host.runCommand('alpha',{args:['a','b'],write:text=>{out+=text;}});
 assert.equal(out,'alpha:a,b');
});
await checkAsync('提示词段带 order 与 scope 出来',async()=>{
 const sections=host.promptSectionsFor('frontend');
 const mine=sections.find(section=>section.plugin==='alpha');
 assert.ok(mine&&mine.text.includes('alpha_ping'));
});
await checkAsync('外接进程插件：握手 + 调用 + 命令',async()=>{
 assert.equal(rows().gamma.state,'ready');
 const spec=host.toolsFor('both').find(tool=>tool.name==='gamma_echo');
 assert.equal(await spec.execute({text:'hi'}),'[G]hi');
 let out='';
 await host.runCommand('gamma',{args:[],write:text=>{out+=text;}});
 assert.equal(out,'gamma ok');
});
await checkAsync('不回 ready 的进程插件被判 broken（不许装成功）',async()=>{
 const row=rows().mute;
 assert.equal(row.state,'broken',`期望 broken，实际 ${row.state}（detail=${row.detail}）`);
 assert.ok(row.detail.includes('ready'),`detail 应说明没回 ready，实际：${row.detail}`);
});
await checkAsync('提示词超预算 → 只坏它自己',async()=>{
 assert.equal(rows().greedy.state,'broken');
 assert.ok(rows().greedy.detail.includes('提示词段太长'));
 assert.equal(rows().alpha.state,'ready');
});
await checkAsync('工具名冲突 → 只坏它自己',async()=>{
 assert.equal(rows().thief.state,'broken');
 assert.ok(rows().thief.detail.includes('工具名冲突'));
 assert.equal(rows().alpha.state,'ready');
});
await checkAsync('清单非法 → 进 doctor，不影响别人',async()=>{
 assert.ok(host.doctor().some(row=>row.what.includes('bad-manifest')));
 assert.equal(rows().alpha.state,'ready');
});

await checkAsync('工具工厂：按每侧工作目录现算工具',async()=>{
 const front=host.toolsFor('frontend',{cwd:'C:\\front'}).find(tool=>tool.name==='factory_where');
 const backA=host.toolsFor('backend',{cwd:'C:\\work-a'}).find(tool=>tool.name==='factory_where');
 const backB=host.toolsFor('backend',{cwd:'C:\\work-b'}).find(tool=>tool.name==='factory_where');
 assert.equal((await front.execute()).cwd,'C:\\front');
 assert.equal((await backA.execute()).cwd,'C:\\work-a');
 assert.equal((await backB.execute()).cwd,'C:\\work-b');
 assert.equal((await backA.execute()).side,'backend');
});
await checkAsync('工具工厂按 (side,cwd) 缓存，不每次重算',async()=>{
 const before=globalThis.__factoryCalls;
 host.toolsFor('backend',{cwd:'C:\\work-a'});
 host.toolsFor('backend',{cwd:'C:\\work-a'});
 assert.equal(globalThis.__factoryCalls,before,'同样的 key 不该重新调用工厂');
 host.toolsFor('backend',{cwd:'C:\\work-c'});
 assert.equal(globalThis.__factoryCalls,before+1,'新 key 才重算');
});

await checkAsync('通道：setIncoming 写法能把消息送进核心',async()=>{
 const received=[];
 const rows=await host.startChannels({onIncoming:message=>{received.push(message);}});
 assert.ok(rows.every(row=>row.ok),`有通道起不来：${JSON.stringify(rows)}`);
 const handle=globalThis.__pipeHandle;
 assert.ok(handle,'通道插件的句柄应当在');
 await handle.push({sender:'owner',text:'你好'});
 assert.equal(received.length,1);
 assert.equal(received[0].channel,'pipe');
 assert.equal(received[0].text,'你好');
 assert.deepEqual(await handle.sent(),[]);
});
await checkAsync('通道：deliverIncoming 走 registerChannel 里的 onIncoming',async()=>{
 globalThis.__pipeViaRegister=null;
 await host.deliverIncoming('pipe2',{sender:'owner',text:'喂'});
 assert.ok(globalThis.__pipeViaRegister,'onIncoming 没有被调用');
 assert.equal(globalThis.__pipeViaRegister.text,'喂');
});
await checkAsync('通道：stopChannels 收尾不炸',async()=>{
 await host.stopChannels();
});

await checkAsync('disable 落盘并摘掉工具',async()=>{
 await host.enable('beta',false);
 assert.equal(host.state('beta'),'disabled');
 assert.ok(!host.toolsFor('frontend').some(tool=>tool.name==='beta_only'));
 assert.equal(loadState(home).plugins.beta.enabled,false);
 assert.equal(readFileSync(join(home,'plugins.json'),'utf8').includes('"beta"'),true);
});
await checkAsync('enable 重新挂上',async()=>{
 await host.enable('beta',true);
 assert.ok(host.toolsFor('frontend').some(tool=>tool.name==='beta_only'));
});

await checkAsync('热重载：改文件立刻生效，不重启进程',async()=>{
 writePlugin('beta',{name:'Beta',runtime:'node',kinds:['tools'],scope:'frontend',defaultEnabled:true},
 `export default {async setup(api){
  api.registerTool({name:'beta_only',description:'Frontend only v2.',parameters:{},required:[],scope:'frontend',
   async execute(){return 'beta-v2';}});
 }};`);
 assert.equal(await host.reload('beta'),'ready');
 assert.equal(await host.toolsFor('frontend').find(tool=>tool.name==='beta_only').execute(),'beta-v2');
});

await checkAsync('外接 Python 插件（没有 python 就跳过）',async()=>{
 const {spawnSync}=await import('node:child_process');
 const has=spawnSync('python',['--version'],{stdio:'ignore'}).status===0;
 if(!has){process.stdout.write('     （本机没有 python，跳过）\n');return;}
 writePlugin('delta',{name:'Delta',runtime:'process',kinds:['tools'],scope:'both',defaultEnabled:true,
  command:'python',args:['plugin.py']});
 writeFileSync(join(pluginsDir,'delta','plugin.py'),[
  'import json,sys',
  'TOOLS=[{"name":"delta_count","description":"Count.","parameters":{"t":{"type":"string"}},"required":["t"]}]',
  'def send(o): sys.stdout.write(json.dumps({"v":1,**o})+"\\n"); sys.stdout.flush()',
  'for line in sys.stdin:',
  '    line=line.strip()',
  '    if not line: continue',
  '    m=json.loads(line)',
  '    if m["type"]=="init": send({"type":"ready","tools":TOOLS})',
  '    elif m["type"]=="tool": send({"type":"result","id":m["id"],"ok":True,"result":{"chars":len(m["args"].get("t",""))}})',
  '    elif m["type"]=="shutdown": break',
 ].join('\n'),'utf8');
 await host.enable('delta',true);
 assert.equal(host.state('delta'),'ready',`delta 状态：${host.state('delta')} ${rows().delta?.detail||''}`);
 const spec=host.toolsFor('both').find(tool=>tool.name==='delta_count');
 assert.deepEqual(await spec.execute({t:'中国ab'}),{chars:4});
});

await checkAsync('宿主事件只给显式声明的进程插件，重载/禁用/故障时摘订阅',async()=>{
 const source=`
import {createInterface} from 'node:readline';
const events=[];
const send=o=>process.stdout.write(JSON.stringify({v:1,...o})+'\\n');
createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);
 if(m.type==='init')send({type:'ready',commands:[{name:m.plugin,description:'Return received events.'}]});
 if(m.type==='event')events.push(m);
 if(m.type==='command'){
  if(m.args[0]==='crash')process.exit(9);
  if(m.args[0]==='emit')send({type:'emit',event:{type:'task',taskId:999,status:'done'}});
  send({type:'result',id:m.id,ok:true,result:JSON.stringify(events)});
 }
 if(m.type==='shutdown')process.exit(0);
});`;
 const manifest={runtime:'process',command:process.execPath,args:['index.mjs']};
 writePlugin('event-probe',{...manifest,kinds:['commands','events']},source);
 writePlugin('no-events',{...manifest,kinds:['commands']},source);
 const read=async(id,...args)=>{
  let text='';await host.runCommand(id,{args,write:chunk=>{text+=chunk;}});
  return JSON.parse(text);
 };
 const n=subscriptions.size;
 const taskEvent=id=>({type:'task',taskId:id,status:'done'});
 const wireEvent=id=>({v:1,type:'event',event:taskEvent(id)});
 bus.emit(taskEvent(1)); // emitted before ready, never replayed
 assert.equal(await host.enable('event-probe'),'ready');
 assert.equal(await host.enable('no-events'),'ready');
 assert.equal(subscriptions.size,n+1);
 bus.emit({...taskEvent(3),goal:'private goal',resultPath:'not sent'});
 bus.emit({type:'task',taskId:4,status:'private-status'});
 bus.emit({type:'session',sessionId:'private-session'});
 await read('no-events','emit');
 const received=await read('event-probe');
 console.log('process fixture received:',JSON.stringify(received));
 assert.deepEqual(received,[wireEvent(3)]);
 assert.deepEqual(await read('no-events'),[]);
 assert.equal(await host.reload('event-probe'),'ready');
 assert.equal(subscriptions.size,n+1);
 bus.emit(taskEvent(5));
 assert.deepEqual(await read('event-probe'),[wireEvent(5)]);
 assert.equal(await host.enable('event-probe',false),'disabled');
 assert.equal(subscriptions.size,n);
 bus.emit(taskEvent(6));
 assert.equal(await host.enable('event-probe'),'ready');
 assert.deepEqual(await read('event-probe'),[]);
 await assert.rejects(()=>read('event-probe','crash'),/code 9/);
 assert.equal(host.state('event-probe'),'broken');
 assert.equal(subscriptions.size,n);
 assert.equal(await host.reload('event-probe'),'ready');
 assert.equal(subscriptions.size,n+1);
});

await checkAsync('停掉宿主后，进程插件也被收走',async()=>{
 await host.stopAll();
 assert.equal(host.state('gamma'),'ready');  // 只摘登记表，状态由下次启动重算
 assert.equal(subscriptions.size,0,'Stop removes the process event listener');
});

process.stdout.write(`\n临时目录：${root}\n${home}\n`);
rmSync(root,{recursive:true,force:true});
rmSync(home,{recursive:true,force:true});

if(fail.length){
 process.stdout.write(`\nshen2 plugin host tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 plugin host tests: OK\n');
