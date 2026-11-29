import './host-peer-test-setup.mjs';
/**
 * 改造 D 的验收回归：**外接接口统一成结构化工具（send_message），先只接微信**。
 *
 * 要守住的六件事（对应任务里的六条验收）：
 *   ① 正常发送：真的排进 outbox（不需要真发出去，也不许"看起来发了"）；
 *   ② 通道名写错：**明确报错 + 列出可用通道**，不许静默回落到微信；
 *   ③ 不传 to：走 owner 兜底；没有 owner 时明确报错（不许排一条收件人为空的死条目）；
 *   ④ 提示词真的带上了那条规则（起真 CLI、抓**实际发给模型的 system 消息**）；
 *   ⑤ 逃生门 outputViaTool:false：那条规则从 system 消息里消失；
 *   ⑥ 老的 wechat_send / wechat_send_file / wechat_send_image 仍然能用（不许改坏）。
 *
 * 纪律：全程临时 SHEN_HOME、打印 db 路径；**不往外部微信发任何东西**（假 token + 假 base_url，
 * 通道不开；就算开了那也是个 example.invalid）。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createPluginHost} from '../src/plugins/host.mjs';
import {setPluginState} from '../src/plugins/store.mjs';

const {outboxPath,ownerPath}=await import('../plugins/connector-wechat/store.mjs');
import {sendMessageTools} from '../src/send-tool.mjs';
import {OUTPUT_VIA_TOOL_RULE} from '../src/knowledge.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const fail=[];
async function check(name,fn){
 try{await fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

// ── 夹具：临时 home（打印出来，出问题好查）────────────────────────────────
const home=mkdtempSync(join(tmpdir(),'shen2-sendmsg-'));
mkdirSync(join(home,'brain'),{recursive:true});
process.stdout.write(`  临时 home：${home}\n`);
process.stdout.write(`  脑库：${join(home,'brain','knowledge.db')}\n`);
process.stdout.write(`  outbox：${outboxPath(home)}\n`);

// 假登录信息：**不是真 token**，base_url 也是 example.invalid —— 这个测试永远发不到外面去。
writeFileSync(join(home,'wechat.json'),JSON.stringify(
 {token:'tok-sendmsg-test',base_url:'https://example.invalid',account_id:'acc-test'},null,1),'utf8');
setPluginState(home,'connector-wechat',{enabled:true});
// owner 先就位：① 要验的是"真的排进 outbox"；"没有 owner"那条（③b）另开一个 home 专门验。
mkdirSync(join(home,'wechat'),{recursive:true});
writeFileSync(ownerPath(home),JSON.stringify({id:'wxid-owner',at:Date.now()}),'utf8');
setPluginState(home,'mcp-desktop',{enabled:false});
setPluginState(home,'mcp-servers',{enabled:false});
setPluginState(home,'ui-web',{enabled:false});

const host=createPluginHost({root,home,core:()=>({home,bus:{on:()=>()=>{},emit(){}},config:{}}),log:()=>{},onEmit:()=>{},onIncoming:()=>{}});
await host.start();

const [sendTool]=sendMessageTools({channels:()=>host.channels()});
const outbox=()=>existsSync(outboxPath(home))
 ?readFileSync(outboxPath(home),'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line))
 :[];

await check('① 正常发送：send_message({channel:"wechat",text}) 真的排进 outbox',async()=>{
 const result=await sendTool.execute({channel:'wechat',text:'测试'});
 const rows=outbox();
 assert.equal(rows.length,1,`outbox 里应该有 1 条，实际 ${rows.length} 条：${JSON.stringify(rows)}`);
 assert.equal(rows[0].text,'测试');
 assert.equal(result.channel,'wechat');
 assert.equal(result.sent,false,'通道没开却说"已送达"就错了');
 assert.equal(result.queued,true,'通道没开就必须**排队**，不许丢');
 process.stdout.write(`     outbox 记录：${JSON.stringify(rows[0])}\n`);
 process.stdout.write(`     工具返回：${JSON.stringify(result)}\n`);
});

await check('② 通道名写错：明确报错并列出可用通道（不回落微信）',async()=>{
 await assert.rejects(()=>sendTool.execute({channel:'telegram',text:'走错门'}),
  /不认识的通道：telegram.*当前可用通道：wechat/s,'没按"报错 + 列出可用通道"来');
 assert.equal(outbox().length,1,'写错通道名竟然也发出去了');
});

await check('②b 通道注册表空着：说清"一条通道都没有"，不假装发出去',async()=>{
 const [tool]=sendMessageTools({channels:()=>[]});
 await assert.rejects(()=>tool.execute({channel:'wechat',text:'没人收'}),
  /没有可用的发送通道/,'空注册表没有明确报错');
});

await check('②c 通道缺 send()：明确说这条通道只能收不能发',async()=>{
 const [tool]=sendMessageTools({channels:()=>[{id:'sms',name:'短信'}]});
 await assert.rejects(()=>tool.execute({channel:'sms',text:'发不出'}),
  /没有 send\(\)/,'缺 send 没说清楚');
});

await check('③ 不传 to：走 owner 兜底',async()=>{
 await sendTool.execute({channel:'wechat',text:'给 owner 的'});
 const rows=outbox();
 const last=rows[rows.length-1];
 assert.equal(last.to,'wxid-owner',`收件人不是 owner：${last.to}`);
 assert.equal(last.text,'给 owner 的');
});

await check('③b 没有 owner 又不传 to：明确报错（不排死条目）',async()=>{
 const lonely=mkdtempSync(join(tmpdir(),'shen2-sendmsg-nobody-'));
 mkdirSync(join(lonely,'brain'),{recursive:true});
 writeFileSync(join(lonely,'wechat.json'),JSON.stringify(
  {token:'tok',base_url:'https://example.invalid',account_id:'acc'},null,1),'utf8');
 setPluginState(lonely,'connector-wechat',{enabled:true});
 const lonelyHost=createPluginHost({root,home:lonely,core:()=>({home:lonely,bus:{on:()=>()=>{},emit(){}},config:{}}),log:()=>{},onEmit:()=>{},onIncoming:()=>{}});
 await lonelyHost.start();
 const [tool]=sendMessageTools({channels:()=>lonelyHost.channels()});
 await assert.rejects(()=>tool.execute({channel:'wechat',text:'没有收件人'}),
  /不知道发给谁/,'没有 owner 时没有明确报错');
 assert.equal(existsSync(outboxPath(lonely)),false,'没有收件人却往 outbox 写了一条死条目');
 await lonelyHost.stopAll();
});

await check('③c 空正文：当场拒（别把空消息排进队列）',async()=>{
 await assert.rejects(()=>sendTool.execute({channel:'wechat',text:'   '}),/不能是空的/,'空正文没被拒');
});

await check('level：silent 不发终端回声，normal 发；urgent 在没真发出时报错',async()=>{
 const echoes=[];
 const [tool]=sendMessageTools({channels:()=>host.channels(),echo:line=>echoes.push(line)});
 await tool.execute({channel:'wechat',text:'安静地发',level:'silent'});
 assert.equal(echoes.length,0,'silent 竟然回声了');
 await tool.execute({channel:'wechat',text:'正常地发',level:'normal'});
 assert.equal(echoes.length,1,`normal 应该回声 1 次，实际 ${echoes.length}`);
 await assert.rejects(()=>tool.execute({channel:'wechat',text:'紧急的',level:'urgent'}),
  /urgent 消息没能立刻发出/,'urgent 没真发出去却没报错');
 process.stdout.write(`     回声：${JSON.stringify(echoes)}\n`);
});

await check('⑥ 回归：wechat_send / wechat_send_file / wechat_send_image 仍然能用',async()=>{
 const tools=host.toolsFor('both',{cwd:home});
 const byName=Object.fromEntries(tools.map(tool=>[tool.name,tool]));
 for(const name of ['wechat_send','wechat_send_file','wechat_send_image']){
  assert.ok(byName[name],`老工具没了：${name}`);
 }
 await byName.wechat_send.execute({text:'老工具：纯文本'});
 const file=join(home,'regression.txt');
 writeFileSync(file,'hello','utf8');
 const image=join(home,'regression.png');
 writeFileSync(image,Buffer.from([0x89,0x50,0x4e,0x47,0,0,0,0]));
 const sentFile=await byName.wechat_send_file.execute({path:file});
 assert.equal(sentFile.queued,true,`wechat_send_file 没排队：${JSON.stringify(sentFile)}`);
 const sentImage=await byName.wechat_send_image.execute({path:image});
 assert.equal(sentImage.queued,true,`wechat_send_image 没排队：${JSON.stringify(sentImage)}`);
 const rows=outbox();
 const kinds=rows.map(row=>row.kind).filter(Boolean);
 assert.deepEqual(kinds.sort(),['file','image'],`队列里的媒体类型不对：${JSON.stringify(rows)}`);
 assert.ok(rows.some(row=>row.text==='老工具：纯文本'),'wechat_send 的正文没进队列');
 process.stdout.write(`     三个老工具都写进了 outbox（共 ${rows.length} 条）：`+
  `${rows.map(row=>row.media?`${row.kind}:${row.media.split(/[\\\\/]/).pop()}`:'text').join('、')}\n`);
});

// ── ④⑤ 提示词：起真 CLI，抓**实际发给模型的 system 消息** ────────────────
/**
 * 用假模型服务端 + 真 CLI 抓一次请求，返回 system 消息原文。
 * 为什么非要起 CLI：只调 stablePrompt() 是我**以为**它会发出去的东西；
 * 要证明"模型真的看见了"，就得看请求体（tools/context-dump.mjs 是同一条路）。
 */
