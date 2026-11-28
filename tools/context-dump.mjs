import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {childEnv} from './_test-env.mjs';

/**
 * 把**真实发出的一次请求上下文**原样导出来（人工审提示词用）。
 *
 * 为什么要有它：想知道"它到底看到了什么"，光读代码是不够的——
 * 系统提示是拼出来的、工具 schema 是注册出来的、还有 MCP 注入的那一大坨。
 * 这里起一个假模型服务端，把第一发请求的 body **整个**存下来，不加工、不截断。
 *
 * 用法：
 *   node tools/context-dump.mjs                     # 只打印摘要
 *   node tools/context-dump.mjs --out ctx.json      # 导出完整 body
 *   node tools/context-dump.mjs --say "你好" --out ctx.json
 */
const here=dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
const flag=(name,fallback)=>{const i=args.indexOf(name);return i>=0&&args[i+1]?args[i+1]:fallback;};
const out=flag('--out','');
const say=flag('--say','你好');

const home=mkdtempSync(join(tmpdir(),'shen-ctx-'));
const captured=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 try{captured.push(JSON.parse(body));}catch{}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'x',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'x',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;
const cli=join(here,'..','bin','shen.mjs');
const env=childEnv({SHEN_HOME:home,NO_COLOR:'1'});

// 登记模型（纯本地）
await new Promise(done=>{
 const child=spawn(process.execPath,[cli,'model','add','main','--url',baseURL,'--name','mock','--key','sk-test'],
  {cwd:process.cwd(),env,stdio:'ignore'});
 child.on('close',done);
});
// 真跑一轮，把请求抓下来
await new Promise(done=>{
 const child=spawn(process.execPath,[cli],{cwd:process.cwd(),env,stdio:['pipe','ignore','ignore'],windowsHide:true});
 child.on('close',done);
 child.stdin.end(`${say}\n/exit\n`);
});
await new Promise(r=>server.close(r));

if(!captured.length){console.error('没抓到任何请求');process.exit(1);}
const body=captured[0];

// ── 摘要（大件只报体积，不刷屏）────────────────────────────────────────────
const textOf=block=>typeof block==='string'?block:(Array.isArray(block)?block.map(b=>b.text||'').join(''):'');
const messages=body.messages||[];
console.log(`抓到的请求数：${captured.length}（导出第一发）`);
console.log(`模型：${body.model||'（没写）'}`);
console.log(`消息 ${messages.length} 条：`);
for(const [index,message] of messages.entries()){
 const text=textOf(message.content);
 console.log(`  [${index}] ${String(message.role).padEnd(10)} ${text.length} 字`);
}
const tools=body.tools||[];
console.log(`工具 ${tools.length} 个，schema 合计 ${JSON.stringify(tools).length} 字`);
if(out){
 writeFileSync(out,JSON.stringify(body,null,2),'utf8');
 console.log(`完整 body 已写到：${out}`);
}else{
 console.log('（加 --out 文件名 可以把完整 body 导出来）');
}
