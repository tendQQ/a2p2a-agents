import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const fixture=mkdtempSync(join(tmpdir(),'a2p2a-setup-v020-'));
const cli=join(import.meta.dirname,'..','bin','shen.mjs');
let requests=0;
const server=createServer(async(req,res)=>{
 requests++;
 assert.equal(req.url,'/v1/chat/completions');
 assert.equal(req.headers.authorization,'Bearer offline-test-key');
 let body='';for await(const chunk of req)body+=chunk;
 assert.equal(JSON.parse(body).model,'wizard-fixture');
 res.setHeader('content-type','application/json');
 res.end('{"choices":[{"message":{"role":"assistant","content":"ok"}}]}');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/v1`;
const heads=['[1/5] Channel plugins','[2/5] Feature plugins','[3/5] Model endpoint','[4/5] Frontend model','[5/5] Backend model'];
async function run(name,args,input,{force=true}={}){
 const home=join(fixture,name,'.a2p2a');mkdirSync(home,{recursive:true});
 // Avoid the default port and prevent printing a reusable token in evidence.
 if(name==='skip')writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins:{'ui-web':{enabled:false}}}));
 const result=await new Promise((resolve,reject)=>{
  const env=childEnv({HOME:fixture,USERPROFILE:fixture,A2P2A_HOME:home,SHEN_LANG:'en',NO_COLOR:'1',...(force?{SHEN_FORCE_WIZARD:'1'}:{})});
  const child=spawn(process.execPath,[cli,...args],{cwd:fixture,env,windowsHide:true,timeout:60000});
  let out='',err='';child.stdout.setEncoding('utf8').on('data',s=>out+=s);child.stderr.setEncoding('utf8').on('data',s=>err+=s);
  child.once('error',reject);child.stdin.on('error',()=>{});child.stdin.end(input);child.once('close',code=>resolve({out,err,code}));
 });
 console.log(`> A2P2A_HOME=${home} a2p2a ${args.join(' ')} [${name}]`);
 process.stdout.write(result.out);process.stdout.write(result.err);console.log(`[exit ${result.code}]`);
 if(force){
  assert.equal(result.code,0);
  let offset=-1;
  for(const heading of heads){const i=result.out.indexOf(heading);assert.ok(i>offset,heading);offset=i;}
  assert.doesNotMatch(result.out,/offline-test-key/);
 }
 return {...result,home};
}
try{
 const full=await run('full',['setup'],`\n\ns\n${url}\nwizard-fixture\noffline-test-key\n\n\n`);
 assert.match(full.out,/Testing connection.*(?:OK|successful)/i);
 assert.equal(requests,1);
 assert.ok(existsSync(join(full.home,'credentials.json')));
 const skip=await run('skip',['--cli'],'s\ns\ns\ns\ns\n/status\n/exit\n');
 assert.match(skip.out,/Local CLI commands remain available/);
 assert.match(skip.out,/"已配置密钥数": 0/);
 assert.ok(!existsSync(join(skip.home,'credentials.json')));
 assert.equal(requests,1);
 const pipe=await run('noninteractive',['--cli'],'/exit\n',{force:false});
 assert.notEqual(pipe.code,0);
 assert.match(pipe.err,/no usable model|no model.*configured/i);
 assert.doesNotMatch(pipe.out,/\[1\/5\]/);
 console.log('PASS: channel → feature → endpoint → frontend → backend; skip keeps local CLI; noninteractive fails clearly.');
}finally{
 await new Promise(resolve=>server.close(resolve));
 rmSync(fixture,{recursive:true,force:true,maxRetries:5});
}
