/**
 * 插件共用的两道闸：**工作区边界** + **子进程（取消 / 超时 / 输出截断）**。
 *
 * 为什么放 `src/` 而不是各插件抄一份：
 *   ① 边界规则是安全线（"写文件只落在会话工作区内"），抄四份迟早有一份写歪；
 *   ② `plugins/` 下任何**没有 shen-plugin.json 的子目录**都会被 `discoverPlugins`
 *      记成错误（"没有清单"），往里塞 `plugins/_shared/` 会把 `/plugins doctor` 弄脏。
 *
 * 这套边界是**路径层**的（resolve + 前缀比较），不是沙箱：
 *   工作区里的符号链接指向外面时它挡不住。真要挡得靠内核，不是这里。
 */
import {t} from './i18n.mjs';
import {existsSync, mkdirSync, statSync} from 'node:fs';
import {isAbsolute, dirname, relative, resolve} from 'node:path';
import {spawn} from 'node:child_process';

/** 这一轮的工作区根：后端是 workspace.path（dispatch 传进来的），前端退回 cwd。 */
export function resolveWorkspaceRoot(exec){
 const root=(exec&&(exec.workspace||exec.cwd))||process.cwd();
 return resolve(String(root));
}

/**
 * 把一个用户给的路径钉在工作区里。
 * · 相对路径 → 相对工作区根解析
 * · 绝对路径 → 必须**本来就在**工作区里，否则拒绝（这条是"拒绝越界绝对路径"）
 * · 空 / 只有空白 / 含 \0 → 当场报错，不返回空值糊过去
 */
export function resolveInside(root, value, {label=t('plugin-guard.resolve-inside.path'), mustExist=false, kind=''}={}){
 const text=value==null?'':String(value).trim();
 if(!text)throw new Error(t('plugin-guard.resolve-inside.label-empty-provide-path', {label: `${label}`}));
 if(text.includes('\0'))throw new Error(t('plugin-guard.resolve-inside.label-contains-null-character', {label: `${label}`, arg2: `${JSON.stringify(text)}`}));
 const absolute=isAbsolute(text)?resolve(text):resolve(root,text);
 const rel=relative(root,absolute);
 if(rel==='')throw new Error(t('plugin-guard.resolve-inside.label-points-workspace-root', {label: `${label}`, absolute: `${absolute}`}));
 if(rel.startsWith('..')||isAbsolute(rel)){
  throw new Error(t('plugin-guard.resolve-inside.label-outside-workspace-access', {label: `${label}`, text: `${text}`, absolute: `${absolute}`, root: `${root}`}));
 }
 if(kind==='dir'){
  if(mustExist&&!existsSync(absolute))throw new Error(t('plugin-guard.resolve-inside.directory-found-absolute', {absolute: `${absolute}`}));
  return absolute;
 }
 if(mustExist){
  if(!existsSync(absolute))throw new Error(t('plugin-guard.resolve-inside.file-found-absolute', {absolute: `${absolute}`}));
  let info;
  try{info=statSync(absolute);}catch(error){throw new Error(t('plugin-guard.resolve-inside.cannot-read-path-absolute', {absolute: `${absolute}`, arg2: `${String(error.message||error)}`}));}
  if(!info.isFile())throw new Error(t('plugin-guard.resolve-inside.file-absolute', {absolute: `${absolute}`}));
  if(info.size===0)throw new Error(t('plugin-guard.resolve-inside.file-empty-bytes-absolute', {absolute: `${absolute}`}));
 }
 return absolute;
}

/** 建好输出文件的父目录（工作区内的相对目录），已存在就当没事。 */
export function ensureParent(file){
 mkdirSync(dirname(file),{recursive:true});
}

/** 输出已存在就拒绝（不静默覆盖别人的文件），除非显式 overwrite。 */
export function refuseOverwrite(file,{overwrite=false}={}){
 if(existsSync(file)&&overwrite!==true){
  throw new Error(t('plugin-guard.refuse-overwrite.output-already-exists-was', {file: `${file}`}));
 }
}

