import {t} from './i18n.mjs';
import {lstatSync, readFileSync, realpathSync} from 'node:fs';
import {resolve, relative, isAbsolute, dirname, parse, sep, join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tool} from './tool-helper.mjs';
import {enqueueApproval} from './approval-queue.mjs';

const exec = promisify(execFile);
const core = new Set(['memory_search','memory_list','memory_get','memory_write','model_list',
 'workspace_list','task_list','task_get','task_answer','task_cancel','task_steer','task_dispatch','workspace_add']);
const fileTools = new Set(['read','write','list_files']);
const wechatTools = new Set(['wechat_send','wechat_send_file','wechat_send_image']);
const hostPlugins = new Set(['ui-web','connector-wechat','web-search']);
const safetyPlugins = ['mcp-desktop','desktop-win','browser-cdp','tools-browser'];
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu;

const inside = (root, target) => {
 const delta = relative(root,target);
 return delta === '' || (!isAbsolute(delta) && delta !== '..' && !delta.startsWith('..'+sep));
};
const same = (a,b) => inside(a,b) && inside(b,a);
function clean(raw){
 if(typeof raw !== 'string' || !raw || /[\u0000-\u001f]/u.test(raw)) throw Error('invalid path');
 if(process.platform==='win32'){
  const input=raw.replaceAll('/','\\');
  if(input.startsWith('\\') || (/^[A-Za-z]:/.test(input) && !/^[A-Za-z]:\\/.test(input))) throw Error('ambiguous path');
  const rest=input.replace(/^[A-Za-z]:/, '');
  if(/[<>:"|?*]/.test(rest) || rest.split('\\').some(p=>p!=='.'&&p!=='..'&&(/[. ]$/.test(p)||reserved.test(p)))) throw Error('special path');
 }
 return raw;
}
function verifyExisting(candidate){
 const components=[];
 for(let p=candidate;p!==dirname(p);p=dirname(p)) components.unshift(p);
 for(const p of components){
  let stat;
  try {stat=lstatSync(p);} catch(error){if(error.code==='ENOENT')break;throw error;}
  if(stat.isSymbolicLink() || (!stat.isFile()&&!stat.isDirectory()) || (stat.isFile()&&stat.nlink!==1)) throw Error('link or special file');
  if(!same(realpathSync.native(p),p))throw Error('path alias');
 }
}
function readPolicy(home){
 try {return JSON.parse(readFileSync(join(home,'permissions.json'),'utf8').replace(/^\uFEFF/,''));}
 catch(error){if(error.code==='ENOENT')return undefined;throw Error(t('permission-guard.read-policy.permissions-json-unreadable-valid'),{cause:error});}
}

export function loadPermissionGuard({home, requiredGuest=false}={}){
 const p=readPolicy(home);
 if(!requiredGuest && (p===undefined || p?.role==='owner'))return null; // no wrappers, no checks for owner
 if(p?.role!=='guest' || !Array.isArray(p.allowedRoots) || !p.allowedRoots.length ||
   p.fileWrite!=='within-roots-only' || p.shell?.cwd!=='within-roots-only' ||
   !Array.isArray(p.shell.blockedPatterns) || p.shell.blockedPatterns.some(x=>typeof x!=='string'||!x.trim()) ||
   !Array.isArray(p.disabledPlugins) || !p.disabledPlugins.every(x=>typeof x==='string') ||
   typeof p.network?.webSearch!=='boolean'||typeof p.network?.webFetch!=='boolean'||
   !['allow','deny'].includes(p.send?.wechat)||p.send?.email!=='queue'||p.send?.upload!=='queue'||
   typeof p.approvalFile!=='string'||!same(resolve(home,'pending-approval.json'),resolve(clean(p.approvalFile))))
  throw Error(t('permission-guard.load-permission-guard.guest-permissions-missing-invalid'));
 verifyExisting(resolve(home));
 verifyExisting(resolve(home,'permissions.json'));
 const roots = p.allowedRoots.map(root=>{
  if(!isAbsolute(clean(root)))throw Error(t('permission-guard.roots.allowed-roots-must-contain-absolute'));
  const full=resolve(root);
  if(same(full,parse(full).root)||inside(full,resolve(home))||inside(resolve(home),full))throw Error(t('permission-guard.roots.guest-workspace-root-cannot'));
  verifyExisting(full);
  if(!lstatSync(full).isDirectory())throw Error(t('permission-guard.roots.guest-workspace-root-directory'));
  return full;
 });
 const denyPath=()=>Error(t('permission-guard.deny-path.access-denied-only-these', {arg1: `${roots.join('、')}`}));
 const blocked=new Set([...safetyPlugins,...p.disabledPlugins]);
 const approvalFile=resolve(p.approvalFile);
 function scoped(value,cwd=roots[0]){
  try{
   const base=resolve(clean(cwd));
   const candidate=resolve(base,clean(value));
   if(!roots.some(root=>inside(root,base)) || !roots.some(root=>inside(root,candidate)))throw Error('outside');
   verifyExisting(base);
   verifyExisting(candidate);
   return candidate;
  }catch{throw denyPath();}
 }
 function workspacePath(id,knowledge){
  const row=knowledge?.workspace(String(id));
  if(!row)throw Error(t('permission-guard.workspace-path.no-workspace-named-id', {id: `${id}`}));
  return scoped(row.path);
 }
 async function restrictedCommand(args,cwd,signal){
  const safeCwd=scoped(args.cwd??cwd,cwd);
  if(!lstatSync(safeCwd).isDirectory())throw Error(t('permission-guard.restricted-command.cwd-directory'));
  const command=typeof args.command==='string'?args.command.trim():'';
  if(p.shell.blockedPatterns.some(needle=>command.toLowerCase().includes(needle.toLowerCase())))throw Error(t('permission-guard.restricted-command.access-denied-command-matches'));
  if(/^(?:pwd|Get-Location)$/i.test(command))return {code:0,output:safeCwd+'\n'};
  const cd=/^(?:cd|Set-Location)\s+(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s;&|<>]+))$/i.exec(command);
  if(cd){const path=scoped(cd[1]??cd[2]??cd[3],safeCwd);if(!lstatSync(path).isDirectory())throw Error(t('permission-guard.restricted-command.directory'));return {code:0,output:path+'\n',cwd:path,note:'仅验证本次路径；下一次调用请传 cwd。'};}
  // No general shell or user JavaScript. Parse a tiny decimal-expression grammar, then generate fixed Node source.
  const match=/^node\s+-e\s+(["'])console\.log\(([0-9+*/% .-]{1,120})\);?\1$/i.exec(command);
  const expression=match?.[2]?.trim();
  if(!expression || !/^\d{1,12}(?:\.\d{1,12})?(?:\s*[+*/%\-]\s*\d{1,12}(?:\.\d{1,12})?)*$/.test(expression)){
   throw Error(t('permission-guard.restricted-command.guests-cannot-run-arbitrary'));
  }
  const tokens=expression.match(/\d+(?:\.\d+)?|[+*/%\-]/g);
  for(let i=0;i<tokens.length;i+=2)tokens[i]=String(Number(tokens[i]));
  const {stdout,stderr}=await exec(process.execPath,['-e',`console.log(${tokens.join(' ')})`],{
   cwd:safeCwd, shell:false, windowsHide:true, env:{}, timeout:3000, maxBuffer:8192, signal});
  return {code:0,output:stdout+stderr};
 }
 function queue(action,payload){
  const record=enqueueApproval(approvalFile,{action,payload,reason:'访客的非微信外发需要主人审批'});
  return {sent:false,queued:true,id:record.id,message:'已登记待审，主人会看到'};
 }
 function visible(name){
  if(wechatTools.has(name))return p.send.wechat==='allow'&&!blocked.has('connector-wechat');
  if(name==='web_search'||name==='web_search_batch')return p.network.webSearch;
  if(name==='web_fetch'||name==='web_fetch_follow')return p.network.webFetch;
  return core.has(name)||fileTools.has(name)||['run_command','finish_task','allowed_roots','send_message','send_email','upload'].includes(name);
 }
 function guardTool(spec,{cwd:boundCwd=roots[0],knowledge,workspacesRoot=join(roots[0],'workspaces')}={}){
  const name=spec.name;
  if(!visible(name))return null;
  const adapted=name==='run_command'?{description:'Run restricted guest commands: pwd, cd, or node -e with numeric console.log only.',
   parameters:{...spec.parameters,properties:{...spec.parameters.properties,cwd:{type:'string'}}}}:{};
  return {...spec,...adapted,async execute(input,context){
   const cwd=scoped(boundCwd);
   const args={...input};
   if(fileTools.has(name))args.path=scoped(args.path??(name==='list_files'?'.':undefined),cwd);
   if(name==='allowed_roots')return {roots,读:roots,写:roots};
   if(name==='run_command')return restrictedCommand(args,cwd,context?.signal);
   if(name==='workspace_add'){
    if(typeof args.id!=='string'||!/^[\w\p{Script=Han}-]{1,64}$/u.test(args.id))throw Error(t('permission-guard.execute.workspace-ids-can-use'));
    args.path=scoped(args.path||join(workspacesRoot,args.id),cwd);
   }
   if(name==='task_dispatch')workspacePath(args.workspace,knowledge);
   if(['task_answer','task_steer'].includes(name)){
    const row=knowledge?.task(Number(args.id));
    if(row)workspacePath(row.workspace,knowledge);
   }
   if(name==='finish_task'&&args.resultPath)args.resultPath=scoped(args.resultPath,cwd);
   if(name==='wechat_send_file'||name==='wechat_send_image')args.path=scoped(args.path,cwd);
   if(name==='send_message'){
    if(args.channel!=='wechat'){
     if(typeof args.channel!=='string'||!args.channel.trim()||typeof args.text!=='string'||!args.text.trim())throw Error(t('permission-guard.execute.sending-requires-channel-message'));
     return queue(args.channel==='email'?'email':`send:${args.channel}`,args);
    }
    if(!visible('wechat_send'))throw Error(t('permission-guard.execute.access-denied-we-chat-sending'));
   }
   if(name==='send_email')return queue('email',args);
   if(name==='upload')return queue('upload',{...args,path:scoped(args.path,cwd)});
   if(name==='web_search'&&args.engine&&!['bing','ddg','duckduckgo'].includes(String(args.engine).toLowerCase()))throw Error(t('permission-guard.execute.guests-cannot-use-custom'));
   return spec.execute(args,context);
  }};
 }
 return Object.freeze({role:'guest',roots:Object.freeze(roots),approvalFile,scoped,workspacePath,guardTool,
  mayLoadPlugin:row=>row.source==='builtin'&&hostPlugins.has(row.id)&&!blocked.has(row.id)&&!row.manifest?.kinds?.includes('driver'),
  mayStartChannel:id=>id==='wechat'&&visible('wechat_send'),
  tools:()=>[
   tool('send_email','Register an email request for owner approval. Does not send.',{to:{type:'string'},subject:{type:'string'},text:{type:'string'}},['to','text'],()=>{throw Error('guard required');}),
   tool('upload','Register a workspace file upload for owner approval. Does not upload.',{path:{type:'string'},destination:{type:'string'}},['path','destination'],()=>{throw Error('guard required');}),
  ],
 });
}
