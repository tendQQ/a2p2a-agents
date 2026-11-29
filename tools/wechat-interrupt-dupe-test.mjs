import './host-peer-test-setup.mjs';
/**
 * 「正在回微信消息时被打断 → 微信里连收多条重复内容」的复现 + 回归。
 *
 * 全程本地：假模型（SSE）+ 假 iLink（sendmessage 只落进夹具），
 * 一个字节都不会发到真实微信账号。真 CLI（bin/shen.mjs）跑整套接线，
 * 打断走**产品里真实的三条路**，不碰私有函数：
 *   newmsg    微信里再发一条（通道 busyTurn → onInterrupt → core.cancel）
 *   slash     终端敲 /wechat interrupt（stop 标记 → consumeStop → onInterrupt）
 *   stopword  微信里发「停止」（STOP_WORDS → requestStop → consumeStop → onInterrupt）
 *   burst     连着两条一起到（微信里最常见的「在吗」+「帮我看看这个」）
 *   normal    不打断的长回复（回归：不能为了去重把正常分片吃掉）
 *
 * 一轮回复被切成三片：第 1 片先发出去，然后打断，再看第 2/3 片有没有跟着跑到微信上。
 *
 * 用法：
 *   node tools/wechat-interrupt-dupe-test.mjs                   断言（挂 npm test 的就是这条）
 *   node tools/wechat-interrupt-dupe-test.mjs --observe=newmsg  只打印出站时间线（对照数字）
 *   node tools/wechat-interrupt-dupe-test.mjs --sweep           不同打断时机扫一遍
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const argv=process.argv.slice(2);
const argOf=name=>{
 const row=argv.find(item=>item.startsWith(`--${name}`));
 if(!row)return '';
 const [,value]=row.split('=');
 return value??'';
};
const observe=argOf('observe');
const sweep=argv.includes('--sweep');

const hash=text=>createHash('sha256').update(String(text)).digest('hex').slice(0,10);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const number=(value,fallback)=>Number.isFinite(Number(value))&&String(value).trim()!==''?Number(value):fallback;

const MARK=index=>`【第${index}片】`;

/**
 * 假模型：一轮说三片，片与片之间插一个无害工具调用（memory_list），
 * 这样一轮里会有 3 条 assistant/message = 微信上 3 条消息。
 *
 * 时间旋钮（测试专用，产品里没有）：
 *   SHEN_TEST_HOLD_MS      第 2 片开始前先停多久（留出打断窗口）
 *   SHEN_TEST_DELTA_GAP_MS 第 2 片内部相邻两个 delta 的间隔
 *   SHEN_TEST_DELTA_COUNT  第 2 片分成几个 delta 流出来
 */
function createModel(){
 const calls=[];
 const hold=number(process.env.SHEN_TEST_HOLD_MS,3000);
 const gap=number(process.env.SHEN_TEST_DELTA_GAP_MS,0);
 const deltaCount=Math.max(1,number(process.env.SHEN_TEST_DELTA_COUNT,1));
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  calls.push(body);
  const which=(body.match(/【第\d片】/g)||[]).length;
  // 判"这一轮问的是什么"只能看**最后一条 user 消息**：
  // 两条微信消息可能被内核并进同一轮（那是产品行为），用 body.includes 会误判。
  const lastUserText=(()=>{
   try{
    const rows=JSON.parse(body||'{}').messages||[];
    for(let index=rows.length-1;index>=0;index--){
     if(rows[index]?.role!=='user')continue;
     const content=rows[index].content;
     if(typeof content==='string')return content;
     if(Array.isArray(content))return content.filter(part=>part?.type==='text').map(part=>part.text).join('\n');
     return '';
    }
   }catch{}
   return '';
  })();
  const isTurn2=lastUserText.includes('换个话题');
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=object=>res.write(`data: ${JSON.stringify(object)}\n\n`);
  const text=value=>send({id:'x',choices:[{index:0,delta:{role:'assistant',content:value},finish_reason:null}]});
  const toolCall=(id,name,args)=>send({id:'x',choices:[{index:0,delta:{tool_calls:[{index:0,id,type:'function',
   function:{name,arguments:JSON.stringify(args)}}]},finish_reason:null}]});
  const finish=kind=>send({id:'x',choices:[{index:0,delta:{},finish_reason:kind}],usage:{prompt_tokens:20,completion_tokens:5}});
  try{
   if(isTurn2){
    // 打断之后用户在微信里问的新问题：这一轮必须完整、且只发一次
    text('【第二轮】好的，我们聊点别的：新话题的回答在这里。');
    finish('stop');
   }else if(which===0){
    text(`${MARK(1)}第一段：先把背景说清楚，这部分是真的发出去了。`);
    toolCall('t1','memory_list',{});
    finish('tool_calls');
   }else if(which===1){
    if(hold>0)await sleep(hold);
    const second=`${MARK(2)}第二段：这是被打断时**不该**跑到微信上的那一片。`;
    const step=Math.ceil(second.length/deltaCount);
    for(let index=0;index<second.length;index+=step){
     text(second.slice(index,index+step));
     if(gap>0&&index+step<second.length)await sleep(gap);
    }
    toolCall('t2','memory_list',{});
    finish('tool_calls');
   }else if(which===2){
    text(`${MARK(3)}第三段：收尾。`);
    finish('stop');
   }else{
    text('【多余轮】不该出现的第四条。');
    finish('stop');
   }
  }catch{/* 客户端断开就算了 */}
  try{res.end('data: [DONE]\n\n');}catch{}
 });
 return {server,calls};
}

