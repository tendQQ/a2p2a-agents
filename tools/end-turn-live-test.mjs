// Real DSH agent loop over loopback OpenAI-compatible SSE; no upstream API.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(process.argv[2]||join(import.meta.dirname,'..'));
const fixture=process.argv[3];
const home=process.env.A2P2A_HOME||mkdtempSync(join(tmpdir(),'a2p2a-live-'));
process.env.A2P2A_HOME=process.env.SHEN_HOME=home;
process.env.SHEN_API_KEY='mock';
const anchor=join(root,'vendor/kernel/package.json');
const app=p=>import(pathToFileURL(join(root,p)).href);
const {resolveDsh}=await app('src/dsh-loader.mjs');
if(existsSync(anchor)){
 for(const name of ['dsh-agent-loop','dsh-llm-pi-ai','dsh-tools']){
  const entry=resolveDsh(name);
  assert.ok(!relative(join(root,'vendor/kernel/node_modules'),entry).split(sep).includes('..'),entry);
  console.log(`resolveDsh(${name}): ${entry}`);
 }
 assert.equal(process.env.SHEN_DSH_ANCHOR,undefined,'first verify automatic in-package resolution');
 process.env.SHEN_DSH_ANCHOR=anchor;
 console.log(`SHEN_DSH_ANCHOR=${anchor}`);
}
console.log(`A2P2A_HOME=${home}`);
const {createKernel}=await app('src/runtime.mjs');
const {endTurnTools}=await app('src/send-tool.mjs');

async function modelMock(reply, run){
 const requests=[];
 const server=createServer(async(req,res)=>{
  const chunks=[];
  for await(const c of req)chunks.push(c);
  requests.push({url:req.url,auth:req.headers.authorization,body:JSON.parse(Buffer.concat(chunks).toString())});
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=(delta,reason=null)=>res.write('data: '+JSON.stringify({id:'mock',choices:[{index:0,delta,finish_reason:reason}]})+'\n\n');
  reply(send,requests.length);
  res.end('data: [DONE]\n\n');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{await run(`http://127.0.0.1:${server.address().port}/v1`,requests);}
 finally{await new Promise(r=>server.close(r));}
}
function requestNames(request){
 assert.equal(request.url,'/v1/chat/completions');
 assert.equal(request.auth,'Bearer mock');
 return request.body.tools.map(x=>x.function.name).sort();
}
for(const withMessage of [false,true]){
 const deliveries=[];
 const events=[];
 await modelMock((send,count)=>{
  if(count===1){
   send({role:'assistant',tool_calls:[{index:0,id:'end',type:'function',function:{name:'end_turn',arguments:JSON.stringify(withMessage?{channel:'telephone',text:'done'}:{})}}]});
   send({},'tool_calls');
  }else send({role:'assistant',content:'unexpected second request'},'stop');
 },async(baseURL,requests)=>{
  const kernel=await createKernel({model:'mock',baseURL,home,web:{fetch:true},onEvent:e=>events.push(e),
   mcpServers:fixture?[{serverName:'fake',transport:'stdio',command:process.execPath,args:[fixture],cwd:home,failOnStartupError:true}]:[]});
  try{
   const webTools=kernel.ctx.get('tools').schemas().map(t=>t.name).sort();
   assert.ok(webTools.includes('web_fetch'),JSON.stringify(webTools));
   if(fixture)assert.ok(webTools.includes('fake_echo'),JSON.stringify(webTools));
   const png=join(home,'tiny.png');
   writeFileSync(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
   const image=await kernel.createUserMessage('image probe',[{path:png}]);
   assert.equal(image.content[1].type,'image');
   assert.ok(kernel.ctx.attachments.imageHostPath(image.content[1].attachment));
   const sessionId='package-end-turn-'+withMessage;
   await kernel.createAgent({sessionId,cwd:home,tools:endTurnTools({channels:()=>[{id:'telephone',send:async x=>{deliveries.push(x);return {ok:true,queued:false};}}]})});
   const outcome=await kernel.submit(sessionId,'end');
   assert.equal(deliveries.length,withMessage?1:0);
   assert.equal(requests.length,1);
   assert.ok(!events.some(e=>e.type==='error'),JSON.stringify(events.filter(e=>e.type==='error')));
   const names=requestNames(requests[0]);
   assert.ok(names.includes('end_turn'));
   console.log(JSON.stringify({kernel:kernel.kernel,withMessage,requests:requests.length,deliveries:deliveries.length,toolCount:names.length,names,outcome}));
   console.log(`PASS actual end_turn: ${withMessage?'message, one delivery':'silent, zero delivery'}; HTTP requests=1; PNG persisted`);
  }finally{await kernel.close();}
 });
}

// Also exercise the released CLI, its real default front-end tool table, and
// the normal no-override path. CLI uses the same loopback mock protocol.
await modelMock(send=>{
 send({role:'assistant',content:'PACKAGED CLI TURN OK'});
 send({},'stop');
},async(baseURL,requests)=>{
 const {saveConfig}=await app('src/config.mjs');
 saveConfig({baseURL,model:'mock'});
 const env={...process.env,NO_COLOR:'1',SHEN_NO_WINDOWS_MCP:'1'};
 delete env.SHEN_DSH_ANCHOR;
 const result=await new Promise((done,fail)=>{
  const child=spawn(process.execPath,[join(root,'bin/shen.mjs'),'--cli'],{cwd:home,env,stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';
  child.stdout.setEncoding('utf8').on('data',chunk=>out+=chunk);
  child.stderr.setEncoding('utf8').on('data',chunk=>err+=chunk);
  const timer=setTimeout(()=>{child.kill();fail(Error('CLI timeout: '+out+'\n'+err));},45000);
  child.once('error',error=>{clearTimeout(timer);fail(error);});
  child.once('close',code=>{clearTimeout(timer);done({code,out,err});});
  child.stdin.end('packaged turn\n/exit\n');
 });
 process.stdout.write(result.out);
 process.stderr.write(result.err);
 assert.equal(result.code,0);
 assert.match(result.out,/PACKAGED CLI TURN OK/);
 assert.equal(requests.length,1);
 const names=requestNames(requests[0]);
 for(const name of ['end_turn','run_command','web_fetch'])assert.ok(names.includes(name),JSON.stringify(names));
 assert.equal(new Set(names).size,names.length);
 console.log(JSON.stringify({cliExit:result.code,requests:requests.length,toolCount:names.length,names}));
});
