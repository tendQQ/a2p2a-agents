import {configDefaults,resolvePluginSettings} from 'a2p2a-agents/host';
import {t} from './translate.mjs';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {chmodSync,existsSync} from 'node:fs';
import {join,basename,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {readJson,atomicJson} from 'a2p2a-agents/host';
import {readMediaItem,downloadMedia,saveIncomingMedia,ITEM_TEXT,
 uploadMedia,mediaItem,UPLOAD_IMAGE,UPLOAD_FILE} from './media.mjs';
import {
 loadSync,saveSync,getOwner,saveOwner,queueOutbox,drainOutbox,
 requestStop,clearStop,isStopRequested,acquireConnectorLock,wechatDir,STOP_WORDS,
 outboxStats,outboxReport,clearWechatState,outboxIdState,
 loadChannelHealth,saveChannelHealth,recordReadError,channelHealthPath,readErrorsPath,
} from './store.mjs';
// C3：长轮询主循环的骨架（游标 / 幂等 id / 每条独立失败 / 失败分级 / 一天判死）
import {createChannelSkeleton,classifyReadFailure,FAIL_ESCALATE_AFTER,DEAD_AFTER_MS} from 'a2p2a-agents/host';

// 落盘层的口子在这里一并转出去，接线时只 import 这一个文件就够
export {loadSync,saveSync,getOwner,saveOwner,queueOutbox,drainOutbox,requestStop,clearStop,isStopRequested,wechatDir,STOP_WORDS,outboxStats,outboxReport,clearWechatState,outboxIdState};
// 通道骨架的口子也一并转出去：验分级/骨架不用去 import 两个文件
export {classifyReadFailure,FAIL_ESCALATE_AFTER,DEAD_AFTER_MS,loadChannelHealth,saveChannelHealth,recordReadError,channelHealthPath,readErrorsPath};

/**
 * 微信（iLink 机器人协议）通道。
 * 协议形状照抄 deep/src/wechat/wx.py 的实测值，但没有复用它的进程模型：
 * 这里是 Node 原生实现，收消息跑前端会话、回消息直接发，不再经 Python。
 *
 * 说明：真正登录需要账号本人扫码，且只有你自己的网络能连上 ilinkai。
 * 本文件只保证协议报文与错误处理正确，并对「过期 -14」「分片」「typing 票据缓存」做了实现。
 *
 * 持久化（<home>/wechat/）在 wechat-store.mjs：游标、owner、outbox、stop 标记、.pid 判重。
 */
export const ILINK_BASE=process.env.SHEN_ILINK_BASE||'https://ilinkai.weixin.qq.com';
const EP={
 QR:'ilink/bot/get_bot_qrcode',
 QR_STATUS:'ilink/bot/get_qrcode_status',
 UPDATES:'ilink/bot/getupdates',
 SEND:'ilink/bot/sendmessage',
 TYPING:'ilink/bot/sendtyping',
 GET_CONFIG:'ilink/bot/getconfig',
};
const APP_ID='bot';
const APP_VER=String((2<<16)|(2<<8)|0);
const defaults=configDefaults('connector-wechat');
// ITEM_TEXT 与媒体类型号统一由 wechat-media.mjs 提供（协议常量只有一个真相）
const MSG_BOT=2, MSG_FINISH=2, TYPING_START=1;
const IMAGE_BURST_MS=250, IMAGE_BURST_MAX_MS=750;
function imageMediaType(bytes,fileName=''){
 const ext=String(fileName).split('.').pop().toLowerCase();
 const byName={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'}[ext];
 const b=Buffer.from(bytes||[]);
 if(b[0]===0xFF&&b[1]===0xD8)return 'image/jpeg';
 if(b[0]===0x89&&b[1]===0x50&&b[2]===0x4E&&b[3]===0x47)return 'image/png';
 if(b.toString('ascii',0,4)==='GIF8')return 'image/gif';
 if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
 return byName||'';
}
/**
 * 单条消息的切分长度。
 * 用户口径：别动不动就切（切了就是多发几条，中间一条被限流，整段回复就没了）。
 * 默认放宽到 4000；SHEN_WECHAT_CHUNK 可调；设 0 或 off = **不切**，整段发一条。
 */
const CHUNK_SETTING=process.env.SHEN_WECHAT_CHUNK;
export const CHUNK=(()=>{
 if(CHUNK_SETTING===undefined)return 4000;
 if(/^(0|off|none|false)$/i.test(String(CHUNK_SETTING).trim()))return 0;
 const value=Number(CHUNK_SETTING);
 return Number.isFinite(value)&&value>0?Math.floor(value):0;
})();
/** 发送失败重试次数：iLink 偶尔限流，重试比直接丢掉强。 */
export const ERR_EXPIRY=-14;

export function wechatConfigPath(home){return join(home,'wechat.json');}
export function loadWechat(home){
 const raw=readJson(wechatConfigPath(home),{});
 return raw?.token?{token:raw.token,baseURL:raw.base_url||raw.baseURL||ILINK_BASE,accountId:raw.account_id||raw.accountId||''}:null;
}
export function saveWechat(home,{token,baseURL,accountId}){
 const file=wechatConfigPath(home);
 atomicJson(file,{token,base_url:baseURL||ILINK_BASE,account_id:accountId||''});
 try{chmodSync(file,0o600);}catch{}
 return file;
}
export function hasWechat(home){return Boolean(loadWechat(home));}
/**
 * 真的问一次服务端：这个 token 还能不能用。
 * ★ 以前"配置文件存在 = 已登录"，token 过期了还照样报"已登录"，
 *   用户看到的就是"显示连上了、微信里发消息没反应"（2026-10-31 实测）。
 * getconfig 不消费消息，所以可以放心拿来探活；带上 ilink_user_id 时 ret=0 才算真的通。
 * 返回 {ok, expired, verified, reason}。
 */
export async function probeLogin({token,baseURL=ILINK_BASE,insecure=false,userId='',timeoutMs=12_000,signal}={}){
 if(!token)return {ok:false,expired:false,verified:false,reason:t('plugin.connector-wechat.wechat.probe-login.no-token-signed')};
 try{
  const body=userId?{ilink_user_id:userId}:{};
  const res=await httpJson(`${String(baseURL).replace(/\/$/,'')}/${EP.GET_CONFIG}`,{body,token,timeoutMs,insecure,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):undefined});
  const code=Number(res?.errcode??res?.ret??0);
  if(code===0)return {ok:true,expired:false,verified:true,reason:''};
  if(code===ERR_EXPIRY)return {ok:false,expired:true,verified:true,reason:t('plugin.connector-wechat.wechat.probe-login.login-expired-errcode-code', {code: `${code}`, arg2: `${res?.errmsg?` ${res.errmsg}`:''}`})};
  // ret=-2 = 参数不全（缺 ilink_user_id），说明 token 本身被接受了，只是探不到更细的东西
  if(code===-2)return {ok:true,expired:false,verified:false,reason:t('plugin.connector-wechat.wechat.probe-login.token-accepted-but-further', {arg1: `${res?.errmsg||''}`})};
  return {ok:false,expired:false,verified:true,reason:t('plugin.connector-wechat.wechat.probe-login.api-returned-code-arg2', {code: `${code}`, arg2: `${res?.errmsg?`（${res.errmsg}）`:''}`})};
 }catch(error){
  // 网络问题不是"登录过期"：要说清楚是探测失败，别把人往重新扫码上引
  return {ok:false,expired:false,verified:false,reason:t('plugin.connector-wechat.wechat.probe-login.login-check-failed-network', {arg1: `${String(error?.message||error)}`})};
 }
}

/**
 * 把**通道状态**翻成人话（别再用"配置文件存在就算已登录"这种含糊判断）。
 * 状态来自通道插件自己上报：ready / not_configured / expired / offline / …
 */
export function wechatStateLabel(state){
 switch(String(state||'')){
  case 'ready':return t('plugin.connector-wechat.wechat.wechat-state-label.signed');
  case 'not_configured':return t('plugin.connector-wechat.wechat.wechat-state-label.signed-out');
  case 'expired':return t('plugin.connector-wechat.wechat.wechat-state-label.login-expired');
  case 'offline':return t('plugin.connector-wechat.wechat.wechat-state-label.offline');
  case 'send_failed':return t('plugin.connector-wechat.wechat.wechat-state-label.could-send');
  case 'unknown':default:return t('plugin.connector-wechat.wechat.wechat-state-label.unknown');
 }
}

function headers(token){
 const h={
  'Content-Type':'application/json',
  'AuthorizationType':'ilink_bot_token',
  'iLink-App-Id':APP_ID,
  'iLink-App-ClientVersion':APP_VER,
 };
 if(token)h.Authorization=`Bearer ${token}`;
 return h;
}
function clientId(){return String((randomBytes(4).readUInt32BE(0)&0x7FFFFFFF)|0x40000000);}

/** 用显式 https/http 请求，而不是 fetch：需要按需关闭证书校验与自定义超时。 */
export function httpJson(url,{method='POST',body,token,timeoutMs=defaults.apiTimeoutMs,insecure=false,signal}={}){
 const target=new URL(url);
 const transport=target.protocol==='http:'?httpRequest:httpsRequest;
 return new Promise((resolve,reject)=>{
  const payload=body===undefined?undefined:Buffer.from(JSON.stringify(body),'utf8');
  const req=transport({
   protocol:target.protocol,hostname:target.hostname,port:target.port||undefined,
   path:target.pathname+target.search,method,
   headers:{...headers(token),...(payload?{'Content-Length':payload.length}:{})},
   rejectUnauthorized:!insecure,
   timeout:timeoutMs,signal,
  },response=>{
   let text='';response.setEncoding('utf8');
   response.on('data',chunk=>{text+=chunk;});
   response.on('end',()=>{
    try{
     const parsed=text?JSON.parse(text):{};
     // ★ C4：把 HTTP 状态码挂在**不可枚举**属性上。
     //   为什么不用可枚举字段：那是协议对象的形状，加一个键就可能让别处的比较/序列化变样；
     //   defineProperty 让旧代码拿到的对象一个字节都不变，而失败分级看得见"这是 404"。
     //   404 要重试（可能是权限丢了/游标失效），不许当成"消息不存在"直接丢。
     try{Object.defineProperty(parsed,'__httpStatus',{value:Number(response.statusCode)||0,enumerable:false,configurable:true});}catch{}
     resolve(parsed);
    }catch(error){
     const failure=new Error(t('plugin.connector-wechat.wechat.failure.response-json-arg1', {arg1: `${text.slice(0,200)}`}));
     failure.status=Number(response.statusCode)||0;
     reject(failure);
    }
   });
  });
  req.on('timeout',()=>{req.destroy(new Error(`请求超时（${timeoutMs}ms）`));});
  req.on('error',reject);
  if(payload)req.write(payload);
  req.end();
 });
}

export async function fetchQrCode(baseURL=ILINK_BASE,{insecure=false,signal}={}){
 return httpJson(`${baseURL.replace(/\/$/,'')}/${EP.QR}?bot_type=3`,{method:'GET',timeoutMs:20_000,insecure,signal});
}
/**
 * 二维码状态的**长轮询**超时。
 * ★ 实测（2026-10-31）：服务端在"还没扫"时会把这个请求挂住约 30 秒（实测 30.05s / 30.06s）才回 wait。
 *   以前这里按 15 秒切断，于是**每一次轮询都判成超时**，屏幕上刷 `iLink 报错：请求超时（15000ms）`，
 *   而且永远等不到扫码确认 —— 用户重新扫码也登不上去。必须比服务端的长轮询更长。
 */
const QR_POLL_TIMEOUT_MS=Number(process.env.SHEN_QR_POLL_TIMEOUT_MS)||40_000;
export async function qrStatus(baseURL,qrId,{insecure=false,timeoutMs=QR_POLL_TIMEOUT_MS,signal}={}){
 return httpJson(`${baseURL.replace(/\/$/,'')}/${EP.QR_STATUS}?qrcode=${encodeURIComponent(qrId)}`,{method:'GET',timeoutMs,insecure,signal});
}

/** 下载二进制（二维码图片）。 */
export function httpBinary(url,{timeoutMs=20000,insecure=false,headers:extraHeaders={},signal}={}){
 const target=new URL(url);
 const transport=target.protocol==='http:'?httpRequest:httpsRequest;
 return new Promise((resolve,reject)=>{
  const req=transport({
   protocol:target.protocol,hostname:target.hostname,port:target.port||undefined,
   path:target.pathname+target.search,method:'GET',
   headers:{'User-Agent':'shen',...extraHeaders},rejectUnauthorized:!insecure,timeout:timeoutMs,signal,
  },response=>{
   const chunks=[];
   response.on('data',chunk=>chunks.push(chunk));
   response.on('end',()=>resolve({status:response.statusCode,body:Buffer.concat(chunks),
    contentType:String(response.headers?.['content-type']||'')}));
  });
  req.on('timeout',()=>req.destroy(new Error(t('plugin.connector-wechat.wechat.http-binary.download-timed-out-timeout-ms', {timeoutMs: `${timeoutMs}`}))));
  req.on('error',reject);
  req.end();
 });
}

/**
 * 用系统默认浏览器打开一个地址（二维码现在是**地址**，不再自己写网页）。
 *
 * ★ 两条踩过的坑：
 *   1. **别走 `cmd /c start`**：cmd 会把 URL 里的 `&` 当成命令分隔符，地址被截断
 *      → 浏览器打开的是半个地址 → 报"网络错误"。`explorer.exe <url>` 不经 shell 解析。
 *   2. **`data:` 地址打不开**：那是给浏览器地址栏/页面用的，shell 不认；
 *      这时返回 false，由调用方把地址交给用户自己粘（我们**不写文件**）。
 */
// SHEN_NO_BROWSER=1 禁止所有系统打开；失败仍返回 false，地址/原因由 onFailure 交回调用方。
export async function openUrl(url,{spawnFn=spawn,onFailure=()=>{},signal}={}){
 const original=String(url||'');
 const target=original.trim();
 const fail=reason=>{onFailure({url:original,reason});return false;};
 if(process.env.SHEN_NO_BROWSER==='1')return fail(t('plugin.connector-wechat.wechat.open-url.automatic-browser-launch-disabled'));
 if(!target)return fail(t('plugin.connector-wechat.wechat.open-url.url-empty'));
 if(/^data:/i.test(target))return fail(t('plugin.connector-wechat.wechat.open-url.paste-data-url-into'));
 if(/^https?:/i.test(target)){
  try{
   // GET 跟随重定向；总时限覆盖 DNS/连接/响应头，拿到头就取消正文，避免下载整个页面。
   const timeout=AbortSignal.timeout(3000);
   const response=await fetch(target,{method:'GET',signal:signal?AbortSignal.any([signal,timeout]):timeout});
   await response.body?.cancel();
   if(!response.ok)return fail(t('plugin.connector-wechat.wechat.open-url.url-check-failed-http', {arg1: `${response.status}`}));
  }catch(error){
   const reason=error?.name==='TimeoutError'?t('plugin.connector-wechat.wechat.reason.request-timed-out-ms')
    :[error?.message,error?.cause?.code,error?.cause?.message].filter(Boolean).join('；');
   return fail(t('plugin.connector-wechat.wechat.open-url.url-check-failed-reason', {reason: `${reason}`}));
  }
 }
 try{
  signal?.throwIfAborted();
  const command=process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open';
  const child=spawnFn(command,[target],{detached:true,stdio:'ignore',...(process.platform==='win32'?{windowsHide:true}:{})});
  await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve);});
  child.unref();
  return true;
 }catch(error){return fail(t('plugin.connector-wechat.wechat.open-url.could-start-browser-arg1', {arg1: `${error?.message||error}`}));}
}