/** 文件大小（字节）。 */
export function fileBytes(file){
 try{return statSync(file).size;}catch{return 0;}
}

/** 取消后等进程真正退出的宽限（DSH 的取消在等工具停稳，不能无限等）。 */
const KILL_GRACE_MS=3000;
/** 单个子进程输出上限，超了截断（不许把日志撑爆内存）。 */
const MAX_OUTPUT_BYTES=8*1024*1024;

/**
 * 跑一个子进程：**协作式取消 + 超时 + 输出截断**。
 * 返回 `{code,stdout,stderr,ms,cancelled,timedOut}`，不抛异常（除 spawn 本身失败）。
 * 工具主体必须看 `cancelled/timedOut` 说话，否则取消会被拖到超时才停。
 *
 * 关于"只杀直接子进程"这件事（查过，**不是 bug**，别再改）：
 *   这里的调用方全是**直接 exe**——`code-video` 传 `ffmpeg.exe`、`code-search` 传 ripgrep，
 *   `spawn(exe,args)` 不经过 shell，所以 `child.kill()` 杀掉的就是程序本体，不会留孤儿。
 *   `command-tools.mjs` 那边之所以要 `taskkill /T /F`，是因为它**经过 shell**，
 *   shell 下面还挂着真正的命令。
 *   → 以后若有人往这里传 shell、或传会自己再起子进程的原生程序，才需要补杀进程树。
 */
export function runChild(exe,args,{cwd,signal,timeoutMs=120000,maxBytes=MAX_OUTPUT_BYTES}={}){
 return new Promise((resolvePromise,reject)=>{
  if(signal&&signal.aborted)return resolvePromise({code:null,stdout:'',stderr:'',ms:0,cancelled:true,timedOut:false});
  const started=Date.now();
  let child;
  try{
   child=spawn(exe,args,{cwd,windowsHide:true});
  }catch(error){
   return reject(new Error(t('plugin-guard.run-child.could-start-program-exe', {exe: `${exe}`, arg2: `${String(error.message||error)}`})));
  }
  let stdout='',stderr='',truncated=false,settled=false,timer=null,grace=null,stopped=null;
  const finish=(value)=>{
   if(settled)return;
   settled=true;
   if(timer)clearTimeout(timer);
   if(grace)clearTimeout(grace);
   try{signal&&signal.removeEventListener('abort',onAbort);}catch{}
   resolvePromise({...value,stdout,stderr,ms:Date.now()-started,truncated});
  };
  const kill=(reason)=>{
   if(settled)return;
   stopped=stopped||reason;
   try{child.kill();}catch{}
   if(!grace)grace=setTimeout(()=>finish({code:null,cancelled:reason==='cancel',timedOut:reason==='timeout'}),KILL_GRACE_MS);
  };
  const onAbort=()=>kill('cancel');
  child.stdout.on('data',chunk=>{
   if(stdout.length<maxBytes)stdout+=chunk.toString('utf8');
   else truncated=true;
  });
  child.stderr.on('data',chunk=>{
   if(stderr.length<maxBytes)stderr+=chunk.toString('utf8');
   else truncated=true;
  });
  child.on('error',error=>{
   if(settled)return;
   settled=true;
   if(timer)clearTimeout(timer);
   if(grace)clearTimeout(grace);
   reject(new Error(t('plugin-guard.run-child.could-start-program-exe', {exe: `${exe}`, arg2: `${String(error.message||error)}`})));
  });
  child.on('close',code=>{
   if(stopped)return finish({code:null,cancelled:stopped==='cancel',timedOut:stopped==='timeout'});
   finish({code,cancelled:false,timedOut:false});
  });
  if(timeoutMs>0)timer=setTimeout(()=>kill('timeout'),timeoutMs);
  if(signal){
   if(signal.aborted)onAbort();
   else signal.addEventListener('abort',onAbort,{once:true});
  }
 });
}
