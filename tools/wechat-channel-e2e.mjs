import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const bin=fileURLToPath(new URL('../bin/shen.mjs',import.meta.url));
const prompt='fixture-inbound: can you receive this?';
const reply='fixture-outbound: received';
const disabledPrompt='fixture-disabled: attempt a channel send';
const peer='mock-peer';
const contextToken='mock-context';
let inject=false, injected=false;
const outbound=[],toolResults=[];
let polls=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=(stage,row)=>console.log(JSON.stringify({stage,...row}));
const server=createServer(async(req,res)=>{
 let raw='';for await(const chunk of req)raw+=chunk;
 const body=raw?JSON.parse(raw):{};
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 const json=row=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(row));};
 if(path==='/ilink/bot/getupdates'){
  polls++;
  if(inject&&!injected){
   injected=true;
   const event={from_user_id:peer,to_user_id:'mock-bot',message_type:1,context_token:contextToken,
    item_list:[{type:1,text_item:{text:prompt}}]};
   log('1.fake-ilink.getupdates',{event});
   json({ret:0,get_updates_buf:'cursor-1',msgs:[event]});
  }else{await sleep(100);json({ret:0,get_updates_buf:injected?'cursor-1':'cursor-0',msgs:[]});}
  return;
 }
 if(path==='/ilink/bot/sendmessage'){
  const row={to:body.msg?.to_user_id,text:body.msg?.item_list?.[0]?.text_item?.text,context:body.msg?.context_token};
  outbound.push(row);log('5.fake-ilink.sendmessage',row);json({ret:0});return;
 }
 if(path==='/ilink/bot/getconfig'||path==='/ilink/bot/sendtyping'){json({ret:0});return;}
 if(path!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
 const lastUser=body.messages.filter(m=>m.role==='user').at(-1);
 const toolNames=body.tools.map(row=>row.function?.name);
 const connectorTools=toolNames.filter(name=>name?.startsWith('wechat_')).sort();
 const last=body.messages.at(-1);
 const disabled=JSON.stringify(lastUser).includes(disabledPrompt);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const event=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({id:'mock',choices:[{index:0,delta,finish_reason}]})}\n\n`);
 if(last.role!=='tool'){
  log('3.frontend.model-request',{lastUser,tool:toolNames.includes('send_message'),connectorTools,disabled});
  const args={channel:'wechat',...(disabled?{}:{to:peer}),text:reply};
  log('4.frontend.tool-call',{name:'send_message',args,disabled});
  event({role:'assistant',tool_calls:[{index:0,id:'reply-call',type:'function',function:{name:'send_message',arguments:JSON.stringify(args)}}]});
  event({},'tool_calls');
 }else{
  toolResults.push({disabled,content:JSON.stringify(last.content)});
  log('6.frontend.tool-result',toolResults.at(-1));
  event({role:'assistant',content:disabled?'The test channel is disabled.':' '});event({},'stop');
 }
 res.end('data: [DONE]\n\n');
 requests.push({lastUser,toolNames,connectorTools,disabled});
});
const requests=[];
const tools=['wechat_status','wechat_login','wechat_logout','wechat_open','wechat_close','wechat_send','wechat_send_file','wechat_send_image','wechat_interrupt'].sort();
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const baseURL=origin+'/v1';
const children=[];

function start(enabled){
 const home=mkdtempSync(join(tmpdir(),`a2p2a-channel-${enabled?'on':'off'}-`));
 const put=(name,row)=>writeFileSync(join(home,name),JSON.stringify(row));
 put('config.json',{baseURL,model:'mock',sessionId:'mock-channel',outputViaTool:true});
 put('models.json',{version:1,frontend:'mock',backend:'mock',items:[{id:'mock',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',contextWindow:65536}]});
 put('credentials.json',{version:1,keys:{SHEN_API_KEY:'fixture-key'}});
 put('wechat.json',{token:'fixture-token',base_url:origin,account_id:'mock-bot'});
 put('plugins.json',{version:1,plugins:{'connector-wechat':{enabled},'web-search':{enabled:false}}});
 const child=spawn(process.execPath,[bin,'--cli'],{cwd:home,windowsHide:true,stdio:['pipe','pipe','pipe'],env:childEnv({
  A2P2A_HOME:home,SHEN_HOME:home,SHEN_LANG:'en',NO_COLOR:'1',SHEN_ILINK_BASE:origin,SHEN_NO_WINDOWS_MCP:'1',
  NODE_DISABLE_COMPILE_CACHE:'1',
 })});
 const state={home,child,out:'',err:'',done:new Promise(resolve=>child.once('close',resolve))};
 children.push(state);
 child.stdout.setEncoding('utf8').on('data',text=>{
  state.out+=text;
  if(/Channel wechat[^\n]*fixture-inbound/i.test(text))log('2.cli.normalized-inbound',{text:text.trim()});
 });
 child.stderr.setEncoding('utf8').on('data',text=>state.err+=text);
 return state;
}

async function until(state,predicate,label){
 const deadline=Date.now()+25_000;
 do{
  if(predicate())return;
  if(state.child.exitCode!==null)break;
  await sleep(30);
 }while(Date.now()<deadline);
 throw Error(`${label}\n${state.out}\nSTDERR\n${state.err}`);
}

async function stop(state){
 state.child.stdin.write('/exit\n');
 await until(state,()=>state.child.exitCode!==null,'CLI shutdown');
 assert.equal(await state.done,0);
 log('cli.exit',{code:state.child.exitCode,stdout:state.out,stderr:state.err});
}

try{
 const live=start(true);
 await until(live,()=>/channel wechat\s+ready|Channel WeChat/i.test(live.out),'enabled channel startup');
 inject=true;
 await until(live,()=>outbound.length>0&&toolResults.length>0&&existsSync(join(live.home,'send-gate.ndjson')),'end-to-end reply');
 assert.match(live.out,/channel wechat[^\n]*mock-peer[:：].*fixture-inbound/i);
 assert.ok(JSON.stringify(requests[0].lastUser).includes(prompt));
 assert.deepEqual(requests[0].connectorTools,tools);
 assert.deepEqual(outbound.map(({to,text})=>({to,text})),[{to:peer,text:reply}]);
 assert.match(toolResults[0].content,/(?:sent|queued)\\":true/);
 const gate=readFileSync(join(live.home,'send-gate.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(gate.at(-1)?.action,'ok');
 assert.equal(gate.at(-1)?.deliveredCount,1);
 log('7.confirmed-delivery',{gate:gate.at(-1)});
 const loginBefore=readFileSync(join(live.home,'wechat.json'),'utf8');
 live.child.stdin.write('/plugins disable connector-wechat\n');
 await until(live,()=>/Frontend tools refreshed/i.test(live.out),'hot disable and frontend tool refresh');
 const pollsAtDisable=polls;
 live.child.stdin.write(disabledPrompt+'\n');
 await until(live,()=>toolResults.some(row=>row.disabled),'hot disabled connector tool error');
 assert.match(toolResults.find(row=>row.disabled).content,/No channel is available/);
 assert.deepEqual(requests.find(row=>row.disabled).connectorTools,[]);
 assert.equal(readFileSync(join(live.home,'wechat.json'),'utf8'),loginBefore);
 assert.equal(polls,pollsAtDisable);
 log('8.hot-disabled',{connectorTools:[],newOutbound:0,loginRetained:true,newPolls:0});
 await stop(live);
 assert.equal(outbound.length,1);

 const off=start(false);
 const disabledCount=toolResults.filter(row=>row.disabled).length;
 off.child.stdin.write(disabledPrompt+'\n');
 await until(off,()=>toolResults.filter(row=>row.disabled).length>disabledCount,'disabled connector tool error');
 assert.match(toolResults.at(-1).content,/No channel is available/);
 assert.deepEqual(requests.filter(row=>row.disabled).at(-1).connectorTools,[]);
 assert.equal(existsSync(join(off.home,'wechat')),false);
 assert.equal(outbound.length,1);
 assert.equal(polls,pollsAtDisable);
 log('9.cold-disabled',{connectorTools:[],newOutbound:0,connectorStateCreated:false,newPolls:0});
 await stop(off);
 console.log('wechat channel e2e: OK');
}finally{
 for(const state of children)if(state.child.exitCode===null){state.child.kill();await state.done;}
 server.closeAllConnections();
 await new Promise(r=>server.close(r));
}