function imageMagic(buffer){
 if(buffer.length<12)return '';
 if(buffer[0]===0x89&&buffer[1]===0x50)return 'png';
 if(buffer[0]===0xff&&buffer[1]===0xd8)return 'jpg';
 if(buffer.slice(0,3).toString('latin1')==='GIF')return 'gif';
 if(buffer.slice(0,4).toString('latin1')==='RIFF'&&buffer.slice(8,12).toString('latin1')==='WEBP')return 'webp';
 if(buffer.slice(0,4).toString('latin1')==='<svg'||buffer.slice(0,5).toString('latin1')==='<?xml')return 'svg';
 return '';
}
/** 有些服务端会给“光秃秃的 base64”，没有 data: 前缀 —— 必须能认出来。
 *  长度只是粗筛，真正的判据是解码后能不能认出图片魔数。 */
function looksLikeBareBase64(text){
 const trimmed=String(text||'').trim();
 return trimmed.length>=24&&/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed);
}

/**
 * 不是图片时，把**到底回了什么**说清楚。
 * 只说"可能白屏"等于什么都没说：iLink 这种接口出错时常常是 HTTP 200 + 一段 JSON 错误，
 * 那才是最该看见的东西（状态码、Content-Type、字节数、JSON 内容或开头几十个字）。
 */
