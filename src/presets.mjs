import {t} from './i18n.mjs';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {readJson,atomicJson} from './storage.mjs';

/**
 * 思考预设：由你定义几种（名字 + 说明 + 用哪个模型 + 思考强度），
 * 然后让模型在派活时自己挑一种。例：
 *   { name:'快', note:'日常、要快',   model:'main', effort:'off' }
 *   { name:'深思', note:'难问题',     model:'main', effort:'high' }
 */
export function presetsPath(home){return join(home,'presets.json');}

export function loadPresets(home){
 const raw=readJson(presetsPath(home),[]);
 const list=Array.isArray(raw)?raw:[];
 return list.map(item=>({
  name:String(item?.name||'').trim(),
  note:String(item?.note||''),
  model:String(item?.model||'').trim(),
  effort:String(item?.effort||'').trim(),
 })).filter(item=>item.name);
}

export function savePresets(home,list){
 atomicJson(presetsPath(home),list);
 return list;
}

export function addPreset(home,{name,note='',model='',effort=''}){
 const clean=String(name||'').trim();
 if(!clean)throw new Error(t('presets.add-preset.preset-needs-name'));
 const list=loadPresets(home);
 if(list.some(item=>item.name===clean))throw new Error(t('presets.add-preset.preset-named-clean-already', {clean: `${clean}`}));
 list.push({name:clean,note:String(note||''),model:String(model||'').trim(),effort:String(effort||'').trim()});
 return savePresets(home,list);
}

export function updatePreset(home,name,patch){
 const list=loadPresets(home);
 const index=list.findIndex(item=>item.name===name);
 if(index<0)throw new Error(t('presets.update-preset.no-preset-named-name', {name: `${name}`}));
 list[index]={...list[index],...patch,name};
 return savePresets(home,list);
}

export function removePreset(home,name){
 const list=loadPresets(home);
 if(!list.some(item=>item.name===name))throw new Error(t('presets.update-preset.no-preset-named-name', {name: `${name}`}));
 return savePresets(home,list.filter(item=>item.name!==name));
}

export function resolvePreset(home,name){
 if(!name)return null;
 const found=loadPresets(home).find(item=>item.name===name);
 if(!found)throw new Error(t('presets.resolve-preset.no-preset-named-name', {name: `${name}`, arg2: `${loadPresets(home).map(item=>item.name).join('、')||t('presets.resolve-preset.none')}`}));
 return found;
}

/** 没定义过预设时给一套默认的，让模型一上手就能挑。 */
export function ensureDefaultPresets(home){
 if(existsSync(presetsPath(home)))return loadPresets(home);
 return savePresets(home,[
  {name:'快',note:'日常对话、要快',model:'',effort:'off'},
  {name:'标准',note:'一般任务，默认强度',model:'',effort:''},
  {name:'深思',note:'难问题，慢但准',model:'',effort:'high'},
 ]);
}
