import {configDefaults} from '../../src/config.mjs';
import {t} from './translate.mjs';
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {basename,dirname,join} from 'node:path';

/**
 * 微信 iLink 的**媒体**收发（图片/文件/语音/视频）。
 *
 * 协议依据：PyPI `weixin-ilink` 0.3.5（**MIT**，© 2026 zongrongjin）的 SDK 实现 ——
 * 我们照它的协议事实用 Node 重写（不是抄代码，协议本身也不是代码）。要点：
 *
 *   类型号   MessageItemType  TEXT=1 IMAGE=2 VOICE=3 FILE=4 VIDEO=5
 *            UploadMediaType  IMAGE=1 VIDEO=2 FILE=3 VOICE=4
 *   上传     ① POST ilink/bot/getuploadurl 拿 upload_full_url / upload_param + cdn_base_url
 *            ② 明文用 AES-128-ECB(PKCS7) 加密
 *            ③ POST 密文到 CDN（Content-Type: application/octet-stream）
 *            ④ 响应头 x-encrypted-param = 下载用的 encrypt_query_param
 *   下载     GET <cdn>/download?encrypted_query_param=… → 密文 → AES-128-ECB 解密
 *   aes_key  图片：base64(16 原始字节)；文件/语音/视频：base64(32 位十六进制串)
 *
 * 加密用 Node 自带的 aes-128-ecb，**不引入任何依赖**。
 */
export const ITEM_TEXT=1, ITEM_IMAGE=2, ITEM_VOICE=3, ITEM_FILE=4, ITEM_VIDEO=5;
export const UPLOAD_IMAGE=1, UPLOAD_VIDEO=2, UPLOAD_FILE=3, UPLOAD_VOICE=4;
export const EP_UPLOAD_URL='ilink/bot/getuploadurl';

/** AES-128-ECB + PKCS7（Node 的 aes-128-ecb 默认就是 PKCS7 填充，正好对上协议）。 */
export function encryptAesEcb(plaintext,key){
 const cipher=createCipheriv('aes-128-ecb',key,null);
 return Buffer.concat([cipher.update(plaintext),cipher.final()]);
}
export function decryptAesEcb(ciphertext,key){
 const decipher=createDecipheriv('aes-128-ecb',key,null);
 return Buffer.concat([decipher.update(ciphertext),decipher.final()]);
}
/** PKCS7 补齐到 16 字节块后的密文长度（一定比明文多 1~16 字节）。 */
export function aesEcbPaddedSize(plainSize){return Math.ceil((plainSize+1)/16)*16;}
/** CDNMedia.aes_key 有两种编码，按解出来的长度分辨。 */
export function parseAesKey(aesKeyBase64){
 const decoded=Buffer.from(String(aesKeyBase64||''),'base64');
 if(decoded.length===16)return decoded;                       // 图片：16 原始字节
 if(decoded.length===32){                                     // 文件/语音/视频：32 位十六进制串
  const hex=decoded.toString('ascii');
  if(/^[0-9a-f]{32}$/i.test(hex))return Buffer.from(hex,'hex');
 }
 throw new Error(t('plugin.connector-wechat.wechat-media.parse-aes-key.decoded-aes-key-must', {arg1: `${decoded.length}`}));
}
/** 组装 media.aes_key 字段：base64(十六进制串) —— 官方就是这么做的。 */
export function aesKeyField(aesKeyHex){return Buffer.from(aesKeyHex,'ascii').toString('base64');}

const defaults=configDefaults('connector-wechat');
function requestBuffer(url,{method='GET',headers={},body,timeoutMs=60000}={}){
 return new Promise((resolve,reject)=>{
  const target=new URL(url);
  const send=target.protocol==='https:'?httpsRequest:httpRequest;
  const req=send({protocol:target.protocol,hostname:target.hostname,port:target.port||undefined,
   path:target.pathname+target.search,method,headers,timeout:timeoutMs},res=>{
   const chunks=[];
   res.on('data',chunk=>chunks.push(chunk));
   res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
  });
  req.on('timeout',()=>{req.destroy(new Error(`请求超时（${timeoutMs}ms）：${target.path}`));});
  req.on('error',reject);
  if(body)req.write(body);
  req.end();
 });
}
async function apiPost({baseURL,path,payload,token,timeoutMs=defaults.apiTimeoutMs}){
 const url=`${String(baseURL).replace(/\/$/,'')}/${path}`;
 const body=Buffer.from(JSON.stringify({...payload,base_info:{channel_version:'shen/0.1.0'}}),'utf8');
 const res=await requestBuffer(url,{method:'POST',timeoutMs,
  headers:{'Content-Type':'application/json','Content-Length':String(body.length),
   AuthorizationType:'ilink_bot_token','iLink-App-Id':'bot','iLink-App-ClientVersion':String((2<<16)|(2<<8)|0),
   ...(token?{Authorization:`Bearer ${token}`}:{})},body});
 if(res.status>=400)throw new Error(`${path} ${res.status}：${res.body.toString('utf8').slice(0,200)}`);
 try{return JSON.parse(res.body.toString('utf8'));}catch{throw new Error(t('plugin.connector-wechat.wechat-media.api-post.path-did-return-json', {path: `${path}`}));}
}

/**
 * 上传一个本地文件到微信 CDN。返回可用于组装消息的字段。
 * @returns {{filekey,aesKeyHex,encryptQueryParam,rawSize,cipherSize}}
 */
