import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/**
 * 一步步问着配置：加模型（逐项问）、删模型（列编号让选）。
 * 用一条命令 + 后续行作为答案来驱动；走的是和真终端同一套代码。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-inter-'));

function shen(args,input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   cwd:here,env:childEnv({SHEN_HOME:home,SHEN_FORCE_WIZARD:'1',NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 // ① 逐项问着加第一个模型：id → 接口 → 模型名 → 密钥 → 思考强度 → 备注
 const add1=await shen(['model','add'],'first\nhttps://api.example.com/v1\ngpt-like\nsk-first-11112222\nlow\n日常对话，快\n');
 assert.equal(add1.code,0,`${add1.err}\n${add1.out}`);
 assert.match(add1.out,/模型 id/,`必须逐项问，实际：${add1.out}`);
 assert.match(add1.out,/接口地址/);
 assert.match(add1.out,/模型名称/);
 assert.match(add1.out,/API Key/);
 assert.match(add1.out,/思考强度/,'思考强度也要逐项问');
 assert.match(add1.out,/备注/);
 assert.match(add1.out,/加好了：first/);
 assert.match(add1.out,/思考强度：low/);
 assert.match(add1.out,/备注：日常对话，快/,'带空格的备注必须完整保留（引号问题也要能处理）');
 assert.ok(!add1.out.includes('sk-first-11112222'),'密钥不能回显');

 // ② 再加一个不同名不同接口的（引号包裹的备注；思考强度留空=上游默认）
 const add2=await shen(['model','add'],'second\nhttps://api.example.com/v1\ngpt-hard\nsk-second-33334444\n\n"难问题，慢但准"\n');
 assert.equal(add2.code,0,add2.err);
 assert.match(add2.out,/加好了：second/);
 assert.match(add2.out,/难问题，慢但准/);
 assert.ok(!/备注："难问题/.test(add2.out),'引号不能被当成备注内容');

 // ③ 删模型：不给 id 时要列编号让选，并要确认
 const del=await shen(['model','remove'],'1\nyes\n');
 assert.equal(del.code,0,`${del.err}\n${del.out}`);
 assert.match(del.out,/1\. first/,'必须列出编号供选择');
 assert.match(del.out,/2\. second/);
 assert.match(del.out,/确认|删掉/,'删之前要确认');
 assert.match(del.out,/已删除 first/);
 assert.match(del.out,/剩下：second/);

 // ④ 命令行一次给全仍然可用（脚本用）——先补一个，好让后面能测取消
 const oneShot=await shen(['model','add','third','--url','https://api.example.com/v1','--name','m3','--key','sk-third-55556666','--note','脚本用']);
 assert.equal(oneShot.code,0,oneShot.err);
 assert.match(oneShot.out,/加好了：third/);
 assert.match(oneShot.out,/备注：脚本用/);

 // ⑤ 取消删除：不输 yes 就什么都不删
 const cancel=await shen(['model','remove'],'1\n\n');
 assert.equal(cancel.code,0,`${cancel.err}\n${cancel.out}`);
 assert.match(cancel.out,/已取消/);
 const check=await shen(['model']);
 assert.match(check.out,/second/,'取消后原有模型必须还在');

 // ⑥ 删到只剩一个必须拦住（错误走去 stderr，退出码非 0）
 const delSecond=await shen(['model','remove'],'1\nyes\n');
 assert.match(delSecond.out,/已删除/);
 const last=await shen(['model','remove'],'1\nyes\n');
 assert.notEqual(last.code,0,'删到空必须失败');
 assert.match(last.out+last.err,/至少要留一个/);
 const still=await shen(['model']);
 assert.match(still.out,/third|second/,'拦住之后必须还有模型');

 console.log('shen interactive model tests: OK');
}finally{
 // 临时目录由系统回收
}
