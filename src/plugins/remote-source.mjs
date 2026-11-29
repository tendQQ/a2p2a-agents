import {spawnSync} from 'node:child_process';
import {lstatSync,realpathSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename,delimiter,dirname,isAbsolute,join,resolve} from 'node:path';
import {t} from '../i18n.mjs';

export const pluginId=/^[a-z][a-z0-9-]{1,40}$/;
const npmName=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const shortId=name=>name.toLowerCase().replace(/^(?:a2p2a-plugin-|shen-plugin-|plugin-)/,'');
const refPattern=/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/;
const fail=(key,vars)=>new Error(t(`cli.plugin.${key}`,vars));

export function parseRemoteSource(spec){
 let source;
 if(spec.startsWith('github:')){
  const match=/^github:([a-zA-Z0-9-]+)\/([a-zA-Z0-9_.-]+)(#.+)?$/.exec(spec);
  if(!match||['.','..'].includes(match[2]))throw fail('invalid-source',{spec});
  source=`https://github.com/${match[1]}/${match[2].replace(/\.git$/i,'')}.git${match[3]||''}`;
 }else if(spec.startsWith('git+https://')||spec.startsWith('https://')){
  source=spec.replace(/^git\+/,'');
 }
 if(source){
  let url;
  try{url=new URL(source);}catch{throw fail('invalid-source',{spec});}
  const name=basename(url.pathname.replace(/\/$/,''));
  const id=shortId(name.replace(/\.git$/i,''));
  const ref=url.hash.slice(1);
  if(url.protocol!=='https:'||url.username||url.password||url.search||!pluginId.test(id)||
   (!spec.startsWith('git+')&&!name.endsWith('.git'))||
   (ref&&(!refPattern.test(ref)||ref.includes('..')||ref.includes('//'))))throw fail('invalid-source',{spec});
  url.hash='';
  return {kind:'git',id,url:url.href,ref};
 }
 const name=spec.replace(/^npm:/,'');
 if(npmName.test(name)&&name.length<=214){
  const id=shortId(basename(name));
  if(pluginId.test(id))return {kind:'npm',id,spec:name};
 }
 throw fail('invalid-source',{spec});
}

function run(command,args,{kind,cwd,env}={}){
 const result=spawnSync(command,args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:90_000,maxBuffer:8*1024*1024});
 if(result.error?.code==='ENOENT')throw fail('missing-tool',{tool:kind});
 if(result.error||result.status!==0){
  // Keep tool diagnostics readable, without terminal control characters or a log dump.
  const detail=(result.error?.message||result.stderr.trim()||`exit ${result.status}`)
   .replace(/[\x00-\x08\x0b-\x1f\x7f]/g,' ').slice(0,2200);
  throw fail('download-failed',{tool:kind,detail});
 }
 return result.stdout;
}

export function safePath(path){
 return path.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[<>:"\\|?*\x00-\x1f]/.test(part)&&
  !/[. ]$/.test(part)&&!/^\.git$/i.test(part)&&!/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}

function gitSource(remote,staging,{canonical=false}={}){
 const dir=join(staging,remote.id);
 const opts=['-c',`core.hooksPath=${join(staging,'no-hooks')}`,'-c','core.protectNTFS=true','-c','core.protectHFS=true'];
 const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!canonical||!/^GIT_/i.test(name))),
  GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'};
 if(canonical)Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(staging,'no-global-config'),
  GIT_ALLOW_PROTOCOL:'https'});
 run('git',[...opts,...(canonical?['-c','http.followRedirects=false']:[]),'clone','--no-checkout','--no-recurse-submodules','--',remote.url,dir],{kind:'git',cwd:staging,env});
 // Do not use locally configured smudge filters (including Git LFS) when materializing the tree.
 const checkoutEnv=Object.fromEntries(Object.entries(env).filter(([name])=>!/^GIT_/i.test(name)));
 Object.assign(checkoutEnv,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(staging,'no-global-config'),GIT_ATTR_NOSYSTEM:'1'});
 const git=args=>run('git',[...opts,...args],{kind:'git',cwd:dir,env:checkoutEnv});
 const ref=remote.ref||'HEAD';
 const verify=value=>git(['rev-parse','--verify','--end-of-options',`${value}^{commit}`]).trim();
 let revision;
 if(ref.startsWith('refs/heads/'))revision=verify(`refs/remotes/origin/${ref.slice('refs/heads/'.length)}`);
 else{
  try{revision=verify(ref);}
  catch(error){if(!remote.ref||ref.startsWith('refs/'))throw error;revision=verify(`refs/remotes/origin/${ref}`);}
 }
 const entries=git(['ls-tree','-rz','--full-tree',revision]).split('\0').filter(Boolean);
 for(const entry of entries){
  const path=entry.slice(entry.indexOf('\t')+1);
  if(!/^100(?:644|755) blob /.test(entry)||!safePath(path))throw fail('unsupported-entry',{path});
 }
 git(['checkout','--detach',revision]);
 rmSync(join(dir,'.git'),{recursive:true,force:true,maxRetries:3});
 return dir;
}

function npmCli(){
 const candidates=[process.env.npm_execpath,join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js')];
 for(const dir of (process.env.PATH||'').split(delimiter).filter(Boolean)){
  if(process.platform!=='win32')candidates.push(join(dir,'npm'));
  candidates.push(join(dir,'node_modules','npm','bin','npm-cli.js'));
 }
 for(const file of candidates){
  if(!file||!isAbsolute(file))continue;
  try{
   const real=realpathSync(file);
   if(basename(real)==='npm-cli.js'&&lstatSync(real).isFile())return real;
  }catch{}
 }
 throw fail('missing-tool',{tool:'npm'});
}

export function loadNpmTar(cli=npmCli()){
 return createRequire(cli)('tar'); // Use the parser already shipped by npm.
}

function npmSource(remote,staging){
 const cli=npmCli();
 // Invoke the JS entry rather than any shell/batch file, even on Windows.
 const output=run(process.execPath,[cli,'pack','--ignore-scripts','--json','--pack-destination',staging,'--',remote.spec],{kind:'npm',cwd:staging});
 try{
  const [pack]=JSON.parse(output);
  if(pack?.name!==remote.spec||!/^[-a-zA-Z0-9._]+\.tgz$/.test(pack?.filename||''))throw new Error('Invalid npm pack metadata');
  const archive=resolve(staging,pack.filename);
  if(!lstatSync(archive).isFile())throw new Error('npm pack did not produce a regular tgz file');
  const tar=loadNpmTar(cli);
  // Reject links/devices and non-portable paths before extracting anything.
  tar.t({file:archive,sync:true,strict:true,onReadEntry:entry=>{
   const path=entry.path.replace(/\/$/,'');
   if((path!=='package'&&!path.startsWith('package/'))||!safePath(path)||
    !['File','OldFile','Directory'].includes(entry.type))throw fail('unsupported-entry',{path});
  }});
  tar.x({file:archive,cwd:staging,sync:true,strict:true});
 }catch(error){throw fail('bad-package',{spec:remote.spec,detail:error.message||'invalid npm pack output'});}
 return join(staging,'package');
}

export function fetchRemotePlugin(remote,staging,options){
 return remote.kind==='git'?gitSource(remote,staging,options):npmSource(remote,staging);
}