export async function uploadMedia({baseURL,token,filePath,toUserId,mediaType,cdnBaseURL,apiTimeoutMs=defaults.apiTimeoutMs,timeoutMs=defaults.mediaTimeoutMs}){
 const plaintext=readFileSync(filePath);
 const rawSize=plaintext.length;
 const rawFileMd5=createHash('md5').update(plaintext).digest('hex');
 const cipherSize=aesEcbPaddedSize(rawSize);
 const filekey=randomBytes(16).toString('hex');
 const aesKey=randomBytes(16);
 const aesKeyHex=aesKey.toString('hex');

 const got=await apiPost({baseURL,token,path:EP_UPLOAD_URL,timeoutMs:apiTimeoutMs,payload:{
  filekey,media_type:Number(mediaType),to_user_id:String(toUserId),
  rawsize:rawSize,rawfilemd5:rawFileMd5,filesize:cipherSize,
  no_need_thumb:true,aeskey:aesKeyHex,
 }});
 const uploadURL=String(got?.upload_full_url||'').trim()
  ||(got?.upload_param
   ?`${String(got?.cdn_base_url||cdnBaseURL||'').replace(/\/$/,'')}/upload?encrypted_query_param=${encodeURIComponent(got.upload_param)}&filekey=${encodeURIComponent(filekey)}`
   :'');
 if(!uploadURL)throw new Error(t('plugin.connector-wechat.wechat-media.upload-media.cannot-upload-server-returned'));
 if(got?.cdn_base_url)cdnBaseURL=got.cdn_base_url;

 const ciphertext=encryptAesEcb(plaintext,aesKey);
 const res=await requestBuffer(uploadURL,{method:'POST',timeoutMs,
  headers:{'Content-Type':'application/octet-stream','Content-Length':String(ciphertext.length)},body:ciphertext});
 if(res.status>=400)throw new Error(t('plugin.connector-wechat.wechat-media.upload-media.cdn-upload-failed-arg1', {arg1: `${res.status}`, arg2: `${String(res.headers['x-error-message']||res.body.toString('utf8').slice(0,120))}`}));
 const encryptQueryParam=res.headers['x-encrypted-param'];
 if(!encryptQueryParam)throw new Error(t('plugin.connector-wechat.wechat-media.upload-media.cdn-upload-succeeded-but'));
 return {filekey,aesKeyHex,encryptQueryParam:String(encryptQueryParam),rawSize,cipherSize,cdnBaseURL};
}

/** 组装 image_item / file_item（字段名与类型号照协议）。 */
export function mediaItem(uploaded,{name,fileName}={}){
 const media={encrypt_query_param:uploaded.encryptQueryParam,aes_key:aesKeyField(uploaded.aesKeyHex),encrypt_type:1};
 switch(name){
  case 'image':return {type:ITEM_IMAGE,image_item:{media,mid_size:uploaded.cipherSize}};
  case 'video':return {type:ITEM_VIDEO,video_item:{media,video_size:uploaded.cipherSize}};
  case 'voice':return {type:ITEM_VOICE,voice_item:{media,encode_type:7,playtime:1000}};
  case 'file':
  default:return {type:ITEM_FILE,file_item:{media,file_name:fileName||'文件',len:String(uploaded.rawSize)}};
 }
}

/** 从收到的 item 里取出媒体信息（图片/文件/语音/视频都认）。 */
export function readMediaItem(item){
 const type=Number(item?.type);
 const body=item?.image_item||item?.file_item||item?.voice_item||item?.video_item;
 if(!body||!body.media)return null;
 return {
  type,
  kind:{[ITEM_IMAGE]:'image',[ITEM_VOICE]:'voice',[ITEM_FILE]:'file',[ITEM_VIDEO]:'video'}[type]||'unknown',
  encryptQueryParam:body.media.encrypt_query_param||body.media.encrypt_query_param_alt||'',
  fullURL:body.media.full_url||'',
  aesKey:body.media.aes_key||'',
  cdnBaseURL:body.media.cdn_base_url||body.media.cdnBaseURL||'',
   fileName:body.file_name||body.voice_item?.text||'',
  size:Number(body.mid_size||body.file_size||body.video_size||body.len||0)||0,
 };
}

/** 下载并解密（图片/文件/语音/视频同一套）。 */
export async function downloadMedia({media,cdnBaseURL,timeoutMs=defaults.mediaTimeoutMs}){
 const url=media.fullURL||`${String(cdnBaseURL).replace(/\/$/,'')}/download?encrypted_query_param=${encodeURIComponent(media.encryptQueryParam)}`;
 const res=await requestBuffer(url,{method:'GET',timeoutMs});
 if(res.status>=400)throw new Error(t('plugin.connector-wechat.wechat-media.download-media.cdn-download-failed-arg1', {arg1: `${res.status}`}));
 return decryptAesEcb(res.body,parseAesKey(media.aesKey));
}

/** 把收到的媒体存到本地（默认 ~/.shen/wechat/inbox/），返回落盘路径。 */
export function saveIncomingMedia({home,media,bytes,fileName}){
 const dir=join(home,'wechat','inbox');
 mkdirSync(dir,{recursive:true});
 const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
 const safeName=(fileName||'').replace(/[\\/:*?"<>|]/g,'_').slice(0,60);
 const fallbackExt={image:'.png',voice:'.silk',file:'.bin',video:'.mp4'}[media.kind]||'.bin';
 const name=safeName||`${media.kind}-${stamp}${fallbackExt}`;
 // 同一秒内图片常无文件名，不能让后图覆盖前图。wx 同时保证跨进程也不撞写。
 for(let seq=0;;seq++){
  const file=join(dir,`${stamp}-${seq?seq+'-':''}${name}`);
  try{writeFileSync(file,bytes,{flag:'wx'});return {file,dir,bytes:bytes.length};}
  catch(error){if(error.code!=='EEXIST')throw error;}
 }
}
void basename;void dirname;
