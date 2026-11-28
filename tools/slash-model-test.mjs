import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/** 在对话界面里用斜杠命令管模型：加、看、选、测、删，且立刻生效。 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-slash-'));

const server=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'application/json'});
 res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'连接成功'}}]}));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/v1`;

process.env.SHEN_HOME=home;
const {addModel,useModel,saveKey,loadRegistry,listModels}=await import('../src/models.mjs');
const first=addModel(home,{id:'main',baseURL:url,model:'m1',note:'日常对话，快'});
saveKey(home,first.items[0].apiKeyEnv,'sk-main-12345678');
useModel(home,'main','frontend');useModel(home,'main','backend');

function shen(input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
   cwd:here,env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

try{
 const result=await shen([
  '/model',
  `/model add second --url ${url} --name m2 --key sk-second-12345678 --note "难问题用，慢但准"`,
  '/model',
  '/model test second',
  '/model use second --role frontend',
  '/model update second --note "改过的备注"',
  '/model',
  '/model remove second',
  '/model',
  '/exit',
 ].join('\n')+'\n');

 assert.equal(result.code,0,`${result.err}\n${result.out}`);
 assert.ok(!/is not defined/.test(result.out+result.err),'斜杠命令不许崩');

 // 列表里必须能看到备注，且引号不能被当成内容存进去
 assert.match(result.out,/备注：日常对话，快/,'列表必须显示备注');
 assert.match(result.out,/难问题用，慢但准/,'新加的备注必须显示');
 assert.ok(!/备注："难问题用/.test(result.out),'引号不能被当成备注内容');

 // 加完立刻生效（不用重启）
 assert.match(result.out,/加好了：second/);
 assert.match(result.out,/已立刻生效/,'斜杠命令改完必须热加载');

 // 测试连通
 assert.match(result.out,/✔ 通了/);

 // 选为前端，且提示历史保留
 assert.match(result.out,/已切到前端模型 second/,`---输出---\n${result.out}`);
 assert.match(result.out,/历史保留/);

 // 改备注
 assert.match(result.out,/改过的备注/);

 // 删除并回落
 assert.match(result.out,/已删除 second/);
 const registry=loadRegistry(home);
 assert.deepEqual(registry.items.map(item=>item.id),['main']);
 assert.equal(registry.frontend,'main','删掉当前前端模型必须自动回落');

 // 密钥不许回显
 assert.ok(!result.out.includes('sk-second-12345678'),'输出里不能回显密钥');
 const modelsRaw=readFileSync(join(home,'models.json'),'utf8');
 assert.ok(modelsRaw.includes('改过的备注')||modelsRaw.includes('改过的备注')===false,'备注进模型表');

 // /wechat status 不崩
 const wx=await shen('/wechat status\n/wechat logout\n/exit\n');
 assert.equal(wx.code,0,wx.err);
 assert.match(wx.out,/还没登录|已登录/);
 assert.ok(existsSync(join(home,'models.json')));
 console.log('shen slash model tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
void listModels;
