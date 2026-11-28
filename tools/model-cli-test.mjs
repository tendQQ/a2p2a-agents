import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-mcli-'));

// 一个能用的假模型 + 一个坏接口
const good=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'application/json'});
 res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'连接成功'}}]}));
});
await new Promise(r=>good.listen(0,'127.0.0.1',r));
const goodURL=`http://127.0.0.1:${good.address().port}/v1`;

function shen(args,{input=''}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   cwd:here,env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 // 空表要给出下一步怎么加
 const empty=await shen(['model']);
 assert.equal(empty.out,'还没有登记任何模型。加一个：\n  a2p2a model add main --url https://api.deepseek.com/v1 --name deepseek-chat --key sk-xxx\n');

 // 参数不全在非交互环境要给出用法（交互环境才逐项问）
 const missing=await shen(['model','add','x','--url',goodURL]);
 assert.match(missing.out,/非交互环境请给全|逐项询问/);

 // 加两个模型（带密钥），且密钥不能出现在任何输出里
 const a=await shen(['model','add','main','--url',goodURL,'--name','good-model','--key','sk-aaaa-11112222']);
 assert.match(a.out,/加好了：main/);
 assert.match(a.out,/密钥：已配置/);
 const b=await shen(['model','add','backup','--url','http://127.0.0.1:1/v1','--name','bad-model','--key','sk-bbbb-33334444']);
 assert.match(b.out,/加好了：backup/);

 const list=await shen(['model']);
 assert.match(list.out,/main/);
 assert.match(list.out,/backup/);
 assert.ok(!list.out.includes('sk-aaaa-11112222'),'列表绝不能回显密钥');
 assert.ok(!list.out.includes('sk-bbbb-33334444'),'列表绝不能回显密钥');
 assert.match(list.out,/前端用：main/);
 assert.match(list.out,/后端用：main/);

 // 密钥落在凭据文件里，不在模型表里
 const modelsRaw=readFileSync(join(home,'models.json'),'utf8');
 assert.ok(!modelsRaw.includes('sk-aaaa-11112222'),'模型表绝不能有密钥');
 const credRaw=readFileSync(join(home,'credentials.json'),'utf8');
 assert.ok(credRaw.includes('sk-aaaa-11112222'),'密钥应写进凭据文件');

 // 测连通：好的通、坏的报清楚原因
 const okTest=await shen(['model','test','main']);
 assert.match(okTest.out,/✔ 通了/);
 const badTest=await shen(['model','test','backup']);
 assert.match(badTest.out,/✖ 不通/);
 assert.match(badTest.out,/HTTP|错误|ECONNREFUSED|fetch failed/,'失败必须说清原因');

 // 换前端模型
 const use=await shen(['model','use','backup','--role','frontend']);
 assert.match(use.out,/前端现在用：backup/);
 const after=await shen(['model']);
 assert.match(after.out,/前端用：backup/);

 // 改模型
 const upd=await shen(['model','update','backup','--name','renamed','--url',goodURL]);
 assert.match(upd.out,/已更新 backup/);
 assert.match(upd.out,/renamed/);
 const retest=await shen(['model','test','backup']);
 assert.match(retest.out,/✔ 通了/,'改完接口后应该能通');

 // 删到只剩一个必须拒绝（错误消息走 stderr，退出码非 0）
 const del=await shen(['model','remove','main']);
 assert.match(del.out,/已删除 main/);
 assert.equal(del.code,0);
 const last=await shen(['model','remove','backup']);
 assert.equal(last.code,1,'删到空必须失败');
 assert.match(last.out+last.err,/至少要留一个/);

 // 真实目录不能被碰
 assert.ok(!existsSync(join(process.env.USERPROFILE||'', '.shen'))||!readFileSync(join(home,'models.json'),'utf8').includes(process.env.USERPROFILE),'测试必须用临时目录');
 console.log('shen model cli tests: OK');
}finally{
 await new Promise(r=>good.close(r));
}
