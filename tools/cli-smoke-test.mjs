import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

/**
 * 把所有命令行分支扫一遍，专门抓「某条罕用路径里变量未定义」这类崩溃。
 * 起因：首次运行向导里引用了作用域外的 config，真崩过一次。
 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-smoke-'));

function shen(args,{input='',env={}}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
   // ★ 干净环境（B1）：本机 shell 的 SHEN_API_KEY 等不能带进临时 home，否则"未配置"的用例全废
   cwd:here,env:childEnv({NO_COLOR:'1',SHEN_HOME:home,...env}),
   stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}

const cases=[
 {name:'--version',args:['--version'],code:0},
 {name:'--help',args:['--help'],code:0},
 {name:'help',args:['help'],code:0},
 {name:'config',args:['config'],code:0},
 {name:'model 空表',args:['model'],code:0},
 {name:'model list',args:['model','list'],code:0},
 {name:'model --help',args:['model','--help'],code:0},
 {name:'model 未知子命令',args:['model','随便'],code:0},
 {name:'model add 缺参数',args:['model','add','x'],code:0},
 {name:'model remove 无参',args:['model','remove'],code:0},
 {name:'model use 无参',args:['model','use'],code:0},
 {name:'model test 没有模型',args:['model','test'],code:1},
 {name:'wechat status',args:['wechat','status'],code:0},
 {name:'wechat logout',args:['wechat','logout'],code:0},
 {name:'wechat 未知子命令',args:['wechat','随便'],code:0},
 {name:'未配置时非交互运行',args:[],env:{},input:'你好\n',code:1},
 {name:'未知顶级命令当问题',args:['这是一个问题'],env:{},input:'',code:1},
];

for(const item of cases){
 const result=await shen(item.args,{input:item.input||'',env:item.env||{}});
 const combined=result.out+result.err;
 assert.ok(!/is not defined/.test(combined),`${item.name} 崩了：${combined.slice(-300)}`);
 assert.ok(!/ReferenceError|TypeError: Cannot read/.test(combined),`${item.name} 崩了：${combined.slice(-300)}`);
 assert.equal(result.code,item.code,`${item.name} 退出码应为 ${item.code}，实际 ${result.code}\n${combined.slice(-300)}`);
}
console.log('shen cli smoke tests: OK');
