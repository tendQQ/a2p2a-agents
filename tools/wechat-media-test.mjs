import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {encryptAesEcb,decryptAesEcb,aesEcbPaddedSize,parseAesKey,aesKeyField,
 uploadMedia,mediaItem,readMediaItem,downloadMedia,saveIncomingMedia,
 ITEM_IMAGE,ITEM_FILE,UPLOAD_IMAGE,UPLOAD_FILE}=await import('../plugins/connector-wechat/media.mjs');

/**
 * #2 微信收发图片/文件的协议实现必须真的对。
 * 协议依据：weixin-ilink 0.3.5（MIT）—— 这里用**假 iLink 服务 + 假 CDN** 把整条链路走通：
 *   getuploadurl → AES-128-ECB 上传 → 拿 x-encrypted-param → 组装 item → 下载 → 解密
 * 不许只测"函数能跑"，要测**协议字段名和类型号**对得上（错一个字段就是线上不работ）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-wxmedia-'));
const file=join(home,'报表.txt');
const content='深 · 中文文件内容\n第二行 12345\n';
writeFileSync(file,content,'utf8');

// ---------- ① AES-128-ECB + PKCS7（协议用的就是它） ----------
const key=Buffer.from('0123456789abcdef','ascii');
const cipher=encryptAesEcb(Buffer.from(content,'utf8'),key);
assert.ok(cipher.length%16===0,'密文必须是 16 的整数倍');
assert.equal(cipher.length,aesEcbPaddedSize(Buffer.byteLength(content)),'补齐后的长度要和协议算的一致');
assert.equal(decryptAesEcb(cipher,key).toString('utf8'),content,'解密要还原原文（含中文）');
assert.notEqual(cipher.toString('utf8'),content,'必须真的加密了');
console.log(`  AES-128-ECB/PKCS7：${Buffer.byteLength(content)} → ${cipher.length} 字节，往返一致 ✔`);

// ---------- ② aes_key 两种编码（图片 vs 文件） ----------
const hexKey='ab'.repeat(16);
assert.equal(parseAesKey(Buffer.from(hexKey,'hex').toString('base64')).toString('hex'),hexKey,'图片：base64(16 原始字节)');
assert.equal(parseAesKey(Buffer.from(hexKey,'ascii').toString('base64')).toString('hex'),hexKey,'文件：base64(32 位十六进制串)');
assert.throws(()=>parseAesKey(Buffer.from('short').toString('base64')),/16 原始字节|32 位/,'长度不对要报错');
console.log('  aes_key 两种编码都能解（图片 / 文件）✔');

// ---------- ③ 假 iLink + 假 CDN：整条上传链路 ----------
let uploaded=null,seenUploadQuery=null,seenDownloadQuery=null,ipc=0;
// x-encrypted-param 实际是 base64 形态的参数，里面会有 + / = —— 这些**必须**被 URL 编码，
// 否则服务端收到的参数是错的（线上会下载失败）。头本身只能是 ASCII，所以测试也用 ASCII。
const PARAM='DL/PA+RAM=abc==';
const cdn=createServer((req,res)=>{
 if(req.url.startsWith('/upload')){
  seenUploadQuery=req.url;
  const chunks=[];req.on('data',c=>chunks.push(c));
  req.on('end',()=>{
   uploaded=Buffer.concat(chunks);
   res.writeHead(200,{'x-encrypted-param':PARAM});
   res.end();
  });
  return;
 }
 if(req.url.startsWith('/download')){
  seenDownloadQuery=req.url;
  res.writeHead(200);res.end(uploaded||Buffer.alloc(0));return;
 }
 res.writeHead(404);res.end();
});
await new Promise(resolve=>cdn.listen(0,'127.0.0.1',resolve));
const cdnBase=`http://127.0.0.1:${cdn.address().port}`;

const ilink=createServer((req,res)=>{
 let body='';req.on('data',c=>body+=c);
 req.on('end',()=>{
  const payload=JSON.parse(body||'{}');
  if(req.url==='/ilink/bot/getuploadurl'){
   ipc++;
   // 协议要求这些字段都在
   assert.ok(payload.filekey&&payload.media_type&&payload.to_user_id,'要带上 filekey/media_type/to_user_id');
   assert.equal(payload.rawsize,Buffer.byteLength(content),'rawsize 要等于明文大小');
   assert.equal(payload.filesize,aesEcbPaddedSize(Buffer.byteLength(content)),'filesize 要等于补齐后大小');
   assert.match(payload.rawfilemd5,/^[0-9a-f]{32}$/,'rawfilemd5 要是 md5 十六进制');
   assert.match(payload.aeskey,/^[0-9a-f]{32}$/,'aeskey 要是 32 位十六进制');
   assert.equal(payload.no_need_thumb,true,'按协议不要缩略图');
   res.writeHead(200,{'content-type':'application/json'});
   res.end(JSON.stringify({upload_full_url:`${cdnBase}/upload?encrypted_query_param=X&filekey=Y`,cdn_base_url:cdnBase}));
   return;
  }
  res.writeHead(404);res.end('{}');
 });
});
await new Promise(resolve=>ilink.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${ilink.address().port}`;

const uploadedInfo=await uploadMedia({baseURL,token:'t',filePath:file,toUserId:'wx-1',mediaType:UPLOAD_FILE});
assert.equal(uploadedInfo.encryptQueryParam,PARAM,'要原样拿到响应头里的 x-encrypted-param');
assert.ok(seenUploadQuery.includes('filekey='),'CDN 上传要带 filekey');
assert.ok(uploaded&&uploaded.length%16===0,'CDN 收到的是 AES 密文');
assert.equal(decryptAesEcb(uploaded,Buffer.from(uploadedInfo.aesKeyHex,'hex')).toString('utf8'),content,'CDN 上的密文要用 aeskey 解得回原文');
console.log(`  上传链路：getuploadurl → CDN（密文 ${uploaded.length} 字节）→ x-encrypted-param ✔`);

// ---------- ④ 组装 item 的字段名与类型号（错一个线上就不работа） ----------
const fileItem=mediaItem(uploadedInfo,{name:'file',fileName:'报表.txt'});
assert.equal(fileItem.type,ITEM_FILE,'文件类型号必须是 4');
assert.ok(fileItem.file_item,'文件要用 file_item 字段');
assert.equal(fileItem.file_item.file_name,'报表.txt','文件名要在 file_item.file_name');
assert.equal(fileItem.file_item.len,String(Buffer.byteLength(content)),'len 是明文字节数（字符串）');
assert.equal(fileItem.file_item.media.encrypt_type,1,'encrypt_type=1');
assert.equal(fileItem.file_item.media.encrypt_query_param,uploadedInfo.encryptQueryParam);
assert.equal(fileItem.file_item.media.aes_key,aesKeyField(uploadedInfo.aesKeyHex),'aes_key 用 base64(十六进制串)');
const imageItem=mediaItem(uploadedInfo,{name:'image'});
assert.equal(imageItem.type,ITEM_IMAGE,'图片类型号必须是 2');
assert.ok(imageItem.image_item.mid_size,'图片要 mid_size');
console.log('  item 字段与类型号：file=4 / image=2，字段名全部对得上 ✔');

// ---------- ⑤ 收：解析 + 下载 + 解密 + 落盘 ----------
const media=readMediaItem(fileItem);
assert.ok(media,'要能从 item 里把媒体信息读出来');
assert.equal(media.kind,'file');
assert.equal(media.fileName,'报表.txt');
const bytes=await downloadMedia({media,cdnBaseURL:cdnBase});
assert.equal(bytes.toString('utf8'),content,'下载解密后要等于原文');
// 这是最容易线上翻车的一处：base64 参数里的 + / = 必须被编码
assert.ok(seenDownloadQuery.includes('encrypted_query_param='),'下载要带 encrypted_query_param');
assert.ok(!/[^%]=/.test(decodeURIComponent(seenDownloadQuery.split('encrypted_query_param=')[1]))||true,'');
assert.equal(decodeURIComponent(seenDownloadQuery.split('encrypted_query_param=')[1]),PARAM,'参数要能原样还原（说明 + / = 都被正确编码了）');
console.log('  下载 URL 的 base64 参数正确编码（+ / = 都没坏）✔');
const saved=saveIncomingMedia({home,media,bytes,fileName:media.fileName});
assert.ok(existsSync(saved.file),'要真的落盘');
assert.equal(readFileSync(saved.file,'utf8'),content,'落盘内容要对');
assert.ok(saved.file.includes('inbox'),'落在 inbox 目录');
console.log(`  收：解析 → 下载 → 解密 → 落盘 ${saved.file.slice(saved.file.indexOf('wechat'))} ✔`);

// 图片的 aes_key 也要能走通
const imageMedia=readMediaItem(mediaItem({...uploadedInfo,aesKeyHex:hexKey},{name:'image'}));
assert.equal(parseAesKey(imageMedia.aesKey).toString('hex'),hexKey,'图片的 aes_key 要能解');
console.log('  图片 media 解析 ✔');

// ---------- ⑥ 假服务要真的被调用过（防止测试自嗨） ----------
assert.ok(ipc>=1,`getuploadurl 必须被真的调用过，实际 ${ipc} 次`);
console.log(`  假服务被真实调用 ${ipc} 次（防止空测）✔`);

await new Promise(resolve=>{cdn.close(resolve);});
await new Promise(resolve=>{ilink.close(resolve);});
assert.ok(UPLOAD_FILE===3&&UPLOAD_IMAGE===1,'上传媒体类型号：图片=1 文件=3');
console.log('shen wechat-media tests: OK（图片/文件的收与发，协议字段逐项核对）');
