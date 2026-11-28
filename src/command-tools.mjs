import {resolveCoreSettings} from './config.mjs';
import {t} from './i18n.mjs';
import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {snapshotTree,snapshotWarning} from './tree-snapshot.mjs';

const MAX_OUTPUT=200_000;
/** 最多捕获多少（用来落盘给"分页读取"）：再长就不留了，避免把内存吃爆。 */

/**
 * 杀掉进程后等它真正退出的宽限期。
 * `taskkill` 也可能失败（权限、进程卡在内核里），所以不能无限等——
 * 超时和取消都必须有兜底结算，否则工具主体永远不返回，
 * 而 DSH 的取消是"等工具停稳"的，等于取消没生效。
 */
const KILL_GRACE_MS=3_000;

/** 快照失败就当没拍：绝不让"拍快照"把命令本身搞失败（r59）。 */
async function safeSnapshot(dir,settings){
 try{return await snapshotTree(dir,{maxFiles:settings.snapshotMaxFiles,maxDepth:settings.snapshotMaxDepth});}catch{return null;}
}

/**
 * 命令执行完之后再拍一次，比对出"命令没提过却被删/大幅缩小"的文件。
 * 前后任意一次快照被截断（文件太多）就放弃比较：宁可这次不报警告，也不能让每条命令都慢几秒。
 */
async function snapshotWarningFor({before,cwd,command,settings}){
 if(!before||before.truncated)return null;
 const after=await safeSnapshot(cwd,settings);
 if(!after||after.truncated)return null;
 try{return snapshotWarning({before,after,command});}catch{return null;}
}
/** 警告压成一行，塞进 output 尾部（只读 output 的调用方也看得见）。 */
function snapshotLine(warning){
 return t('command-tools.snapshot-line.file-snapshot-warning-arg1', {arg1: `${warning.lines.join('；')}`});
}
/** 有警告就把它接到 output 尾部，没有就原样返回。 */
function snapshotLineOf(warning,output){
 return warning?`${String(output==null?'':output)}\n${snapshotLine(warning)}`:output;
}

/**
 * 不可逆操作清单：命中时必须先由用户在对话里明确同意，模型把 confirmed 置 true 才能执行。
 * 这是"文字确认"，不是弹窗——微信等入口同样可用。
 */
const IRREVERSIBLE=[
 [/\brm\s+(-[a-z]*[rf][a-z]*\s+)+/i,t('command-tools.irreversible.delete-files-directories')],
 [/\b(del|erase)\s+\/f|\bdel\s+\/[a-z]*s/i,t('command-tools.irreversible.force-deletion')],
 [/\bformat\s+[a-z]:/i,t('command-tools.irreversible.format-disk')],
 [/\b(mkfs|diskpart)\b/i,t('command-tools.irreversible.disk-operation')],
 [/\bshutdown\b|\brestart-computer\b/i,t('command-tools.irreversible.shut-down-restart')],
 [/\breg\s+delete\b/i,t('command-tools.irreversible.delete-registry-key')],
 [/remove-item\b[^\n]*-recurse/i,t('command-tools.irreversible.recursive-deletion')],
 [/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+--force)/i,t('command-tools.irreversible.irreversible-git-operation')],
 [/\b(drop|truncate)\s+(table|database)\b/i,t('command-tools.irreversible.delete-database-objects')],
 [/\bnpm\s+publish\b|\btwine\s+upload\b|\bgh\s+release\s+create\b/i,t('command-tools.irreversible.publish-externally')],
];
export function irreversibleReason(command){
 for(const [re,why] of IRREVERSIBLE)if(re.test(String(command)))return why;
 return '';
}

/**
 * 纯等待命令**不再拦**（口径 2026-10-30）：工具只负责执行并回结果，
 * "别 sleep、别轮询后端"这种纪律写在人格里（knowledge.mjs），不塞进工具返回。
 */

function shellCandidates(command){
 // Windows 上用 PowerShell（用户明确要 Windows 能力），其它平台用 /bin/sh。
 if(process.platform!=='win32')return [{file:'/bin/sh',args:['-c',command]}];
 // 默认就把编码设好，不然中文输出会乱码（用户踩过：shell 输出乱码）
 const wrapped='[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);'
  +'$OutputEncoding=[System.Text.UTF8Encoding]::new($false);'
  +'$env:PYTHONIOENCODING=\'utf-8\';'
  +'try{$OutputEncoding=[System.Text.Encoding]::UTF8}catch{};'
  +command;
 const args=['-NoProfile','-NonInteractive','-Command'];
 return [{file:process.env.SHEN_SHELL||'pwsh',args,command:wrapped},
  {file:'powershell.exe',args,command:wrapped}];
}

