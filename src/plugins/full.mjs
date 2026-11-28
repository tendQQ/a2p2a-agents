/**
 * 丙档：插件的**最高权限**接口 —— `api.full`。
 *
 * 为什么有这个文件（用户口径 2026-11-13，原话）：
 *   「插件接口留着，别人自己写崩是他们的责任」
 * 也就是说：**不再用窄接口替插件作者做决定**。窄接口（`api.core` 里的 dispatchEntry /
 * cancelEntry / answerEntry）继续留着，谁只用窄的就还是窄的；想要全部能力，取 `api.full`。
 *
 * 这一档给到的东西（就是"丙"的定义）：
 *   ① `knowledge`：整份脑库（读写条目 / 工作区 / 任务 / 触发器 / 技能，任意表都摸得到）
 *   ② `config`   ：`~/.shen2/config.json` 读、合并写、整份写、删键
 *   ③ `persona`  ：`~/.shen2/persona/` 读、写、重置
 *   ④ `plugins`  ：装/卸别的插件（enable / disable / reload / 查状态）——由宿主编织
 *   ⑤ `shell`    ：直接跑命令（PowerShell，和 run_command 同一条语义）
 *      `fs`       ：任意路径读写（**没有沙箱**，这是丙档的意思，不是疏忽）
 *
 * 底线（与窄接口一致的两条，不许破）：
 *   · 失败要**如实说**：返回 `{ok:false,error}` 或抛，绝不假装成功；
 *   · 窄接口保持原样：`api.core.dispatchEntry` 这类一个都不动，现有 8 个插件照旧能跑。
 *
 * 静态检查提醒（tools/narrow-entries-test.mjs ③a/③b）：那里断言的是
 * `coreSnapshot` 里没有 `knowledge`、插件代码里不调 `core.knowledge.*`。
 * 本文件是**另一条路**（`api.full.knowledge`），所以那些断言依然成立——
 * 窄的仍然窄，宽的这次是明确开出来的第三档，不是偷偷把窄的改宽。
 */
import {resolveCoreSettings} from '../config.mjs';
import {t} from '../i18n.mjs';
import {
 readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync,
 readdirSync, statSync, rmSync, copyFileSync, renameSync,
} from 'node:fs';
import {execFile} from 'node:child_process';
import {join, dirname, resolve as resolvePath} from 'node:path';

/**
 * 建一个插件的丙档接口。
 *
 * @param {object} options
 * @param {string} options.pluginId  谁在用（报错里点名，出事能查到人）
 * @param {string} options.home      ~/.shen2（人格目录、配置路径的根）
 * @param {()=>object} options.core  `api.core` 的那个活口（kernel/提交/三个窄入口都还在）
 * @param {()=>object|null} options.knowledge  脑库的活口（宿主起来时可能还没打开）
 * @param {object|null} options.configProvider `{path,load,save,write}`，由 bin/shen.mjs 注入
 * @param {()=>object} options.log   日志
 * @param {object|null} options.plugins  宿主自己织进来的插件管理（list/state/enable/disable/reload）
 */
