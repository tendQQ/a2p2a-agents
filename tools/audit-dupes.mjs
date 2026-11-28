import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * 审计：找出**没用的导入**和**重复定义**。
 * 起因：前端工具清单被抄了两份（bin 一份、清单脚本一份），加工具时漏掉一处；
 * 用户要求"重复的去掉，不只是这边加的"——所以全项目扫，不靠眼看。
 */
const roots=['src','tools'].map(dir=>join(process.cwd(),dir));
const files=[];
for(const root of roots){
 for(const name of readdirSync(root))if(name.endsWith('.mjs'))files.push(join(root,name));
}
files.push(join(process.cwd(),'bin','shen.mjs'));

const unused=[];
for(const file of files){
 const code=readFileSync(file,'utf8');
 // 收集导入的名字
 const names=[];
 for(const match of code.matchAll(/^\s*import\s*\{([^}]+)\}\s*from/gm)){
  for(const raw of match[1].split(',')){
   const name=raw.trim().split(/\s+as\s+/).pop().trim();
   if(name)names.push(name);
  }
 }
 if(!names.length)continue;
 // 去掉所有 import 语句后再数出现次数
 const body=code.replace(/^\s*import\s+(?!\()[^;]*?\bfrom\s*['"][^'"]+['"]\s*;?/gm,'');
 const dead=names.filter(name=>{
  const re=new RegExp(`\\b${name.replace(/[$]/g,'\\$')}\\b`);
  return !re.test(body);
 });
 if(dead.length)unused.push([file.replace(process.cwd(),''),dead]);
}

// 重复定义：同一个函数名在多个文件里被定义（真正的重复实现）
const definitions=new Map();
for(const file of files){
 const code=readFileSync(file,'utf8');
 for(const match of code.matchAll(/export\s+function\s+([A-Za-z_][A-Za-z0-9_]*)/g)){
  const list=definitions.get(match[1])||[];
  list.push(file.replace(process.cwd(),''));
  definitions.set(match[1],list);
 }
}
const duplicated=[...definitions].filter(([,list])=>new Set(list).size>1);

console.log('=== 没用的导入 ===');
if(!unused.length)console.log('  （无）');
for(const [file,list] of unused)console.log(`  ${file}: ${list.join(', ')}`);

console.log('\n=== 同名导出函数出现在多个文件（潜在重复实现） ===');
if(!duplicated.length)console.log('  （无）');
for(const [name,list] of duplicated)console.log(`  ${name}: ${[...new Set(list)].join('  ')}`);

// 作为测试：发现死导入或同名重复实现就失败。
// 起因是前端工具清单被抄了两份（bin 一份、清单脚本一份），加工具时漏掉一处 —— 这类
// "同一个东西两个真相"必须让机器拦住，不能靠人记得。
if(unused.length||duplicated.length){
 console.error(`\n✖ 发现 ${unused.length} 处死导入、${duplicated.length} 处同名重复实现，请清理`);
 process.exit(1);
}
console.log('\nshen audit-dupes tests: OK（没有死导入，没有同名重复实现）');
