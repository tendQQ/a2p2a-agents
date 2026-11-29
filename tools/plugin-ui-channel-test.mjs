import './host-peer-test-setup.mjs';
/**
 * 插件（界面 / 常驻件 / 通道）的接线测试。
 *
 * 覆盖的都是"会悄悄坏掉、而且坏了没人知道"的地方：
 *   1. 语言包：两个都 ready、字符串真的登记上了、键集完全一致、**不注册提示词段**
 *   2. 网页界面：真的起了服务器；带令牌能拿页面；**错令牌必须 401**；
 *      总线上的事件真的能被 SSE 推出来；stop() 之后**端口必须放掉**（同端口再起一次）
 *   3. 微信通道：没配好时状态是 not_configured（**绝不能是 ready**），
 *      并且发消息必须明确报错，而不是"看起来发出去了"
 *   4. 示例通道：start → 收消息（走 onIncoming）→ 回消息（内存里能捞出来）
 *   5. ui-web 的 /state 如实报告内核缺什么（api.core.submit 不在就说不在）
 */
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import {createPluginHost} from '../src/plugins/host.mjs';
import {setPluginState} from '../src/plugins/store.mjs';
import {fixturePluginUrl,installFixturePlugins} from './fixture-plugins.mjs';
import {withRenderedPage} from './_web-dom.mjs';