function describeBadPayload({status,body,contentType}={}){
 const type=contentType||t('plugin.connector-wechat.wechat.type.no-content-type');
 const bytes=body?.length??0;
 const text=(body||Buffer.alloc(0)).slice(0,400).toString('utf8').trim();
 let shape='';
 if(text){
  try{
   const parsed=JSON.parse(text);
   shape=`；JSON：${JSON.stringify(parsed).slice(0,200)}`;
  }catch{
   shape=t('plugin.connector-wechat.wechat.describe-bad-payload.starts-arg1', {arg1: `${text.slice(0,160).replace(/\s+/g,' ')}`});
  }
 }
 return t('plugin.connector-wechat.wechat.describe-bad-payload.response-image-http-status', {status: `${status}`, type: `${type}`, bytes: `${bytes}`, shape: `${shape}`});
}
/**
 * 把服务端给的二维码值**归一成一个能直接显示的地址**。
 *
 * ★ 用户口径（2026-10-17）："别老是给我报一个文件地址，直接把那个网页发过来——
 *   那网页可以直接显示，不需要你自己乱写 UI。" 所以这里**不再生成任何 HTML/图片文件**，
 *   只回一个 URL（http(s) 或 data:），由调用方把它交给用户/浏览器。
 *
 * 认得这几种形状：
 *   · http(s)://…            → 原样给（先探一下：不是图片就把原因一起带回来）
 *   · data:image/…           → 原样给（浏览器直接显示）
 *   · 裸 base64（有图片魔数） → 包成 data:image/<ext>;base64,…
 *   · 一段 <svg> 文本         → 包成 data:image/svg+xml;base64,…
 *   · 其它                    → url 为空，把原始值截一段回来让人排查
 */
export async function resolveQrTarget(home,{qrImage,insecure=false,signal}={}){
 void home;
 const raw=String(qrImage||'').trim();
 if(!raw)return {url:'',kind:'empty',note:t('plugin.connector-wechat.wechat.resolve-qr-target.server-did-provide-qr')};

 // ① data: 形式：浏览器能直接显示，原样用
 if(raw.startsWith('data:'))return {url:raw,kind:'data'};

 // ② 裸 base64：认得出图片魔数就包成 data URL
 if(looksLikeBareBase64(raw)){
  try{
   const buffer=Buffer.from(raw.replace(/\s/g,''),'base64');
   const magic=imageMagic(buffer);
   if(magic)return {url:`data:image/${magic==='jpg'?'jpeg':magic};base64,${raw.replace(/\s/g,'')}`,kind:'base64'};
  }catch{/* 认不出就继续往下走 */ }
 }

 // ③ 网址：先探一下。是图片/是网页都原样给（**网页才是常态**：iLink 给的就是一个扫码落地页），
 //    只有真出错（非 2xx / JSON 错误）才把原因附上
 if(/^https?:\/\//.test(raw)){
  try{
   // 带上 iLink 的 App 头：图片可能由同一套接口托管，缺 App-Id 时会给 200 + 一段 JSON 错误
   const {Authorization:_drop,...appHeaders}=headers();
   const result=await httpBinary(raw,{insecure,headers:appHeaders,signal});
   const ok=result.status>=200&&result.status<300;
   const magic=ok?imageMagic(result.body):'';
   if(magic)return {url:raw,kind:'image'};
   const type=String(result.contentType||'');
   const head=result.body.slice(0,200).toString('utf8');
   // iLink 实测：二维码地址回的是 https://liteapp.weixin.qq.com/q/… 这样的**网页**（text/html），
   // 浏览器打开就能扫码 —— 这不是错误，不许报警吓人。
   if(ok&&(/text\/html/i.test(type)||/^\s*(<!doctype html|<html)/i.test(head))){
    return {url:raw,kind:'page'};
   }
   return {url:raw,kind:'url',note:describeBadPayload(result)};
  }catch(error){
   return {url:raw,kind:'url',note:t('plugin.connector-wechat.wechat.resolve-qr-target.could-fetch-url-arg1', {arg1: `${error.message}`})};
  }
 }

 // ④ 一段 svg 文本：包成 data URL
 if(/<svg[\s>]/i.test(raw)){
  return {url:`data:image/svg+xml;base64,${Buffer.from(raw,'utf8').toString('base64')}`,kind:'svg'};
 }

 // ⑤ 认不出来：不硬凑，把原始值截一段回去
 return {url:'',kind:'text',note:t('plugin.connector-wechat.wechat.resolve-qr-target.unrecognized-qr-code-format'),raw:raw.slice(0,2000)};
}

