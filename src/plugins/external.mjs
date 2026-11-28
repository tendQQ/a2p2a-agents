/**
 * 外接进程插件运行时：宿主 spawn 一个**任意语言**的进程，用一行一个 JSON 通信。
 * 协议见 docs/PLUGIN.md §4（v1）。
 *
 * 纪律：
 *   · `init` → `ready` 必须回，超时算 broken（不许假装成功）。
 *   · 每次请求带 id，必须用同一 id 回 result；丢了就是错。
 *   · 插件进程炸了只影响它自己，绝不许把深带走。
 *   · 只把**清单里声明过的**环境变量给它，不整包继承宿主环境（密钥不外流）。
 *
 * ★ r62（r61 核验为真）：以前只把 `JSON.parse` 包在 try 里，**处理**在外面。
 *   `null`、`{"type":"ready","tools":{}}` 这种"合法 JSON、错形状"的载荷会让
 *   normalizeDeclaredTools 里的 `rows.map` 直接抛异常，而它是在 `child.stdout.on('data')`
 *   的同步回调里抛的 —— 没有任何地方接得住 → 宿主进程 exit 1（实测）。
 *   一行 `null` 就能把整个深带走，插件隔离的承诺等于没有。
 *
 *   现在：**解析与处理一起**放在协议错误边界内；协议错误 → 标该插件 broken +
 *   拒掉所有在飞请求 + 停掉子进程，异常**绝不外逃**。形状校验也补上了
 *   （消息必须是非 null 普通对象；按 type 校验 tools/commands/event 的形状）。
 */
import {configDefaults} from '../config.mjs';
import {t} from '../i18n.mjs';
import {spawn} from 'node:child_process';
import {join} from 'node:path';

const processDefaults=configDefaults('processPlugins');
/** 一行 JSON 的上限。协议是"一行一个消息"，合法的行不会这么大；
 *  超了要么是插件写错了（没换行），要么是在灌垃圾，再攒下去就是内存泄漏。 */
const MAX_LINE_BYTES=1024*1024;
/** 连续几行不是合法 JSON 就判定协议坏了（正常插件偶尔打一行日志没事，
 *  一直打就是它坏了：继续"宽容跳过"等于让宿主陪它一起空转）。 */
const MAX_BAD_LINES=20;

/** 给错误文案用：把任意值描成一小段可读文字（null / 数组 / 字符串都能看清是什么）。 */
function describe(value){
 if(value===null)return 'null';
 if(Array.isArray(value))return `数组（${value.length} 项）`;
 return typeof value;
}

export class ExternalPlugin{
 constructor({manifest,config,home,readyTimeoutMs=processDefaults.readyTimeoutMs,callTimeoutMs=processDefaults.callTimeoutMs,log=()=>{},onEmit=()=>{},onIncoming=()=>{},onStatus=()=>{}}){
  this.manifest=manifest;
  this.config=config||{};
  this.readyTimeoutMs=readyTimeoutMs;
  this.callTimeoutMs=callTimeoutMs;
  this.home=home;
  this.log=log;
  this.onEmit=onEmit;
  this.onIncoming=onIncoming;
  this.onStatus=onStatus;
  this.child=null;
  this.tools=[];
  this.commands=[];
  this.buffer='';
  this.badLines=0;
  this.seq=1;
  this.pending=new Map();
  this.status='stopped';
  this.lastError='';
 }

