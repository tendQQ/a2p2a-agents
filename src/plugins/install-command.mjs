import {copyFileSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {t} from '../i18n.mjs';
import {resolvePluginDownloadSettings} from '../config.mjs';
import {resolveHome} from '../home.mjs';
import {parseManifest,stripBom} from './manifest.mjs';

import {fetchRemotePlugin,parseRemoteSource,pluginId} from './remote-source.mjs';
import {fetchOfficialPlugin} from './github-plugin.mjs';
import {isComparableVersion} from './plugin-version.mjs';
import {codeloadURL,parseJson} from './plugin-fetch.mjs';
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

function manifestFor(dir,id,{bytes,requireVersion=false}={}){
 const file=join(dir,'shen-plugin.json');
 const vars={id};
 if(bytes===null||(bytes===undefined&&!stat(file)?.isFile()))throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-missing')}));
 let raw;
 try{raw=bytes===undefined?JSON.parse(stripBom(readFileSync(file,'utf8'))):parseJson(bytes);}
 catch{throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-json')}));}
 if(raw?.id!==id)throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:t('cli.plugin.manifest-id',{actual:JSON.stringify(raw?.id),id})}));
 if(requireVersion&&!isComparableVersion(raw.version))throw new Error('Manifest version must be comparable SemVer');
 const parsed=parseManifest(raw,{dir});
 if(!parsed.ok)throw new Error(t('cli.plugin.invalid-manifest',{...vars,reason:parsed.error}));
 return parsed.manifest;
}

const directories=base=>readdirSync(base,{withFileTypes:true})
 .filter(entry=>entry.isDirectory()&&pluginId.test(entry.name)).map(entry=>entry.name).sort();

function copyCatalog(from,to){
 const type=stat(from);
 if(type?.isDirectory()){
  mkdirSync(to);
  for(const name of readdirSync(from))copyCatalog(join(from,name),join(to,name));
 }else if(type?.isFile())copyFileSync(from,to);
 else throw new Error(t('cli.plugin.unsupported-entry',{path:from}));
}

function verifySeparateHome(root,home){
 // The data-directory override must not accidentally point back into the program,
 // including through a junction, a symlink or a not-yet-created subdirectory.
 let parent=home;
 while(!stat(parent)&&dirname(parent)!==parent)parent=dirname(parent);
 const physical=resolve(realpathSync(parent),relative(parent,home));
 const tail=relative(realpathSync(root),physical);
 if(!isAbsolute(tail)&&tail.split(sep)[0]!=='..')throw new Error(t('cli.plugin.program-home',{path:home}));
}

function officialRepo(remote){
 if(remote?.kind!=='git')return null;
 const url=new URL(remote.url);
 if(url.origin!=='https://github.com')return null;
 const match=/^\/(tendqq\/[a-z0-9_.-]+)\.git\/?$/i.exec(url.pathname);
 return match?.[1]??null;
}

export function describeRequirements(requires){
 return requires?[...requires.commands,...requires.config,...(requires.packages??[])].join(', ')||t('cli.plugin.none'):t('market.unknown');
}

export function installPreview({repo,version,requires},target=codeloadURL(repo,'HEAD')){
 return t('market.preview',{repo,version:version||t('market.unknown'),dependencies:describeRequirements(requires),target});
}

