import {createReadStream,createWriteStream,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {chmod,lstat,mkdir,mkdtemp,readdir,rename,rm,rmdir,utimes} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,posix,relative,resolve,sep,win32} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {t} from './i18n.mjs';

const marker='.a2p2a-migrated-v1';
const info=path=>lstatSync(path,{throwIfNoEntry:false});
const fail=(key,vars)=>Error(t(`cli.home.${key}`,vars));

export function standardHome(env=process.env,userHome=homedir(),platform=process.platform){
 if(platform==='win32')return win32.join(env.LOCALAPPDATA||win32.join(userHome,'AppData','Local'),'a2p2a');
 return posix.join(env.XDG_CONFIG_HOME&&posix.isAbsolute(env.XDG_CONFIG_HOME)?env.XDG_CONFIG_HOME:posix.join(userHome,'.config'),'a2p2a');
}

export function homeSelection(env=process.env,userHome=homedir(),platform=process.platform){
 const override=env.A2P2A_HOME||env.SHEN_HOME;
 if(override)return {path:override,source:'env'};
 const target=standardHome(env,userHome,platform);
 const targetInfo=info(target);
 if(targetInfo?.isDirectory()&&info(join(target,marker))?.isDirectory())
  return {path:target,source:'new'};
 for(const name of ['.a2p2a','.shen2']){
  const path=join(userHome,name);
  const stat=statSync(path,{throwIfNoEntry:false});
  if(stat?.isDirectory())return {path,source:'legacy'};
  if(stat)throw fail('not-directory',{path});
 }
 if(targetInfo&&!targetInfo.isDirectory())throw fail('not-directory',{path:target});
 return {path:target,source:'new'};
}

export function resolveHome(...args){return homeSelection(...args).path;}

// Keep ownership records outside the data tree: migration never opens the source
// database for writing and does not leave any markers in the old folder.
function canonical(path){
 try{return realpathSync.native(path);}
 catch(error){
  if(error.code!=='ENOENT')throw error;
  const abs=resolve(path),parent=dirname(abs);
  return parent===abs?abs:join(canonical(parent),relative(parent,abs));
 }
}
function gate(path){
 const full=canonical(path);
 const key=createHash('sha256').update(process.platform==='win32'?full.toLowerCase():full).digest('hex').slice(0,24);
 return join(dirname(full),`.a2p2a-home-${key}`);
}
function activePid(value){
 const pid=Number(value);
 if(!Number.isSafeInteger(pid)||pid<=0)return true;
 try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}
}
function migrationActive(dir){
 try{return activePid(readFileSync(join(dir,'migration'),'utf8'));}
 catch(error){if(error.code==='ENOENT')return false;throw error;}
}
export function holdHome(path){
 const dir=gate(path);
 mkdirSync(dir,{recursive:true,mode:0o700});
 const file=join(dir,`${process.pid}-${randomUUID()}.user`);
 writeFileSync(file,'',{flag:'wx',mode:0o600});
 const release=()=>rmSync(file,{force:true});
 try{if(migrationActive(dir))throw fail('busy');}
 catch(error){release();throw error;}
 process.once('exit',()=>{try{release();}catch{}});
}
function lockMigration(path){
 const dir=gate(path),file=join(dir,'migration');
 mkdirSync(dir,{recursive:true,mode:0o700});
 // A stale exclusive file is deliberately fail-closed (never unlink a lease
 // another contender could have replaced). Its location is reported for recovery.
 try{writeFileSync(file,String(process.pid),{flag:'wx',mode:0o600});}
 catch(error){if(error.code==='EEXIST')throw fail('locked',{path:file});throw error;}
 const release=()=>rmSync(file,{force:true});
 try{
  if(readdirSync(dir).some(name=>name.endsWith('.user')&&activePid(name.split('-')[0])))throw fail('busy');
 }catch(error){release();throw error;}
 return release;
}

async function tree(root,{signal,migration=false}={}){
 const files=[],dirs=[];
 let bytes=0;
 async function walk(rel,stat){
  signal?.throwIfAborted();
  const path=join(root,rel);
  if(stat.isDirectory()){
   dirs.push({rel,stat});
   for(const name of (await readdir(path)).sort()){
    const child=join(rel,name);
    await walk(child,await lstat(join(root,child)));
   }
  }else if(stat.isFile()){
   if(migration&&/(?:-wal|-shm|-journal)$/i.test(rel))throw fail('busy');
   files.push({rel,stat});
   bytes+=stat.size;
  }else if(migration){throw fail('unsupported',{path});}
  // /home does not follow links or count bytes outside the selected directory.
 }
 await walk('',await lstat(root));
 return {files,dirs,bytes};
}

export async function homeSize(path){
 if(!existsSync(path))return {files:0,bytes:0};
 const {files,bytes}=await tree(realpathSync.native(path));
 return {files:files.length,bytes};
}

const fingerprint=({files,dirs})=>JSON.stringify([...files,...dirs].map(({rel,stat:s})=>[rel,s.ino,s.size,s.mode,s.mtimeMs,s.ctimeMs]));
const sessions=({files})=>files.filter(({rel})=>rel.startsWith('sessions'+sep)&&rel.endsWith('.jsonl')).map(({rel})=>rel);
async function sha(path,signal){
 const hash=createHash('sha256');
 for await(const bytes of createReadStream(path,{signal}))hash.update(bytes);
 return hash.digest('hex');
}
const overlap=(parent,child)=>{const rel=relative(parent,child);return !rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));};

