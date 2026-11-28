/**
 * 插件状态落盘：`~/.shen2/plugins.json`
 * 结构：{version, plugins:{<id>:{enabled, config, source}}}
 * 只存"用户的决定"，不存运行结果——运行结果每次启动重新算（不许拿缓存假装成功）。
 */
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {atomicJson,readJson} from '../storage.mjs';
import {stripBom} from './manifest.mjs';

export const STATE_VERSION=1;

export function statePath(home){return join(home,'plugins.json');}

export function loadState(home){
 const raw=readJson(statePath(home),{})||{};
 const plugins=(raw.plugins&&typeof raw.plugins==='object')?raw.plugins:{};
 const out={};
 for(const [id,row] of Object.entries(plugins)){
  if(!row||typeof row!=='object')continue;
  out[id]={enabled:row.enabled!==false,
   config:(row.config&&typeof row.config==='object')?row.config:{},
   source:String(row.source||'')};
 }
 return {version:STATE_VERSION,plugins:out};
}

export function saveState(home,state){
 mkdirSync(dirname(statePath(home)),{recursive:true});
 return atomicJson(statePath(home),{version:STATE_VERSION,plugins:state.plugins||{}});
}

export function setPluginState(home,id,patch){
 const state=loadState(home);
 const current=state.plugins[id]||{enabled:true,config:{},source:''};
 state.plugins[id]={...current,...patch,config:{...current.config,...(patch.config||{})}};
 saveState(home,state);
 return state.plugins[id];
}

export function pluginRow(home,id){
 return loadState(home).plugins[id]||null;
}

export {stripBom};
