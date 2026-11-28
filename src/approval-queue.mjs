import {t} from './i18n.mjs';
import {readFileSync, lstatSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {atomicJson} from './storage.mjs';

export function listApprovals(file){
 let raw;
 try{
  const stat=lstatSync(file);
  if(!stat.isFile()||stat.nlink!==1)throw Error(t('approval-queue.list-approvals.approval-list-standalone-file'));
  raw=readFileSync(file,'utf8');
 }catch(error){if(error.code==='ENOENT')return [];throw error;}
 const result=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(!Array.isArray(result))throw Error(t('approval-queue.list-approvals.approval-list-corrupt-will'));
 return result;
}

// SQLite is only used as a crash-releasing cross-process mutex. The JSON file is authoritative.
function update(file,fn){
 const lock=new DatabaseSync(join(dirname(file),'approval-lock.db'));
 try{
  lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;');
  const rows=listApprovals(file);
  const [next,value]=fn(rows);
  atomicJson(file,next);
  lock.exec('COMMIT');
  return value;
 }finally{lock.close();}
}

export function enqueueApproval(file,{action,payload,reason}){
 if(Buffer.byteLength(JSON.stringify(payload),'utf8')>65536)throw Error(t('approval-queue.enqueue-approval.content-awaiting-approval-exceeds'));
 const record={id:randomUUID(),time:new Date().toISOString(),action,payload,reason};
 return update(file,rows=>[[...rows,record],record]);
}

export function decideApproval(file,id,decision){
 return update(file,rows=>{
  const index=rows.findIndex(row=>row.id===id);
  if(index<0)throw Error(t('approval-queue.decide-approval.no-approval-record-id', {id: `${id}`}));
  return [rows.filter((_,i)=>i!==index),{decision,record:rows[index],sent:false,
   note:decision==='approved'?'已从待审清单移除；外发未执行，由主人核对内容和目标后手动发送。':'已从待审清单移除；未发送。'}];
 });
}
