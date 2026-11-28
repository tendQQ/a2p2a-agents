/**
 * 凭据迁移不许吞错（改进清单 #2）。
 *
 * 背景：`src/models.mjs` 里老格式 `{apiKey}` → 新格式 `{version,keys}` 的迁移原来是
 * `try{atomicJson(…)}catch{}`：写盘失败时调用方照样拿到密钥，界面显示"已配置"，
 * 下次打开又变回旧格式 —— 迁不完，也没人知道为什么。
 *
 * 断言：
 *   ① 正常路径照旧能迁移（别把能用的弄坏）；
 *   ② 写盘失败 → `loadKeys()` **抛错**，错误里带文件路径和原因，不假装成功；
 *   ③ 失败时**旧凭据一个字节都没动**（文件还在、内容还是老格式、密钥还在）；
 *   ④ 端到端：CLI 把这句错误**打到终端**（stderr）并以非 0 退出，用户能看见。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,chmodSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {loadKeys,addModel,credentialsPath} from '../src/models.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const LEGACY='sk-legacy-0123456789';
const legacyText=JSON.stringify({apiKey:LEGACY},null,2)+'\n';

/** 造一个"旧格式凭据"的 home。 */
function homeWithLegacyCredentials(){
 const home=mkdtempSync(join(tmpdir(),'shen-cred-'));
 writeFileSync(credentialsPath(home),legacyText,'utf8');
 return home;
}

/**
 * 让写盘失败。
 * Windows：把 credentials.json 设成只读 —— atomicJson 的 rename 覆盖只读文件会被拒（实测 EPERM）。
 * POSIX：把目录设成不可写 —— 临时文件根本建不出来（rename 覆盖只读文件在 POSIX 上是允许的）。
 */
function makeUnwritable(home){
 const file=credentialsPath(home);
 if(process.platform==='win32'){chmodSync(file,0o444);return 'credentials.json 只读（rename 覆盖 → EPERM）';}
 chmodSync(home,0o500);
 return 'home 目录不可写（建临时文件 → EACCES）';
}
function makeWritableAgain(home){
 try{if(process.platform==='win32')chmodSync(credentialsPath(home),0o666);else chmodSync(home,0o700);}catch{}
}

function runCli(home,input){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs')],{
   cwd:here,
   // ★ 干净环境（B1）：本机 SHEN_API_KEY 会让"没密钥"的路径根本走不到
   env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';
  child.stdout.on('data',chunk=>out+=chunk);
  child.stderr.on('data',chunk=>err+=chunk);
  child.on('error',reject);
  child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

const cleanups=[];
try{
 // ① 正常迁移照旧
 const okHome=homeWithLegacyCredentials();
 cleanups.push(()=>rmSync(okHome,{recursive:true,force:true}));
 assert.deepEqual(loadKeys(okHome),{SHEN_API_KEY:LEGACY},'正常路径必须能读到旧密钥');
 const migrated=JSON.parse(readFileSync(credentialsPath(okHome),'utf8'));
 assert.equal(migrated.version,1,'迁移后应该是新格式 version:1');
 assert.deepEqual(migrated.keys,{SHEN_API_KEY:LEGACY},'密钥必须搬进 keys');
 console.log('  ✔ 正常路径：旧格式就地升级成 {version:1,keys:{…}}');

 // ② 写盘失败 → 抛错（不假装成功）
 const badHome=homeWithLegacyCredentials();
 cleanups.push(()=>{makeWritableAgain(badHome);rmSync(badHome,{recursive:true,force:true});});
 const how=makeUnwritable(badHome);
 let firstError=null;
 assert.throws(()=>loadKeys(badHome),error=>{
  firstError=error;
  assert.match(error.message,/凭据迁移失败/,'错误里要说清是"迁移失败"');
  assert.ok(error.message.includes(credentialsPath(badHome)),'错误里要带文件路径');
  return true;
 },'写盘失败必须抛错');
 console.log(`  ✔ 写盘失败会抛错（${how}）：${firstError.message.slice(0,120)}`);

 // ③ 旧凭据没被动过
 assert.ok(existsSync(credentialsPath(badHome)),'失败不能把旧凭据删掉');
 const afterText=readFileSync(credentialsPath(badHome),'utf8');
 assert.equal(afterText,legacyText,'失败时旧文件必须一个字节都没动');
 assert.ok(afterText.includes(LEGACY),'失败时密钥要还在里面');
 console.log('  ✔ 失败时旧凭据原样保留（内容逐字节相同）');

 // 再读一次：还应该抛，而不是"第二次就假装成功"
 assert.throws(()=>loadKeys(badHome),/凭据迁移失败/,'第二次读也必须是同一个错误，不能变成静默成功');

 // ④ 端到端：用户能在终端看见这句话
 const cliHome=mkdtempSync(join(tmpdir(),'shen-cred-cli-'));
 cleanups.push(()=>{makeWritableAgain(cliHome);rmSync(cliHome,{recursive:true,force:true});});
 addModel(cliHome,{id:'main',baseURL:'http://127.0.0.1:9/v1',model:'m',apiKeyEnv:'SHEN_API_KEY'});
 writeFileSync(credentialsPath(cliHome),legacyText,'utf8');
 makeUnwritable(cliHome);
 const cli=await runCli(cliHome,'你好\n');
 const combined=cli.out+cli.err;
 assert.notEqual(cli.code,0,'迁移失败时 CLI 必须非 0 退出（不许当没事）');
 assert.match(combined,/凭据迁移失败/,'终端上必须看得见这句话');
 // 具体落在 stderr 的那一行（stdout 是对话流，不该背错误）
 const line=cli.err.split(/\r?\n/).find(row=>row.includes('凭据迁移失败'))||'';
 assert.ok(line,'「凭据迁移失败」必须打在 stderr 上，而不是混进 stdout');
 assert.match(line,/错误：凭据迁移失败/,'要带"错误："这个前缀，用户才认得出这是失败');
 console.log(`  ✔ CLI 端到端：退出码 ${cli.code}，stderr 有「${line.slice(0,80)}…」`);

 console.log('shen credential migration tests: OK');
}finally{
 for(const undo of cleanups.reverse()){try{undo();}catch{}}
}
