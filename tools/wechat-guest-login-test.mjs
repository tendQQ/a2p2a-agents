import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {childEnv} from './_test-env.mjs';

const entry=fileURLToPath(new URL('../bin/guest.mjs',import.meta.url));
const home=mkdtempSync(join(tmpdir(),'a2p2a-wx-guest-'));
const root=mkdtempSync(join(tmpdir(),'a2p2a-wx-guest-root-'));
const put=(file,row)=>writeFileSync(join(home,file),JSON.stringify(row));
const policy=allow=>put('permissions.json',{role:'guest',allowedRoots:[root],fileWrite:'within-roots-only',
 shell:{cwd:'within-roots-only',blockedPatterns:[]},disabledPlugins:[],network:{webSearch:false,webFetch:false},
 send:{wechat:allow?'allow':'deny',email:'queue',upload:'queue'},approvalFile:join(home,'pending-approval.json')});
const enable=enabled=>put('plugins.json',{version:1,plugins:{'connector-wechat':{enabled}}});
let calls=0,origin;
const server=createServer((req,res)=>{
 calls++;
 let reply;
 if(req.url.startsWith('/ilink/bot/get_bot_qrcode'))reply={qrcode:'local-qr',qrcode_img_content:origin+'/qr'};
 else if(req.url.startsWith('/ilink/bot/get_qrcode_status'))reply={status:'confirmed',ilink_bot_id:'fixture-bot',bot_token:'fixture-token',baseurl:origin};
 else{res.statusCode=404;reply={ret:1};}
 res.setHeader('content-type','application/json');
 res.end(JSON.stringify(reply));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
origin=`http://127.0.0.1:${server.address().port}`;
const options={cwd:root,windowsHide:true,timeout:10_000,env:childEnv({SHEN_GUEST_HOME:home,SHEN_ILINK_BASE:origin,SHEN_LANG:'en'})};
const file=join(home,'wechat.json');
const refused=()=>{
 const result=spawnSync(process.execPath,[entry,'wechat-login'],{...options,encoding:'utf8'});
 assert.equal(result.status,1,result.stderr);
 return result.stderr;
};
try{
 policy(false);enable(true);
 assert.match(refused(),/disabled/);
 policy(true);enable(false);
 assert.match(refused(),/disabled/);
 assert.equal(calls,0);
 assert.equal(existsSync(file),false);
 console.log('PASS: denied guest and disabled plugin cannot initiate QR login');
 enable(true);
 const {stdout}=await promisify(execFile)(process.execPath,[entry,'wechat-login'],options);
 assert.ok(stdout.includes(origin+'/qr'));
 assert.equal(JSON.parse(readFileSync(file,'utf8')).account_id,'fixture-bot');
 assert.equal(calls,2);
 console.log('PASS: guest command delegates to registered channel login; mock QR confirmed and persisted');
 const before=readFileSync(file,'utf8');
 assert.match(refused(),/already/i);
 assert.equal(calls,2);
 assert.equal(readFileSync(file,'utf8'),before);
 console.log('PASS: a second guest login cannot overwrite the stored login');
}finally{
 await new Promise(r=>server.close(r));
}
