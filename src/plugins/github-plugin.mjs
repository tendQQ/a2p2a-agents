import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {githubJson} from './github-json.mjs';
import {maxFiles,maxFileBytes,maxPluginBytes,readPluginArchive} from './plugin-archive.mjs';
import {codeloadURL,deadlineFor,decodeBase64,elapsed,fetchPluginBytes,mirrorSources,readBytes,requestReason} from './plugin-fetch.mjs';
import {fetchRemotePlugin,safePath} from './remote-source.mjs';

const sha=/^[a-f0-9]{40}$/;
const gitBlobHash=data=>createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');

function githubRequests(repo,signal){
 return async(path,maxBytes)=>{
  const response=await githubJson(`https://api.github.com/repos/${repo}/git/${path}`,{signal,maxBytes});
  if(response.status!==200)throw new Error(`api.github.com returned HTTP ${response.status}`);
  return response.data;
 };
}

async function officialTree(request,ref){
 const {tree,truncated}=await request(`trees/${encodeURIComponent(ref)}?recursive=1`);
 if(truncated!==false||!Array.isArray(tree)||tree.length>maxFiles)throw new Error('Repository tree exceeds file limit');
 const files=[],seen=new Set();
 let total=0;
 for(const entry of tree){
  if(typeof entry?.path!=='string'||entry.path.length>240||!safePath(entry.path)||seen.has(entry.path.toLowerCase())||!sha.test(entry.sha??'')){
   throw new Error('Repository contains an unsafe or duplicate path');
  }
  seen.add(entry.path.toLowerCase());
  if(entry.type==='tree'&&entry.mode==='040000')continue;
  if(entry.type!=='blob'||!['100644','100755'].includes(entry.mode)||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>maxFileBytes){
   throw new Error('Repository contains an unsupported or oversized entry');
  }
  total+=entry.size;
  if(total>maxPluginBytes)throw new Error('Repository exceeds download size limit');
  files.push(entry);
 }
 if(!files.some(entry=>entry.path==='shen-plugin.json'))throw new Error('shen-plugin.json is missing');
 return files;
}

function verifyBlob(entry,file){
 if(!file||file.mode!==entry.mode||file.data.length!==entry.size||gitBlobHash(file.data)!==entry.sha){
  throw new Error(`File does not match the official GitHub tree: ${entry.path}`);
 }
}

async function downloadBlobs(request,tree){
 const files=new Map();
 for(let i=0;i<tree.length;i+=4){
  const results=await Promise.allSettled(tree.slice(i,i+4).map(async entry=>{
   const blob=await request(`blobs/${entry.sha}`,maxFileBytes*2);
   const file={mode:entry.mode,data:decodeBase64(blob,entry.size)};
   verifyBlob(entry,file);
   files.set(entry.path,file);
  }));
  const failure=results.find(result=>result.status==='rejected');
  if(failure)throw failure.reason;
 }
 return files;
}

async function downloadArchive(url,signal){
 const response=await fetchPluginBytes(url,{signal,headers:{accept:'application/gzip'}});
 if(!response.ok){await response.body?.cancel();throw new Error(`HTTP ${response.status}`);}
 const archive=await readBytes(response,maxPluginBytes+1024*1024);
 return readPluginArchive(archive,{signal,maxBytes:maxPluginBytes,maxExpanded:maxPluginBytes+2*1024*1024});
}

export async function fetchOfficialPlugin(remote,staging,repo,{settings,signal,validate,log}){
 const ref=remote.ref||'HEAD';
 const archiveRef=ref.split('/').map(encodeURIComponent).join('/');
 const mirrors=mirrorSources(settings,repo,`tar.gz/${archiveRef}`);
 const github=[{via:'codeload',url:()=>codeloadURL(repo,archiveRef)},{via:'api'}];
 const sources=[...(settings.mirrorFirst?[...mirrors,...github]:[...github,...mirrors]),{via:'git'}];
 let tree;
 const failures=[];
 for(const source of sources){
  signal?.throwIfAborted();
  const start=performance.now();
  const deadline=deadlineFor(signal,20_000);
  const request=githubRequests(repo,deadline.signal);
  const attempt=join(staging,`source-${failures.length+1}`);
  try{
   await mkdir(attempt);
   const dir=join(attempt,remote.id);
   let manifest;
   if(source.via==='git'){
    manifest=validate(fetchRemotePlugin(remote,attempt,{canonical:true}));
   }else{
    if(source.via==='api')tree??=await officialTree(request,ref);
    const files=source.via==='api'?await downloadBlobs(request,tree):await downloadArchive(source.url(),deadline.signal);
    const raw=files.get('shen-plugin.json')?.data;
    manifest=validate(dir,raw??null);
    if(source.via==='mirror'){
     // A valid ID and version alone cannot authenticate executable bytes. The
     // original repo's tree is the authority, even with mirrorFirst enabled.
     tree??=await officialTree(request,ref);
     if(files.size!==tree.length)throw new Error('Mirror file list does not match the official GitHub tree');
     for(const entry of tree)verifyBlob(entry,files.get(entry.path));
    }
    deadline.signal.throwIfAborted();
    for(const [path,{data,mode}] of files){
     const target=join(dir,path);
     await mkdir(dirname(target),{recursive:true});
     await writeFile(target,data,{flag:'wx',mode:mode==='100755'?0o755:0o644});
    }
   }
   signal?.throwIfAborted();
   log(`Plugin download: via=${source.via}${source.label??''} elapsed=${elapsed(start)}ms result=ok id=${manifest.id} version=${manifest.version}`);
   return {dir,manifest};
  }catch(error){
   const reason=source.via==='git'?requestReason(error):deadline.reason(error);
   log(`Plugin download: via=${source.via}${source.label??''} elapsed=${elapsed(start)}ms result=failed reason=${reason}`);
   signal?.throwIfAborted();
   failures.push(`${source.via}${source.label??''}: ${reason}`);
  }
 }
 throw new Error(failures.join(' | '));
}
