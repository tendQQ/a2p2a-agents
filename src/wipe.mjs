/**
 * 一键清空：从零测试的根本（用户口径 2026-10-17）。
 *
 * 把 `~/.shen2` 里的**全部配置与数据**删掉：config / models / credentials / plugins / mcp /
 * persona / wechat / sessions / brain / workspaces / plugin-data / 各种 .pid、缓存…
 *
 * 安全措施（宁可多问一句，也不许误删）：
 *   · 路径必须是绝对路径、至少有 2 层、且**不能**是盘符根 / 用户主目录 / 当前工作目录；
 *   · 路径必须"看起来像深的数据目录"（有已知的文件/目录 或 是空目录）；
 *   · 真的删之前必须显式确认（CLI 传 --yes，或交互里输 `确认清空`）；
 *   · 删之前列出会删什么、有多少项；删完报实际删了多少。
 */
import {t} from './i18n.mjs';
import {existsSync,readdirSync,rmSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';

/** 深的 home 里已知的东西（用来判断"这确实是个数据目录"）。 */
const KNOWN=['config.json','models.json','credentials.json','plugins.json','mcp.json','mcp-audit.jsonl','persona','wechat','sessions','brain','plugin-data','workspaces','wechat.json'];

/** 导出给启动流程：给一个 home 报"会删什么"（不删）。 */
export function describeWipe(home){
 const target=resolve(home);
 const check=wipeTargetProblem(target);
 if(check)return {ok:false,problem:check,target};
 if(!existsSync(target))return {ok:true,target,exists:false,entries:[]};
 const entries=readdirSync(target).sort();
 return {ok:true,target,exists:true,entries,known:entries.filter(name=>KNOWN.includes(name))};
}

/** 路径安全性检查：返回问题描述；没问题返回 ''。 */
function wipeTargetProblem(target){
 if(!/^[A-Za-z]:[\\/]/.test(target)&&!/^\//.test(target))return t('wipe.wipe-target-problem.absolute-path-target', {target: `${target}`});
 const parts=target.split(/[\\/]+/).filter(Boolean);
 if(parts.length<3)return t('wipe.wipe-target-problem.path-too-shallow-least', {target: `${target}`});   // 盘符 + 至少两层
 if(!existsSync(target))return '';
 const entries=readdirSync(target);
 if(!entries.length)return '';                                  // 空目录：没什么可丢的
 // ★ 按内容判断，而不是按名字（SHEN_HOME 可以指向任意目录，名字不说明任何事）：
 //   至少要有两个"深的数据文件"；或者目录里**全是**深的数据文件（一个也算）。
 const known=entries.filter(name=>KNOWN.includes(name));
 const unknown=entries.filter(name=>!KNOWN.includes(name));
 if(!known.length)return t('wipe.wipe-target-problem.directory-contains-no-shen', {target: `${target}`});
 if(known.length<2&&unknown.length)return t('wipe.wipe-target-problem.directory-also-contains-non', {arg1: `${unknown.slice(0,3).join('、')}`, target: `${target}`});
 return '';
}

/**
 * 清空。`confirm` 必须是 true（由调用方在用户明确确认后传），否则只报错不删。
 * @returns {{ok:boolean,target:string,deleted:number,failed:Array<{name:string,error:string}>}}
 */
export function wipeHome(home,{confirm=false}={}){
 const target=resolve(home);
 const problem=wipeTargetProblem(target);
 if(problem)throw new Error(problem);
 if(!confirm)throw new Error(t('wipe.wipe-home.confirmation-required-wiping-cannot'));
 const failed=[];
 const gone=[];
 if(existsSync(target)){
  for(const name of readdirSync(target)){
   const file=join(target,name);
   try{rmSync(file,{recursive:true,force:true});gone.push(name);}
   catch(error){failed.push({name,error:String(error?.message||error)});}
  }
 }
 return {ok:failed.length===0,target,deleted:gone.length,deletedNames:gone,failed};
}

/** 给 CLI/交互用的一段说明文字。 */
export function wipeSummary(home){
 const info=describeWipe(home);
 if(!info.ok)return t('wipe.wipe-summary.cannot-wipe-arg1', {arg1: `${info.problem}`});
 if(!info.exists)return t('wipe.wipe-summary.target-arg1-does-exist', {arg1: `${info.target}`});
 return t('wipe.wipe-summary.target-arg1-will-delete', {arg1: `${info.target}`, arg2: `${info.entries.length}`, arg3: `${info.entries.join('、')||t('wipe.wipe-summary.empty')}`});
}

void statSync;
