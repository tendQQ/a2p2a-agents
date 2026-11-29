import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:http';

const {openUrl}=await import('../plugins/connector-wechat/protocol.mjs');
import {childEnv} from './_test-env.mjs';

const saved=process.env.SHEN_NO_BROWSER;
let calls=[];
const spawnFn=(...args)=>{
 calls.push(args);
 const child=new EventEmitter();child.unref=()=>{};
 queueMicrotask(()=>child.emit('spawn'));
 return child;
};
const failures=[];
const options={spawnFn,onFailure:failure=>failures.push(failure)};
const server=createServer((req,res)=>{
 if(req.url==='/hang')return;
 if(req.url==='/redirect'){res.writeHead(302,{location:'/ok?a=1&b=2'});return res.end();}
 res.writeHead(req.url==='/bad'?503:200,{'content-type':'text/html'});res.end('<html>QR</html>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
try{
 process.env.SHEN_NO_BROWSER='1';
 const original=` ${base}/ok?a=1&b=2 `;
 assert.equal(await openUrl(original,options),false);
 assert.equal(calls.length,0);
 assert.equal(failures.at(-1).url,original);
 assert.match(failures.at(-1).reason,/SHEN_NO_BROWSER=1/);
 assert.equal(await openUrl('/tmp/qr.html',options),false);
 assert.equal(calls.length,0);
 console.log('PASS SHEN_NO_BROWSER=1: openUrl=false spawn=0; original URL returned unchanged (including whitespace)');
 assert.equal(childEnv({SHEN_HOME:'temporary'}).SHEN_NO_BROWSER,'1');
 console.log('PASS child process env: SHEN_NO_BROWSER=1 survives SHEN_* cleanup');
 delete process.env.SHEN_NO_BROWSER;
 assert.equal(await openUrl(base+'/ok?a=1&b=2',options),true);
 assert.equal(calls.length,1);
 assert.equal(calls[0][1][0],base+'/ok?a=1&b=2');
 console.log(`PASS default unset: live GET ${base}/ok?a=1&b=2 -> openUrl=true spawn=1 (fake spawn only)`);
 calls=[];
 const closed=createServer();await new Promise(r=>closed.listen(0,'127.0.0.1',r));
 const dead=`http://127.0.0.1:${closed.address().port}/qr.png`;
 await new Promise(r=>closed.close(r));
 assert.equal(await openUrl(dead,options),false);
 assert.equal(calls.length,0);
 assert.equal(failures.at(-1).url,dead);
 assert.match(failures.at(-1).reason,/ECONNREFUSED/);
 console.log(`PASS closed port: openUrl=false spawn=0 ${JSON.stringify(failures.at(-1))}`);
 assert.equal(await openUrl(base+'/bad',options),false);
 assert.equal(calls.length,0);assert.match(failures.at(-1).reason,/HTTP 503/);
 console.log(`PASS HTTP 503: openUrl=false spawn=0 ${JSON.stringify(failures.at(-1))}`);
 const started=Date.now();
 assert.equal(await openUrl(base+'/hang',options),false);
 const elapsed=Date.now()-started;
 assert.equal(calls.length,0);assert.match(failures.at(-1).reason,/3000ms/);
 assert.ok(elapsed>=2800&&elapsed<4500,`timeout elapsed=${elapsed}`);
 console.log(`PASS no response: elapsed=${elapsed}ms openUrl=false spawn=0 ${JSON.stringify(failures.at(-1))}`);
 assert.equal(await openUrl(base+'/redirect',options),true);
 assert.equal(calls.length,1);
 console.log('PASS redirect to live page: openUrl=true spawn=1');
 calls=[];
 assert.equal(await openUrl('data:image/png;base64,abc',options),false);
 assert.equal(calls.length,0);
 console.log('PASS data URL: openUrl=false spawn=0');
 console.log('wechat-open-url-test: OK');
}finally{
 if(saved===undefined)delete process.env.SHEN_NO_BROWSER;else process.env.SHEN_NO_BROWSER=saved;
 server.closeAllConnections();await new Promise(r=>server.close(r));
}