async function captureSystem({outputViaTool}){
 const seen=[];
 const server=createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req)body+=chunk;
  try{seen.push(JSON.parse(body));}catch{}
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
  send({id:'x',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
  send({id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}});
  res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const baseURL=`http://127.0.0.1:${server.address().port}/v1`;
 const clawHome=mkdtempSync(join(tmpdir(),'shen2-sendmsg-prompt-'));
 const config={baseURL,model:'mock',sessionId:'shen-sendmsg',language:'zh-CN'};
 if(outputViaTool!==undefined)config.outputViaTool=outputViaTool;
 writeFileSync(join(clawHome,'config.json'),JSON.stringify(config,null,1),'utf8');
 writeFileSync(join(clawHome,'models.json'),JSON.stringify({version:1,frontend:'main',backend:'main',
  items:[{id:'main',model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY'}]},null,1),'utf8');
 writeFileSync(join(clawHome,'credentials.json'),JSON.stringify({version:1,keys:{SHEN_API_KEY:'mock-key'}},null,1),'utf8');
 writeFileSync(join(clawHome,'plugins.json'),JSON.stringify({version:1,plugins:{
  'connector-wechat':{enabled:true,config:{}},
  'ui-web':{enabled:false,config:{}},
  'mcp-desktop':{enabled:false,config:{}},
  'mcp-servers':{enabled:false,config:{}},
  'tools-browser':{enabled:false,config:{}},
 }},null,1),'utf8');
 await new Promise(done=>{
  const child=spawn(process.execPath,[join(root,'bin','shen.mjs')],{
   cwd:clawHome,stdio:['pipe','ignore','ignore'],windowsHide:true,
   env:childEnv({SHEN_HOME:clawHome,SHEN_API_KEY:'mock-key',NO_COLOR:'1',SHEN_NO_WINDOWS_MCP:'1'}),
  });
  child.stdin.end('你好\n/exit\n');
  child.on('close',done);
  setTimeout(()=>{try{child.kill();}catch{}},45000).unref?.();
 });
 await new Promise(resolve=>server.close(resolve));
 if(!seen.length)throw new Error(`没抓到请求（outputViaTool=${outputViaTool}）`);
 const textOf=block=>typeof block==='string'?block:(Array.isArray(block)?block.map(item=>item.text||'').join(''):'');
 const messages=seen[0].messages||[];
 const system=messages.filter(message=>message.role==='system').map(message=>textOf(message.content)).join('\n');
 const toolNames=(seen[0].tools||[]).map(tool=>tool.function?.name||tool.name).filter(Boolean);
 return {system,toolNames,clawHome};
}

let ruleInPrompt='';
await check('④ 提示词真的改了：system 消息里有"输出走 send_message"那条规则',async()=>{
 const {system,toolNames}=await captureSystem({});
 const lines=system.split('\n').filter(Boolean);
 const hit=lines.find(line=>line.includes('send_message'));
 assert.ok(hit,`system 消息里没有这条规则。最后 3 行：${lines.slice(-3).join(' / ')}`);
 assert.equal(hit,OUTPUT_VIA_TOOL_RULE,'规则原文被改过（这条断言就是"原文"）');
 ruleInPrompt=hit;
 assert.ok(toolNames.includes('send_message'),`模型手里没有 send_message 工具：${toolNames.join(',')}`);
 process.stdout.write(`     system 里那段原文：${hit}\n`);
 process.stdout.write(`     模型手里有 send_message 工具：${toolNames.includes('send_message')}\n`);
});

await check('⑤ 逃生门 outputViaTool:false：那段规则从 system 消息里消失',async()=>{
 const {system,toolNames}=await captureSystem({outputViaTool:false});
 assert.ok(!system.includes(OUTPUT_VIA_TOOL_RULE),'关掉之后规则还在（逃生门是假的）');
 // 别的固定行为不许跟着一起消失（只摘这一条）
 assert.ok(/Do the work with tools/.test(system),'关掉逃生门把别的固定行为也带走了');
 assert.ok(toolNames.includes('send_message'),'逃生门只该改提示词，工具本身仍要在（模型自己想用也能用）');
 process.stdout.write(`     关掉后 system 里还有 send_message 字样：${system.includes('send_message')}\n`);
 process.stdout.write(`     关掉后别的固定行为仍在：${/Do the work with tools/.test(system)}\n`);
});

await host.stopAll();

process.stdout.write('\n');
if(fail.length){
 process.stdout.write(`send_message 验收测试：${fail.length} 条红\n`);
 for(const row of fail)process.stdout.write(`  ✘ ${row}\n`);
 process.exit(1);
}
process.stdout.write('shen2 send_message tests: OK（六条验收：真排队/写错通道/owner 兜底/提示词/逃生门/老工具）\n');