/**
 * 登录单飞：**同一时刻只允许一个登录轮询**。
 *
 * 用户实测（2026-10-17）：登录成功后还在不停报 `iLink 报错：请求超时（15000ms）`。
 * 根因是重复点了"扫码登录"/重复进设置，起了**两个轮询**：一个确认成功后，
 * 另一个还拿着作废的二维码每 2 秒问一次 qrStatus，每次都撞 15 秒超时。
 * 这里在源头上只留一个；后来者拿到的是同一个 Promise（也能拿到结果）。
 */
const loginInFlight=new Map();
// A new caller may stop waiting without cancelling a login owned by another caller.
async function waitForLogin(run,signal){
 if(!signal)return run;
 signal.throwIfAborted();
 let onAbort;
 const aborted=new Promise((_,reject)=>{
  onAbort=()=>reject(signal.reason);
  signal.addEventListener('abort',onAbort,{once:true});
 });
 try{return await Promise.race([run,aborted]);}
 finally{signal.removeEventListener('abort',onAbort);}
}
export async function loginWechat(home,{onEvent=()=>{},insecure=false,timeoutMs,initialOnly=false,signal}={}){
 signal?.throwIfAborted();
 timeoutMs??=resolvePluginSettings({home,id:'connector-wechat'}).loginTimeoutMs;
 const key=resolve(home);
 const active=loginInFlight.get(key);
 if(active){
  if(active.initialOnly===initialOnly)return waitForLogin(active.run,signal);
  await waitForLogin(active.run.catch(()=>{}),signal);
  return loginWechat(home,{onEvent,insecure,timeoutMs,initialOnly,signal});
 }
 if(initialOnly&&existsSync(wechatConfigPath(home)))return {alreadyConfigured:true};
 const run=loginOnce(home,{onEvent,insecure,timeoutMs,initialOnly,signal}).finally(()=>loginInFlight.delete(key));
 loginInFlight.set(key,{initialOnly,run});
 return run;
}

// The restricted login entry must never replace an existing account.
export async function loginInitial(home,{insecure=false,onQr=()=>{},timeoutMs}={}){
 if(existsSync(wechatConfigPath(home)))return {alreadyConfigured:true};
 const result=await loginWechat(home,{insecure,initialOnly:true,timeoutMs,onEvent:event=>{
  if(event.type==='qr')onQr(event.qrImage);
 }});
 return {alreadyConfigured:result?.alreadyConfigured===true,result:result?.alreadyConfigured?null:result};
}

/** 真正的登录流程：拿二维码 → 等扫码确认 → 保存配置。需要账号本人扫码，无法自动化。 */
async function loginOnce(home,{onEvent=()=>{},insecure=false,timeoutMs,initialOnly=false,signal}={}){
 let base=ILINK_BASE;
 const qrSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(20_000)]):undefined;
 const qr=await fetchQrCode(base,{insecure,signal:qrSignal});
 signal?.throwIfAborted();
 const qrId=String(qr?.qrcode||'');
 const qrImage=String(qr?.qrcode_img_content||'');
 if(!qrId||!qrImage)throw new Error(t('plugin.connector-wechat.wechat.login-once.could-get-qr-code', {arg1: `${JSON.stringify(qr).slice(0,200)}`}));
 onEvent({type:'qr',qrId,qrImage});
 const deadline=Date.now()+timeoutMs;
 // 同一个错误**别每 2 秒刷一次**（用户实测：屏幕被 `iLink 报错：请求超时（15000ms）` 刷屏）。
 // 相同内容 30 秒内只报一次；换了个错误（或过了 30 秒）再报。
 let lastErrText='';
 let lastErrAt=0;
 const reportError=message=>{
  const text=String(message||'').trim()||t('plugin.connector-wechat.wechat.text.unknown-error');
  const now=Date.now();
  if(text===lastErrText&&now-lastErrAt<30_000)return;
  lastErrText=text;
  lastErrAt=now;
  onEvent({type:'qr-error',message:text});
 };
 while(Date.now()<deadline){
  await delay(2000,undefined,{signal});
  let status;
  try{status=await qrStatus(base,qrId,{insecure,signal});}
  catch(error){
   signal?.throwIfAborted();
   const message=String(error?.message||error);
   // ★ 长轮询超时是**正常现象**（服务端没状态变化时会把请求挂约 30 秒）：
   //   这不是"iLink 报错"，安静地继续等下一轮就行。以前把它当错误报，屏幕上就刷
   //   `iLink 报错：请求超时（15000ms）`，而人还在那儿等二维码（2026-10-31 实测）。
   if(/超时/.test(message))continue;
   reportError(message);
   continue;
  }
  // ★ 上游报错**不许**当成"还在等"咽下去：iLink 出错时回 {ret:非0, err_msg:"…"}，
  //   手机那边往往只弹一句"网络错误"，PC 这边要是不报就成了哑巴（用户只能干等到超时）。
  const ret=Number(status?.ret??0);
  const errMsg=String(status?.err_msg||status?.errmsg||'').trim();
  if(ret!==0||errMsg){
   reportError(errMsg||t('plugin.connector-wechat.wechat.login-once.i-link-returned-ret-ret', {ret: `${ret}`}));
   continue;
  }
  const state=String(status?.status||'wait');
  if(state==='wait')continue;
  if(state==='scaned'){onEvent({type:'qr-scaned'});continue;}
  if(state==='scaned_but_redirect'){
   const host=String(status?.redirect_host||'');
   if(host)base=`https://${host}`;
   onEvent({type:'qr-redirect',base});
   continue;
  }
  if(state==='expired'){onEvent({type:'qr-expired'});return null;}
  if(state==='confirmed'){
   signal?.throwIfAborted();
   const accountId=String(status?.ilink_bot_id||'');
   const token=String(status?.bot_token||'');
   const baseURL=String(status?.baseurl||base);
   if(!accountId||!token)throw new Error(t('plugin.connector-wechat.wechat.login-once.login-response-was-incomplete', {arg1: `${JSON.stringify(status).slice(0,200)}`}));
   if(initialOnly&&existsSync(wechatConfigPath(home)))return {alreadyConfigured:true};
   const previous=loadWechat(home);   // 换号判断要在覆盖之前做
   const file=saveWechat(home,{token,baseURL,accountId});
   // ★ 换了账号：**旧账号的本机状态直接清掉**（用户口径 2026-10-17）。
   //   不清就会"回给上一个人"：owner 是旧账号的用户 id、outbox 排的是给旧联系人的消息、
   //   sync.json 是旧账号的更新游标。新号进来 = 旧号的一切都作废。
   let switched=null;
   if(previous&&previous.accountId&&previous.accountId!==accountId){
    const cleared=clearWechatState(home);
    switched={from:previous.accountId,to:accountId,cleared:cleared.cleared.length};
   }
   onEvent({type:'qr-confirmed',accountId,baseURL,file,...(switched?{switched}:{})});
   return {accountId,baseURL,file,...(switched?{switched}:{})};
  }
 }
 onEvent({type:'qr-timeout'});
 return null;
}