 env(){
  const env={...process.env};
  // 只保留声明过的密钥类变量：没声明的 API Key 之类一律不给
  const declared=new Set(this.manifest.permissions?.env||[]);
  for(const key of Object.keys(env)){
   if(/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key)&&!declared.has(key))delete env[key];
  }
  env.SHEN_PLUGIN_ID=this.manifest.id;
  env.SHEN_PLUGIN_DIR=this.manifest.dir;
  env.A2P2A_HOME=env.SHEN_HOME=this.home;
  // ★ 协议规定是 UTF-8。但 Python 在 Windows 上默认按本地代码页（cp936）读 stdin，
  //   于是"中国ab"会被它数成 5 个字——不是插件的错，是宿主没把编码钉死。
  env.PYTHONIOENCODING='utf-8';
  env.PYTHONUTF8='1';
  return env;
 }

 async start(){
  const {manifest}=this;
  this.status='starting';
  const isScript=/\.(cmd|bat)$/i.test(manifest.command);
  const child=spawn(manifest.command,manifest.args,{
   cwd:manifest.cwd||manifest.dir,
   env:this.env(),
   stdio:['pipe','pipe','pipe'],
   windowsHide:true,
   shell:isScript,
  });
  this.child=child;
  child.stdin.on('error',error=>{
   if(this.status==='stopped'||this.status==='broken')return;
   this.noteBroken(`Plugin stdin failed: ${error.message}`);
   this.failAll(this.lastError);
   try{child.kill();}catch{}
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>this.feed(chunk));
  child.stderr.setEncoding('utf8');
  child.stderr.on('data',chunk=>{
   const text=String(chunk).trim();
   if(text)this.log('warn',`[${manifest.id}] ${text.slice(0,400)}`);
  });
  child.on('error',error=>{
   this.noteBroken(`插件进程起不来：${error.message}`);
   this.failAll(this.lastError);
  });
  child.on('exit',code=>{
   if(this.status==='stopped')return;
   // ★ 第一个原因胜出：超时/起不来那种**说得清**的错，不许被随后的"进程退出"盖掉
   //   （否则用户看到的永远是"code null"，查不出到底为什么）。
   this.noteBroken(`插件进程退出（code ${code}）`);
   this.failAll(this.lastError);
  });
  this.send({type:'init',plugin:manifest.id,config:this.config,home:this.home,dir:manifest.dir});
  await this.waitReady();
  this.status='ready';
  return this;
 }

 waitReady(){
  const started=Date.now();
  return new Promise((resolve,reject)=>{
   const tick=setInterval(()=>{
    if(this.status==='ready'){clearInterval(tick);resolve();}
    else if(this.status==='broken'){clearInterval(tick);reject(new Error(this.lastError||t('plugins.external.tick.plugin-startup-failed')));}
    else if(Date.now()-started>this.readyTimeoutMs){
     clearInterval(tick);
     this.status='broken';
     this.lastError=`插件 ${this.readyTimeoutMs/1000} 秒内没有回 ready`;
     try{this.child?.kill();}catch{}
     reject(new Error(this.lastError));
    }
   },20);
   tick.unref?.();
  });
 }

 /**
  * stdout 分片 → 一行行消息。
  * 这个函数**是**协议边界：它自己绝不抛（它在 data 回调里，抛出去就没人接了）。
  */
 feed(chunk){
  if(this.status==='broken')return;      // 已经判定坏了：后续输出一律不理
  this.buffer+=String(chunk??'');
  let index;
  while((index=this.buffer.indexOf('\n'))>=0){
   const line=this.buffer.slice(0,index).trim();
   this.buffer=this.buffer.slice(index+1);
   if(!line)continue;
   this.consume(line);
   if(this.status==='broken')return;     // 这一行把它判坏了：别再处理剩下的
  }
  if(this.buffer.length>MAX_LINE_BYTES){
   // 超长且没有换行：不是合法的"一行一个 JSON"，再攒下去就是内存泄漏
   this.breakProtocol(`单行超过 ${MAX_LINE_BYTES} 字节还没换行（协议要求一行一个 JSON）`);
  }
 }

 /** 解析 + 处理**一起**在协议错误边界内：任何一步抛错都只算这个插件坏了。 */
 consume(line){
  let message;
  try{
   message=JSON.parse(line);
  }catch(error){
   // 语法坏的行还是"宽容跳过"：真实插件偶尔往 stdout 打一行日志很常见，
   // 为此把一个能干活的插件打死不值得。但连续 MAX_BAD_LINES 行就不是噪音了。
   this.badLines+=1;
   this.log('warn',`[${this.manifest.id}] 不是合法 JSON 的一行：${line.slice(0,200)}`);
   if(this.badLines>=MAX_BAD_LINES){
    this.breakProtocol(`连续 ${this.badLines} 行都不是合法 JSON（协议要求一行一个 JSON）`);
   }
   return;
  }
  this.badLines=0;
  try{
   this.handle(message);
  }catch(error){
   // ★ 这里才是 r62 修的那条：形状校验/处理逻辑抛的错**必须**落在这个边界里。
   this.breakProtocol(String(error?.message||error));
  }
 }

 handle(message){
  if(message===null||typeof message!=='object'||Array.isArray(message)){
   throw new Error(`协议错误：消息必须是非 null 的 JSON 对象，收到 ${describe(message)}`);
  }
  const type=message.type;
  if(typeof type!=='string'||!type.trim()){
   throw new Error(`协议错误：消息缺少 type（收到 ${JSON.stringify(message).slice(0,120)}）`);
  }
  if(type==='ready'){
   // 形状校验：tools/commands 必须（缺省或）是数组，且每一项是普通对象。
   // 以前 `tools:{}` 会一路走到 rows.map 才炸，那时候已经在宿主里了。
   const tools=message.tools===undefined||message.tools===null?[]:message.tools;
   if(!Array.isArray(tools))throw new Error(`协议错误：ready.tools 必须是数组，收到 ${describe(tools)}`);
   const badTool=tools.find(row=>!row||typeof row!=='object'||Array.isArray(row));
   if(badTool!==undefined)throw new Error(`协议错误：ready.tools 里有不是对象的项（${describe(badTool)}）`);
   const commands=message.commands===undefined||message.commands===null?[]:message.commands;
   if(!Array.isArray(commands))throw new Error(`协议错误：ready.commands 必须是数组，收到 ${describe(commands)}`);
   const badCommand=commands.find(row=>!row||typeof row!=='object'||Array.isArray(row));
   if(badCommand!==undefined)throw new Error(`协议错误：ready.commands 里有不是对象的项（${describe(badCommand)}）`);
   this.tools=normalizeDeclaredTools(this.manifest,tools);
   this.commands=commands.map(row=>({
    name:String(row.name||''),description:String(row.description||''),usage:String(row.usage||''),
   })).filter(row=>row.name);
   this.status='ready';
   return;
  }
  if(type==='result'){
   if(message.id===undefined||message.id===null)throw new Error('协议错误：result 没带 id');
   const waiting=this.pending.get(message.id);
   if(!waiting)return;                       // 迟到的/重复的结果：丢掉，不算协议错
   this.pending.delete(message.id);
   clearTimeout(waiting.timer);
   if(message.ok===false)waiting.reject(new Error(String(message.error||t('plugins.external.plugin-reported-error-without'))));
   else waiting.resolve(message.result);
   return;
  }
  if(type==='emit'){
   const event=message.event;
   if(event!==undefined&&(event===null||typeof event!=='object'||Array.isArray(event))){
    throw new Error(`协议错误：emit.event 必须是对象，收到 ${describe(event)}`);
   }
   this.onEmit(event||{});
   return;
  }
  if(type==='incoming'){
   this.onIncoming({channel:message.channel||this.manifest.id,sender:message.sender,text:message.text,media:message.media});
   return;
  }
  if(type==='log'){this.log(message.level||'info',`[${this.manifest.id}] ${String(message.message||'').slice(0,400)}`);return;}
  // 没见过的类型：老宿主遇到新插件的扩展类型时不该互相打死，记一句就过。
  this.log('warn',`[${this.manifest.id}] 收到没见过的消息类型：${String(type).slice(0,60)}`);
 }

 /**
  * 协议错误：**只影响这个插件**。
  *   ① 标 broken（第一个原因胜出，后到的"进程退出"不许盖掉真因）；
  *   ② 拒掉所有在飞请求（否则 callTool 要挂到 300 秒超时）；
  *   ③ 停掉子进程（它说的话我们已经理解不了，继续跑只会继续灌垃圾）。
  */
 breakProtocol(reason){
  // 文案去重：handle() 抛出来的错自己已经带"协议错误："前缀，别叠两遍。
  const text=String(reason??'').trim()||'（没给原因）';
  const detail=/^协议错误/.test(text)?text:`协议错误：${text}`;
  this.noteBroken(detail);
  this.noteBroken(detail);
  const child=this.child;
  this.child=null;
  this.buffer='';
  try{child?.stdin?.destroy?.();}catch{}
  try{if(child&&!child.killed)child.kill();}catch{}
  this.failAll(this.lastError);
  this.log('warn',`[${this.manifest.id}] ${detail}；已停掉这个插件（其它插件不受影响）`);
  return this.lastError;
 }

 failAll(reason){
  for(const [,waiting] of this.pending){
   clearTimeout(waiting.timer);
   waiting.reject(new Error(reason));
  }
  this.pending.clear();
  this.onStatus({state:'broken',detail:reason});
 }

 /** 记一次失败：**第一个原因胜出**（后面的"进程退出"不许顶掉真正的原因）。 */
 noteBroken(reason){
  const first=this.status!=='broken'||!this.lastError;
  this.status='broken';
  if(first)this.lastError=reason;
  return this.lastError;
 }

 request(payload,{timeout=this.callTimeoutMs}={}){
  if(this.status!=='ready')return Promise.reject(new Error(t('plugins.external.plugin-arg1-unavailable-arg2', {arg1: `${this.manifest.id}`, arg2: `${this.status}`, arg3: `${this.lastError?`：${this.lastError}`:''}`})));
  const id=this.seq++;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{
    this.pending.delete(id);
    reject(new Error(t('plugins.external.timer.plugin-arg1-handling-arg2', {arg1: `${this.manifest.id}`, arg2: `${payload.type}`, arg3: `${Math.round(timeout/1000)}`})));
   },timeout);
   timer.unref?.();
   this.pending.set(id,{resolve,reject,timer});
   this.send({...payload,id});
  });
 }

 send(message){
  const child=this.child;
  if(!child||child.killed||!child.stdin.writable)return false;
  try{child.stdin.write(`${JSON.stringify({v:1,...message})}\n`);return true;}
  catch(error){this.log('warn',`[${this.manifest.id}] 写不进去：${error.message}`);return false;}
 }

 callTool(tool,args){return this.request({type:'tool',tool,args});}
 callCommand(command,args){return this.request({type:'command',command,args});}
 notify(event){
  // Notification is best-effort; never build an unbounded queue for a stalled plugin.
  if(this.status!=='ready'||this.child?.stdin.writableNeedDrain)return false;
  return this.send({type:'event',event});
 }
 outgoing({channel,to,text}){this.send({type:'outgoing',channel,to,text});}

 async stop(){
  const child=this.child;
  this.status='stopped';
  if(!child)return;
  try{this.send({type:'shutdown'});}catch{}
  await new Promise(resolve=>setTimeout(resolve,300));
  try{if(!child.killed)child.kill();}catch{}
  // ★ 主动停止**不是崩溃**：先把回调摘掉，再拒掉在飞的请求。
  //   原来这里会把状态写成 broken —— 于是"我关掉它"和"它炸了"看起来一模一样。
  this.onStatus=()=>{};
  this.failAll('插件已停止');
  this.child=null;
 }
}

/** 把清单/握手声明的工具规范化成宿主内部记录。 */
export function normalizeDeclaredTools(manifest,rows){
 return (rows||[]).map(row=>({
  name:String(row.name||''),
  description:String(row.description||''),
  parameters:row.parameters||{},
  required:Array.isArray(row.required)?row.required.map(String):[],
  scope:['frontend','backend','both'].includes(row.scope)?row.scope:manifest.scope,
  handler:row.handler||row.name,
 })).filter(row=>row.name);
}

export function externalPluginPath(dir,entry){return join(dir,entry||'');}
export {MAX_LINE_BYTES,MAX_BAD_LINES};
