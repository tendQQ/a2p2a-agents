import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';


const {encryptAesEcb}=await import('../plugins/connector-wechat/media.mjs');
const {startWechatChannel,saveWechat}=await import('../plugins/connector-wechat/protocol.mjs');

const home=mkdtempSync(join(tmpdir(),'shen-wx-inbound-image-'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const aes=Buffer.from('0123456789abcdef','ascii');
const cipher=encryptAesEcb(png,aes);
let delivered=false;
const cdn=createServer((req,res)=>{if(req.url.startsWith('/download')){res.writeHead(200);res.end(cipher);return;}res.writeHead(404);res.end();});
await new Promise(resolve=>cdn.listen(0,'127.0.0.1',resolve));
const cdnURL=`http://127.0.0.1:${cdn.address().port}`;
let poll=0;
const api=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 const url=new URL(req.url,'http://x');
 res.writeHead(200,{'content-type':'application/json'});
 if(url.pathname.endsWith('/getupdates')&&poll++===0){
  res.end(JSON.stringify({ret:0,errcode:0,get_updates_buf:'b1',msgs:[{from_user_id:'user-image',context_token:'ctx',item_list:[{type:2,image_item:{media:{encrypt_query_param:'q',aes_key:aes.toString('base64'),full_url:`${cdnURL}/download?encrypted_query_param=q`},mid_size:String(cipher.length)}}]}]}));
  return;
 }
 res.end(JSON.stringify({ret:0,typing_ticket:'ticket'}));
});
await new Promise(resolve=>api.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${api.address().port}`;
saveWechat(home,{token:'test-token',baseURL,accountId:'acct'});
let received=null;
const channel=startWechatChannel({home,onMessage:async(text,meta)=>{received={text,meta};return '收到图片';},onEvent:()=>{}});
try{
 await new Promise(resolve=>setTimeout(resolve,500));
 assert.ok(received,'图片消息必须进入 onMessage');
 assert.equal(received.meta.sender,'user-image','必须保留原始发送者');
 assert.equal(received.meta.attachments.length,1,'必须带一个附件');
 assert.equal(received.meta.attachments[0].kind,'image');
 assert.ok(received.meta.attachments[0].file,'必须有本地图片路径');
 delivered=true;
 console.log('shen wechat-inbound-image tests: OK（图片下载、落盘、原始发送者和附件一起转发）');
}finally{
 channel.stop();await channel.done();await new Promise(resolve=>api.close(resolve));await new Promise(resolve=>cdn.close(resolve));
}
assert.ok(delivered);
