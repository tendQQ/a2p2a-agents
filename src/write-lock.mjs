/**
 * Single-process FIFO per path for participating write tools, inside AND outside
 * workspaces. Dispatch may run several agents in the same workspace; that is not
 * a lock. Shell commands, plugins that write directly, and other processes do
 * not participate. Version checking belongs inside the holder's callback.
 */
import {t} from './i18n.mjs';
import {resolve,parse,sep} from 'node:path';
import {performance} from 'node:perf_hooks';

const queues=new Map();
const DEFAULT_TIMEOUT_MS=30000;
const DEFAULT_REPORT_AFTER_MS=2000;

/** Lexical key; does not resolve symlinks, junctions or hard links. */
export function lockKey(filePath){
 const absolute=resolve(String(filePath||''));
 const key=absolute.length>parse(absolute).root.length&&absolute.endsWith(sep)?absolute.slice(0,-1):absolute;
 return process.platform==='win32'?key.toLowerCase():key;
}

function timeoutError(filePath,limit){
 return Object.assign(new Error(t('write-lock.timeout-error.timed-out-waiting-write')+limit+'ms）：'+filePath+t('write-lock.timeout-error.write-was-performed-retry')),{code:'SHEN_WRITE_LOCK_TIMEOUT'});
}

function pump(key,state){
 if(state.running)return;
 while(state.waiters.length){
  const waiter=state.waiters.shift();
  waiter.cleanup();
  const elapsed=performance.now()-waiter.enqueuedAt;
  // Timers may run late (e.g. when the holder has blocked the event loop).
  if(waiter.signal?.aborted){waiter.reject(waiter.signal.reason);continue;}
  if(waiter.queued&&elapsed>=waiter.limit){waiter.reject(timeoutError(waiter.filePath,waiter.limit));continue;}
  state.running=true;
  const finish=()=>{state.running=false;pump(key,state);};
  Promise.resolve().then(()=>waiter.fn({queued:waiter.queued,waitedMs:waiter.queued?Math.round(elapsed):0})).then(
   value=>{finish();waiter.resolve(value);},
   error=>{finish();waiter.reject(error);},
  );
  return;
 }
 queues.delete(key);
}

function enqueue(filePath,fn,{limit,reportAfter,signal,onWait}){
 if(signal?.aborted)return Promise.reject(signal.reason);
 const key=lockKey(filePath);
 let state=queues.get(key);
 if(!state){state={running:false,waiters:[]};queues.set(key,state);}
 const queued=state.running||state.waiters.length>0;
 return new Promise((resolve,reject)=>{
  let deadlineTimer,reportTimer;
  const enqueuedAt=performance.now();
  const cleanup=()=>{
   clearTimeout(deadlineTimer);
   clearTimeout(reportTimer);
   signal?.removeEventListener('abort',onAbort);
  };
  const withdraw=error=>{
   const index=state.waiters.indexOf(waiter);
   if(index<0)return;
   state.waiters.splice(index,1);
   cleanup();
   reject(error);
  };
  const onAbort=()=>withdraw(signal.reason);
  const waiter={filePath,fn,queued,enqueuedAt,limit,signal,cleanup,resolve,reject};
  state.waiters.push(waiter);
  if(queued){
   signal?.addEventListener('abort',onAbort,{once:true});
   if(Number.isFinite(limit))deadlineTimer=setTimeout(()=>withdraw(timeoutError(filePath,limit)),limit);
   if(typeof onWait==='function'&&reportAfter<limit){
    reportTimer=setTimeout(()=>{
     const index=state.waiters.indexOf(waiter);
     const elapsed=performance.now()-enqueuedAt;
     if(index<0||elapsed>=limit)return;
     // Position is sampled at reporting time, 1 = first waiter (holder excluded).
     // Observer completion or failure is not awaited by the lock.
     try{Promise.resolve(onWait({path:filePath,position:index+1,waitedMs:Math.round(elapsed)})).catch(()=>{});}catch{}
    },reportAfter);
   }
  }
  pump(key,state);
 });
}

/** Same FIFO as withQueuedLock; no queue timeout for this legacy entry point. */
export function withPathLock(filePath,fn){
 return enqueue(filePath,fn,{limit:Infinity});
}

function timerMs(value,fallback){
 const n=Number(value);
 return Number.isFinite(n)&&n>=1&&n<=0x7FFFFFFF?Math.floor(n):fallback;
}

/**
 * Timeout and signal apply only while waiting. Once admitted, keep the lock
 * until fn settles (never release a still-running writer). onWait fires at most
 * once, by default after 2s. It is telemetry, not part of the critical section.
 */
export function withQueuedLock(filePath,fn,{timeoutMs,reportAfterMs,signal,onWait}={}){
 return enqueue(filePath,fn,{limit:timerMs(timeoutMs,DEFAULT_TIMEOUT_MS),
  reportAfter:timerMs(reportAfterMs,DEFAULT_REPORT_AFTER_MS),signal,onWait});
}

/** Diagnostics: number of path queues with an active holder or waiters. */
export function activeLockCount(){return queues.size;}