// ── 假 iLink ───────────────────────────────────────────────────────────────
function createIlink(){
 const state={sent:[],deliver:[],updates:0};
 let counter=0;
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const url=new URL(req.url||'/',`http://${req.headers.host||'x'}`);
  res.writeHead(200,{'content-type':'application/json'});
  if(url.pathname.includes('sendmessage')){
   const payload=JSON.parse(body||'{}');
   const text=String(payload?.msg?.item_list?.[0]?.text_item?.text??'');
   state.sent.push({at:Date.now(),to:String(payload?.msg?.to_user_id||''),text});
   res.end(JSON.stringify({ret:0}));
   return;
  }
  if(url.pathname.includes('getupdates')){
   state.updates++;
   if(state.deliver.length){
    const msgs=state.deliver.splice(0,state.deliver.length);
    res.end(JSON.stringify({ret:0,errcode:0,get_updates_buf:`buf-${++counter}`,msgs}));
    return;
   }
   setTimeout(()=>{try{res.end(JSON.stringify({ret:0,errcode:0,get_updates_buf:`buf-${++counter}`,msgs:[]}));}catch{}},120);
   return;
  }
  if(url.pathname.includes('getconfig')){res.end(JSON.stringify({ret:0,typing_ticket:'ticket-1'}));return;}
  res.end(JSON.stringify({ret:0}));
 });
 const push=(from,text)=>state.deliver.push({from_user_id:from,context_token:`ctx-${from}`,
  item_list:[{type:1,text_item:{text}}]});
 return {server,state,push};
}