const WEB_PORT=7789;
const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}
async function checkAsync(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

// ── 夹具：真插件目录（官方内置），临时 home ─────────────────────────────────
const root=fileURLToPath(new URL('..',import.meta.url)).replace(/[\\/]$/,'');
const home=mkdtempSync(join(tmpdir(),'shen2-uichan-home-'));
mkdirSync(join(home,'brain'),{recursive:true});

// 端口写小一点：默认 7788 可能与用户真开着的界面撞车，测试自带一个
setPluginState(home,'ui-web',{enabled:true,config:{port:WEB_PORT,host:'127.0.0.1'}});
// 示例通道默认关闭 —— 这里显式打开，证明它被宿主正常加载（下面的行为测试另建实例）
// ★ 示例插件已从产品 plugins/ 挪到 tools/fixtures：装进这个临时 home（用户插件目录）宿主才看得见
installFixturePlugins(home,['connector-demo']);
setPluginState(home,'connector-demo',{enabled:true,config:{prefix:'回声',autoReply:true}});

// ── 内核桩：小但够用（界面要读的是 models / knowledge / tasks / plugins）───
const busListeners=new Set();
const bus={
 on(fn){busListeners.add(fn);return ()=>busListeners.delete(fn);},
 emit(event){for(const fn of [...busListeners]){try{fn(event);}catch{}}},
};
const submitted=[];
const tasks=[
 {id:1,workspace:'demo-ws',goal:'把测试跑绿',status:'running',model:'stub-back',updated_at:'2024-01-01T00:00:00.000Z'},
 {id:2,workspace:'demo-ws',goal:'写文档',status:'done',model:'stub-back',updated_at:'2024-01-01T00:01:00.000Z'},
];
const knowledge={
 listWorkspaces:()=>[{id:'demo-ws',name:'演示工作区',path:join(home,'ws'),model:'stub-back'}],
 listTasks:()=>tasks,
};
const registry={frontend:'front-main',backend:'back-main',
 items:[{id:'front-main',label:'前端主力',model:'stub-front',baseURL:'http://127.0.0.1:1/v1'},
  {id:'back-main',label:'后端主力',model:'stub-back',baseURL:'http://127.0.0.1:2/v1'}]};
let host=null;
const core={
 bus,
 home,
 version:'test',
 models:{
  list:()=>registry.items,
  resolve:id=>registry.items.find(item=>item.id===id)||null,
  frontend:()=>registry.frontend,
  backend:()=>registry.backend,
 },
 knowledge,
 // C8：内核现在给插件的是三个窄入口（core.knowledge 已经是 false，见 narrow-entries-test）。
 // 桩子照**新的内核面**补上这三样 —— 只是加法，原有断言一条没动。
 dispatchEntry:{
  list:()=>tasks,
  get:id=>tasks.find(task=>task.id===id)||null,
  workspaces:()=>knowledge.listWorkspaces(),
  dispatch:()=>'ok',
 },
 cancelEntry:{
  task:id=>tasks.find(task=>task.id===id)||null,
  live:()=>tasks.filter(task=>task.status==='running'||task.status==='waiting'),
  cancelTask:id=>({task:id,status:'cancelled'}),
  cancelSession:()=>true,
  stopAll:()=>({interrupted:true,cancelled:[]}),
 },
 answerEntry:{
  answer:(id,text)=>({taskId:id,status:'running'}),
  waiting:()=>tasks.filter(task=>task.status==='waiting'),
  task:id=>tasks.find(task=>task.id===id)||null,
 },
 tasks:{list:()=>tasks,get:id=>tasks.find(task=>task.id===id)||null,dispatch:()=>'ok'},
 plugins:{list:()=>host?host.list():[]},
 async submit(text){submitted.push(String(text));},
 cancel(){submitted.push('[cancel]');},
};

host=createPluginHost({root,home,core:()=>core,log:()=>{},onEmit:event=>bus.emit(event),onIncoming:()=>{}});
await host.start();
const rows=()=>Object.fromEntries(host.list().map(row=>[row.id,row]));

/**
 * 用**插件自己的模块**装一遍，并把它登记的东西全部收下来。
 *
 * 为什么要自己装：宿主用 `?t=<mtime>` 让每个插件是独立模块实例，
 * 从这里 import 到的是**另一个实例** —— 挂在插件对象上的口子（setIncoming 等）
 * 隔着宿主看不到。要验插件自己的行为，就得自己装配它，并把登记的东西接住。
 * 宿主那边的加载情况另外用 host.list() 验（见"宿主加载"那几条）。
 */
async function setupPlugin(modulePath,{id,config={},home:pluginHome=home,core:pluginCore=core,apiOverrides={}}){
 const collected={channels:{},tools:{},commands:{},sections:[],uis:{},promptSections:0,events:[],skippedTools:[],promptRejected:[]};
 const api={
  id,
  config:{...config},
  dir:join(root,'plugins',id),
  dataDir:join(pluginHome,'plugin-data',id),
  core:pluginCore,
  log:()=>{},
  emit:event=>collected.events.push(event),
  on:()=>()=>{},
  registerTool:decl=>{collected.tools[decl.name]=decl;return decl;},
  registerCommand:decl=>{collected.commands[decl.name]=decl;return decl.name;},
  registerPromptSection:decl=>{collected.promptSections++;collected.sections.push(decl);return 'section';},
  registerUi:decl=>{collected.uis[decl.id]=decl;return decl.id;},
  registerChannel:decl=>{collected.channels[decl.id]=decl;return decl.id;},
  registerMcpServer:decl=>decl.serverName,
  ...apiOverrides,
 };
 const plugin=(await import(modulePath)).default;
 const cleanup=await plugin.setup(api);
 return {dispose:typeof cleanup==='function'?cleanup:plugin.dispose?.bind(plugin),plugin,api,collected};
}

// ── 网络小工具 ─────────────────────────────────────────────────────────────
/** 这个端口现在能不能占住？用来证明 stop() 真的把端口放掉了。 */
function portFree(port){
 return new Promise(resolve=>{
  const probe=createServer();
  probe.once('error',error=>resolve(error.code==='EADDRINUSE'?false:true));
  probe.once('listening',()=>probe.close(()=>resolve(true)));
  probe.listen(port,'127.0.0.1');
 });
}

/** 开一个 SSE 连接，按需等某类事件。**读流**而不是 EventSource：Node 里没有那个东西。 */
function openSse(url){
 const controller=new AbortController();
 const events=[];
 const waiters=[];
 let buffer='';
 const ready=fetch(url,{signal:controller.signal}).then(async response=>{
  if(!response.ok)throw new Error(`SSE 连接失败：HTTP ${response.status}`);
  if(!response.body)throw new Error('SSE 响应没有可读的流');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  for(;;){
   let result;
   try{result=await reader.read();}catch{break;}
   if(result.done)break;
   buffer+=decoder.decode(result.value,{stream:true});
   let index;
   while((index=buffer.indexOf('\n\n'))>=0){
    const block=buffer.slice(0,index);
    buffer=buffer.slice(index+2);
    const name=(block.match(/^event: (.*)$/m)||[])[1]||'message';
    const data=(block.match(/^data: (.*)$/m)||[])[1]||'';
    let parsed=null;
    try{parsed=data?JSON.parse(data):null;}catch{}
    const record={name,data:parsed,raw:data};
    events.push(record);
    for(const waiter of [...waiters]){
     if(waiter.predicate(record)){
      waiters.splice(waiters.indexOf(waiter),1);
      clearTimeout(waiter.timer);
      waiter.resolve(record);
     }
    }
   }
  }
 });
 ready.catch(()=>{});
 return {
  events,
  ready,
  waitFor(predicate,{timeoutMs=4000,label='事件'}={}){
   const found=events.find(predicate);
   if(found)return Promise.resolve(found);
   return new Promise((resolve,reject)=>{
    const waiter={predicate,resolve};
    waiter.timer=setTimeout(()=>{
     const index=waiters.indexOf(waiter);
     if(index>=0)waiters.splice(index,1);
     reject(new Error(`等不到${label}（已收到：${events.map(event=>event.name).join(',')||'空'}）`));
    },timeoutMs);
    waiter.timer.unref?.();
    waiters.push(waiter);
   });
  },
  close(){try{controller.abort();}catch{}},
 };
}

// ── 1. 常驻件（service）：登记 → 真的被启动 → 收尾 ─────────────────────────
// 用户口径（2026-10-17）："语言包、service 插槽的消费链不完整"。
// 语言包已删除（只有登记没有读取）；常驻件接线补全：host.startServices() 现在由 bin 在启动时调用。
{
 // 用**独立的临时 root**（只放这一个插件），避免跟主宿主抢 ui-web 的端口
 const {mkdirSync,writeFileSync:write,rmSync,mkdtempSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const tempRoot=mkdtempSync(join(tmpdir(),'shen-svc-root-'));
 const pluginDir=join(tempRoot,'plugins','svc-demo');
 mkdirSync(pluginDir,{recursive:true});
 write(join(pluginDir,'shen-plugin.json'),JSON.stringify({apiVersion:'1',id:'svc-demo',name:'常驻件测试',version:'1.0.0',runtime:'node',kinds:['service'],scope:'both',platforms:['win32','linux','darwin'],defaultEnabled:true,description:'常驻件测试插件'},null,1),'utf8');
 write(join(pluginDir,'index.mjs'),`
export default {
 id:'svc-demo',
 async setup(api){
  globalThis.__svcCalls=[];
  api.registerService({id:'ticker',description:'测试常驻件',
   async start(){globalThis.__svcCalls.push('start');},
   async stop(){globalThis.__svcCalls.push('stop');}});
 }};
`.trim()+ '\n','utf8');
 try{
  const probe=createPluginHost({root:tempRoot,home,core:()=>core,log:()=>{},onEmit:event=>bus.emit(event),onIncoming:()=>{}});
  await probe.start();
  assert.equal(probe.state('svc-demo'),'ready','常驻件插件要能装配');
  const started=await probe.startServices();
  assert.deepEqual(started.map(row=>row.id),['ticker'],`startServices 要真的启动常驻件：${JSON.stringify(started)}`);
  assert.equal(started[0].ok,true,'常驻件启动要成功');
  assert.deepEqual(globalThis.__svcCalls,['start'],'常驻件的 start 要真被调用（以前没人调）');
  await probe.stopServices();
  assert.deepEqual(globalThis.__svcCalls,['start','stop'],'收尾要调用 stop');
  await probe.stopAll();
 }finally{
  try{rmSync(tempRoot,{recursive:true,force:true});}catch{}
 }
}

// ── 2. 网页界面 ────────────────────────────────────────────────────────────
const ui=host.uis().find(row=>row.id==='ui-web');
let uiUrl='';
let sse=null;

await checkAsync('ui-web 是 kind=web 的界面',async()=>{
 assert.equal(rows()['ui-web'].state,'ready',`ui-web：${rows()['ui-web']?.state} ${rows()['ui-web']?.detail}`);
 assert.ok(ui,`uis 里没有 ui-web：${host.uis().map(row=>row.id).join(',')}`);
 assert.equal(ui.kind,'web');
 assert.equal(ui.plugin,'ui-web');
});

await checkAsync(`端口 ${WEB_PORT} 起之前是空的（否则测不出"放掉端口"）`,async()=>{
 assert.equal(await portFree(WEB_PORT),true,`${WEB_PORT} 已经被别的进程占了，换一个端口再跑`);
});

await checkAsync('start() 真的起了服务器，并给出带令牌的完整地址',async()=>{
 const started=await ui.start();
 assert.ok(started&&started.ok,`start 返回值不对：${JSON.stringify(started)}`);
 uiUrl=String(started.url||'');
 const parsed=new URL(uiUrl);
 assert.equal(parsed.hostname,'127.0.0.1',`必须只绑本机，实际 ${parsed.hostname}`);
 assert.equal(Number(parsed.port),WEB_PORT);
 assert.ok(parsed.searchParams.get('token'),'地址里没有令牌');
 assert.ok(parsed.searchParams.get('token').length>=20,'令牌太短了');
 assert.equal(await portFree(WEB_PORT),false,'说起了服务器，端口却还是空的');
});

await checkAsync('带令牌 GET / 拿到自包含页面（零 CDN、暗色、中文）',async()=>{
 const response=await fetch(uiUrl);
 assert.equal(response.status,200);
 assert.match(String(response.headers.get('content-type')),/text\/html/);
 const html=await response.text();
 assert.match(html,/深 · 网页界面/);
 assert.ok(!/https?:\/\/(?!127\.0\.0\.1)[a-z0-9.-]+\//i.test(html.replace(/127\.0\.0\.1[^"']*/g,'')),'页面里引了外部地址（CDN）');
 assert.ok(!/<script[^>]+src=/i.test(html),'页面引了外部脚本');
 assert.ok(!/<link[^>]+href=/i.test(html),'页面引了外部样式');
 assert.match(html,/后端任务泳道/);
 assert.match(html,/插件/);
 // ★ 表头文案 2026-11-14 从"前端模型 / 后端模型"改成了两个 chip「前端」「后端」。
 //   文案可以改，**信息不能丢**：下面钉住"这两个 chip 还在 + 模型分区还在"，
 //   再用一条真 DOM 断言钉住"模型名真的被填进去了"（见下一条）。光改文案不算过。
 assert.match(html,/前端 <b id="mFront">/);
 assert.match(html,/后端 <b id="mBack">/);
 assert.match(html,/id="models"/);
 assert.match(html,/模型 \/\/ models/);
});

await checkAsync('错令牌被拒（401），没说"反正本机就放你进来"',async()=>{
 const response=await fetch(`http://127.0.0.1:${WEB_PORT}/?token=wrong-token-000000000000`);
 assert.equal(response.status,401,`错令牌拿到了 ${response.status}`);
 const body=await response.json();
 assert.match(String(body.error||''),/令牌/);
 const noToken=await fetch(`http://127.0.0.1:${WEB_PORT}/state`);
 assert.equal(noToken.status,401,'不给令牌也放行了');
});

await checkAsync('/state 如实报告内核能力（submit 在、cancel 在）',async()=>{
 const url=new URL(uiUrl);
 const response=await fetch(`http://127.0.0.1:${WEB_PORT}/state?token=${url.searchParams.get('token')}`);
 assert.equal(response.status,200);
 const state=await response.json();
 assert.equal(state.core.submit,true);
 assert.equal(state.core.cancel,true);
 assert.equal(state.models.frontend.name,'前端主力');
 assert.equal(state.models.backend.name,'后端主力');
 assert.ok(state.tasks.some(task=>task.workspace==='demo-ws'),'后端任务没进 /state');
 assert.ok(state.tasks.every(task=>'status' in task&&'model' in task),'任务缺 status/model');
 assert.ok(state.plugins.some(row=>row.id==='ui-web'),'插件状态没进 /state');
 assert.ok(state.workspaces.some(row=>row.id==='demo-ws'),'工作区没进 /state');
 assert.equal(state.session.id,'main');
});

await checkAsync('POST /say 把话交给核心（核心 stub 收得到）',async()=>{
 const before=submitted.length;
 const url=new URL(uiUrl);
 const say=await fetch(`http://127.0.0.1:${WEB_PORT}/say?token=${url.searchParams.get('token')}`,{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'网页界面发来的话'}),
 });
 assert.equal(say.status,200,`/say 返回 ${say.status}`);
 assert.equal(submitted.length,before+1);
 assert.equal(submitted[submitted.length-1],'网页界面发来的话');
});

await checkAsync('SSE /events 能收到总线事件',async()=>{
 const url=new URL(uiUrl);
 sse=openSse(`http://127.0.0.1:${WEB_PORT}/events?token=${url.searchParams.get('token')}`);
 const snapshot=await sse.waitFor(event=>event.name==='snapshot',{label:'连接快照'});
 assert.ok(snapshot.data&&snapshot.data.models,'快照里没有模型信息');
 bus.emit({type:'stream',chunk:{type:'text-delta',text:'你好，这是流式正文'}});
 const streamed=await sse.waitFor(event=>event.name==='bus'&&event.data?.type==='stream',{label:'stream 事件'});
 assert.equal(streamed.data.chunk.text,'你好，这是流式正文');
 bus.emit({type:'task',taskId:7,status:'running',workspace:'demo-ws',model:'stub-back'});
 const taskEvent=await sse.waitFor(event=>event.name==='bus'&&event.data?.type==='task',{label:'task 事件'});
 assert.equal(taskEvent.data.status,'running');
 bus.emit({type:'warning',message:'这是一条警告'});
 await sse.waitFor(event=>event.name==='bus'&&event.data?.type==='warning',{label:'warning 事件'});
});

await checkAsync('SSE 也把插件的 channel-status 推出来（通道状态看得见）',async()=>{
 bus.emit({type:'channel-status',channel:'wechat',state:'not_configured',detail:'没配好'});
 const event=await sse.waitFor(record=>record.name==='bus'&&record.data?.type==='channel-status',{label:'channel-status'});
 assert.equal(event.data.channel,'wechat');
 assert.equal(event.data.state,'not_configured');
});

await checkAsync('POST /cancel 真的调内核的 cancel',async()=>{
 const url=new URL(uiUrl);
 const before=submitted.length;
 const response=await fetch(`http://127.0.0.1:${WEB_PORT}/cancel?token=${url.searchParams.get('token')}`,{method:'POST'});
 assert.equal(response.status,200);
 assert.equal(submitted[submitted.length-1],'[cancel]');
 assert.ok(submitted.length>before);
});

await checkAsync('stop() 之后端口被放掉；同端口能再起一次（摘得干净）',async()=>{
 sse?.close();
 await ui.stop?.();
 assert.equal(await portFree(WEB_PORT),true,'stop() 之后端口还占着');
 const again=await ui.start();
 assert.ok(again&&again.ok,`第二次 start 失败：${JSON.stringify(again)}`);
 assert.equal(Number(new URL(again.url).port),WEB_PORT);
 assert.equal(await portFree(WEB_PORT),false,'第二次没真的起来');
 const page=await fetch(again.url);
 assert.equal(page.status,200);
 await page.text();
 await ui.stop?.();
 assert.equal(await portFree(WEB_PORT),true,'第二次 stop() 之后端口还占着');
});

await checkAsync('reload 摘插件时不漏端口（宿主走 dispose 那条路）',async()=>{
 const started=await ui.start();
 assert.ok(started.ok);
 assert.equal(await portFree(WEB_PORT),false);
 await host.reload('ui-web');
 const fresh=host.uis().find(row=>row.id==='ui-web');
 assert.ok(fresh,'reload 之后 ui-web 没了');
 assert.equal(await portFree(WEB_PORT),true,'reload 没有把旧服务器关掉（端口泄漏）');
 const restarted=await fresh.start();
 assert.ok(restarted.ok,`重载后起不来：${JSON.stringify(restarted)}`);
 const page=await fetch(restarted.url);
 assert.equal(page.status,200);
 await page.text();
 await fresh.stop();
 assert.equal(await portFree(WEB_PORT),true,'重载后的服务器关不掉');
});

// ── 3. 微信通道：诚实性 ────────────────────────────────────────────────────
await checkAsync('connector-wechat 默认关闭（用户不 opt in 就不该跑）',async()=>{
 const row=rows()['connector-wechat'];
 assert.ok(row,`插件没被发现：${Object.keys(rows()).join(',')}`);
 assert.equal(row.state,'disabled',`默认状态是 ${row.state}`);
 assert.equal(row.config?.enabled,false);
});

// 直接拿插件模块来验"没配好"这条：这样不依赖"用户是否启用"，
// 验的是插件自己的诚实性（没配好 → not_configured，绝不 ready）。
const wechatHome=mkdtempSync(join(tmpdir(),'shen2-wechat-unconf-'));
let wechatChannel=null;
let wechatPlugin=null;
await checkAsync('未配置时插件仍能装配，通道状态是 not_configured',async()=>{
 const stub=await setupPlugin('../plugins/connector-wechat/index.mjs',{
  id:'connector-wechat',
  config:{enabled:false,home:wechatHome,baseURL:'',insecure:false},
  home:wechatHome,
  core:{home:wechatHome,bus:{on:()=>()=>{},emit(){}},models:{},knowledge:{}},
 });
 wechatPlugin=stub.dispose;
 wechatChannel=stub.collected.channels.wechat;
 assert.ok(wechatChannel,'没有登记通道');
 assert.equal(wechatChannel.id,'wechat');
 assert.equal(wechatChannel.name,'微信');
 assert.equal(stub.collected.promptSections,0,'微信插件往提示词里塞东西了（不该）');
 for(const name of ['wechat_status','wechat_login','wechat_logout','wechat_open','wechat_close','wechat_send','wechat_interrupt']){
  assert.ok(stub.collected.tools[name],`没注册 ${name}`);
  assert.ok(stub.collected.tools[name].description.length<=120,`${name} 的描述超过 120 字符`);
  assert.ok(!/[\u4e00-\u9fff]/.test(stub.collected.tools[name].description),`${name} 的描述不是英文`);
 }
 assert.ok(stub.collected.commands.wechat,'没注册 wechat 命令');
});

await checkAsync('未配置时通道状态是 not_configured（不是 ready），并给出"怎么办"',async()=>{
 const view=wechatChannel.status();
 assert.equal(view.state,'not_configured',`实际状态：${view.state} —— 没配好不许说 ready`);
 assert.equal(view.state==='ready',false);
 assert.match(view.detail,/wechat login|wechat_login/,`detail 没说怎么办：${view.detail}`);
});

await checkAsync('未配置时 start() 明确失败（不是静默成功）',async()=>{
 await assert.rejects(()=>wechatChannel.start(),/没配好|没登录/,'start() 竟然成功了');
});

await checkAsync('未配置时 send() 明确报错，而不是假装发出去了',async()=>{
 await assert.rejects(()=>wechatChannel.send({to:'owner',text:'你好'}),/没配好|发不出去/,'send() 假装成功了');
});

await checkAsync('未配置时不写出任何登录文件（也不往磁盘塞 secret）',async()=>{
 assert.equal(existsSync(join(wechatHome,'wechat.json')),false,'没配置却写出了登录文件');
 assert.equal(existsSync(join(wechatHome,'wechat')),false,'没配置却建了 wechat 数据目录');
});

await checkAsync('装了个壳：wechat.json 里没有真 token 时仍然 not_configured',async()=>{
 writeFileSync(join(wechatHome,'wechat.json'),JSON.stringify({base_url:'https://example.invalid'}),'utf8');
 const view=wechatChannel.status();
 assert.equal(view.state,'not_configured',`空 token 竟然算 ${view.state}`);
 assert.match(view.detail,/token|登录/);
 rmSync(join(wechatHome,'wechat.json'),{force:true});
});

await checkAsync('通道接口是通用的：微信和示例走的是同一套 registerChannel',async()=>{
 assert.equal(typeof wechatChannel.start,'function');
 assert.equal(typeof wechatChannel.stop,'function');
 assert.equal(typeof wechatChannel.send,'function');
 assert.equal(typeof wechatChannel.status,'function');
 assert.ok(wechatChannel.description,'通道没有 description');
});

await checkAsync('摘插件（dispose）走收尾路径且不删登录信息',async()=>{
 writeFileSync(join(wechatHome,'wechat.json'),JSON.stringify({token:'x'.repeat(24),base_url:'https://example.invalid',account_id:'acct'}),'utf8');
 await wechatPlugin();
 assert.equal(existsSync(join(wechatHome,'wechat.json')),true,'dispose 把用户的登录信息删了');
 rmSync(join(wechatHome,'wechat.json'),{force:true});
});

await checkAsync('工具名被别处占用时只跳过那一个，通道插件不因此变 broken',async()=>{
 // 真实现场：核心的 frontend-tools.mjs 也挂了 wechat_status 这些同名工具。
 // 重名不该让"把微信接成插件"这件事彻底做不成。
 const takenHome=mkdtempSync(join(tmpdir(),'shen2-wechat-taken-'));
 const taken=new Set(['wechat_status','wechat_login']);
 const collected={tools:{}};
 const stub=await setupPlugin('../plugins/connector-wechat/index.mjs',{
  id:'connector-wechat',
  config:{enabled:false,home:takenHome,baseURL:'',insecure:false},
  home:takenHome,
  core:{home:takenHome,bus:{on:()=>()=>{},emit(){}},models:{},knowledge:{}},
  apiOverrides:{
   registerTool(decl){
    if(taken.has(decl.name))throw new Error(`工具名冲突：${decl.name}（已被 core 占用）`);
    collected.tools[decl.name]=decl;
    return decl;
   },
  },
 });
 const registeredNames=Object.keys(collected.tools);
 assert.ok(registeredNames.includes('wechat_send'),'被占用的名字把别的工具也带下去了');
 assert.ok(registeredNames.includes('wechat_open'),'wechat_open 没注册上');
 assert.ok(!registeredNames.includes('wechat_status'),'被占用的名字竟然注册上了');
 await stub.dispose();
 rmSync(takenHome,{recursive:true,force:true});
});

// ── 4. 示例通道：接口通用性 ────────────────────────────────────────────────
const demoHostRow=host.channels().find(row=>row.id==='demo');
const demoStub=await setupPlugin(fixturePluginUrl('connector-demo','index.mjs'),{
 id:'connector-demo',
 config:{prefix:'回声',autoReply:true},
 home:join(home,'demo-home'),
});
const demo=demoStub.collected.channels.demo;
const demoLog=()=>demoStub.collected.events.filter(event=>event.type==='channel-status');

await checkAsync('connector-demo 被宿主正常加载，且登记了 id=demo 的通道',async()=>{
 assert.ok(demoHostRow,`宿主没登记 demo：${host.channels().map(row=>row.id).join(',')||'（空）'}`);
 assert.equal(demoHostRow.plugin,'connector-demo');
 assert.equal(rows()['connector-demo'].state,'ready',`connector-demo：${rows()['connector-demo']?.state} ${rows()['connector-demo']?.detail}`);
 assert.equal(demoStub.collected.promptSections,0,'示例通道不该碰提示词');
 assert.ok(demo,'示例通道没登记通道');
 assert.equal(demo.name,'示例通道');
});

await checkAsync('示例通道：start → 收消息（走 onIncoming）→ 回消息（内存里捞得到）',async()=>{
 assert.equal(typeof demo.setIncoming,'function','通道没有 onIncoming 通路，收到的消息就没人处理了');
 const started=await demo.start();
 assert.equal(started.state,'ready');
 assert.equal(demo.status().state,'ready');
 const stale=[];
 const received=[];
 demo.setIncoming(message=>{stale.push(message);});
 demo.setIncoming(message=>{received.push(message);});   // 换成新的：老的必须闭嘴
 await demo.receive('owner','在吗');
 assert.equal(received.length,1,'消息没走到 onIncoming');
 assert.equal(stale.length,0,'换掉的那个接收回调还在收消息（同一条会处理两遍）');
 assert.equal(received[0].sender,'owner');
 assert.equal(received[0].text,'在吗');
 const sent=await demo.send({to:'owner',text:'在，收到'});
 assert.equal(sent.ok,true,`send 返回 ${JSON.stringify(sent)}`);
 assert.equal(sent.to,'owner');
 const recorded=demo.recorded();
 assert.deepEqual(recorded.inbox.map(item=>[item.sender,item.text]),[['owner','在吗']]);
 assert.deepEqual(recorded.outbox.map(item=>[item.to,item.text]),[['owner','在，收到']]);
 assert.ok(demoLog().some(event=>event.state==='ready'),'通道状态没有如实上报');
});

await checkAsync('示例通道：关掉之后 send 如实说"没开"，不假装成功',async()=>{
 await demo.stop();
 assert.equal(demo.status().state,'offline');
 const sent=await demo.send({to:'owner',text:'关着也能发？'});
 assert.equal(sent.ok,false);
 assert.match(String(sent.error||''),/没开/);
 assert.equal(demo.recorded().outbox.length,0,'通道关着还写进了记录');
 assert.equal(demo.recorded().inbox.length,0,'stop() 没清干净内存记录');
 await assert.rejects(()=>demo.receive('owner','还在吗'),/没开/,'关着还能收消息');
});

await checkAsync('走一遍完整回路：内核收到消息 → 回复经 send 回通道（不碰任何外部服务）',async()=>{
 await demo.start();
 const turns=[];
 // 内核侧的接口就是这一对：submit 收话、channel.send 说话。
 demo.setIncoming(async message=>{
  turns.push(message.text);
  await demo.send({to:message.sender,text:`已处理：${message.text}`});
 });
 await demo.receive('owner','第一句');
 await demo.receive('owner','第二句');
 assert.deepEqual(turns,['第一句','第二句']);
 assert.deepEqual(demo.recorded().outbox.map(item=>item.text),['已处理：第一句','已处理：第二句']);
 await demoStub.plugin.dispose();
 assert.equal(demo.status().state,'offline','dispose 没把通道关掉');
 assert.equal(await portFree(WEB_PORT),true,'示例通道把网页界面的端口也带走了（不该）');
});

// ── 5. 降级要诚实：内核没有 submit 时说"没有"，而不是假装成功 ──────────────
await checkAsync('内核没有 api.core.submit 时：/state 说没有，/say 回 503',async()=>{
 const bareHome=mkdtempSync(join(tmpdir(),'shen2-bare-'));
 mkdirSync(join(bareHome,'brain'),{recursive:true});
 setPluginState(bareHome,'ui-web',{enabled:true,config:{port:WEB_PORT,host:'127.0.0.1'}});
 const bareBus={on:()=>()=>{},emit(){}};
 const bareHost=createPluginHost({
  root,home:bareHome,log:()=>{},
  core:()=>({home:bareHome,bus:bareBus,models:{list:()=>[],frontend:()=>null,backend:()=>null},
   knowledge:{listWorkspaces:()=>[],listTasks:()=>[]}}),
 });
 await bareHost.start();
 assert.equal(bareHost.state('ui-web'),'ready');
 const bareUi=bareHost.uis().find(row=>row.id==='ui-web');
 const started=await bareUi.start();
 const token=new URL(started.url).searchParams.get('token');
 const state=await (await fetch(`http://127.0.0.1:${WEB_PORT}/state?token=${token}`)).json();
 assert.equal(state.core.submit,false,'没有 submit 却说有');
 assert.equal(state.core.cancel,false,'没有 cancel 却说有');
 assert.match(String(state.core.warning||''),/api\.core\.submit/,`没把缺什么说出来：${state.core.warning}`);
 const say=await fetch(`http://127.0.0.1:${WEB_PORT}/say?token=${token}`,{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'在吗'}),
 });
 assert.equal(say.status,503,`没有 submit 却回了 ${say.status}`);
 const body=await say.json();
 assert.equal(body.ok,false);
 assert.match(String(body.error||''),/api\.core\.submit/,'503 没说清为什么');
 const cancel=await fetch(`http://127.0.0.1:${WEB_PORT}/cancel?token=${token}`,{method:'POST'});
 assert.equal(cancel.status,503);
 const page=await fetch(started.url);
 assert.equal(page.status,200,'没有 submit 就连页面也不给看了（不该）');
 await page.text();
 await bareUi.stop();
 await bareHost.stopAll();
 assert.equal(await portFree(WEB_PORT),true);
 rmSync(bareHome,{recursive:true,force:true});
});