/** 主循环：长轮询收消息，交给 onMessage，再把回复发回微信。 */
/**
 * 起微信通道（= 通道骨架的一个实现，见核心 channel-kit.mjs）。
 *
 * deadAfterMs：连续多久没有一次成功读取就判定通道废了（默认 24 小时；测试会传小值）。
 * escalateAfter：连续失败几次才升级成通道级 error（默认 3）。
 * 这两个都可调，但**默认值就是用户口径**，别在调用处随手改。
 */
export function startWechatChannel({home,onMessage,onInterrupt,onEvent=()=>{},insecure=false,baseURL:overrideBase,
 deadAfterMs,escalateAfter,settings=resolvePluginSettings({home,id:'connector-wechat'})}={}){
 const {pollTimeoutMs,apiTimeoutMs,mediaTimeoutMs,sendMaxAttempts,sendRetryBaseMs,outboxMaxAttempts,outboxRetryMaxMs}=settings;
 deadAfterMs??=settings.readDeadAfterMs;
 escalateAfter??=settings.readEscalateAfter;
 const config=loadWechat(home);
 if(!config)throw new Error(t('plugin.connector-wechat.wechat.start-wechat-channel.we-chat-signed-run-shen'));
 // 单连接器判重：同一个 home 第二个连接器直接抛错（不是静默返回）
 const lock=acquireConnectorLock(home);
 const baseURL=(overrideBase||config.baseURL).replace(/\/$/,'');
 const tickets=new Map();
 let stopped=false;
 let busyTurn=null;
 let lastMessageAt=0;
 // 通道骨架（下面才建）：这里先留个引用，因为 statusText 要用它报"长轮询多少轮了"
 let runnerRef=null;
 // outbox 卡住时的退避与告警去重（详见 drainOutboxOnce）：
 //  · retryAt    什么时候才允许再试（失败退避，上限 60 秒）
 //  · failStreak 连续失败几次 → 决定这次退避多久
 //  · warnState  上次说过的"积压/失败"状态 → 没变就不再喊（否则每 2 秒刷一行）
 //  · seenBytes  上次看到的队列字节数 → 一变就说明有新内容，立刻解除退避
 let outboxRetryAt=0,outboxFailStreak=0,outboxWarnState='',outboxSeenBytes=-1;
 let outboxDraining=false;          // 防止主动发送叠跑（见 poll 里的闸）
 // 最近一次发送失败的原因。以前错误信息在三个地方被吞掉（事件没人接、
 // catch 里只记 ok=false、也不落盘），于是"老是发不出去"永远查不出为什么。
 let lastOutboxError='',lastOutboxErrorAt=0;

 const sleep=ms=>new Promise(resolve=>{
  const end=Date.now()+ms;
  const tick=()=>{if(stopped||Date.now()>=end)return resolve();setTimeout(tick,Math.min(200,end-Date.now()));};
  tick();
 });
 /** 叫停：「停」这种词在上一条回合里也要能立刻生效 —— 每轮开头查一次标记。 */
 function consumeStop(){
  if(!isStopRequested(home))return false;
  clearStop(home);
  try{onInterrupt?.();}catch(error){onEvent({type:'wechat-error',message:String(error?.message||error)});}
  onEvent({type:'wechat-stopped'});
  return true;
 }

 /** 主动发消息：outbox 里的每一条交给 sendText，发完即删；发失败的写回下次再试。 */
 async function drainOutboxOnce(){
  try{
   const before=outboxStats(home);
   // 队列一变长就说明有新东西要发 → 立刻解除退避，
   // 别让新消息陪着那个发不出去的老条目一起等
   if(before.bytes!==outboxSeenBytes){outboxSeenBytes=before.bytes;outboxRetryAt=0;}
   // 退避中：卡住的内容不能每 2 秒重试一次
   // （用户实测被刷了几百行"已放回队列"，而且一直在打接口）
   if(Date.now()<outboxRetryAt)return {items:[],sent:0,failed:0,deferred:true};
   const result=await drainOutbox(home,async item=>{
    if(!item.to){onEvent({type:'wechat-outbox-skip',text:item.text});return {drop:true};}
    // outbox 里带 media 的就是要发图片/文件（模型用 wechat_send_file/wechat_send_image 排进来的）
    if(item.media){
     const sent=await sendMedia(item.to,item.media,{kind:item.kind||'auto',fileName:item.fileName||'',contextToken:item.contextToken});
     // 事件监听器抛错不许影响"这条到底发出去没有"（见下面文本分支同样的说明）
     try{onEvent({type:'wechat-outbox-sent',to:item.to,text:`[${sent.kind}] ${sent.file}`});}catch{}
     return true;
    }
    // 文本：这里**直接调 sendParts**，不走 sendText ——
    // sendText 会把没发出去的段自己排回队列，drainOutbox 也会排一次，同一条会变成两份
    const {sent,failed}=await sendParts(item.to,splitChunks(item.text),item.contextToken);
    // ★ 这里抛错会被 drainOutbox 当成"整条没发出去"→ 把**整条**重排回队列，
    //   于是已经发出去的片会被再发一遍（片级重复）。事件只是播报，不许改变发送结果。
    for(const part of sent){try{onEvent({type:'wechat-outbox-sent',to:item.to,text:part});}catch{}}
    return {sent,failed};
   },{outboxMaxAttempts});
   const backlog=outboxStats(home).count;
   if(result.failed){
    outboxFailStreak++;
    // 把**原因**留下来：这是"老是发不出去"唯一能查的线索
    const reason=result.failures?.[0]?.error||'';
    lastOutboxError=reason;
    lastOutboxErrorAt=Date.now();
    const report=outboxReport({backlog,failed:result.failed,streak:outboxFailStreak,reason,outboxRetryMaxMs});
    outboxRetryAt=Date.now()+report.retryMs;
    // ★ 只有"积压状况真的变了"才开口。
    // 原来是无条件喊一嗓子，于是同一条卡住的内容每 2 秒刷一行，
    // 而且报的是"这一次失败几条"，用户看不出到底压了多少（用户实测被刷了几百行）。
    if(report.state!==outboxWarnState){
     outboxWarnState=report.state;
     onEvent({type:'wechat-error',message:report.message});
    }
   }else{
    outboxFailStreak=0;outboxRetryAt=0;outboxWarnState='';
   }
   outboxSeenBytes=outboxStats(home).bytes;
   return result;
  }catch(error){
   onEvent({type:'wechat-error',message:`Outbox drain failed: ${String(error?.message||error)}`});
   return {items:[],sent:0,failed:0};
  }
 }

 function statusText(){
  const when=lastMessageAt?t('plugin.connector-wechat.wechat.when.arg1-arg2-seconds-ago', {arg1: `${new Date(lastMessageAt).toLocaleString('zh-CN')}`, arg2: `${Math.max(0,Math.round((Date.now()-lastMessageAt)/1000))}`}):t('plugin.connector-wechat.wechat.when.no-messages-received-yet');
  const {count}=outboxStats(home);
  return [
   t('plugin.connector-wechat.wechat.status-text.shen-we-chat-connector'),
   t('plugin.connector-wechat.wechat.status-text.account-arg1', {arg1: `${config.accountId||t('plugin.connector-wechat.wechat.status-text.recorded')}`}),
   t('plugin.connector-wechat.wechat.status-text.long-polling-arg1-polls', {arg1: `${runnerRef?runnerRef.health().readCount:0}`, when: `${when}`}),
   t('plugin.connector-wechat.wechat.status-text.status-arg1', {arg1: `${busyTurn?t('plugin.connector-wechat.wechat.status-text.replying-last-message'):t('plugin.connector-wechat.wechat.status-text.idle')}`}),
   t('plugin.connector-wechat.wechat.status-text.pending-arg1', {arg1: `${count?t('plugin.connector-wechat.wechat.status-text.count-messages-queued-failed', {count: `${count}`}):t('plugin.connector-wechat.wechat.status-text.no-backlog')}`}),
   ...(count&&lastOutboxError?[t('plugin.connector-wechat.wechat.status-text.last-failure-arg1', {arg1: `${lastOutboxError.slice(0,160)}`})]:[]),
   t('plugin.connector-wechat.wechat.status-text.stop-send-stop-latter'),
  ].join('\n');
 }

 async function typingTicket(sender,contextToken,fresh=false){
  if(fresh)tickets.delete(sender);
  if(tickets.has(sender))return tickets.get(sender);
  try{
   const response=await httpJson(`${baseURL}/${EP.GET_CONFIG}`,{body:{ilink_user_id:sender,...(contextToken?{context_token:contextToken}:{})},token:config.token,timeoutMs:10_000,insecure});
   const ticket=String(response?.typing_ticket||'');
   if(ticket)tickets.set(sender,ticket);
   return ticket;
  }catch{return '';}
 }

 async function sendTyping(to,contextToken=''){
  const ticket=await typingTicket(to,contextToken);
  if(!ticket)return false;
  try{
   await httpJson(`${baseURL}/${EP.TYPING}`,{body:{ilink_user_id:to,typing_ticket:ticket,status:TYPING_START},token:config.token,timeoutMs:5_000,insecure});
   return true;
  }catch{
   tickets.delete(to); // 失败才作废，下次重取（不能每轮 fresh，否则会被限流）
   return false;
  }
 }

 /** 发图片/文件：先传到微信 CDN，再发一条媒体消息。**双向**的另一半。 */
 async function sendMedia(to,filePath,{kind='file',fileName='',contextToken=''}={}){
  const name=fileName||basename(filePath);
  const guessed=kind&&kind!=='auto'?kind:/\.(png|jpg|jpeg|gif|webp|bmp)$/i.test(name)?'image':'file';
  const mediaType=guessed==='image'?UPLOAD_IMAGE:UPLOAD_FILE;
  const uploaded=await uploadMedia({baseURL,token:config.token,filePath,toUserId:to,mediaType,cdnBaseURL:baseURL,timeoutMs:mediaTimeoutMs,apiTimeoutMs});
  const msg={from_user_id:'',to_user_id:to,client_id:clientId(),message_type:MSG_BOT,message_state:MSG_FINISH,
   item_list:[mediaItem(uploaded,{name:guessed,fileName:name})]};
  if(contextToken)msg.context_token=contextToken;
  let lastError=null;
  for(let attempt=1;attempt<=sendMaxAttempts;attempt++){
   try{
    const response=await httpJson(`${baseURL}/${EP.SEND}`,{body:{msg},token:config.token,timeoutMs:apiTimeoutMs,insecure});
    const ret=response?.ret;
    if(ret!==0&&ret!==null&&ret!==undefined)throw new Error(t('plugin.connector-wechat.wechat.send-media.unexpected-send-response-arg1', {arg1: `${JSON.stringify(response).slice(0,200)}`}));
    return {ok:true,to,file:filePath,kind:guessed,bytes:uploaded.rawSize};
   }catch(error){
    lastError=error;
    if(attempt<sendMaxAttempts)await new Promise(resolve=>setTimeout(resolve,sendRetryBaseMs*attempt));
   }
  }
  throw lastError||new Error(t('plugin.connector-wechat.wechat.send-media.could-send-media'));
 }

 /** 按 CHUNK 切段。CHUNK=0 表示整段发一条，不切。 */
 function splitChunks(text){return CHUNK>0?(text.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`,'g'))||['']):[text];}

 /**
  * 发送的**唯一**出口：把切好的段逐条发出去，如实返回哪些成了、哪些没成。
  *
  * 它自己不做兜底、不重排队列 —— 怎么补由调用方决定：
  *   · 直接回复：`sendText` 把没发出去的段写回 outbox 重试
  *   · outbox 条目：drain 只把没发出去的那几段写回队列
  * 这样"已发出的绝不重发、没发出的绝不丢"这条规矩只有一个地方需要维护。
  */
 async function sendParts(to,parts,contextToken=''){
  const sent=[],failed=[];
  for(let index=0;index<parts.length;index++){
   const part=parts[index];
   const msg={from_user_id:'',to_user_id:to,client_id:clientId(),message_type:MSG_BOT,message_state:MSG_FINISH,
    item_list:[{type:ITEM_TEXT,text_item:{text:part}}]};
   if(contextToken)msg.context_token=contextToken;
   // 重试：iLink 偶尔限流/抖动，一条失败不该把后面几段全丢掉
   let lastError=null;
   for(let attempt=1;attempt<=sendMaxAttempts;attempt++){
    try{
     const response=await httpJson(`${baseURL}/${EP.SEND}`,{body:{msg},token:config.token,timeoutMs:apiTimeoutMs,insecure});
     const ret=response?.ret;
     if(ret!==0&&ret!==null&&ret!==undefined)throw new Error(t('plugin.connector-wechat.wechat.send-media.unexpected-send-response-arg1', {arg1: `${JSON.stringify(response).slice(0,200)}`}));
     lastError=null;
     break;
    }catch(error){
     lastError=error;
     if(attempt<sendMaxAttempts)await new Promise(resolve=>setTimeout(resolve,sendRetryBaseMs*attempt));
    }
   }
   if(lastError)failed.push({text:part,index,error:String(lastError.message||lastError)});
   else sent.push(part);
   if(index<parts.length-1)await new Promise(resolve=>setTimeout(resolve,350));
  }
  return {sent,failed};
 }

 /** 把没发出去的段写回 outbox 重试（绝不重发已发出的段，也绝不丢）。 */
 function requeueFailedParts(to,failed,contextToken=''){
  for(const part of failed){
   if(!String(part?.text||'').trim())continue;
   try{queueOutbox(home,{to,text:String(part.text),contextToken});}catch{}
  }
 }

 async function sendText(to,text,contextToken=''){
  // 护栏：绝不允许把 [object Object] 这种东西发给用户（deep 里踩过同类坑）
  if(typeof text!=='string')throw new Error(t('plugin.connector-wechat.wechat.send-text.we-chat-reply-must-string', {arg1: `${Object.prototype.toString.call(text)}`}));
  if(!text.trim())return 0;
  const parts=splitChunks(text);
  const {sent,failed}=await sendParts(to,parts,contextToken);
  if(failed.length){
   // ★ 失败原因要说出来。原来这里发出的 wechat-send-failed 事件**没人接收**，
   // 错误信息就没了 —— 用户只能看到"发不出去"，永远不知道是限流、超时还是被拒。
   onEvent({type:'wechat-send-failed',to,total:parts.length,sent:sent.length,
    message:failed[0].error,index:failed[0].index});
   // ★ 没发出去的段写回队列，交给 outbox 按退避重试。
   // 原来它们就**永久丢了**（sendText 只在"一段都没发出去"时才抛错，
   // 部分成功会正常返回 → 调用方以为整条成了），用户看到中间缺一块。
   requeueFailedParts(to,failed,contextToken);
  }
  if(!sent.length&&parts.length)throw new Error(t('plugin.connector-wechat.wechat.send-text.no-message-parts-were', {arg1: `${parts.length}`, arg2: `${failed[0]?.error||''}`}));
  return sent.length;
 }

 /**
  * 立刻推动一次 outbox 发送。
  *
  * ★ 为什么要有它（用户实测 2026-10-17）：回复在终端里已经看得见了，微信上还要等
  *   四五秒才到 —— 因为原来只有**长轮询每轮开头**才 drain 一次，消息入队后要等下一轮才发。
  *   现在入队方（插件 send）主动调它：入队即发。
  * ★ 正在 drain 时不能直接叠跑（第二次会读到已被清空的队列），但**要记一个待办**：
  *   当前这轮跑完立刻再 drain 一次，否则新消息又得等下一轮。
  */
 let outboxKickPending=false;
 function kickOutbox(){
  if(stopped)return;
  if(outboxDraining){outboxKickPending=true;return;}
  outboxDraining=true;
  drainOutboxOnce().catch(()=>{}).finally(()=>{
   outboxDraining=false;
   if(outboxKickPending&&!stopped){outboxKickPending=false;kickOutbox();}
  });
 }

 /**
  * 一条消息的完整处理：解析文字/媒体 → 叫停/状态这些短路 → 交给 onMessage 起一个回合。
  *
  * ★ 它只处理**这一条**：抛出来的错由通道骨架记在这一条上（C4 的第一级），
  *   同批里的其它消息照常往下走 —— 一条坏消息不许把一整批带走。
  */
 async function handleMessage(msg){
  const sender=String(msg?.from_user_id||'').trim();
  let text='';
  // 媒体消息（图片/文件/语音/视频）：下载解密后落盘，把**本地路径**告诉模型，
  // 否则用户发的图就会被静静丢掉（那正是用户抱怨的"微信上收不到"）。
  const attachments=[];
  for(const item of msg?.item_list||[]){
   if(item?.type===ITEM_TEXT){
    const part=String(item?.text_item?.text||'').trim();
    if(part)text=text?`${text}\n${part}`:part;
    continue;
   }
   const media=readMediaItem(item);
   if(!media)continue;
   try{
    const bytes=await downloadMedia({media,cdnBaseURL:media.cdnBaseURL||baseURL,timeoutMs:mediaTimeoutMs});
    const saved=saveIncomingMedia({home,media,bytes,fileName:media.fileName});
    attachments.push({kind:media.kind,name:media.fileName||basename(saved.file),file:saved.file,mediaType:media.kind==='image'?imageMediaType(bytes,media.fileName):'',bytes:saved.bytes});
    onEvent({type:'wechat-media',sender,kind:media.kind,file:saved.file,bytes:saved.bytes});
   }catch(error){
    attachments.push({kind:media.kind,error:String(error.message||error).slice(0,160)});
    onEvent({type:'wechat-media-failed',sender,kind:media.kind,error:String(error.message||error)});
   }
  }
  // 用户发了图/文件但一个字没打：也要交给模型，不能因为没文字就丢掉
  if(!sender||(!text&&!attachments.length))return;
  if(attachments.length){
   const note=attachments.map(item=>item.error
    ?`【用户发来${item.kind}，但没接住：${item.error}】`
    :item.kind==='image'?'【用户发了张图】'
    :`【用户发来${item.kind}，已存到本地：${item.file}（${item.bytes} 字节）——可以直接读它、或用办公工具处理】`).join('\n');
   text=text?`${text}\n${note}`:note;
  }
  const contextToken=String(msg?.context_token||'');
  lastMessageAt=Date.now();
  saveOwner(home,sender);          // 记住最后跟我说话的人 → 主动发消息默认发给他
  onEvent({type:'wechat-incoming',sender,text});
  const bare=attachments.length?'':text.trim();
  // ★ 叫停：走文件标记，且**不**交给 onMessage（这不是给模型的任务）
  if(STOP_WORDS.has(bare)||STOP_WORDS.has(bare.toLowerCase())){
   if(requestStop(home,'微信里叫停')){
    try{await sendText(sender,t('plugin.connector-wechat.wechat.handle-message.stop-requested-current-step'),contextToken);}catch{}
   }else{
    try{await sendText(sender,t('plugin.connector-wechat.wechat.handle-message.could-record-stop-request'),contextToken);}catch{}
   }
   return;
  }
  // ★ /status：直接回一条状态文本，同样不交给 onMessage
  if(bare==='/status'||bare==='/状态'){
   try{await sendText(sender,statusText(),contextToken);}catch{}
   return;
  }
  // 新消息先打断上一条（与 deep 的行为一致），不排队、不卡住
  if(busyTurn){try{onInterrupt?.();}catch{}}
  const turn=(async()=>{
   await sendTyping(sender,contextToken);
   const keepTyping=setInterval(()=>{sendTyping(sender,contextToken).catch(()=>{});},4000);
   try{
    // onMessage 可以边做边把“中途说的话”推出去（第二参数里的 send）
    const reply=await onMessage(text,{sender,attachments,send:async segment=>{
     if(typeof segment!=='string'||!segment.trim())return;
     await sendText(sender,segment,contextToken);
    }});
    clearInterval(keepTyping);
    if(reply)await sendText(sender,reply,contextToken);
   }catch(error){
    clearInterval(keepTyping);
    onEvent({type:'wechat-error',message:String(error.message||error)});
    try{await sendText(sender,t('plugin.connector-wechat.wechat.turn.error-arg1', {arg1: `${String(error.message||error).slice(0,300)}`}),contextToken);}catch{}
   }
  })();
  busyTurn=turn;
  turn.finally(()=>{if(busyTurn===turn)busyTurn=null;});
 }

 // 在下载前按同一发送人合并连发图片，跨相邻轮询也有效；非图片消息先排空批次。
 let imageBurst=null,imageTimer=null,incoming=Promise.resolve();
 function enqueueMessage(msg){
  const job=incoming.then(()=>stopped?undefined:handleMessage(msg));
  incoming=job.catch(()=>{});
  return job;
 }
 function flushImages(){
  clearTimeout(imageTimer);
  if(!imageBurst)return incoming;
  const {message}=imageBurst;
  imageBurst=null;
  return enqueueMessage(message);
 }
 async function receiveMessage(msg){
  const items=Array.isArray(msg?.item_list)?msg.item_list:[];
  const sender=String(msg?.from_user_id||'').trim();
  const hasImage=items.some(item=>readMediaItem(item)?.kind==='image');
  const onlyImageAndText=items.every(item=>item?.type===ITEM_TEXT||readMediaItem(item)?.kind==='image');
  const now=Date.now();
  if(!sender||!hasImage||!onlyImageAndText){await flushImages();return enqueueMessage(msg);}
  if(imageBurst&&(imageBurst.sender!==sender||now-imageBurst.started>=IMAGE_BURST_MAX_MS))await flushImages();
  if(!imageBurst)imageBurst={sender,started:now,message:{...msg,item_list:[]}};
  imageBurst.message.item_list.push(...items);
  if(msg.context_token)imageBurst.message.context_token=msg.context_token;
  clearTimeout(imageTimer);
  imageTimer=setTimeout(()=>{
   flushImages().catch(error=>onEvent({type:'wechat-message-failed',sender,message:String(error.message||error)}));
  },Math.min(IMAGE_BURST_MS,Math.max(0,imageBurst.started+IMAGE_BURST_MAX_MS-now)));
 }

 /**
  * 长轮询主循环：交给 src/channel-kit.mjs 的通道骨架（C3）；C4 的四条分级语义都在骨架里：
  *   · 每条消息独立失败（per-message try/catch，错误落在这**一条**上）
  *   · 连续 3 次才升级成通道级 error（单次只记 warn，不报错给用户）
  *   · 404 也重试（classifyReadFailure 里明写：404 = 权限丢了/游标失效，不是"消息没了"）
  *   · 连续 24 小时没有一次成功读取才判定这条通道废了（默认值；deadAfterMs 可覆盖）
  * 微信这边只提供三件事：怎么读、游标落哪儿、一条消息怎么处理。
  */
 const runner=createChannelSkeleton({
  senderOf:message=>message?.from_user_id,
  id:'wechat',
  now:()=>Date.now(),
  sleep,
  shouldStop:()=>stopped,
  loadCursor:()=>loadSync(home),                                  // 上次的游标：重启接着收
  // ★ r62：读成功就落盘 = **at-most-once**：本批还没处理的消息在进程被杀/被叫停时**会丢**，
  //   可丢失窗口见 channel-kit.mjs「读成功」那段注释。这里不再声称"不丢不重"。
  ack:({cursor:next})=>{saveSync(home,next);},
  // 叫停 + 主动发送都不能 await 在长轮询前面（一条卡住的消息会把收消息堵死）
  beforeRead:()=>{consumeStop();kickOutbox();},
  read:async({cursor})=>{
   const response=await httpJson(`${baseURL}/${EP.UPDATES}`,{body:{get_updates_buf:cursor},token:config.token,
    timeoutMs:pollTimeoutMs,insecure});
   const ret=response?.ret,code=response?.errcode;
   if((ret!==0&&ret!==null&&ret!==undefined)||(code!==0&&code!==null&&code!==undefined)){
    if(ret===ERR_EXPIRY||code===ERR_EXPIRY){
     // 登录过期**不是抖动**：不计进连续失败，也不当错误喊（老口径：安静等 10 分钟再看）
     onEvent({type:'wechat-expired'});
     const error=new Error(t('plugin.connector-wechat.wechat.error.login-expired-errcode-err', {ERR_EXPIRY: `${ERR_EXPIRY}`}));
     error.silent=true;error.resetFails=true;error.retryAfterMs=600_000;
     throw error;
    }
    const error=new Error(t('plugin.connector-wechat.wechat.error.unexpected-getupdates-response-ret', {ret: `${ret}`, code: `${code}`}));
    error.status=Number(response?.__httpStatus)||0;      // 404 之类的要看得到状态码
    throw error;
   }
   const next=String(response?.get_updates_buf||'')||cursor;   // 服务端没给就沿用原游标
   return {cursor:next,messages:Array.isArray(response?.msgs)?response.msgs:[]};
  },
  // 通道自己给了消息 id 才按幂等去重；没给就靠游标（iLink 没有稳定单条 id）
  idOf:msg=>String(msg?.msg_id||msg?.msgId||msg?.message_id||''),
  handle:receiveMessage,
  // 健康状态落盘：不落盘的话"连续一天读不到"一重启就清零，那条规则永远触发不了
  state:{load:()=>loadChannelHealth(home),save:row=>saveChannelHealth(home,row)},
  escalateAfter:Number(escalateAfter)||settings.readEscalateAfter,
  deadAfterMs,
  // 骨架发 channel-*，这里翻成微信自己的事件名（插件层照旧只认 wechat-*）
  onEvent:event=>{
   const type=String(event?.type||'');
   if(type==='channel-warn'){
    onEvent({type:'wechat-warn',scope:event.scope,fails:event.fails,kind:event.kind,
     status:event.status,message:event.message});return;
   }
   if(type==='channel-error'){
    // 连续第 escalateAfter 次 —— 这才是"通道级 error"，会一路报到用户眼前
    onEvent({type:'wechat-error',scope:event.scope,fails:event.fails,kind:event.kind,
     status:event.status,message:event.message});return;
   }
   if(type==='channel-error-still'){
    // 还坏着：单独一个事件名，免得每 2 秒刷一遍用户可见的错误（以前踩过）
    onEvent({type:'wechat-channel-still-failing',fails:event.fails,message:event.message});return;
   }
   if(type==='channel-recovered'){
    onEvent({type:'wechat-recovered',afterFails:event.afterFails,downMs:event.downMs});return;
   }
   if(type==='channel-dead'){
    onEvent({type:'wechat-channel-dead',message:event.message,
     silentForMs:event.silentForMs,fails:event.consecutiveFails});return;
   }
   if(type==='channel-message-failed'){
    onEvent({type:'wechat-message-failed',index:event.index,id:event.id,
     sender:event.sender,message:event.error});return;
   }
   if(type==='channel-duplicate'){
    onEvent({type:'wechat-duplicate',index:event.index,id:event.id});return;
   }
  },
  // 失败上报：一条一行落盘，人能直接打开看（不用翻终端日志）
  onFailure:row=>{try{recordReadError(home,row);}catch{}},
 });
 runnerRef=runner;

 // 长轮询必须独立跑，不能阻塞终端输入
 const started=runner.start().catch(error=>{
  onEvent({type:'wechat-error',message:`Long polling stopped: ${String(error?.message||error)}`});
 }).finally(()=>{
  stopped=true;
  clearTimeout(imageTimer);imageBurst=null;
  lock.release();   // 不管怎么退出都放掉 .pid，别把下一个连接器挡在外面
 });
 return {
  baseURL,
  accountId:config.accountId,
  stop(){stopped=true;clearTimeout(imageTimer);imageBurst=null;runner.stop();lock.release();},
  async done(){await started;},
  /** 入队方（插件 send）调它：**入队即发**，不用等下一轮长轮询。 */
  kickOutbox,
  /** 给 wechat_status 查：积压多少、最近一次为什么发不出去。 */
  outboxState(){return {backlog:outboxStats(home).count,lastError:lastOutboxError,
   lastErrorAt:lastOutboxErrorAt,retryAt:outboxRetryAt,failStreak:outboxFailStreak};},
  /** C4：通道健康（连续失败几次、多久没读到、判死了没有）—— 分级要看得到才算数。 */
  health(){return runner.health();},
 };
}