export function createFullApi({
 pluginId='?', home='', core=()=>({}), knowledge=()=>null, configProvider=null, plugins=null,
 log=()=>{},
}={}){
 const {shellTimeoutMs,shellMaxBufferBytes,maxFileReadBytes}=resolveCoreSettings('pluginFull',home);
 const say=(level,message)=>{try{log(level,`[${pluginId}·full] ${message}`);}catch{}};
 const needKnowledge=()=>{
  const store=knowledge();
  if(!store)throw new Error(t('plugins.full.need-knowledge.knowledge-base-available-until'));
  return store;
 };
 const expand=value=>{
  const text=String(value??'');
  if(!text)return text;
  return home?resolvePath(text.replace(/^~(?=$|[\\/])/,home)):text;
 };

 /** ⑤-a 跑命令：PowerShell，和 `run_command` 同一条路。返回 {ok,code,stdout,stderr}。 */
 function shell(command,options={}){
  const text=String(command??'').trim();
  if(!text)return Promise.resolve({ok:false,code:null,stdout:'',stderr:'命令是空的',command:''});
  const cwd=options.cwd?expand(options.cwd):(home||process.cwd());
  const timeoutMs=Number(options.timeoutMs)>0?Number(options.timeoutMs):shellTimeoutMs;
  if(process.platform!=='win32'){
   return new Promise(done=>{
    execFile('/bin/sh',['-c',text],{cwd,timeout:timeoutMs,maxBuffer:shellMaxBufferBytes,encoding:'utf8'},
     (error,stdout,stderr)=>{
      const row={ok:!error,code:error?.code??0,stdout:String(stdout??''),stderr:String(stderr??''),
       command:text,cwd,timeoutMs,shell:'sh'};
      if(error?.killed)row.timedOut=true;
      if(error&&!row.timedOut)row.error=String(error.message||error);
      say(row.ok?'info':'warn',`shell ${row.ok?'OK':'failed'} (code=${row.code}): ${text.slice(0,80)}`);
      done(row);
     });
   });
  }
  const exe=options.shell==='cmd'?'cmd.exe':'powershell.exe';
  const args=options.shell==='cmd'?['/d','/s','/c',text]:['-NoProfile','-NonInteractive','-Command',text];
  return new Promise(done=>{
   execFile(exe,args,{cwd,timeout:timeoutMs,maxBuffer:shellMaxBufferBytes,windowsHide:true,encoding:'utf8'},
    (error,stdout,stderr)=>{
     const row={ok:!error,code:error?.code??0,stdout:String(stdout??''),stderr:String(stderr??''),
      command:text,cwd,timeoutMs,shell:options.shell==='cmd'?'cmd':'powershell'};
     if(error?.killed)row.timedOut=true;
     if(error&&!row.timedOut)row.error=String(error.message||error);
     say(row.ok?'info':'warn',`shell ${row.ok?'OK':'失败'}（code=${row.code}）：${text.slice(0,80)}`);
     done(row);
    });
  });
 }

 /** ⑤-b 任意路径的文件操作（**没有沙箱**：丙档本来就是这个意思）。 */
 const fsApi={
  home:()=>home,
  resolve:value=>expand(value),
  exists:path=>existsSync(expand(path)),
  stat(path){
   const target=expand(path);
   if(!existsSync(target))return null;
   const info=statSync(target);
   return {path:target,size:info.size,isFile:info.isFile(),isDirectory:info.isDirectory(),
    mtime:info.mtime.toISOString(),mode:info.mode};
  },
  read(path,{encoding='utf8'}={}){
   const target=expand(path);
   const size=statSync(target).size;
   if(size>maxFileReadBytes)throw new Error(t('plugins.full.read.file-too-large-size', {size: `${size}`, FILE_LIMIT_BYTES: `${maxFileReadBytes}`, target: `${target}`}));
   return readFileSync(target,encoding);
  },
  readJson(path){return JSON.parse(fsApi.read(path));},
  write(path,data){
   const target=expand(path);
   mkdirSync(dirname(target),{recursive:true});
   writeFileSync(target,data);
   return {written:true,path:target,bytes:Buffer.byteLength(String(data))};
  },
  writeJson(path,value){
   return fsApi.write(path,`${JSON.stringify(value,null,1)}\n`);
  },
  append(path,data){
   const target=expand(path);
   mkdirSync(dirname(target),{recursive:true});
   appendFileSync(target,data);
   return {appended:true,path:target,bytes:Buffer.byteLength(String(data))};
  },
  list(path='.'){
   const target=expand(path);
   return readdirSync(target,{withFileTypes:true}).map(entry=>({
    name:entry.name,isDirectory:entry.isDirectory(),
    bytes:(()=>{try{return statSync(join(target,entry.name)).size;}catch{return 0;}})(),
   }));
  },
  mkdir(path){const target=expand(path);mkdirSync(target,{recursive:true});return {created:true,path:target};},
  remove(path,{recursive=true}={}){
   const target=expand(path);
   rmSync(target,{recursive,force:true});
   return {removed:true,path:target};
  },
  copy(from,to){const a=expand(from),b=expand(to);mkdirSync(dirname(b),{recursive:true});copyFileSync(a,b);return {copied:true,from:a,to:b};},
  move(from,to){const a=expand(from),b=expand(to);mkdirSync(dirname(b),{recursive:true});renameSync(a,b);return {moved:true,from:a,to:b};},
 };

 /** ③ 人格（~/.shen2/persona/）：走脑库那套实现，不另写一份。 */
 const personaApi={
  dir:()=>needKnowledge().personaDir,
  files:()=>needKnowledge().personaFiles(),
  list:()=>needKnowledge().personaFiles().map(row=>row.name),
  read:name=>needKnowledge().readPersona(String(name)),
  write:(name,text)=>needKnowledge().writePersona(String(name),String(text??'')),
  reset:name=>needKnowledge().resetPersona(String(name)),
  revision:()=>needKnowledge().personaRevision(),
 };

 /** ② 配置（~/.shen2/config.json）：读 / 合并写 / 整份写 / 删键。 */
 const configApi={
  path:()=>{
   if(configProvider?.path)return typeof configProvider.path==='function'?configProvider.path():configProvider.path;
   return join(home,'config.json');
  },
  get(key){
   const all=configApi.all();
   return key===undefined?all:all[String(key)];
  },
  all(){
   if(!configProvider?.load)throw new Error(t('plugins.full.all.configuration-access-unavailable-host'));
   return configProvider.load();
  },
  set(patch){
   if(!configProvider?.save)throw new Error(t('plugins.full.set.configuration-merge-writes-unavailable'));
   const row=configProvider.save(patch||{});
   say('info',`改了配置：${Object.keys(patch||{}).join('、')}`);
   return {saved:true,config:row};
  },
  unset(keys){
   const list=(Array.isArray(keys)?keys:[keys]).map(String).filter(Boolean);
   if(!list.length)return {saved:false,reason:'没给要删的键'};
   const current=configApi.all();
   for(const key of list)delete current[key];
   if(configProvider?.write)configProvider.write(current);
   else if(configProvider?.save)configProvider.save(current);
   else throw new Error(t('plugins.full.unset.full-configuration-writes-unavailable'));
   say('info',`删了配置键：${list.join('、')}`);
   return {saved:true,removed:list,config:current};
  },
  write(next){
   if(!configProvider?.write)throw new Error(t('plugins.full.unset.full-configuration-writes-unavailable'));
   return {saved:true,config:configProvider.write(next||{})};
  },
 };

 return {
  /** 这一档给自己起个名字：插件作者一看就知道自己在用宽的。 */
  level:'full',
  pluginId,
  home,
  /** ① 整份脑库：读写条目 / 工作区 / 任务 / 触发器 / 技能，`db` 就是 sqlite 句柄。 */
  get knowledge(){return needKnowledge();},
  /** 脑库文件的绝对路径（诊断用；临时 SHEN_HOME 下也照样给真路径）。 */
  dbPath:()=>{
   try{return join(home,'brain','knowledge.db');}catch{return '';}
  },
  persona:personaApi,
  config:configApi,
  shell,
  /** `exec` 是 `shell` 的别名：语义完全一样，别写两套。 */
  exec:shell,
  fs:fsApi,
  /** ④ 别的插件（宿主织进来的；没织进来就如实说没有，不给空对象假装能用）。 */
  plugins:plugins||{
   list(){throw new Error(t('plugins.full.list.host-does-provide-plugin'));},
  },
  /** `api.core` 的同一份活口：kernel / submit / 三个窄入口都还在。 */
  get core(){return core()||{};},
  log:(level,message)=>say(level||'info',message),
 };
}
