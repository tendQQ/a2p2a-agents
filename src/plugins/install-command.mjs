import {cpSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {t} from '../i18n.mjs';
import {parseManifest,stripBom} from './manifest.mjs';

const pluginId=/^[a-z][a-z0-9-]{1,40}$/;
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

function manifestFor(dir,id){
 const file=join(dir,'shen-plugin.json');
 const vars={id};
 if(!stat(file)?.isFile())throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-missing')}));
 let raw;
 try{raw=JSON.parse(stripBom(readFileSync(file,'utf8')));}
 catch{throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-json')}));}
 if(raw?.id!==id)throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-id')}));
 const parsed=parseManifest(raw,{dir});
 if(!parsed.ok)throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:parsed.error}));
 return parsed.manifest;
}

const directories=base=>readdirSync(base,{withFileTypes:true})
 .filter(entry=>entry.isDirectory()&&pluginId.test(entry.name)).map(entry=>entry.name).sort();

export function runPluginInstallCommand(root,args){
 const [action,id,...rest]=args;
 if((args.length===1&&['-h','--help'].includes(action))||!action){
  console.log(t('cli.plugin.usage'));
  return 0;
 }
 try{
  if(action==='list'?id!==undefined:!['install','remove'].includes(action)||!id||rest.length){
   throw new Error(t('cli.plugin.usage'));
  }
  const plugins=join(root,'plugins');
  const catalog=join(plugins,'_catalog');
  const base=stat(plugins);
  if(base&&!base.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:plugins}));
  if(action==='list'){
   const installed=base?directories(plugins):[];
   const shelf=stat(catalog);
   if(shelf&&!shelf.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:catalog}));
   const available=shelf?directories(catalog).filter(name=>!installed.includes(name)):[];
   let failed=false;
   for(const [heading,parent,names] of [[t('cli.plugin.installed'),plugins,installed],[t('cli.plugin.available'),catalog,available]]){
    console.log(heading);
    if(!names.length)console.log(`  ${t('cli.plugin.none')}`);
    for(const name of names){
     try{
      const m=manifestFor(join(parent,name),name);
      console.log(`  ${name} — ${m.defaultEnabled?t('cli.plugin.default-on'):t('cli.plugin.default-off')}`);
     }catch(error){
      console.log(`  ${error.message}`);
      failed=true;
     }
    }
   }
   return failed?1:0;
  }
  if(!pluginId.test(id))throw new Error(t('cli.plugin.unknown-name',{id:JSON.stringify(id)}));
  const target=join(plugins,id);
  if(action==='install'){
   if(stat(target))throw new Error(t('cli.plugin.already-installed',{id}));
   const shelf=stat(catalog);
   if(!shelf)throw new Error(t('cli.plugin.no-catalog'));
   if(!shelf.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:catalog}));
   const source=join(catalog,id);
   if(!stat(source)?.isDirectory())throw new Error(t('cli.plugin.unknown-name',{id}));
   manifestFor(source,id);
   // Publish only a complete copy. The staging directory is hidden from discovery.
   const staging=mkdtempSync(join(plugins,'.plugin-install-'));
   try{
    const copied=join(staging,id);
    cpSync(source,copied,{recursive:true,force:false,errorOnExist:true,filter:path=>{
     const type=stat(path);
     if(!type?.isFile()&&!type?.isDirectory())throw new Error(t('cli.plugin.unsupported-entry',{path}));
     return true;
    }});
    manifestFor(copied,id);
    if(stat(target))throw new Error(t('cli.plugin.already-installed',{id}));
    renameSync(copied,target);
   }finally{rmSync(staging,{recursive:true,force:true});}
   console.log(t('cli.plugin.install-ok',{id}));
   return 0;
  }
  if(!stat(target)?.isDirectory())throw new Error(t('cli.plugin.not-installed',{id}));
  // Do not validate the manifest for removal: a broken installation can still be moved out of the way.
  const disabled=join(plugins,'_disabled');
  const existing=stat(disabled);
  if(!existing)mkdirSync(disabled);
  else if(!existing.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:disabled}));
  const backup=join(disabled,id);
  if(stat(backup))throw new Error(t('cli.plugin.backup-exists',{id}));
  renameSync(target,backup);
  console.log(t('cli.plugin.remove-ok',{id}));
  return 0;
 }catch(error){
  console.error(t('cli.plugin.error',{reason:error.message}));
  return 1;
 }
}
