/**
 * `run_command` 的轻量树快照（r59）：命令**执行前后**各拍一次「相对路径 + size + mtime」。
 *
 * 为什么要有：写前版本校验（src/version-guard.mjs）只守得住 `write` 这条路。
 * 命令是**绕过口**：一条 `node -e`、`npm run build`、`git checkout -- .` 就能把文件
 * 删掉或截断，而且全程不经过任何工具。这里不拦命令（命令本来就可能大改文件），
 * 只让它**可见**：前后差异里若有它没在命令里提到过的文件被删除或大幅缩小，就在返回体里报警告。
 *
 * 三条设计约束（都是"别把工具搞慢/搞崩"）：
 *   ① 不算内容 hash（只 size+mtime）：命令前后各算一遍全树 hash 太慢，用户要的是"看得见"不是"精确"；
 *   ② 跳过 node_modules / .git 这类目录，并且**有文件数上限**：超了就标记 truncated 并放弃比较
 *      （宁可这次不报警告，也不能让每条命令都慢上几秒）；
 *   ③ 绝不因为快照失败让命令失败：快照自己出错就当没拍（返回 null）。
 */
import {configDefaults} from './config.mjs';
import {readdir,stat} from 'node:fs/promises';
import {join,relative} from 'node:path';

/** 默认跳过的目录：这些都是"生成物/依赖/工具自己的状态"，删了也不是内容丢失。 */
export const SNAPSHOT_SKIP_DIRS=new Set([
 'node_modules','.git','.shen','out','dist','build','coverage','__pycache__',
 '.venv','venv','.cache','.next','.nuxt','.turbo','.pytest_cache','.mypy_cache','target',
]);

function skipDirSet(){
 const extra=String(process.env.SHEN_SNAPSHOT_SKIP||'')
  .split(/[,;]+/).map(item=>item.trim().toLowerCase()).filter(Boolean);
 return extra.length?new Set([...SNAPSHOT_SKIP_DIRS,...extra]):SNAPSHOT_SKIP_DIRS;
}

/**
 * 拍一次树快照。
 * @param {string} root 根目录（一般是 run_command 的 cwd）
 * @param {{maxFiles?:number,maxDepth?:number}} [options]
 * @returns {Promise<{root:string,files:Map<string,{size:number,mtimeMs:number}>,count:number,
 *   truncated:boolean,tookMs:number}|null>} 拍不到（目录不存在/读不了）返回 null
 */
const defaults=configDefaults('command');
export async function snapshotTree(root,{maxFiles=defaults.snapshotMaxFiles,maxDepth=defaults.snapshotMaxDepth}={}){
 const startedAt=Date.now();
 const skip=skipDirSet();
 const files=new Map();
 let truncated=false;
 const walk=async(dir,depth)=>{
  if(truncated)return;
  if(depth>maxDepth){truncated=true;return;}
  let entries;
  try{entries=await readdir(dir,{withFileTypes:true});}catch{return;}
  for(const entry of entries){
   if(truncated)return;
   const full=join(dir,entry.name);
   if(entry.isDirectory()){
    if(skip.has(entry.name.toLowerCase()))continue;
    await walk(full,depth+1);
    continue;
   }
   // 符号链接/设备文件不算（跟随链接可能绕到树外，甚至死循环）
   if(!entry.isFile())continue;
   if(files.size>=maxFiles){truncated=true;return;}
   let info=null;
   try{info=await stat(full);}catch{continue;}
   files.set(relative(root,full).replace(/[\\/]+/g,'/'),{size:Number(info.size),mtimeMs:Number(info.mtimeMs)});
  }
 };
 try{
  const rootInfo=await stat(root).catch(()=>null);
  if(!rootInfo||!rootInfo.isDirectory())return null;
  await walk(root,0);
 }catch{return null;}
 return {root,files,count:files.size,truncated,tookMs:Date.now()-startedAt};
}

/**
 * 前后差异：删掉的、**大幅缩小**的（默认缩到一半以下且原来 ≥1KB）、新出现的。
 * 缩小阈值有 1KB 下限：锁文件、日志尾巴这类小文件来回变，报了全是噪音。
 */
export function diffSnapshots(before,after,{shrinkRatio=0.5,minBytes=1024}={}){
 const deleted=[],shrunk=[],added=[];
 if(!before||!after)return {deleted,shrunk,added};
 for(const [rel,info] of before.files){
  const now=after.files.get(rel);
  if(!now){deleted.push({path:rel,size:info.size});continue;}
  if(info.size>=minBytes&&now.size<info.size*shrinkRatio){
   shrunk.push({path:rel,from:info.size,to:now.size});
  }
 }
 for(const rel of after.files.keys())if(!before.files.has(rel))added.push(rel);
 return {deleted,shrunk,added};
}

/**
 * 这条命令有没有"提到"这个文件？提到的就算声明过，不报警告。
 * 判据故意宽松（整条相对路径、或者文件名本身出现在命令里都算）：
 * 这里的目标是"别把模型自己删的文件说成意外"，不是抓它撒谎。
 */
export function declaredIn(command,relPath){
 const text=String(command||'').toLowerCase();
 const rel=String(relPath||'').toLowerCase().replace(/\\/g,'/');
 if(!text||!rel)return false;
 if(text.includes(rel))return true;
 const base=rel.split('/').pop();
 return base.length>=3&&text.includes(base);
}

/**
 * 给模型看的那条警告（没有值得说的就返回 null）。
 * @returns {{lines:string[],deleted:object[],shrunk:object[],addedCount:number}|null}
 */
export function snapshotWarning({before,after,command,limit=5}={}){
 const diff=diffSnapshots(before,after);
 const undeclaredDeleted=diff.deleted.filter(row=>!declaredIn(command,row.path));
 const undeclaredShrunk=diff.shrunk.filter(row=>!declaredIn(command,row.path));
 if(!undeclaredDeleted.length&&!undeclaredShrunk.length)return null;
 const lines=[];
 if(undeclaredDeleted.length){
  lines.push(`${undeclaredDeleted.length} 个文件被删掉，而命令里没提到它们：`
   +undeclaredDeleted.slice(0,limit).map(row=>`${row.path}（${row.size} 字节）`).join('、')
   +(undeclaredDeleted.length>limit?` 等 ${undeclaredDeleted.length} 个`:''));
 }
 if(undeclaredShrunk.length){
  lines.push(`${undeclaredShrunk.length} 个文件大幅变小（不到原来一半）：`
   +undeclaredShrunk.slice(0,limit).map(row=>`${row.path}（${row.from} → ${row.to} 字节）`).join('、')
   +(undeclaredShrunk.length>limit?` 等 ${undeclaredShrunk.length} 个`:''));
 }
 return {lines,deleted:undeclaredDeleted,shrunk:undeclaredShrunk,addedCount:diff.added.length};
}