function runOnce({file,args,command:wrapped},command,cwd,timeoutMs,signal,env,settings=resolveCoreSettings('command')){
 const finalCommand=wrapped||command;
 return new Promise(resolve=>{
  // 已经取消了就别再起进程（DSH 也会在分发前拦一次，这里是双保险）
  if(signal?.aborted)return resolve({code:130,output:t('command-tools.run-once.canceled-before-execution'),cancelled:true,truncated:false});
  const child=spawn(file,[...args,finalCommand],{cwd,windowsHide:true,env});
  const decoder=new StringDecoder('utf8');
  let output='',truncated=false,timedOut=false,cancelled=false,finished=false;
  let outputFile='';
  let timer=null,grace=null;

  /**
   * 杀掉**整棵进程树**。
   * 只杀 shell 本身不够：命令里再起的子进程（构建、npm、python、长驻服务）
   * 会活下来变孤儿，继续占着文件句柄和端口。
   */
  const killTree=()=>{
   try{
    if(process.platform==='win32'&&child.pid)spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
    else child.kill('SIGKILL');
   }catch{}
  };
  const decorate=()=>{
   let text=output.length>MAX_OUTPUT?output.slice(0,MAX_OUTPUT):output;
   if(output.length>MAX_OUTPUT){
    truncated=true;
    // ★ 完整输出落盘：以前超过上限就**永久丢失**，模型只能拿到一小段（用户口径 2026-10-17：
    //   "分页读取与完整输出引用，不再只给命令尾部"）。现在给文件 + 分页读取的 read 工具。
    try{
     outputFile=join(settings.tempDir||tmpdir(),`shen-cmd-${randomUUID().slice(0,8)}.log`);
     writeFileSync(outputFile,output,'utf8');
    }catch{outputFile='';}
    const total=output.length>=settings.maxCaptureChars?`≥${settings.maxCaptureChars}`:String(output.length);
    text+=t('command-tools.decorate.output-truncated-first-max', {MAX_OUTPUT: `${MAX_OUTPUT}`, total: `${total}`})+
     (outputFile?t('command-tools.decorate.full-output-saved-output-file', {outputFile: `${outputFile}`}):t('command-tools.decorate.could-save-full-output'))+']';
   }
   if(cancelled)text+=t('command-tools.decorate.canceled-process-tree-was');
   else if(timedOut)text+=t('command-tools.decorate.timed-out-after-timeout-ms', {timeoutMs: `${timeoutMs}`});
   return text;
  };
  const finish=value=>{
   if(finished)return;
   finished=true;
   if(timer)clearTimeout(timer);
   if(grace)clearTimeout(grace);
   try{signal?.removeEventListener('abort',onAbort);}catch{}
   resolve(value);
  };
  const collect=chunk=>{
   if(output.length>=settings.maxCaptureChars){truncated=true;return;}
   output+=decoder.write(chunk);
   if(output.length>settings.maxCaptureChars){output=output.slice(0,settings.maxCaptureChars);truncated=true;}
  };
  child.stdout.on('data',collect);child.stderr.on('data',collect);

  timer=setTimeout(()=>{
   timedOut=true;
   killTree();
   grace=setTimeout(()=>finish({code:124,output:decorate(),cancelled:false,timedOut:true,truncated,outputFile}),KILL_GRACE_MS);
  },timeoutMs);

  /**
   * ★ 取消：后端任务被 task_cancel、用户按 Ctrl+C、或前端回合被打断。
   *
   * DSH 的取消是**协作式**的：它给工具主体一个 `exec.signal`，然后**等它停稳**
   * （见 dsh-tools 的 ToolDefinition 契约）。原来这里压根不看 signal，
   * 于是一旦命令在跑，取消就只是"标记了一下"——那条命令会一直跑到自己的
   * 超时上限（默认 120 秒，最长 600 秒）。用户点的"取消"等于没点。
   * 现在一收到 abort 就把进程树杀掉并立刻结算。
   */
  const onAbort=()=>{
   if(cancelled)return;
   cancelled=true;
   killTree();
   grace=setTimeout(()=>finish({code:130,output:decorate(),cancelled:true,timedOut:false,truncated,outputFile}),KILL_GRACE_MS);
  };
  if(signal){
   if(signal.aborted)onAbort();
   else signal.addEventListener('abort',onAbort,{once:true});
  }

  child.on('error',error=>{
   if(error?.code==='ENOENT'){finish({retry:true});return;}
   finish({code:1,output:String(error?.message||error)});
  });
  child.on('close',code=>{
   output+=decoder.end();
   finish({code:cancelled?130:(timedOut?124:(code??1)),output:decorate(),cancelled,timedOut,truncated,outputFile});
  });
 });
}

