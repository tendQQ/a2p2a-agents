import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {childEnv} from './_test-env.mjs';

/**
 * `/new` 必须**真的开新会话**。
 *
 * 用户实测：`/new` 只打印一句「用 `node bin/shen.mjs new` 重启即可开始新会话」——
 * 根本不干活。而他当时正因为旧会话起不来卡着，等于让他去重启一个起不来的东西。
 * 而且 `/help` 里**根本没有 `/new`**（其他命令都在），所以它还是个隐形命令。
 *
 * 这里验三件事：
 *   ① `/new` 之后 config 里的 sessionId 真的换了
 *   ② 新会话**不带**旧会话的历史（不然就不叫新会话）
 *   ③ 旧会话的日志还在磁盘上（用户的历史不能被新会话搞掉）
 *   ④ `/help` 里能看见 `/new`
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-slashnew-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-slashnew-ws-'));
process.env.SHEN_HOME=home;
const {saveConfig,HOME}=await import('../src/config.mjs');
assert.equal(HOME,home,'必须用临时目录');
const {saveKey}=await import('../src/models.mjs');

const calls=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 try{calls.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'r',choices:[{index:0,delta:{role:'assistant',content:'好的。'},finish_reason:null}]});
 send({id:'r',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:5}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
saveKey(HOME,'SHEN_API_KEY','k');
saveConfig({baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'mock'});

function run(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{cwd:workspace,
   env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'k',NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}
const sessionIdOf=()=>JSON.parse(readFileSync(join(home,'config.json'),'utf8')).sessionId;
const userTexts=body=>(body.messages||[]).filter(m=>m.role==='user')
 .map(m=>typeof m.content==='string'?m.content:(m.content||[]).map(b=>b.text||'').join(''));

try{
 // ---------- 先跑一轮，落下一个"旧会话" ----------
 const first=await run('我叫测试用户\n/exit\n');
 assert.equal(first.code,0,first.err);
 const oldSession=sessionIdOf();
 assert.match(oldSession,/^shen-/,'应当有一个会话 id');

 // ---------- `/help` 里必须能看到 /new ----------
 const help=await run('/help\n/exit\n');
 assert.match(help.out,/\/new/,'/help 必须列出 /new（原来是隐形的）');
 console.log('  ① /help 里能看到 /new ✔');

 // ---------- 核心：/new 真的换会话，且不带旧历史 ----------
 const before=calls.length;
 const second=await run('我叫测试用户\n/new\n我叫什么来着？\n/exit\n');
 assert.equal(second.code,0,`${second.err}\n${second.out}`);
 assert.match(second.out,/已开新会话/,'/new 要真的开新会话，不能只打印"去重启"');

 const newSession=sessionIdOf();
 assert.notEqual(newSession,oldSession,`/new 之后 sessionId 必须换掉（还是 ${newSession}）`);
 console.log(`  ② sessionId 换了：${oldSession} → ${newSession} ✔`);

 // 新会话的那次请求不能带旧历史（"我叫测试用户"不该出现在里面）
 const afterNew=calls.slice(before);
 assert.ok(afterNew.length>0,'新会话必须真的发过请求');
 const lastUser=userTexts(afterNew.at(-1));
 assert.deepEqual(lastUser,['我叫什么来着？'],
  `新会话不该带着旧会话的历史，实际 user 消息：${JSON.stringify(lastUser)}`);
 console.log('  ③ 新会话不带旧历史 ✔');

 // ---------- 旧会话的日志不能被搞掉 ----------
 const sessionsRoot=join(home,'sessions');
 const logs=[];
 for(const slug of readdirSync(sessionsRoot)){
  for(const id of readdirSync(join(sessionsRoot,slug))){
   if(existsSync(join(sessionsRoot,slug,id,'session.v4.jsonl')))logs.push(id);
  }
 }
 assert.ok(logs.includes(oldSession),`旧会话 ${oldSession} 的日志必须还在，实际有：${logs.join(', ')}`);
 assert.ok(logs.includes(newSession),'新会话也该落了日志');
 console.log(`  ④ 旧日志留着（磁盘上有 ${logs.length} 个会话）✔`);

 console.log('shen slash-new tests: OK（/new 真的开新会话，旧日志不丢，/help 能看见）');
}finally{
 await new Promise(resolve=>server.close(resolve));
}