/** 起一个真 CLI（假 home / 假模型 / 假 iLink / 微信插件开着），跑一个场景，返回出站时间线。 */
async function runScenario(name,{interruptDelay=0,quietFor=9000,holdMs}={}){
 if(holdMs!==undefined)process.env.SHEN_TEST_HOLD_MS=String(holdMs);
 const home=mkdtempSync(join(tmpdir(),`shen-wx-dupe-${name}-`));
 const workspace=mkdtempSync(join(tmpdir(),`shen-wx-dupe-ws-${name}-`));
 const model=createModel();
 await new Promise(resolve=>model.server.listen(0,'127.0.0.1',resolve));
 const modelBase=`http://127.0.0.1:${model.server.address().port}/v1`;
 const ilink=createIlink();
 await new Promise(resolve=>ilink.server.listen(0,'127.0.0.1',resolve));
 const ilinkBase=`http://127.0.0.1:${ilink.server.address().port}`;

 const {addModel,useModel,saveKey}=await import('../src/models.mjs');
 const registry=addModel(home,{id:'main',baseURL:modelBase,model:'mock'});
 saveKey(home,registry.items[0].apiKeyEnv,'mock-key');
 useModel(home,'main','frontend');
 const store=await import('../plugins/connector-wechat/store.mjs');
 store.saveOwner(home,'wx-user');
 writeFileSync(join(home,'config.json'),JSON.stringify({baseURL:modelBase,model:'mock',sessionId:`shen-dupe-${name}`,language:'zh-CN'},null,1),'utf8');
 writeFileSync(join(home,'wechat.json'),JSON.stringify({token:'tok-wx',base_url:ilinkBase,account_id:'acc-wx'},null,1),'utf8');
 writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{
  'connector-wechat':{enabled:true,config:{}},'ui-web':{enabled:false,config:{}},
 }},null,1),'utf8');
 mkdirSync(join(workspace,'deliverables'),{recursive:true});

 const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),'--cli'],{
  cwd:workspace,env:childEnv({SHEN_HOME:home,SHEN_ILINK_BASE:ilinkBase,NO_COLOR:'1'}),
  stdio:['pipe','pipe','pipe'],windowsHide:true});
 let out='';let cliErr='';
 child.stdout.on('data',chunk=>{out+=chunk;});
 child.stderr.on('data',chunk=>{cliErr+=chunk;});
 const until=async(predicate,ms=60000)=>{
  const start=Date.now();
  while(Date.now()-start<ms){
   if(predicate())return true;
   if(child.exitCode!==null)return false;
   await sleep(25);
  }
  return false;
 };
 const t0=Date.now();
 try{
  const up=await until(()=>/✔ 通道 /.test(out),60000);
  if(!up&&process.env.SHEN_TEST_VERBOSE==='1')process.stdout.write(`--- CLI ---\n${out}\n--- STDERR ---\n${cliErr}\n`);
  assert.ok(up,`通道没起来（${name}）：${out.slice(-500)}`);

  if(name==='burst'){
   // 用户连着发两条：两条落在**同一次长轮询**里（真机上就是这样）
   ilink.push('wx-user','请慢慢讲三段');
   ilink.push('wx-user','换个话题');
  }else{
   ilink.push('wx-user','请慢慢讲三段');
  }
  const anySent=await until(()=>ilink.state.sent.length>0,40000);
  assert.ok(anySent,`一条都没发出去（${name}）`);
  const interruptAt=Date.now()-t0;

  if(name!=='normal'&&name!=='burst'){
   // 等到第 1 片真的到了微信，再打断（这就是用户说的"正在回复时被打断"）
   const firstPart=await until(()=>ilink.state.sent.some(row=>row.text.includes(MARK(1))),40000);
   assert.ok(firstPart,`第 1 片没发出去（${name}）；出站=${JSON.stringify(ilink.state.sent.map(row=>row.text))}`);
   if(interruptDelay>0)await sleep(interruptDelay);
   if(name==='newmsg')ilink.push('wx-user','换个话题');
   else if(name==='slash')child.stdin.write('/wechat interrupt\n');
   else if(name==='stopword')ilink.push('wx-user','停止');
   else throw new Error(`不认识的场景 ${name}`);
  }

  await sleep(quietFor);
  const rows=ilink.state.sent.map((row,index)=>({index:index+1,at:row.at-t0,text:row.text,hash:hash(row.text)}));
  const counts=new Map();
  for(const row of rows)counts.set(row.hash,(counts.get(row.hash)||0)+1);
  const dupes=[...counts.entries()].filter(([,count])=>count>1);
  const outbox=(()=>{try{return readFileSync(join(home,'wechat','outbox.ndjson'),'utf8');}catch{return '';}})();
  return {
   scenario:name,
   interruptAt,
   total:rows.length,
   duplicateContents:dupes.length,
   duplicateMessages:dupes.reduce((total,[,count])=>total+(count-1),0),
   rows,
   outbox,
   cli:out,
   stderr:cliErr,
  };
 }finally{
  try{child.stdin.write('/exit\n');}catch{}
  await sleep(200);
  try{child.kill();}catch{}
  try{model.server.closeAllConnections?.();}catch{}
  try{ilink.server.closeAllConnections?.();}catch{}
  try{model.server.close();}catch{}
  try{ilink.server.close();}catch{}
 }
}

function printTimeline(report){
 process.stdout.write(`\n=== ${report.scenario} · 打断@${report.interruptAt}ms ===\n`);
 process.stdout.write(`  总出站 ${report.total} 条 · 重复内容种类 ${report.duplicateContents} · 重复条数 ${report.duplicateMessages}\n`);
 for(const row of report.rows)process.stdout.write(`  #${row.index} +${row.at}ms ${row.hash} ${JSON.stringify(row.text.slice(0,52))}\n`);
 if(report.outbox.trim())process.stdout.write(`  outbox 残留：${JSON.stringify(report.outbox.slice(0,300))}\n`);
}

// ── 扫描：不同打断时机下的重复出现率（复现用，产品不含）────────────────────
if(sweep){
 const combos=[
  {hold:500,gap:0,delta:1},
  {hold:1500,gap:0,delta:1},
  {hold:0,gap:250,delta:4},
  {hold:300,gap:120,delta:6},
 ];
 const summary=[];
 for(const combo of combos){
  for(const delay of [0,80,260]){
   process.env.SHEN_TEST_HOLD_MS=String(combo.hold);
   process.env.SHEN_TEST_DELTA_GAP_MS=String(combo.gap);
   process.env.SHEN_TEST_DELTA_COUNT=String(combo.delta);
   const report=await runScenario('newmsg',{interruptDelay:delay,quietFor:7000});
   printTimeline(report);
   summary.push({combo:`hold=${combo.hold} gap=${combo.gap} n=${combo.delta}`,delay,
    total:report.total,duplicateMessages:report.duplicateMessages,texts:report.rows.map(row=>row.text.slice(0,26))});
  }
 }
 process.stdout.write('\n=== 汇总 ===\n');
 for(const row of summary){
  process.stdout.write(`  ${row.combo} +${row.delay}ms → 出站 ${row.total} · 重复 ${row.duplicateMessages} · ${JSON.stringify(row.texts)}\n`);
 }
 process.exit(0);
}

