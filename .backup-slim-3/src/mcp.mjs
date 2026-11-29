import {t} from './i18n.mjs';
import {atomicJson} from './storage.mjs';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

/**
 * MCP 配置：`~/.shen2/mcp.json`
 * [{ "serverName":"fs", "transport":"stdio", "command":"node", "args":["server.mjs"], "cwd":"..." }]
 * 或 [{ "serverName":"x", "transport":"streamable-http", "url":"http://127.0.0.1:3000/mcp" }]
 *
 * ★ 这个文件**不该靠手改**：用 `/mcp`（或 `shen2 mcp`）管。
 * ★ 校验只有一份：`normalizeMcpServers` 是**纯函数**（内存里的数组 → 规范化数组），
 *   读盘和写盘都走它。写盘**先校验后落盘** —— 踩过"先写再校验"：非法项已经躺在盘上，
 *   之后整个 mcp.json 读不出来，MCP 全挂（报错却留下坏文件是最坏的一种）。
 */
export function normalizeMcpServers(raw,{cwd}={}){
 if(!Array.isArray(raw))throw new Error(t('mcp.normalize-mcp-servers.mcp-json-must-contain'));
 return raw.map((entry,index)=>{
  const serverName=String(entry?.serverName||'').trim();
  if(!/^[A-Za-z0-9_-]{1,32}$/.test(serverName))throw new Error(t('mcp.normalize-mcp-servers.mcp-json-entry-arg1', {arg1: `${index+1}`}));
  if(entry.transport==='streamable-http'){
   if(!entry.url)throw new Error(t('mcp.normalize-mcp-servers.mcp-server-name-missing-url', {serverName: `${serverName}`}));
   return {transport:'streamable-http',serverName,url:String(entry.url),
    headers:entry.headers&&typeof entry.headers==='object'?entry.headers:{},
    toolCallTimeoutMs:Number(entry.toolCallTimeoutMs)||60000,failOnStartupError:entry.failOnStartupError!==false};
  }
  if(!entry.command)throw new Error(t('mcp.normalize-mcp-servers.mcp-server-name-missing-command', {serverName: `${serverName}`}));
  return {transport:'stdio',serverName,command:String(entry.command),
   args:Array.isArray(entry.args)?entry.args.map(String):[],
   env:entry.env&&typeof entry.env==='object'?entry.env:{},
   cwd:cwd?resolve(cwd,entry.cwd?String(entry.cwd):''):(entry.cwd?String(entry.cwd):process.cwd()),
   toolCallTimeoutMs:Number(entry.toolCallTimeoutMs)||60000,
   failOnStartupError:entry.failOnStartupError!==false};
 });
}

export function mcpPath(home){return join(home,'mcp.json');}

/** 读盘（顺手校验）。 */
export function loadMcpServers(home,options){
 let contents;
 try{contents=readFileSync(mcpPath(home),'utf8');}
 catch(error){if(error.code==='ENOENT')return [];throw error;}
 return normalizeMcpServers(JSON.parse(contents.replace(/^\uFEFF/,'')),options);
}

/** 写盘：**先校验、后落盘**。返回写进去的规范化列表。 */
export function saveMcpServers(home,servers){
 const normalized=normalizeMcpServers(Array.isArray(servers)?servers:[]);
 const persisted=normalized.map(row=>{
  if(row.transport==='streamable-http'){
   return {serverName:row.serverName,transport:'streamable-http',url:row.url,...(Object.keys(row.headers||{}).length?{headers:row.headers}:{}),
    toolCallTimeoutMs:row.toolCallTimeoutMs,failOnStartupError:row.failOnStartupError};
  }
  return {serverName:row.serverName,transport:'stdio',command:row.command,args:row.args,
   ...(Object.keys(row.env||{}).length?{env:row.env}:{}),...(row.cwd?{cwd:row.cwd}:{}),
   toolCallTimeoutMs:row.toolCallTimeoutMs,failOnStartupError:row.failOnStartupError};
 });
 atomicJson(mcpPath(home),persisted);
 return normalized;
}

/** User configuration wins if a plugin declares the same server name. */
export function mergeMcpServers(configured, fromPlugins){
 const byName=new Map(fromPlugins.map(server=>[server.serverName,server]));
 for(const server of configured)byName.set(server.serverName,server);
 return [...byName.values()];
}
