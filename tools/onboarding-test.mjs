import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {addModel,useModel,saveKey,loadRegistry,listModels} from '../src/models.mjs';
import {childEnv} from './_test-env.mjs';

/**
 * 引导必须在「该出现的时候」出现。
 * 起因：原来只要有任意一个模型配了密钥就跳过引导 —— 如果当前用的那个没配，就既没引导又用不了。
 */
const here=dirname(fileURLToPath(import.meta.url));

const model=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'s',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'.s',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>model.listen(0,'127.0.0.1',r));
const fakeURL=`http://127.0.0.1:${model.address().port}/v1`;

function shen(home,args,input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   // ★ 干净环境（B1）：本机 SHEN_API_KEY 会让引导被跳过，测出来的"配置齐了"是假的
   cwd:here,env:childEnv({SHEN_HOME:home,SHEN_FORCE_WIZARD:'1',NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 // ① 前端模型没密钥、但另一个模型有密钥时，引导必须出现
 const homeA=mkdtempSync(join(tmpdir(),'shen-onb-a-'));
 const regA=addModel(homeA,{id:'configured',baseURL:fakeURL,model:'m-ok'});
 addModel(homeA,{id:'current',baseURL:fakeURL,model:'m-current'});
 saveKey(homeA,regA.items[0].apiKeyEnv,'sk-only-other-12345678');
 useModel(homeA,'current','frontend');
 useModel(homeA,'configured','backend');
 assert.equal(loadRegistry(homeA).frontend,'current');
 assert.equal(listModels(homeA).items.length,2);

 const runA=await shen(homeA,[],`s\ns\n${fakeURL}\nm-current\nsk-now-set-12345678\ns\ns\n/exit\n`);
 assert.equal(runA.code,0,`${runA.err}\n${runA.out}`);
 assert.match(runA.out,/还没有可用的密钥|第一次使用/,'当前模型没密钥时引导必须出现');
 assert.match(runA.out,/API Key/);
 // 配的是 current 那个，不是新建一个
 const afterA=loadRegistry(homeA);
 assert.deepEqual(afterA.items.map(item=>item.id).sort(),['configured','current'],'不该多出第三个模型');
 assert.equal(afterA.frontend,'current','不该把前端模型改掉');

 // ② shen setup：已经配好了也能重跑引导
 const runB=await shen(homeA,['setup'],`s\ns\n${fakeURL}\nm-current-v2\nsk-replaced-87654321\n`);
 assert.equal(runB.code,0,`${runB.err}\n${runB.out}`);
 assert.match(runB.out,/重新配置当前模型|接口地址/,'setup 必须真的重跑引导');
 assert.equal(listModels(homeA).items.find(item=>item.id==='current').model,'m-current-v2','setup 必须真的改掉模型名');

 // ③ 已经配好之后，正常启动不该再问
 const runC=await shen(homeA,[],'/exit\n');
 assert.equal(runC.code,0,runC.err);
 assert.ok(!/第一次使用|还没有可用的密钥/.test(runC.out),'配置齐了就不该再进引导');
 assert.ok(!/先这样用/.test(runC.out),'上手提示只在第一次给');

 // ④ 全空时仍然是完整的第一次引导
 const homeB=mkdtempSync(join(tmpdir(),'shen-onb-b-'));
 const runD=await shen(homeB,[],`s\ns\n${fakeURL}\nfresh-model\nsk-fresh-12345678\ns\ns\n/exit\n`);
 assert.equal(runD.code,0,runD.err);
 assert.match(runD.out,/第一次使用/);
 assert.match(runD.out,/先这样用/);
 assert.equal(loadRegistry(homeB).frontend,'main');

 console.log('shen onboarding tests: OK');
}finally{
 await new Promise(r=>model.close(r));
}
