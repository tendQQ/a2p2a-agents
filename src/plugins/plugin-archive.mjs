import {createGunzip} from 'node:zlib';
import {Readable} from 'node:stream';
import {loadNpmTar,safePath} from './remote-source.mjs';

export const maxFiles=500;
export const maxFileBytes=1024*1024;
export const maxPluginBytes=16*1024*1024;
const utf8Path=/\uFFFD|[\p{Cc}\p{Cf}]/u;

// Parse in memory. Archive metadata never becomes a filesystem operation. For
// the index, discard all members except <root>/plugins/index.json as we stream.
export async function readPluginArchive(archive,{signal,only,maxBytes,maxExpanded}){
 signal?.throwIfAborted();
 if(archive[0]!==0x1f||archive[1]!==0x8b)throw new Error('Expected a gzip archive');
 const {Parser}=loadNpmTar();
 const files=new Map(),seen=new Map();
 let root,bytes=0,expanded=0,eof=false;
 const parser=new Parser({strict:true,maxMetaEntrySize:64*1024,filter:path=>!only||path.split('/').slice(1).join('/')===only});
 const input=Readable.from((function*(){
  for(let i=0;i<archive.length;i+=64*1024)yield archive.subarray(i,i+64*1024);
 })());
 const gzip=createGunzip();
 const complete=new Promise((resolve,reject)=>{
  parser.on('eof',()=>{eof=true;});
  parser.on('error',reject);
  parser.on('ignoredEntry',entry=>{
   if(!only||entry.path.split('/').slice(1).join('/')===only)reject(new Error('Unsupported archive entry'));
  });
  parser.on('entry',entry=>{
   const path=entry.path.replace(/\/$/,'');
   const parts=path.split('/');
   const relative=parts.slice(1).join('/');
   const directory=entry.type==='Directory';
   root??=parts[0];
   if(parts[0]!==root||path.length>512||relative.length>240||!safePath(path)||utf8Path.test(path)||
    (!directory&&!['File','OldFile'].includes(entry.type))||(!relative&&!directory)||
    !Number.isSafeInteger(entry.size)||entry.size<0||entry.size>(directory?0:only?maxBytes:maxFileBytes)){
    entry.resume();reject(new Error(`Unsafe, unsupported or oversized archive entry: ${path.slice(0,240)}`));return;
   }
   const key=relative.toLowerCase();
   bytes+=entry.size;
   if(seen.has(key)||seen.size>=maxFiles+1||bytes>maxBytes){entry.resume();reject(new Error('Archive contains duplicate paths or exceeds size limit'));return;}
   seen.set(key,{path:relative,directory});
   const chunks=[];
   entry.on('data',chunk=>chunks.push(chunk));
   entry.on('end',()=>{
    if(!directory)files.set(relative,{data:Buffer.concat(chunks),mode:entry.mode&0o111?'100755':'100644'});
   });
  });
  parser.on('end',()=>{
   if(!eof)return reject(new Error('Archive is truncated'));
   for(const {path} of seen.values()){
    for(let slash=path.indexOf('/');slash>=0;slash=path.indexOf('/',slash+1)){
     const parent=path.slice(0,slash),row=seen.get(parent.toLowerCase());
     if(row&&(!row.directory||row.path!==parent))return reject(new Error('Archive contains conflicting paths'));
    }
   }
   resolve(files);
  });
  input.on('error',reject);
  gzip.on('error',reject);
  gzip.on('data',chunk=>{
   expanded+=chunk.length;
   if(expanded>maxExpanded){gzip.destroy();reject(new Error('Expanded archive exceeds size limit'));return;}
   try{parser.write(chunk);}catch(error){gzip.destroy();reject(error);}
  });
  gzip.on('end',()=>{try{parser.end();}catch(error){reject(error);}});
 });
 const abort=()=>gzip.destroy(signal.reason);
 signal?.addEventListener('abort',abort,{once:true});
 try{
  input.pipe(gzip);
  return await complete;
 }finally{
  signal?.removeEventListener('abort',abort);
  input.destroy();
  gzip.destroy();
 }
}