/** 执行一条 shell 命令（Windows 为 PowerShell，已设好 UTF-8），返回结果。 */
export async function runShellCommand(command,cwd,timeoutMs,signal,env,settings=resolveCoreSettings('command')){
 if(signal?.aborted)return {code:130,output:t('command-tools.run-once.canceled-before-execution'),cancelled:true};
 for(const candidate of shellCandidates(command)){
  if(signal?.aborted)return {code:130,output:t('command-tools.run-once.canceled-before-execution'),cancelled:true};
  const result=await runOnce(candidate,command,cwd,timeoutMs,signal,env,settings);
  if(result?.cancelled)return result;
  if(!result?.retry)return result;
 }
 return {code:127,output:t('command-tools.run-shell-command.no-usable-shell-found')};
}

export function commandTools({cwd,depth,home}){
 const settings=resolveCoreSettings('command',home);
 const {defaultTimeoutMs,maxTimeoutMs,outputTailChars:OUTPUT_TAIL_CHARS}=settings;
 return [{
  name:'run_command',
  description:`Run a shell command in the workspace; irreversible ops need user confirmation, then confirmed=true. timeoutMs 1-${maxTimeoutMs/1000}s, default ${Math.min(defaultTimeoutMs,maxTimeoutMs)/1000}.`,
  parameters:{type:'object',properties:{command:{type:'string'},confirmed:{type:'boolean'},timeoutMs:{type:'integer'}},required:['command']},
  output:{schema:{},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  isConcurrencySafe:()=>false,
  async execute(args,exec){
   const command=String(args.command||'').trim();
   if(!command)throw new Error(t('command-tools.execute.command-cannot-empty'));
   const reason=irreversibleReason(command);
   if(reason&&args.confirmed!==true){
    return {blocked:true,reason,instruct:`Explain this command (${reason}) and its impact to the user first. Only retry with confirmed=true after they agree.`};
   }
   const limit=Math.max(1000,Math.min(maxTimeoutMs,Number(args.timeoutMs)||defaultTimeoutMs));
   /**
    * ★ r59：命令是写前版本校验（src/version-guard.mjs）管不到的**绕过口** ——
    *   一条命令就能删文件、截断文件，全程不经过任何工具。
    *   这里**不拦命令**（命令本来就可能大改文件），只在执行前后各拍一次轻量树快照
    *   （相对路径 + size + mtime，不含内容 hash），把"它没提过的文件被删/大幅缩小"报出来。
    */
   const before=await safeSnapshot(cwd,settings);
   const result=await runShellCommand(command,cwd,limit,exec?.signal,depth===undefined?undefined:{...process.env,DEPTH:String(depth)},settings);
   const warning=await snapshotWarningFor({before,cwd,command,settings});
   // 取消不是"失败"：如实回报，别让模型以为命令失败了去重试
   if(result.cancelled){
    return {cancelled:true,exitCode:130,output:snapshotLineOf(warning,result.output),
     note:[t('command-tools.execute.canceled-process-tree-stopped'),...(warning?[snapshotLine(warning)]:[])].join(' '),
     ...(warning?{warnings:warning.lines}:{})};
   }
   // ★ 这里只把**尾部** 20000 字符给模型（工具结果不能无限长），但必须说出来：
   //   以前 20000~200000 字符之间的输出会被**静默**切掉，模型以为那就是全部；
   //   而 decorate 里那句"这里只显示前 200000 字符"也不对（模型拿到的其实是尾部）。
   const full=String(result.output||'');
   const shown=full.length>OUTPUT_TAIL_CHARS?full.slice(-OUTPUT_TAIL_CHARS):full;
   const notes=[];
   if(full.length>OUTPUT_TAIL_CHARS){
    notes.push(t('command-tools.execute.output-was-truncated-last', {OUTPUT_TAIL_CHARS: `${OUTPUT_TAIL_CHARS}`, arg2: `${full.length}`})
     +t('command-tools.execute.redirect-output-file-full'));
   }
   if(result.outputFile)notes.push(t('command-tools.execute.full-output-output-file-page'));
   if(result.truncated&&!result.outputFile)notes.push(t('command-tools.execute.output-was-too-long'));
   if(result.timedOut)notes.push(t('command-tools.execute.terminated-after-timeout'));
   if(warning)notes.push(snapshotLine(warning));
   return {exitCode:result.code,timedOut:result.timedOut,output:snapshotLineOf(warning,shown),
    ...(result.outputFile?{outputFile:result.outputFile}:{}),
    ...(warning?{warnings:warning.lines}:{}),
    ...(notes.length?{note:notes.join(' ')}:{})};
  },
 }];
}