export async function migrateHome({source,target=standardHome(),write,signal}){
 source=canonical(source);
 target=resolve(target);
 if(info(target)&&!info(target).isDirectory())throw fail('not-directory',{path:target});
 target=canonical(target);
 if(overlap(source,target)||overlap(target,source))throw fail('overlap');
 const rejectNonempty=async()=>{
  const stat=info(target);
  if(stat&&!stat.isDirectory())throw fail('not-directory',{path:target});
  if(stat&&(await readdir(target)).length)throw fail('nonempty',{path:target,files:(await homeSize(target)).files});
  return !!stat;
 };
 await rejectNonempty();
 let stage,unlockSource,unlockTarget;
 try{
  unlockSource=lockMigration(source);
  unlockTarget=lockMigration(target);
  const before=await tree(source,{signal,migration:true});
  const logs=sessions(before);
  if(!before.files.some(({rel})=>rel===join('brain','knowledge.db')))throw fail('no-db');
  if(info(join(source,marker)))throw fail('reserved');
  write(t('cli.home.copying',{source,target,files:before.files.length,bytes:before.bytes}));
  stage=await mkdtemp(join(dirname(target),'.a2p2a-copy-'));
  for(const {rel} of before.dirs){
   signal.throwIfAborted();
   if(rel)await mkdir(join(stage,rel),{mode:0o700});
  }
  for(const {rel,stat} of before.files){
   signal.throwIfAborted();
   const dest=join(stage,rel);
   await pipeline(createReadStream(join(source,rel)),createWriteStream(dest,{flags:'wx',mode:stat.mode&0o777}),{signal});
  }
  const after=await tree(stage,{signal,migration:true});
  if(before.files.length!==after.files.length||before.bytes!==after.bytes)throw fail('bad-count');
  write(t('cli.home.count-ok',{files:after.files.length,bytes:after.bytes}));
  const {DatabaseSync}=await import('node:sqlite');
  const uri=pathToFileURL(join(stage,'brain','knowledge.db'));
  uri.searchParams.set('immutable','1'); // no WAL/SHM sidecars created by this read-only check
  const db=new DatabaseSync(uri.href,{readOnly:true});
  try{
   const rows=db.prepare('PRAGMA quick_check').all();
   if(rows.length!==1||rows[0].quick_check!=='ok')throw fail('bad-db');
  }finally{db.close();}
  write(t('cli.home.db-ok'));
  if(JSON.stringify(logs)!==JSON.stringify(sessions(after)))throw fail('bad-sessions');
  const samples=Array.from({length:Math.min(logs.length,5)},(_,i)=>logs[Math.floor(i*logs.length/Math.min(logs.length,5))]);
  for(const rel of samples)if(await sha(join(source,rel),signal)!==await sha(join(stage,rel),signal))throw fail('bad-sessions');
  write(t('cli.home.sessions-ok',{files:logs.length,samples:samples.length}));
  if(fingerprint(before)!==fingerprint(await tree(source,{signal,migration:true})))throw fail('changed');
  for(const {rel,stat} of before.files){
   await utimes(join(stage,rel),stat.atimeMs/1000,stat.mtimeMs/1000);
   await chmod(join(stage,rel),stat.mode&0o777);
  }
  await mkdir(join(stage,marker),{mode:0o700});
  for(const {rel,stat} of before.dirs.slice().reverse())await utimes(join(stage,rel),stat.atimeMs/1000,stat.mtimeMs/1000);
  const empty=await rejectNonempty();
  signal.throwIfAborted();
  if(empty)await rmdir(target); // nonrecursive, fails if anything raced into target
  await rename(stage,target); // publish only a completed, verified tree
  stage=undefined;
  write(t('cli.home.complete',{path:target,files:before.files.length,bytes:before.bytes}));
 }catch(error){
  if(stage){
   try{await rm(stage,{recursive:true,force:true,maxRetries:4});write(t('cli.home.cleaned'));}
   catch(cleanup){throw fail('cleanup-failed',{path:stage,reason:cleanup.code??cleanup.message});}
  }
  if(signal.aborted)throw fail('interrupted');
  throw error;
 }finally{try{unlockTarget?.();}finally{unlockSource?.();}}
}

export async function runHomeCommand(selection,args,write,{offline=false}={}){
 if(!args.length){write(t('cli.home.current',{...selection,...await homeSize(selection.path)}));return;}
 if(args.length!==1||args[0]!=='migrate')throw fail('usage');
 if(!offline)throw fail('busy');
 if(selection.source==='env')throw fail('override');
 if(selection.source!=='legacy'){
  // If already migrated, report the nonempty target rather than claiming success.
  if(canonical(selection.path)===canonical(standardHome())&&info(selection.path)?.isDirectory()&&(await readdir(selection.path)).length){
   throw fail('nonempty',{path:selection.path,files:(await homeSize(selection.path)).files});
  }
  throw fail('not-legacy');
 }
 const controller=new AbortController();
 const stop=()=>controller.abort();
 process.on('SIGINT',stop);
 process.on('SIGTERM',stop);
 if(process.platform==='win32')process.on('SIGBREAK',stop);
 try{await migrateHome({source:selection.path,write,signal:controller.signal});}
 finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);if(process.platform==='win32')process.off('SIGBREAK',stop);}
}
