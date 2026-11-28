// Test-only. HTTP uses local fixtures; public-looking web fetches are mapped at
// the socket-facing HTTP export, after production URL validation. No DNS/egress.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import {Socket} from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
import assert from 'node:assert/strict';
const local=x=>x==='127.0.0.1';
const connect=Socket.prototype.connect;
Socket.prototype.connect=function(...args){
 const o=Array.isArray(args[0])?args[0][0]:args[0];
 const host=typeof o==='object'?o.host:args[1];
 assert.ok(local(host),'audit denied socket: '+JSON.stringify({host,port:o?.port}));
 return connect.apply(this,args);
};
const fetch0=globalThis.fetch;
globalThis.fetch=(input,...args)=>{
 const url=new URL(input?.url||input);
 assert.ok(local(url.hostname),'audit denied fetch: '+url.origin);
 return fetch0(input,...args);
};
const request=http.request;
http.request=function(options,...args){
 if(options.hostname==='203.0.113.19'){
  console.error('[http fixture] '+JSON.stringify({path:options.path,idleTimeoutMs:options.timeout}));
  options={...options,host:undefined,hostname:'127.0.0.1',port:Number(process.env.AUDIT_PORT)};
 }
 return request.call(this,options,...args);
};
const secureRequest=https.request;
https.request=function(options,...args){
 if(options.hostname==='cn.bing.com'&&process.env.AUDIT_GUEST_SEARCH){
  assert.ok(options.lookup,'guest search must keep its pinned DNS transport');
  const actualOptions={...options,protocol:'http:',host:undefined,hostname:'127.0.0.1',port:Number(process.env.AUDIT_PORT),
   lookup:undefined,path:'/'+process.env.AUDIT_GUEST_SEARCH+options.path};
  return request.call(http,actualOptions,...args);
 }
 return secureRequest.call(this,options,...args);
};
const lookup0=dns.lookup;
dns.lookup=function(host,options){
 if(host==='cn.bing.com'&&process.env.AUDIT_GUEST_SEARCH)return Promise.resolve([{address:'203.0.113.19',family:4}]);
 assert.equal(host,'127.0.0.1','audit denied DNS: '+host);
 return lookup0.call(this,host,options);
};
syncBuiltinESMExports();
// Capture scheduled timer values without changing their delays or outcomes.
const st=globalThis.setTimeout;
globalThis.setTimeout=function(cb,ms,...args){
 if(ms>=1000){
  const line=new Error().stack.split('\n')[2];
  if(/(?:plugins\/external|command-tools|model-retry)\.mjs/.test(line))console.error('[timer fixture] '+ms+' '+line.trim());
 }
 return st(cb,ms,...args);
};
const at=AbortSignal.timeout;
AbortSignal.timeout=function(ms){
 const line=new Error().stack.split('\n')[2];
 if(/(?:web-search\/index|web-tools|bin\/shen)\.mjs/.test(line))console.error('[deadline fixture] '+ms+' '+line.trim());
 return at.call(this,ms);
};