// ── 6. 摘插件（停宿主）不留端口/定时器 ─────────────────────────────────────
await checkAsync('停掉宿主：所有插件摘掉，端口没有泄漏',async()=>{
 await host.stopAll();
 assert.equal(await portFree(WEB_PORT),true,'停宿主之后端口还占着');
 bus.emit({type:'stream',chunk:{type:'text-delta',text:'停完之后不该还有人转发'}});
});

await checkAsync('模型名真的显示在页面上（真 DOM：#mFront/#mBack 不是空占位）',async()=>{
 // ★ 这条放在**最后**：浏览器会在页面里开一条 /events 长连接，而前面几条断言正是
 //   "stop()/reload 之后 7789 必须空出来" —— 放前面会把它们弄红（实测）。放最后就完全不碰它们。
 //   宿主这时已经 stopAll 了，但 ui-web 的 start/stop 是幂等的，自己起一次、跑完关掉即可。
 const started=await ui.start();
 try{
  await withRenderedPage(started.url,async dom=>{
   // 就绪条件与"模型名"无关：等 /state 那一次 applyState 把表格都填出来
   await dom.waitForCondition(
    "document.querySelectorAll('#models .row').length>0&&document.getElementById('mFront').textContent!=='—'",
    '模型区渲染完成');
   const view=await dom.evaluate(`(()=>({
    front:document.getElementById('mFront').textContent,
    back:document.getElementById('mBack').textContent,
    models:document.getElementById('models').textContent
   }))()`);
   assert.equal(view.front,'前端主力',`前端模型名没显示出来：#mFront=${JSON.stringify(view.front)}`);
   assert.equal(view.back,'后端主力',`后端模型名没显示出来：#mBack=${JSON.stringify(view.back)}`);
   assert.ok(String(view.models).includes('前端主力')&&String(view.models).includes('后端主力'),
    `模型分区里没有两个模型名：${JSON.stringify(String(view.models).slice(0,200))}`);
   assert.ok(String(view.models).includes('stub-front')&&String(view.models).includes('stub-back'),
    `模型分区里没有模型名（stub-front/stub-back）：${JSON.stringify(String(view.models).slice(0,200))}`);
   process.stdout.write(`     DOM 实测：#mFront=${view.front} · #mBack=${view.back}`+String.fromCharCode(10));
  });
 }finally{
  try{await ui.stop();}catch{}
 }
});

// ── 收尾 ───────────────────────────────────────────────────────────────────
try{sse?.close();}catch{}
try{rmSync(home,{recursive:true,force:true});}catch{}
try{rmSync(wechatHome,{recursive:true,force:true});}catch{}

if(fail.length){
 process.stdout.write(`\nshen2 plugin ui/channel tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 plugin ui/channel tests: OK\n');
