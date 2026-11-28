import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-clibe-home-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-clibe-ws-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-clibe-root-'));

const calls=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const parsed=JSON.parse(body);calls.push(parsed);
 const isBackend=body.includes('You are the backend of');
 const hasTool=(parsed.messages||[]).some(m=>m.role==='tool');
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 if(isBackend){
  if(!hasTool){
   send({id:'b1',choices:[{index:0,delta:{role:'assistant',content:'收到目标，我来做。'},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'bt1',type:'function',function:{name:'finish_task',arguments:JSON.stringify({summary:'总结已写完',resultPath:'deliverables/报告.md',missing:''})}}]},finish_reason:null}]});
   send({id:'b1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:30,completion_tokens:6}});
  }else{
   send({id:'b2',choices:[{index:0,delta:{role:'assistant',content:'干完了。'},finish_reason:null}]});
   send({id:'b2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:4}});
  }
 }else{
  // 前端：自己决定把活派给后端 —— 不是靠斜杠命令
  if(!hasTool){
   send({id:'f1',choices:[{index:0,delta:{role:'assistant',content:'好，我把这活派给后端。'},finish_reason:null}]});
   send({id:'f1',choices:[{index:0,delta:{tool_calls:[{index:0,id:'ft1',type:'function',function:{name:'task_dispatch',arguments:JSON.stringify({workspace:'demo',goal:'写一份报告'})}}]},finish_reason:null}]});
   send({id:'f1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}],usage:{prompt_tokens:80,completion_tokens:12}});
  }else{
   send({id:'f2',choices:[{index:0,delta:{role:'assistant',content:'已经派给后端了，做完我告诉你。'},finish_reason:null}]});
   send({id:'f2',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:8}});
  }
 }
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey}=await import('../src/models.mjs');
const reg=addModel(home,{id:'main',baseURL,model:'mock'});
saveKey(home,reg.items[0].apiKeyEnv,'mock-key');
useModel(home,'main','frontend');
useModel(home,'main','backend');
const {openKnowledge}=await import('../src/knowledge.mjs');
const seed=openKnowledge(home);
seed.addWorkspace({id:'demo',name:'演示',path:wsRoot});
// 种一个**常驻**任务：它必须出现在模型看到的上下文里（任务列表只放常驻）。
// 用户口径：完成的任务当普通上下文、靠压缩遗忘；列表只留常驻。
seed.addTask({workspace:'demo',goal:'常驻的季度报告',resident:true});
seed.close();
// 真把后端要报的交付文件写出来：报不存在的路径会被 finish_task 判成未完成（这是设计）
mkdirSync(join(wsRoot,'deliverables'),{recursive:true});
writeFileSync(join(wsRoot,'deliverables','报告.md'),'交付正文');

function run(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{cwd:workspace,
   env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 // 第一轮：前端模型自己派活，退出前要把后端收尾
 const first=await run('把这活派给 demo 工作区\n/exit\n');
 assert.equal(first.code,0,`${first.err}\n${first.out}`);
 assert.match(first.out,/task_dispatch/,'前端必须真的调用了派活工具');
 assert.match(first.out,/已经派给后端了/,'派完要立刻回话，不让用户等');
 assert.match(first.out,/后端任务 #\d+ done/,'后端完成必须在前端可见');

 // 第二轮：看任务（这个命令保留）
 // 输出口径已从"整坨 JSON"改成紧凑台账（用户报的 B2：全量 JSON 一屏糊脸），
 // 所以断言跟着改：要能看出状态、模型、结果位置，而且是**能用的**（路径不许截断）。
 const second=await run('/tasks\n/exit\n');
 assert.equal(second.code,0,second.err);
 assert.match(second.out,/写一份报告/,'台账要显示任务目标');
 assert.match(second.out,/#\d+\s+done/,'台账要显示状态与编号');
 assert.match(second.out,/·\s*main\s*·|main/,'台账要显示用的哪个模型');
 assert.match(second.out,/结果：.*deliverables.*报告\.md/,'结果位置要给完整路径（切一半就没法用了）');
 assert.match(second.out,/\/tasks <编号>|某一条的全文/,'要告诉用户怎么看单条全文');
 // 单条详情：全文、不截断（#1 是那条常驻的，done 的是 #2）
 // 台账里编号和目标**不在同一行**（`  #3   done · main` / 下一行才是目标），所以从目标行往上找最近的 #编号
 const ledgerLines=second.out.split('\n');
 const goalAt=ledgerLines.findIndex(line=>line.includes('写一份报告'));
 const reportId=(ledgerLines.slice(0,Math.max(goalAt,1)).reverse().find(line=>/#\d+/.test(line))?.match(/#(\d+)/)||[])[1]||'';
 assert.ok(reportId,`台账里要能找到那条任务的编号：${second.out.slice(0,400)}`);
 const detail=await run(`/tasks ${reportId}\n/exit\n`);
 assert.equal(detail.code,0,detail.err);
 assert.match(detail.out,/写一份报告/,`单条详情要带目标全文：${detail.out.slice(-300)}`);
 assert.match(detail.out,/结果位置：.*报告\.md/,'单条详情要带完整结果位置');
 // ★ 端到端验证「任务列表只放常驻任务」（只测 knowledge 层不够，要看模型真正收到什么）：
 //   · 常驻任务必须出现在**系统提示**里
 //   · 没标常驻的任务**不能**出现在系统提示里（它只作为对话上下文存在）
 const systemText=calls.map(call=>JSON.stringify((call.messages||[]).filter(message=>message.role==='system'))).join('\n');
 assert.match(systemText,/Resident tasks/,'常驻任务要进模型看到的上下文');
 assert.match(systemText,/常驻的季度报告/,'常驻任务的目标要能看到');
 assert.ok(!systemText.includes('写一份报告'),'没标常驻的任务不该出现在系统提示里（它只是普通对话上下文）');
 assert.ok(calls.some(c=>JSON.stringify(c).includes('task_dispatch')),'派活必须走工具');
 console.log('shen cli backend e2e: OK');
}finally{
 await new Promise(r=>server.close(r));
}
void existsSync;