// ── 观察模式：只打印时间线（拿「修复前」的对照数字）──────────────────────
if(observe){
 for(const name of (observe==='all'?['newmsg','slash','stopword','burst','normal']:[observe])){
  const report=await runScenario(name,{quietFor:9000,holdMs:3000});
  printTimeline(report);
  if(process.env.SHEN_TEST_VERBOSE==='1')process.stdout.write(`--- CLI 尾部 ---\n${report.cli.slice(-2200)}\n${report.stderr.slice(-600)}\n`);
 }
 process.exit(0);
}

// ── 断言模式（npm test）────────────────────────────────────────────────────
let failed=0;
function check(label,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${label}\n`);return;}
 failed++;
 process.stdout.write(`  ✘ ${label}${detail?`\n     ${detail}`:''}\n`);
}
const noDup=(name,report)=>{
 const hashes=report.rows.map(row=>row.hash);
 const dup=hashes.filter((value,index)=>hashes.indexOf(value)!==index);
 check(`[${name}] 同一条内容不许发两次`,dup.length===0,
  `出站 ${report.total} 条：${JSON.stringify(report.rows.map(row=>row.text.slice(0,24)))}`);
};

// ① 打断：三条真实路径各走一遍
for(const name of ['newmsg','slash','stopword']){
 const report=await runScenario(name,{quietFor:9000,holdMs:3000});
 printTimeline(report);
 const rows=report.rows;
 const detail=`出站 ${rows.length} 条：${JSON.stringify(rows.map(row=>row.text.slice(0,26)))}`;
 noDup(name,report);
 check(`[${name}] 总条数 ≤ 片数+1（≤4）`,rows.length<=4,detail);
 check(`[${name}] 第 1 片发过（已发出的片保留）`,rows.some(row=>row.text.includes(MARK(1))),detail);
 check(`[${name}] 打断后第 2 片没发到微信（未发出的不再发）`,
  !rows.some(row=>row.text.includes(MARK(2))),detail);
 check(`[${name}] 第 3 片也没有发`,!rows.some(row=>row.text.includes(MARK(3))),detail);
 if(name==='newmsg'){
  const second=rows.filter(row=>row.text.includes('第二轮'));
  check('[newmsg] 新轮次的内容完整',second.some(row=>row.text.includes('新话题的回答')),detail);
  check('[newmsg] 新轮次只发一次（旧轮次不许再插话）',second.length===1,detail);
  check('[newmsg] 新轮次是最后一条（顺序对）',Boolean(rows[rows.length-1]?.text.includes('第二轮')),detail);
 }else{
  check(`[${name}] 打断后没有新轮次冒出来`,!rows.some(row=>row.text.includes('第二轮')),detail);
 }
}

// ② 连着两条一起到（打断在"还没开始回"的时候）：一轮的回复只许发一遍
{
 const report=await runScenario('burst',{quietFor:9000,holdMs:3000});
 printTimeline(report);
 noDup('burst',report);
 check('[burst] 两条消息合成的一轮只回一次（≤2 条）',report.total<=2,
  `出站 ${report.total} 条：${JSON.stringify(report.rows.map(row=>row.text.slice(0,26)))}`);
}

// ③ 回归：不打断的长回复必须完整发出去（去重不能把正常分片吃掉）
{
 const report=await runScenario('normal',{quietFor:12000,holdMs:0});
 printTimeline(report);
 const rows=report.rows;
 const detail=`出站 ${rows.length} 条：${JSON.stringify(rows.map(row=>row.text.slice(0,26)))}`;
 noDup('normal',report);
 check('[normal] 三片都发出去了',[1,2,3].every(index=>rows.some(row=>row.text.includes(MARK(index)))),detail);
 check('[normal] 正好三片（没有多发）',rows.length===3,detail);
}

process.stdout.write(failed?`\nshen2 wechat interrupt-dupe tests: FAILED（${failed}）\n`:`\nshen2 wechat interrupt-dupe tests: OK\n`);
process.exitCode=failed?1:0;
setTimeout(()=>process.exit(process.exitCode),300).unref();
