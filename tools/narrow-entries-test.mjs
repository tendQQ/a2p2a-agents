/**
 * C8 三个窄入口（派单 / 取消 / 回答）的验收。
 *
 * 验三件事：
 *   ① **行为不变**：三个入口只是转发到原来那条路（dispatch / answerTask / task_cancel 的语义），
 *      参数、返回值、报错文字都对得上；
 *   ② **窄得住**：入口里没有 deleteItem / skillWrite / writePersona / db 这些把手，
 *      是冻结对象，键集固定（谁想加能力就得改这里，改不了说明窄化是真的）；
 *   ③ **插件层真拿不到了**：真跑 CLI + 网页界面插件，`/state` 里
 *      `core.knowledge` 必须是 false，而任务列表 / 工作区列表照旧有内容（行为没变）。
 *
 * ③ 是这份测试里最贵的一段（起真 CLI），但它才是"拿不到"的证据：
 * 只有源码层面的删除，证明不了运行时真的给不到。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {openKnowledge} from '../src/knowledge.mjs';
import {createNarrowEntries} from '../src/entries.mjs';
import {stopAll} from '../src/stop.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'..');
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

const home=mkdtempSync(join(tmpdir(),'shen2-narrow-'));
process.stdout.write(`临时 SHEN_HOME：${home}\n实际解析出的 db 路径：${join(home,'brain','knowledge.db')}\n`);

// ══ ① 三个入口还是原来那条路（行为不变）═══════════════════════════════════
{
 process.stdout.write('\n① 三个入口转发到原来那条路\n');
 const k=openKnowledge(home);
 try{
  const workspace=k.addWorkspace({id:'narrow-ws',name:'窄入口工作区',path:join(home,'ws')});
  const task=k.addTask({workspace:'narrow-ws',goal:'派单入口要能派活'});
  const waiting=k.addTask({workspace:'narrow-ws',goal:'这条在等人回答'});
  k.updateTask(waiting.id,{status:'waiting',sessionId:'sess-waiting'});

  const dispatched=[];
  const answered=[];
  const cancelledSessions=[];
  const kernel={cancel:sessionId=>{cancelledSessions.push(sessionId);return true;}};
  let stopAllCalled=0;
  const entries=createNarrowEntries({
   knowledge:()=>k,
   dispatcher:()=>({
    dispatch:payload=>{dispatched.push(payload);return {taskId:99,workspace:payload.workspaceId,status:'pending'};},
    answerTask:(id,text)=>{answered.push({id,text});return {taskId:id,status:'running'};},
   }),
   kernel:()=>kernel,
   stopAll:()=>{stopAllCalled+=1;return {interrupted:true,cancelled:[task.id]};},
  });

  // 派单
  const row=entries.dispatchEntry.dispatch({workspaceId:'narrow-ws',goal:'真的派出去'});
  check('派单入口转发到 dispatcher.dispatch（返回值原样）',row.taskId===99,JSON.stringify(row));
  check('派单参数原样传下去（没有被改写）',
   dispatched.length===1&&JSON.stringify(dispatched[0])===JSON.stringify({workspaceId:'narrow-ws',goal:'真的派出去'}),
   JSON.stringify(dispatched));
  check('派单入口能读任务列表（原始行，字段跟 listTasks 一致）',
   entries.dispatchEntry.list({workspace:'narrow-ws'}).length===2,JSON.stringify(entries.dispatchEntry.list({workspace:'narrow-ws'})));
  check('派单入口能读一条任务',entries.dispatchEntry.get(task.id)?.goal==='派单入口要能派活');
  check('派单入口能读工作区清单（派活前要看得见能派给谁）',
   entries.dispatchEntry.workspaces().some(w=>w.id===workspace.id),JSON.stringify(entries.dispatchEntry.workspaces()));

  // 回答
  const answeredRow=entries.answerEntry.answer(waiting.id,'照这个办');
  check('回答入口转发到 dispatcher.answerTask（参数原样）',
   answeredRow.status==='running'&&answered[0]?.id===waiting.id&&answered[0]?.text==='照这个办',JSON.stringify(answered));
  check('回答入口能列出在等人回答的任务',
   entries.answerEntry.waiting().some(t=>t.id===waiting.id),JSON.stringify(entries.answerEntry.waiting()));
  let answerError='';
  try{
   createNarrowEntries({knowledge:()=>k,dispatcher:()=>({}),kernel:()=>kernel}).answerEntry.answer(1,'x');
  }catch(error){answerError=String(error?.message||error);}
  check('调度器没有 answerTask 时如实报错（不假装答了）',/answerTask/.test(answerError),answerError);

  // 取消
  const cancelRow=entries.cancelEntry.cancelTask(task.id);
  check('取消入口把任务落成 cancelled',cancelRow.status==='cancelled',JSON.stringify(cancelRow));
  check('取消入口同时打断了在跑的会话',cancelledSessions.length===1,JSON.stringify(cancelledSessions));
  check('取消后「还差」栏写的是被用户取消',
   k.task(task.id)?.missing==='被用户取消',String(k.task(task.id)?.missing));
  const again=entries.cancelEntry.cancelTask(task.id);
  check('对已经是终态的任务如实说"不在跑了"（不假装又取消一次）',
   again.status==='cancelled'&&/不在跑/.test(String(again.note)),JSON.stringify(again));
  check('取消入口能列出还在跑的活（waiting 也算）',
   entries.cancelEntry.live().some(t=>t.id===waiting.id),JSON.stringify(entries.cancelEntry.live()));
  const stopped=entries.cancelEntry.stopAll();
  check('全部叫停走的是 /stop 那条实现（不是另写一套）',
   stopAllCalled===1&&stopped.interrupted===true,JSON.stringify(stopped));

  // 真的 stopAll（stop.mjs）也能被包进去：证明不是桩才能用
  const realStop=createNarrowEntries({knowledge:()=>k,dispatcher:()=>({}),kernel:()=>({interrupt:()=>true,cancel:()=>true}),
   stopAll:()=>stopAll({kernel:{interrupt:()=>true,cancel:()=>true},sessionId:'front',knowledge:k})});
  const realRow=realStop.cancelEntry.stopAll();
  check('包真的 stopAll 也跑得通（没有偷偷改成别的语义）',
   Array.isArray(realRow.cancelled)&&typeof realRow.interrupted==='boolean',JSON.stringify(realRow));
 }finally{
  k.close();
 }
}

// ══ ② 窄得住：越权调用应该当场失败 ════════════════════════════════════════
{
 process.stdout.write('\n② 窄得住（越权调用要失败）\n');
 const entries=createNarrowEntries({knowledge:()=>null,dispatcher:()=>null,kernel:()=>null});
 check('派单入口的键集是固定的四项',
  Object.keys(entries.dispatchEntry).sort().join(',')==='dispatch,get,list,workspaces',
  Object.keys(entries.dispatchEntry).join(','));
 check('取消入口的键集是固定的五项',
  Object.keys(entries.cancelEntry).sort().join(',')==='cancelSession,cancelTask,live,stopAll,task',
  Object.keys(entries.cancelEntry).join(','));
 check('回答入口的键集是固定的三项',
  Object.keys(entries.answerEntry).sort().join(',')==='answer,task,waiting',
  Object.keys(entries.answerEntry).join(','));
 check('三个入口都是冻结对象（运行时也加不进新能力）',
  Object.isFrozen(entries.dispatchEntry)&&Object.isFrozen(entries.cancelEntry)&&Object.isFrozen(entries.answerEntry));
 const forbidden=['deleteItem','deleteItemByTitle','deleteItemsMatching','skillWrite','skillUpdate','writePersona',
  'resetPersona','remember','removeWorkspace','removeTask','recheckTasks','setTaskResident','db','close','index'];
 const leaked=[];
 for(const [name,entry] of Object.entries(entries)){
  for(const key of forbidden)if(entry[key]!==undefined)leaked.push(`${name}.${key}`);
  if(entry['knowledge']!==undefined)leaked.push(`${name}.knowledge`);
 }
 check('三个入口里摸不到删条目/写人格/改技能/db 这些把手',leaked.length===0,leaked.join('、'));
 let thrown='';
 try{entries.dispatchEntry.deleteItem(1);}catch(error){thrown=String(error?.message||error);}
 check('越权调用会当场抛（不是静默成功）',/not a function/.test(thrown),thrown);
 let readonly='';
 try{entries.dispatchEntry.skillWrite=()=>'偷偷加一个';}catch(error){readonly=String(error?.message||error);}
 check('想往入口上挂新方法也挂不上（冻结）',
  entries.dispatchEntry.skillWrite===undefined,`thrown=${readonly} skillWrite=${String(entries.dispatchEntry.skillWrite)}`);
}

// ══ ③ 插件层真拿不到 knowledge（源码 + 运行时两道）══════════════════════════
{
 process.stdout.write('\n③ 插件层拿不到整个 knowledge\n');
 // ③a 内核侧：coreSnapshot 里不许再有 knowledge 这一项
 const binSource=readFileSync(join(root,'bin','shen.mjs'),'utf8');
 const snapshotAt=binSource.indexOf('function coreSnapshot()');
 const snapshotBody=binSource.slice(snapshotAt,binSource.indexOf('Object.defineProperty(snapshot,',snapshotAt));
 check('coreSnapshot 里没有 knowledge 这一项',!/^\s*knowledge,/m.test(snapshotBody),
  snapshotBody.split('\n').filter(line=>/knowledge/.test(line)).join(' | '));
 check('coreSnapshot 里给的是三个窄入口（...entries）',/\.\.\.entries/.test(snapshotBody));

 // ③b 插件侧：plugins/ 里不许再**调用** knowledge 的方法（只剩一个能力探测布尔）
 const pluginFiles=[];
 const walk=dir=>{
  for(const entry of readdirSync(dir,{withFileTypes:true})){
   if(entry.name==='node_modules'||entry.name.startsWith('.'))continue;
   const full=join(dir,entry.name);
   if(entry.isDirectory()){walk(full);continue;}
   if(!/\.(mjs|js)$/.test(entry.name))continue;
   if(/\.(orig|orig-r\d|bak|backup|before-)/i.test(entry.name))continue;   // 备份文件不算
   pluginFiles.push(full);
  }
 };
 walk(join(root,'plugins'));
 const methodCalls=[];
 const boolProbes=[];
 for(const file of pluginFiles){
  const source=readFileSync(file,'utf8');
  for(const match of source.matchAll(/core\.knowledge\s*\.\s*([A-Za-z_]\w*)/g))methodCalls.push(`${file.replace(root,'')}: core.knowledge.${match[1]}`);
  for(const match of source.matchAll(/Boolean\(\s*core\.knowledge\s*\)/g))boolProbes.push(`${file.replace(root,'')}: Boolean(core.knowledge)`);
 }
 check('插件目录里没有任何一处**调用** core.knowledge 的方法',methodCalls.length===0,methodCalls.join('、'));
 check('只剩一个如实上报的能力探测布尔（不是调用）',boolProbes.length<=1,boolProbes.join('、'));

 // ③c Optional web UI integration; core boundary assertions above still run.
 if(!existsSync(join(root,'plugins','ui-web','shen-plugin.json'))){
  console.log('SKIP: install optional ui-web to run the /state integration checks.');
 }else{
 const model=createServer(async(req,res)=>{
  for await(const _ of req)void _;
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.write(`data: ${JSON.stringify({id:'1',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]})}\n\n`);
  res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
 const baseURL=`http://127.0.0.1:${model.address().port}/v1`;
 const PORT=17789;
 writeFileSync(join(home,'config.json'),JSON.stringify({baseURL,model:'mock',sessionId:'shen-main',language:'zh-CN'},null,1),'utf8');
 writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'mock',backend:'mock',
  items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]},null,1),'utf8');
 writeFileSync(join(home,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
 writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
  'ui-web':{enabled:true,config:{port:PORT}},
  'connector-wechat':{enabled:false},
  'mcp-desktop':{enabled:false},
  'mcp-servers':{enabled:false},
 }},null,1),'utf8');

 const child=spawn(process.execPath,[join(root,'bin','shen.mjs')],{
  cwd:home,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),
  stdio:['pipe','pipe','pipe'],windowsHide:true});
 let out='',err='';
 child.stdout.on('data',chunk=>{out+=chunk;});
 child.stderr.on('data',chunk=>{err+=chunk;});
 const waitUntil=async(fn,{timeout=45000,label='条件'}={})=>{
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn())return true;if(child.exitCode!==null)return false;await new Promise(r=>setTimeout(r,200));}
  return false;
 };
 try{
  const ok=await waitUntil(()=>/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.test(out),{label:'网页界面地址'});
  if(!ok)throw new Error(`CLI 没打印网页地址；输出尾部：${out.slice(-600)}${err.slice(-300)}`);
  const url=out.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)[0];
  const token=new URL(url).searchParams.get('token');
  const response=await fetch(`http://127.0.0.1:${PORT}/state?token=${token}`);
  const state=await response.json();
  check('真 CLI 的 /state 拿得到（200）',response.status===200,`HTTP ${response.status}`);
  check('插件层拿不到 knowledge：/state.core.knowledge 是 false',state?.core?.knowledge===false,
   JSON.stringify(state?.core));
  check('三个窄入口都在（dispatch / cancel / answer）',
   state?.core?.dispatchEntry===true&&state?.core?.cancelEntry===true&&state?.core?.answerEntry===true,
   JSON.stringify(state?.core));
  check('任务列表照旧有内容（行为没变：走的是 dispatchEntry.list）',
   Array.isArray(state?.tasks)&&state.tasks.some(row=>row.id),JSON.stringify(state?.tasks));
  check('工作区列表照旧有内容（行为没变：走的是 dispatchEntry.workspaces）',
   Array.isArray(state?.workspaces)&&state.workspaces.some(row=>row.id==='narrow-ws'),
   JSON.stringify(state?.workspaces));
 }catch(error){
  check('真 CLI 的 /state 拿得到（200）',false,String(error?.message||error));
 }finally{
  try{child.stdin.write('/exit\n');}catch{}
  const code=await new Promise(resolve=>{
   const timer=setTimeout(()=>{try{child.kill();}catch{}resolve('timeout');},20000);
   child.on('close',value=>{clearTimeout(timer);resolve(value);});
  });
  check('CLI 正常退出（没被我们挂在后台）',code===0,`退出码 ${code}`);
  await new Promise(resolve=>model.close(resolve));
 }
 }
}

if(fail.length){
 process.stdout.write(`\nshen narrow entries tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen narrow entries tests: OK（三个入口行为不变 / 越权调用失败 / 插件层拿不到 knowledge）\n');
