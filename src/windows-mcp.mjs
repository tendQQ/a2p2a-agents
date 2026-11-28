import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';

const here=dirname(fileURLToPath(import.meta.url));
/** 兼容源码安装用户自行配置的目录；npm 包不含该目录。 */
export const VENDORED=join(here,'..','vendor','desktop-touch-mcp');

function entryIn(dir){
 for(const entry of ['dist/index.js','index.js']){
  const file=join(dir,entry);
  if(existsSync(file))return file;
 }
 return '';
}

/** 内置的 Windows 组件按原样全开：工具一个都不裁剪，环境不加任何限制。 */
export const VENDORED_ENV={};

/**
 * 单次 MCP 调用的超时：60 秒。
 * 到点自动松手——卡住的宏不会把人一直吊着（用户口径：保留这个 60 秒）。
 */
export const MCP_CALL_TIMEOUT_MS=60_000;

/**
 * 内置 Windows 桌面操控。
 * 优先用项目自带的那份（vendor/desktop-touch-mcp），找不到再退回用户机器上装的。
 * 工具会以 mcp__windows__… 出现在模型手里（截图、点击、输入、窗口操作等）。
 * SHEN_NO_WINDOWS_MCP=1 可关掉。
 */
export function detectWindowsMcp({home=homedir(),env=process.env,root}={}){
 if(env.SHEN_NO_WINDOWS_MCP==='1')return null;
 if(process.platform!=='win32')return null;

 // ① 项目自带副本
 const vendored=root||VENDORED;
 const vendoredEntry=entryIn(vendored);
 if(vendoredEntry){
  return {
   serverName:'windows',
   transport:'stdio',
   command:process.execPath,
   args:[vendoredEntry],
   cwd:vendored,
   env:{...VENDORED_ENV},
   toolCallTimeoutMs:MCP_CALL_TIMEOUT_MS,
   failOnStartupError:false,
   source:'vendored',
  };
 }

 // ② 退回用户自己装的那份
 const base=join(home,'.desktop-touch-mcp');
 const releases=join(base,'releases');
 if(!existsSync(releases))return null;
 let version='';
 try{version=String(JSON.parse(readFileSync(join(base,'current.json'),'utf8'))?.tagName||'');}catch{}
 const candidates=[...(version?[version]:[]),...(()=>{try{return readdirSync(releases).filter(n=>/^v?\d+\.\d+/.test(n));}catch{return [];}})()];
 for(const candidate of candidates){
  const dir=join(releases,candidate);
  const entry=entryIn(dir);
  if(entry)return {serverName:'windows',transport:'stdio',command:process.execPath,args:[entry],cwd:dir,
   env:{...VENDORED_ENV},toolCallTimeoutMs:MCP_CALL_TIMEOUT_MS,failOnStartupError:false,source:'installed'};
 }
 return null;
}

/** 随包一起放的第三方许可，必须保留。 */
export function vendoredLicense(){
 try{return readFileSync(join(VENDORED,'LICENSE'),'utf8');}catch{return '';}
}
