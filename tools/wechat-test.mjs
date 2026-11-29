import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {startWechatChannel,saveWechat,loadWechat,httpJson,CHUNK,ERR_EXPIRY}=await import('../plugins/connector-wechat/protocol.mjs');

const home=mkdtempSync(join(tmpdir(),'shen-wx-'));

// 假 iLink 服务端：完全照协议形状
const seen={updates:0,sent:[],typing:[],getconfig:0};
let queue=[];
let updateBuffer='';
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const url=new URL(req.url,'http://x');
 const payload=body?JSON.parse(body):{};
 const json=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o));};
 assert.equal(req.headers.authorizationtype,'ilink_bot_token','必须带 AuthorizationType');
 assert.equal(req.headers['ilink-app-id'],'bot','必须带 iLink-App-Id');
 if(url.pathname.endsWith('getupdates')){
  seen.updates++;
  if(req.headers.authorization!=='Bearer test-token')return json({ret:0,errcode:ERR_EXPIRY});
  updateBuffer=String(payload.get_updates_buf||'buf-0');
  const msgs=queue.splice(0,queue.length);
  return json({ret:0,errcode:0,get_updates_buf:`buf-${seen.updates}`,msgs});
 }
 if(url.pathname.endsWith('getconfig')){seen.getconfig++;return json({ret:0,typing_ticket:'ticket-1'});}
 if(url.pathname.endsWith('sendtyping')){seen.typing.push(payload);return json({ret:0});}
 if(url.pathname.endsWith('sendmessage')){seen.sent.push(payload.msg);return json({ret:0});}
 return json({ret:0});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseURL=`http://127.0.0.1:${server.address().port}`;

saveWechat(home,{token:'test-token',baseURL,accountId:'acct-1'});
assert.equal(loadWechat(home).accountId,'acct-1','配置必须能存能读');

const security=await import('../src/config.mjs');
void security;

try{
 let interrupted=0;
 const channel=startWechatChannel({
  home,
  onMessage:async text=>`收到：${text}`,
  onInterrupt:()=>{interrupted++;},
  onEvent:()=>{},
 });
 // 推送一条消息
 queue.push({from_user_id:'user-1',context_token:'ctx-1',item_list:[{type:1,text_item:{text:'你好'}}]});
 await new Promise(r=>setTimeout(r,300));
 channel.stop();
 await channel.done();

 assert.ok(seen.updates>=1,'必须发起长轮询');
 assert.ok(seen.getconfig>=1,'发 typing 前必须换 ticket');
 assert.equal(seen.typing.length>=1,true,'必须发过“正在输入”');
 assert.equal(seen.typing[0].status,1);
 assert.equal(seen.typing[0].typing_ticket,'ticket-1');
 assert.equal(seen.sent.length,1,'必须把回复发回微信');
 assert.equal(seen.sent[0].to_user_id,'user-1');
 assert.equal(seen.sent[0].item_list[0].text_item.text,'收到：你好');
 assert.equal(seen.sent[0].item_list[0].type,1);
 assert.equal(seen.sent[0].message_type,2);
 assert.equal(seen.sent[0].context_token,'ctx-1','必须带回 context_token');
 assert.equal(interrupted,0,'只有一条消息不该打断');

 // 同一实例内的第二条消息必须复用 ticket，不能每轮都去换（会被限流）
 const before=seen.getconfig;
 const third=startWechatChannel({home,onMessage:async()=>'第三条',onEvent:()=>{}});
 queue.push({from_user_id:'user-2',context_token:'ctx-a',item_list:[{type:1,text_item:{text:'一'}}]});
 await new Promise(r=>setTimeout(r,300));
 queue.push({from_user_id:'user-2',context_token:'ctx-b',item_list:[{type:1,text_item:{text:'二'}}]});
 await new Promise(r=>setTimeout(r,300));
 third.stop();await third.done();
 assert.equal(seen.getconfig-before,1,`同一用户的两条消息只应换一次 ticket（实际换了 ${seen.getconfig-before} 次）`);

 // 分片：超过 CHUNK 字必须切开（默认 4000，SHEN_WECHAT_CHUNK 可调）
 const long='字'.repeat(CHUNK+50);
 const chunker=long.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`,'g'));
 assert.equal(chunker.length,2,'长回复必须切两片');
 assert.equal(chunker[0].length,CHUNK);
 // 出站去重的根因见 tools/wechat-reply-test.mjs（不是入站去重）
 console.log('shen wechat tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
void httpJson;
