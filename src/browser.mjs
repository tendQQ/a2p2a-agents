import {t} from './i18n.mjs';
import {spawn} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import {existsSync,mkdirSync} from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {tool} from './tool-helper.mjs';

/**
 * 浏览器操控：用 Chrome/Edge 自带的调试协议（CDP），零依赖。
 * 自己实现了最小 WebSocket 客户端（握手 + 帧编解码），所以不用装任何包。
 */

/** 找系统里的 Chrome / Edge。 */
export function findBrowser(){
 const candidates=process.platform==='win32'?[
  join(process.env['PROGRAMFILES']||'C:\\Program Files','Microsoft','Edge','Application','msedge.exe'),
  join(process.env['PROGRAMFILES(X86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe'),
  join(process.env['PROGRAMFILES']||'C:\\Program Files','Google','Chrome','Application','chrome.exe'),
  join(process.env['PROGRAMFILES(X86)']||'C:\\Program Files (x86)','Google','Chrome','Application','chrome.exe'),
  join(process.env['LOCALAPPDATA']||'', 'Google','Chrome','Application','chrome.exe'),
 ]:process.platform==='darwin'?[
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
 ]:[
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/microsoft-edge',
 ];
 for(const file of candidates)if(file&&existsSync(file))return file;
 if(process.env.SHEN_BROWSER&&existsSync(process.env.SHEN_BROWSER))return process.env.SHEN_BROWSER;
 return '';
}

// ── 最小 WebSocket 客户端（够 CDP 用）────────────────────────────────────────
export function encodeFrame(text,mask=randomBytes(4)){
 const payload=Buffer.from(text,'utf8');
 const length=payload.length;
 let header;
 if(length<126)header=Buffer.from([0x81,0x80|length]);
 else if(length<65536){header=Buffer.alloc(4);header[0]=0x81;header[1]=0x80|126;header.writeUInt16BE(length,2);}
 else{header=Buffer.alloc(10);header[0]=0x81;header[1]=0x80|127;header.writeBigUInt64BE(BigInt(length),2);}
 const masked=Buffer.alloc(payload.length);
 for(let i=0;i<payload.length;i++)masked[i]=payload[i]^mask[i%4];
 return Buffer.concat([header,mask,masked]);
}
export function decodeFrames(buffer){
 const frames=[];let offset=0;
 while(offset+2<=buffer.length){
  const first=buffer[offset],second=buffer[offset+1];
  const fin=(first&0x80)!==0,opcode=first&0x0f,masked=(second&0x80)!==0;
  let length=second&0x7f,cursor=offset+2;
  if(length===126){if(cursor+2>buffer.length)break;length=buffer.readUInt16BE(cursor);cursor+=2;}
  else if(length===127){if(cursor+8>buffer.length)break;length=Number(buffer.readBigUInt64BE(cursor));cursor+=8;}
  let maskKey=null;
  if(masked){
   if(cursor+4>buffer.length)break;
   maskKey=buffer.slice(cursor,cursor+4);cursor+=4;
  }
  if(cursor+length>buffer.length)break;
  let payload=buffer.slice(cursor,cursor+length);
  if(maskKey){
   payload=Buffer.from(payload);
   for(let i=0;i<payload.length;i++)payload[i]^=maskKey[i%4];
  }
  frames.push({fin,opcode,payload});
  offset=cursor+length;
 }
 return {frames,rest:buffer.slice(offset)};
}

export class MiniWebSocket{
 constructor(){
  this.buffer=Buffer.alloc(0);this.pending=new Map();this.nextId=1;
  this.waiters=[];this.closed=false;
 }
 static async connect(url,{timeoutMs=10000}={}){
  const target=new URL(url);
  const key=randomBytes(16).toString('base64');
  const expected=createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  const socket=new MiniWebSocket();
  const request=httpRequest({
   hostname:target.hostname,port:target.port||80,path:target.pathname+target.search,
   method:'GET',headers:{
    Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':key,
    Host:`${target.hostname}:${target.port||80}`,
   },timeout:timeoutMs,
  });
  await new Promise((resolve,reject)=>{
   request.on('upgrade',(response,socketStream)=>{
    if(response.headers['sec-websocket-accept']!==expected){reject(new Error(t('browser.web-socket-handshake-validation-failed')));return;}
    socket.attach(socketStream);resolve();
   });
   request.on('response',response=>reject(new Error(t('browser.web-socket-handshake-rejected-http', {arg1: `${response.statusCode}`}))));
   request.on('timeout',()=>{request.destroy(new Error(t('browser.web-socket-connection-timed-out')));});
   request.on('error',reject);
   request.end();
  });
  return socket;
 }
 attach(stream){
  this.stream=stream;
  stream.on('data',chunk=>{
   this.buffer=Buffer.concat([this.buffer,chunk]);
   const {frames,rest}=decodeFrames(this.buffer);
   this.buffer=rest;
   for(const frame of frames)this.handle(frame);
  });
  stream.on('close',()=>{this.closed=true;for(const {reject} of this.pending.values())reject(new Error(t('browser.connection-closed')));this.pending.clear();});
  stream.on('error',()=>{});
 }
 handle(frame){
  if(frame.opcode===0x8){this.closed=true;try{this.stream.end();}catch{}return;}
  if(frame.opcode===0x9){try{this.stream.write(Buffer.concat([Buffer.from([0x8a,frame.payload.length]),frame.payload]));}catch{}return;}
  if(frame.opcode!==0x1&&frame.opcode!==0x2)return;
  let message;
  try{message=JSON.parse(frame.payload.toString('utf8'));}catch{return;}
  if(message.id!==undefined&&this.pending.has(message.id)){
   const {resolve,reject}=this.pending.get(message.id);
   this.pending.delete(message.id);
   if(message.error)reject(new Error(message.error.message||JSON.stringify(message.error)));
   else resolve(message.result);
  }
 }
 send(method,params,{timeoutMs=30000,sessionId}={}){
  const id=this.nextId++;
  const text=JSON.stringify({id,method,params:params||{},...(sessionId?{sessionId}:{})});
  return new Promise((resolve,reject)=>{
   this.pending.set(id,{resolve,reject});
   const timer=setTimeout(()=>{
    if(this.pending.has(id)){this.pending.delete(id);reject(new Error(t('browser.timer.cdp-call-timed-out', {method: `${method}`})));}
   },timeoutMs);
   timer.unref?.();
   const done=value=>{clearTimeout(timer);return value;};
   const wrapped={
    resolve:value=>done(resolve(value)),
    reject:error=>done(reject(error)),
   };
   this.pending.set(id,wrapped);
   try{this.stream.write(encodeFrame(text));}
   catch(error){this.pending.delete(id);done(reject(error));}
  });
 }
 close(){try{this.stream?.end();}catch{}}
}

// ── 浏览器会话 ──────────────────────────────────────────────────────────────
function httpJson(url,{timeoutMs=5000}={}){
 return new Promise((resolve,reject)=>{
  const request=httpRequest(url,{timeout:timeoutMs},response=>{
   let text='';response.setEncoding('utf8');
   response.on('data',chunk=>{text+=chunk;});
   response.on('end',()=>{try{resolve(JSON.parse(text));}catch(error){reject(new Error(t('browser.request.response-json-arg1', {arg1: `${text.slice(0,120)}`})));}});
  });
  request.on('timeout',()=>request.destroy(new Error(t('browser.http-json.debugging-port-did-respond'))));
  request.on('error',reject);
  request.end();
 });
}

export function createBrowserTools({port=0,userDataDir,headless=false}={}){
 let child=null,socket=null,wsUrl='',pageId='';
 const debugPort=port||(9000+Math.floor(Math.random()*900));

 async function ensureStarted(){
  if(socket&&!socket.closed)return;
  const exe=findBrowser();
  if(!exe)throw new Error(t('browser.ensure-started.chrome-edge-was-found'));
  const dir=userDataDir||join(tmpdir(),`shen-browser-${process.pid}`);
  mkdirSync(dir,{recursive:true});
  if(!child){
   child=spawn(exe,[`--remote-debugging-port=${debugPort}`,`--user-data-dir=${dir}`,
    ...(headless?['--headless=new']:[]),'--no-first-run','--no-default-browser-check','about:blank'],
    {detached:false,stdio:'ignore',windowsHide:false});
   child.on('exit',()=>{child=null;socket=null;});
  }
  // 等调试端口起来
  let version=null;
  for(let attempt=0;attempt<40;attempt++){
   try{version=await httpJson(`http://127.0.0.1:${debugPort}/json/version`);break;}
   catch{await new Promise(resolve=>setTimeout(resolve,250));}
  }
  if(!version)throw new Error(t('browser.ensure-started.browser-started-but-its', {debugPort: `${debugPort}`}));
  wsUrl=version.webSocketDebuggerUrl;
  socket=await MiniWebSocket.connect(wsUrl);
  // 建一个页面并挂上去
  const created=await socket.send('Target.createTarget',{url:'about:blank'});
  const attached=await socket.send('Target.attachToTarget',{targetId:created.targetId,flatten:true});
  pageId=attached.sessionId;
  socket.send('Page.enable',{},{sessionId:pageId}).catch(()=>{});
  await socket.send('Page.enable',{},{sessionId:pageId});
  await socket.send('Runtime.enable',{},{sessionId:pageId});
 }

 // flatten 模式下所有页面级命令都要带 sessionId
 function send(method,params){
  if(!socket)throw new Error(t('browser.send.browser-has-started'));
  return socket.send(method,params,{sessionId:pageId});
 }

 async function evaluate(expression){
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result?.exceptionDetails)throw new Error(t('browser.evaluate.page-evaluation-failed-arg1', {arg1: `${result.exceptionDetails.text||''}`}));
  return result?.result?.value;
 }

 async function navigate(url){
  await send('Page.navigate',{url});
  // 等加载完成（简单等待，不追求完美）
  await new Promise(resolve=>setTimeout(resolve,600));
  return {url,title:await evaluate('document.title')};
 }

 return {
  async close(){
   try{socket?.close();}catch{}
   try{child?.kill();}catch{}
   child=null;socket=null;
  },
  info:()=>({browser:findBrowser(),port:debugPort,started:Boolean(socket)}),
  tools:[
    tool('browser_open','Open a URL in a controlled Chrome/Edge window.',
    {url:{type:'string'}},['url'],async args=>{
     if(!/^https?:\/\//.test(String(args.url||'')))throw new Error(t('browser.create-browser-tools.only-http-https-urls'));
     await ensureStarted();
     return navigate(String(args.url));
    }),
    tool('browser_text','Read the visible text of the current browser page.',
    {},[],async()=>{
     await ensureStarted();
     const text=await evaluate('document.body?document.body.innerText:""');
     return {url:await evaluate('location.href'),text:String(text||'').slice(0,20000)};
    }),
    tool('browser_click','Click an element in the current page by CSS selector.',
    {selector:{type:'string'}},['selector'],async args=>{
     await ensureStarted();
     const selector=String(args.selector);
     const ok=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true;})()`);
     if(!ok)throw new Error(t('browser.create-browser-tools.no-matching-element-page', {selector: `${selector}`}));
     await new Promise(resolve=>setTimeout(resolve,400));
     return {clicked:selector};
    }),
    tool('browser_type','Focus an input by CSS selector and type text into it.',
    {selector:{type:'string'},text:{type:'string'}},['selector','text'],async args=>{
     await ensureStarted();
     const selector=String(args.selector),text=String(args.text);
     const ok=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.focus();el.value=${JSON.stringify(text)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
     if(!ok)throw new Error(t('browser.create-browser-tools.no-matching-element-page', {selector: `${selector}`}));
     return {typed:selector,length:text.length};
    }),
    tool('browser_eval','Run JavaScript in the current page and return the result.',
    {expression:{type:'string'}},['expression'],async args=>{
     await ensureStarted();
     return {result:await evaluate(String(args.expression))};
    }),
    tool('browser_screenshot','Screenshot the current page to a PNG file.',
    {path:{type:'string'}},[],async args=>{
     await ensureStarted();
     const shot=await send('Page.captureScreenshot',{format:'png'});
     const {writeFileSync}=await import('node:fs');
     const file=args.path||join(tmpdir(),`shen-shot-${Date.now()}.png`);
     writeFileSync(file,Buffer.from(shot.data,'base64'));
     return {saved:file};
    }),
    tool('browser_close','Close the controlled browser session.',
    {},[],async()=>{
     const wasOpen=Boolean(child||socket);
     try{socket?.close();}catch{}
     try{child?.kill();}catch{}
     child=null;socket=null;
     return {closed:wasOpen};
    }),
  ],
 };
}