export async function runPluginInstallCommand(root,args,{expectedId,metadata,preview=true,signal,home=resolveHome(),
 write=message=>console.log(message),warn=message=>console.error(message)}={}){
 const [action,id,...rest]=args;
 const trust=rest.length===1&&rest[0]==='--trust';
 if((args.length===1&&['-h','--help'].includes(action))||!action){
  console.log(t('cli.plugin.usage'));
  return 0;
 }
 try{
  if(action==='list'?id!==undefined:!['install','remove'].includes(action)||!id||rest.length&&!(action==='install'&&trust)){
   throw new Error(t('cli.plugin.usage'));
  }
  const bundled=resolve(root,'plugins');
  const plugins=resolve(home,'plugins');
  if(action!=='list')verifySeparateHome(root,dirname(plugins));
  const catalog=join(bundled,'_catalog');
  const base=stat(plugins);
  if(base&&!base.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:plugins}));
  if(action==='list'){
   const installed=base?directories(plugins):[];
   const shelf=stat(catalog);
   if(shelf&&!shelf.isDirectory())throw new Error(t('cli.plugin.not-directory',{path:catalog}));
   const builtins=stat(bundled)?.isDirectory()?directories(bundled).filter(name=>!installed.includes(name)):[];
   const available=shelf?directories(catalog).filter(name=>!installed.includes(name)&&!builtins.includes(name)):[];
   let failed=false;
   for(const [heading,parent,names] of [[t('cli.plugin.installed')+' [user]',plugins,installed],[t('cli.plugin.installed')+' [bundled]',bundled,builtins],[t('cli.plugin.available'),catalog,available]]){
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
  if(action==='install'){
   const local=pluginId.test(id)&&stat(catalog)?.isDirectory()?join(catalog,id):null;
   const source=local&&stat(local)?.isDirectory()?local:null;
   const remote=source?null:parseRemoteSource(id);
   const repo=officialRepo(remote);
   if(remote&&!repo&&!trust)throw new Error(t('market.untrusted'));
   const expected=remote?.id||id;
   if(expectedId&&expected!==expectedId)throw new Error(t('cli.plugin.source-id',{actual:expected,id:expectedId}));
   const target=join(plugins,expected);
   if(stat(target))throw new Error(t('cli.plugin.already-installed',{id:expected}));
   const localManifest=source?manifestFor(source,expected):null;
   if(preview)write(source?t('market.local-source',{source,version:localManifest.version}):installPreview(
    {repo:repo||remote.url||`npm:${remote.spec}`,version:metadata?.version,requires:metadata?.requires},
    repo?codeloadURL(repo,remote.ref||'HEAD'):remote.url||t('market.npm-network')));
   signal?.throwIfAborted();
   write(t('market.downloading',{id:expected}));
   if(!base)mkdirSync(plugins,{recursive:true});
   // Publish only a complete and validated tree. Staging is hidden from discovery.
   const staging=mkdtempSync(join(plugins,'.plugin-install-'));
   let manifest;
   try{
    let copied;
    if(repo){
     const settings=resolvePluginDownloadSettings(home,warn);
     const validate=(dir,bytes)=>{
      const candidate=manifestFor(dir,expected,{bytes,requireVersion:true});
      if(metadata&&candidate.version!==metadata.version)throw new Error(t('market.version-mismatch',{expected:metadata.version,actual:candidate.version}));
      return candidate;
     };
     ({dir:copied,manifest}=await fetchOfficialPlugin(remote,staging,repo,{settings,signal,validate,log:write}));
    }else{
     if(source){copied=join(staging,expected);copyCatalog(source,copied);}
     else copied=fetchRemotePlugin(remote,staging);
     manifest=manifestFor(copied,expected);
    }
    write(t('market.verifying',{id:expected}));
    manifest=manifestFor(copied,expected);
    signal?.throwIfAborted();
    if(stat(target))throw new Error(t('cli.plugin.already-installed',{id:expected}));
    renameSync(copied,target);
   }finally{rmSync(staging,{recursive:true,force:true,maxRetries:3});}
   write(t('cli.plugin.install-ok',{id:expected,version:manifest.version,kinds:manifest.kinds.join(', ')||'—'}));
   write(t('cli.plugin.install-path',{path:target}));
   return 0;
  }
  if(!pluginId.test(id))throw new Error(t('cli.plugin.unknown-name',{id:JSON.stringify(id)}));
  const target=join(plugins,id);
  if(!stat(target)?.isDirectory()){
   if(stat(join(bundled,id))?.isDirectory())throw new Error(t('cli.plugin.bundled-remove',{id}));
   throw new Error(t('cli.plugin.not-installed',{id}));
  }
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
  warn(t('cli.plugin.error',{reason:error.message}));
  return 1;
 }
}
