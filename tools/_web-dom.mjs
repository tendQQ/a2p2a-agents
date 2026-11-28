/**
 * 真 DOM 验收脚手架：**起一个 headless 浏览器，真的把页面渲染出来再断言**。
 *
 * 为什么需要它（2026-11-14，r18 审查的整改）：
 *   旧的 `ui-web-xss-test` 有三条断言是**查源码文本形状**的
 *   （`/function rawText\(v\)/`、`/esc\(m\.model/`、`/esc\(ev\.detail\)/`）。
 *   这类断言有两个毛病：①页面一改写法就红，哪怕漏洞根本没回来；②反过来，
 *   把转义写进 `row()` 内部（更稳的写法）它也不认 —— 也就是说它**既会假红，也会假绿**。
 *   现在改成"往 /state 塞一段真会执行的 payload，把页面渲染出来，看它到底执行没执行"。
 *
 * 依赖：本机的 Chrome / Edge（`src/browser.mjs` 的 `findBrowser()` 找得到）。
 *   **找不到就抛，不静默跳过**：跳过等于这条安全断言不存在。
 *
 * 用法：
 *   const {evaluate,waitForText}=await withRenderedPage(url,async dom=>{
 *     …断言…
 *   },{ready:`document.getElementById('mFront').textContent!=='—'`});
 */
import {createServer} from 'node:net';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {findBrowser,createBrowserTools} from '../src/browser.mjs';

/** 找一个当前空闲的本机端口（起过再放掉；用来避免和用户真开着的 7788 撞车）。 */
export function freePort(){
 return new Promise((resolve,reject)=>{
  const probe=createServer();
  probe.once('error',reject);
  probe.listen(0,'127.0.0.1',()=>{
   const port=probe.address().port;
   probe.close(()=>resolve(port));
  });
 });
}

/** 本机有没有可用的浏览器（没有的话真 DOM 断言没法做）。 */
export function browserPath(){return findBrowser();}

/**
 * 把 url 用 headless 浏览器真的打开、等就绪、执行 run，然后收干净。
 * @param {string} url 要渲染的地址（带令牌）
 * @param {(dom:{evaluate:Function,waitForText:Function,url:string})=>Promise<any>} run
 * @param {{ready?:string,timeoutMs?:number}} options
 *   ready：就绪表达式（在页面里求值，真值即就绪）。默认等 document.readyState==='complete'。
 */
export async function withRenderedPage(url,run,{ready="document.readyState==='complete'",timeoutMs=15000}={}){
 const exe=browserPath();
 if(!exe){
  throw new Error('这台机器上没找到 Chrome/Edge：真 DOM 断言没法做（可以设 SHEN_BROWSER 指向浏览器可执行文件）。'
   +'这条断言不许静默跳过 —— 跳过就等于安全断言不存在。');
 }
 const profile=mkdtempSync(join(tmpdir(),'shen-dom-'));
 const session=createBrowserTools({headless:true,userDataDir:profile});
 const tool=name=>{
  const found=session.tools.find(item=>item.name===name);
  if(!found)throw new Error(`浏览器工具里没有 ${name}`);
  return found;
 };
 const evaluate=async expression=>{
  const value=await tool('browser_eval').execute({expression},{signal:new AbortController().signal});
  return value?.result;
 };
 const poll=async(expression,{timeout=timeoutMs,interval=120,label=expression}={})=>{
  const started=Date.now();
  for(;;){
   const value=await evaluate(expression);
   if(value)return value;
   if(Date.now()-started>timeout)throw new Error(`等不到：${label}（超时 ${timeout}ms）`);
   await new Promise(resolve=>setTimeout(resolve,interval));
  }
 };
 /** 等到页面里某个表达式为真（与具体 payload 无关的就绪条件用这个）。 */
 const waitForCondition=async(expression,label=expression,{timeout=timeoutMs}={})=>{
  await poll(expression,{timeout,label});
 };
 /** 等到页面上某个元素的 textContent 里出现 needle（页面自己拉 /state 是异步的）。 */
 const waitForText=async(selector,needle,{timeout=timeoutMs}={})=>{
  const escaped=JSON.stringify(needle);
  await poll(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});`
   +`return Boolean(el&&el.textContent&&el.textContent.includes(${escaped}));})()`,
  {timeout,label:`${selector} 里出现 ${needle}`});
 };
 try{
  await tool('browser_open').execute({url},{signal:new AbortController().signal});
  await poll(ready,{label:`页面就绪（${ready}）`});
  return await run({evaluate,waitForText,waitForCondition,url});
 }finally{
  // ★ 先把页面导走：页面里开着 EventSource（/events）长连接，直接杀浏览器会让那条
  //   TCP 连接在服务端多挂一会儿，于是"端口必须放掉"那类断言会偶发红。
  try{await evaluate("(()=>{try{location.replace('about:blank')}catch(e){};return true})()");}catch{}
  await new Promise(resolve=>setTimeout(resolve,300));
  try{await tool('browser_close').execute({},{signal:new AbortController().signal});}catch{}
  try{await session.close();}catch{}
  for(let attempt=0;attempt<5;attempt++){
   try{rmSync(profile,{recursive:true,force:true});break;}
   catch{await new Promise(resolve=>setTimeout(resolve,200));}
  }
 }
}
