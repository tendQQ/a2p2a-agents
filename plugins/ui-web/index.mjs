/**
 * 网页界面插件（kind: "ui"、kind: "web"）。
 *
 * 纪律（都是这个插件存在的理由）：
 *   · **零依赖**：只用 node:http，页面自包含（见 page.mjs）——断网也能开。
 *   · **只绑本机**：127.0.0.1，默认端口 7788。
 *   · **必须有令牌**：启动时随机生成，只在启动那一行把带令牌的完整地址打出来；
 *     之后任何地方都不再打印它（日志/文件里绝不出现）。
 *   · **不许假装**：`api.core.submit` 不在就如实说（/state 标出来，/say 回 503），
 *     不做"看起来提交成功"的假动作。
 *   · **能摘掉**：dispose() 关服务器、断开所有 SSE 连接、摘总线订阅，端口必须放掉。
 */
import {resolvePluginSettings,resolveCoreSettings} from '../../src/config.mjs';
import {t} from '../../src/i18n.mjs';
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {renderPage} from './page.mjs';

/** SSE 心跳：中间的代理/浏览器会掐掉长时间没数据的连接。 */
/** 只把"看得懂"的事件推给页面；认不出来的照样推（前端按 type 兜底显示），
 *  但下面这些明显与界面无关的噪音直接滤掉（否则一屏全是内部事件）。 */
const DROP_TYPES=new Set(['compacted-raw']);

function nowIso(){return new Date().toISOString();}

function tokenEquals(provided,expected){
  const left=Buffer.from(String(provided??''),'utf8');
  const right=Buffer.from(String(expected??''),'utf8');
  if(left.length!==right.length)return false;
  try{return timingSafeEqual(left,right);}catch{return false;}
}

function safeCall(fn,fallback){
  try{
    const value=fn();
    return value===undefined||value===null?fallback:value;
  }catch{return fallback;}
}

/** 把"可能是函数、可能是数组"的内核句柄统一成一次调用。 */
function valueOf(handle,key,fallback){
  const target=handle?.[key];
  if(typeof target==='function')return safeCall(()=>target.call(handle),fallback);
  if(target===undefined||target===null)return fallback;
  return target;
}

function json(response,status,payload){
  const body=Buffer.from(JSON.stringify(payload),'utf8');
  response.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':body.length,'cache-control':'no-store'});
  response.end(body);
}

function text(response,status,message,{contentType='text/plain; charset=utf-8'}={}){
  const body=Buffer.from(message,'utf8');
  response.writeHead(status,{'content-type':contentType,'content-length':body.length,'cache-control':'no-store'});
  response.end(body);
}

function readBody(request,maxBodyBytes){
  return new Promise((resolve,reject)=>{
    let size=0;
    const chunks=[];
    request.on('data',chunk=>{
      size+=chunk.length;
      if(size>maxBodyBytes){reject(Object.assign(new Error(t('plugin.ui-web.read-body.request-body-too-large')),{statusCode:413}));request.destroy();return;}
      chunks.push(chunk);
    });
    request.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error',reject);
  });
}

/** start() 返回的那个界面对象（dispose 时用它收尾）。模块级 = 不会与别的实例串。 */
let registeredUi=null;

export default {
  async setup(api){
    const core=api.core||{};
    const home=api.home||core.home;
    const config=resolvePluginSettings({home,id:'ui-web',user:api.config});
    const {port,maxBodyBytes,sseHeartbeatMs}=config;
    const {listPageSize}=resolveCoreSettings('tasks',home);
    const host=String(config.host||'127.0.0.1');
    if(host!=='127.0.0.1')throw new Error(t('plugin.ui-web.loopback-only'));
    const page=renderPage();

    // 会话 id：内核提交是按会话走的。拿不到就问内核要，最后才用 'main'。
    const sessionId=safeCall(()=>valueOf(core.models,'frontend',null)?.sessionId,null)
      ||safeCall(()=>core.session?.id,null)
      ||safeCall(()=>core.sessionId,null)
      ||'main';

    /** 内核能力盘点：缺什么就如实说什么，不写"假装有"。 */
    function capabilities(){
      const canSubmit=typeof core.submit==='function';
      const canCancel=typeof core.cancel==='function';
      const gaps=[];
      if(!canSubmit)gaps.push(t('plugin.ui-web.capabilities.kernel-does-provide-api'));
      if(!canCancel)gaps.push(t('plugin.ui-web.capabilities.kernel-does-provide-api.2'));
      return {
        submit:canSubmit,
        cancel:canCancel,
        bus:typeof core.bus?.on==='function',
        tasks:Boolean(core.tasks),
        // C8：插件层只拿三个窄入口（派单 / 取消 / 回答）。有哪个报哪个，缺了就如实缺。
        dispatchEntry:Boolean(core.dispatchEntry),
        cancelEntry:Boolean(core.cancelEntry),
        answerEntry:Boolean(core.answerEntry),
        // 这一项现在会如实报 false：核心不再把整个 knowledge 交给插件层
        knowledge:Boolean(core.knowledge),
        plugins:Boolean(core.plugins),
        warning:gaps.join('；'),
      };
    }

    function modelView(){
      const models=core.models||{};
      const items=valueOf(models,'list',[]);
      const front=valueOf(models,'frontend',null);
      const back=valueOf(models,'backend',null);
      const resolve=handle=>{
        if(!handle)return {};
        // 内核的 models.frontend/backend 可能给 id，也可能直接给条目；两样都要认。
        const wanted=typeof handle==='string'?handle:String(handle.id||handle.label||handle.name||'');
        if(typeof models.resolve==='function'){
          const found=safeCall(()=>models.resolve(wanted),null);
          if(found&&typeof found==='object')handle=found;
        }
        if(typeof handle==='string')return {id:handle,name:handle};
        return {id:String(handle.id||''),name:String(handle.label||handle.name||handle.model||handle.id||''),
          model:String(handle.model||''),baseURL:String(handle.baseURL||handle.base_url||'')};
      };
      return {
        items:Array.isArray(items)?items.map(item=>({id:String(item.id||''),label:String(item.label||item.name||''),
          model:String(item.model||''),baseURL:String(item.baseURL||item.base_url||'')})):[],
        frontend:resolve(front),
        backend:resolve(back),
      };
    }

    function taskRows(){
      // C8：只走窄入口（派单入口的 list = 只读的任务列表）。
      // 老的 core.tasks.list 是同一条路的老名字，留着兜底；**不再**去碰 core.knowledge。
      const entry=core.dispatchEntry;
      let rows=[];
      if(entry&&typeof entry.list==='function')rows=safeCall(()=>entry.list({limit:listPageSize}),[]);
      else if(core.tasks&&typeof core.tasks.list==='function')rows=safeCall(()=>core.tasks.list(),[]);
      if(!Array.isArray(rows))rows=[];
      return rows.map(row=>({
        id:row.id,
        workspace:String(row.workspace||''),
        goal:String(row.goal||row.note||''),
        status:String(row.status||''),
        model:String(row.model||''),
        updatedAt:String(row.updated_at||row.updatedAt||''),
      }));
    }

    function pluginRows(){
      const hostHandle=core.plugins;
      let rows=[];
      if(hostHandle&&typeof hostHandle.list==='function')rows=safeCall(()=>hostHandle.list(),[]);
      if(!Array.isArray(rows))rows=[];
      return rows.map(row=>({id:String(row.id||''),name:String(row.name||''),state:String(row.state||'unknown'),
        detail:String(row.detail||''),kinds:Array.isArray(row.kinds)?row.kinds:[]}));
    }

    function workspaceRows(){
      // C8：派单入口带 workspaces()（派活前本来就要求看得见能派给谁）。不碰 core.knowledge。
      const entry=core.dispatchEntry;
      let rows=[];
      if(entry&&typeof entry.workspaces==='function')rows=safeCall(()=>entry.workspaces(),[]);
      if(!Array.isArray(rows))rows=[];
      return rows.map(row=>({id:String(row.id||''),name:String(row.name||''),path:String(row.path||''),model:String(row.model||'')}));
    }

    function stateSnapshot(){
      return {
        ok:true,
        at:nowIso(),
        session:{id:sessionId},
        core:capabilities(),
        models:modelView(),
        tasks:taskRows(),
        plugins:pluginRows(),
        workspaces:workspaceRows(),
        server:server?{
          state:'listening',
          host,
          port:server.address()?.port||port,
          origin:`http://${host}:${server.address()?.port||port}`,
        }:{state:'stopped',host,port},
      };
    }

    // ── SSE ────────────────────────────────────────────────────────────────
    const clients=new Set();
    function broadcast(eventName,data){
      const payload=`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
      for(const client of [...clients]){
        try{client.write(payload);}
        catch{clients.delete(client);}
      }
    }
    function onBusEvent(event){
      if(!event||typeof event!=='object')return;
      if(DROP_TYPES.has(String(event.type||'')))return;
      broadcast('bus',event);
    }
    let offBus=null;
    if(typeof core.bus?.on==='function'){
      offBus=core.bus.on(onBusEvent);
    }

    // ── HTTP ───────────────────────────────────────────────────────────────
    let token='';
    let server=null;
    let heartbeat=null;

    function authorized(request,url){
      const header=String(request.headers['authorization']||'');
      const headerToken=header.toLowerCase().startsWith('bearer ')?header.slice(7).trim():'';
      return tokenEquals(url.searchParams.get('token'),token)||tokenEquals(headerToken,token);
    }

    async function handleSay(request,response){
      if(typeof core.submit!=='function'){
        json(response,503,{ok:false,error:t('plugin.ui-web.handle-say.cannot-submit-message-kernel')});
        return;
      }
      let raw='';
      try{raw=await readBody(request,maxBodyBytes);}
      catch(error){json(response,error.statusCode||400,{ok:false,error:String(error.message||error)});return;}
      let message='';
      const type=String(request.headers['content-type']||'');
      if(type.includes('application/json')&&raw.trim()){
        try{message=String(JSON.parse(raw)?.text??'');}
        catch(error){json(response,400,{ok:false,error:t('plugin.ui-web.handle-say.request-body-valid-json')});return;}
      }else{
        message=raw;
      }
      message=message.trim();
      if(!message){json(response,400,{ok:false,error:t('plugin.ui-web.handle-say.message-empty')});return;}
      try{
        const result=await core.submit(message);
        if(result?.ok===false){
          json(response,500,{ok:false,error:String(result.failure?.message||result.error||'submit failed')});
          return;
        }
        json(response,200,{ok:true,submitted:true,session:sessionId});
      }catch(error){
        json(response,500,{ok:false,error:String(error?.message||error)});
      }
    }

    async function handleCancel(request,response){
      try{
        if(typeof core.cancel!=='function'||(await core.cancel())!==true){
          json(response,409,{ok:false,error:'no active turn'});
          return;
        }
        json(response,200,{ok:true,cancelled:true});
      }catch(error){
        json(response,500,{ok:false,error:String(error?.message||error)});
      }
    }

    function handleEvents(request,response){
      response.writeHead(200,{
        'content-type':'text/event-stream; charset=utf-8',
        'cache-control':'no-store',
        connection:'keep-alive',
        'x-accel-buffering':'no',
      });
      // ★ 立刻把响应头泼出去。不 flush 的话快照会留在缓冲里，
      // 客户端（fetch/EventSource）要等到下一次写才有数据 —— 表现就是"页面一直连不上"。
      response.flushHeaders?.();
      response.write(`retry: 2000\n\n`);
      response.write(`event: snapshot\ndata: ${JSON.stringify(stateSnapshot())}\n\n`);
      clients.add(response);
      request.on('close',()=>clients.delete(response));
    }

    async function handle(request,response){
      let url;
      try{url=new URL(request.url||'/',`http://${host}`);}
      catch{text(response,400,t('plugin.ui-web.handle.invalid-request-url'));return;}
      if(!authorized(request,url)){
        json(response,401,{ok:false,error:t('plugin.ui-web.handle.invalid-token-use-full')});
        return;
      }
      const path=url.pathname;
      try{
        if(request.method==='GET'&&(path==='/'||path==='/index.html')){
          text(response,200,page,{contentType:'text/html; charset=utf-8'});
          return;
        }
        if(request.method==='GET'&&path==='/events'){handleEvents(request,response);return;}
        if(request.method==='GET'&&path==='/state'){json(response,200,stateSnapshot());return;}
        if(request.method==='POST'&&path==='/say'){await handleSay(request,response);return;}
        if(request.method==='POST'&&path==='/cancel'){await handleCancel(request,response);return;}
        json(response,404,{ok:false,error:t('plugin.ui-web.handle.unknown-route-path', {path: `${path}`})});
      }catch(error){
        try{json(response,500,{ok:false,error:String(error?.message||error)});}catch{}
      }
    }

    async function startUi(){
      const fixed=String(config.token||'').trim();
      if(server)return {url:`http://${host}:${server.address()?.port||port}/?token=...`,port:server.address()?.port||port,already:true,tokenSource:fixed?'config':'random'};
      if(fixed&&(fixed.length<16||!/^[A-Za-z0-9_-]+$/.test(fixed)))throw new Error(t('plugin.ui-web.start-ui.invalid-fixed-token-use'));
      token=fixed||randomBytes(24).toString('base64url');
      const created=createServer((request,response)=>{handle(request,response);});
      created.on('clientError',(_error,socket)=>{try{socket.destroy();}catch{}});
      await new Promise((resolve,reject)=>{
        const onError=error=>{
          created.removeListener('listening',onListening);
          if(error?.code==='EADDRINUSE')reject(new Error(t('plugin.ui-web.on-error.port-port-use-change', {port: `${port}`})));
          else reject(error);
        };
        const onListening=()=>{created.removeListener('error',onError);resolve();};
        created.once('error',onError);
        created.once('listening',onListening);
        created.listen(port,host);
      });
      server=created;
      heartbeat=setInterval(()=>{
        for(const client of [...clients]){
          try{client.write(': ping\n\n');}
          catch{clients.delete(client);}
        }
      },sseHeartbeatMs);
      heartbeat.unref?.();
      const bound=server.address()?.port||port;
      const url=`http://${host}:${bound}/?token=${token}`;
      // ★ 令牌只在这里出现这一次（这是用户唯一能拿到它的地方）。
      api.log('info',fixed?t('plugin.ui-web.start-ui.web-interface-started-configured', {url: `${url}`}):t('plugin.ui-web.start-ui.web-interface-started-random', {url: `${url}`}));
      return {url,port:bound,token,tokenSource:fixed?'config':'random',ok:true};
    }

    /**
     * 关服务器并**确认端口放掉**。
     * 顺序很重要：先让服务器停止接受新连接（close），再强杀残留连接。
     * 反过来会把正在回的那一个请求打断（测试和用户都会看到"页面刷一半没了"）。
     */
    async function closeServer(){
      const target=server;
      server=null;
      if(heartbeat){clearInterval(heartbeat);heartbeat=null;}
      if(!target)return;
      for(const client of [...clients]){try{client.end();}catch{}}
      clients.clear();
      await new Promise(resolve=>{
        let settled=false;
        const done=()=>{if(!settled){settled=true;resolve();}};
        try{target.close(done);}catch{done();}
        setTimeout(done,500).unref?.();
      });
      try{target.closeAllConnections?.();}catch{}
    }

    async function stopUi(){
      await closeServer();
      token='';
      return {ok:true,state:'stopped'};
    }

    // registerUi 只回 id；收尾用的句柄挂在自己的对象上（宿主看不见，摘插件时一起消失）
    registeredUi={start:startUi,stop:stopUi};
    registeredUi.dispose=async()=>{
      if(offBus){try{offBus();}catch{}offBus=null;}
      await stopUi();
    };
    api.registerUi({
      id:'ui-web',
      kind:'web',
      description:t('plugin.ui-web.setup.local-web-interface-chat'),
      start:startUi,
      stop:stopUi,
    });

    api.emit({type:'channel-status',channel:'ui-web',state:'ready',detail:t('plugin.ui-web.setup.web-interface-waiting-start', {host: `${host}`, port: `${port}`})});
  },
  async dispose(){
    // 摘插件时的收尾：摘总线订阅 + 关服务器（端口必须放掉）。
    // 句柄挂在 start() 里返回的那个界面对象上 → 不会和别的插件实例串。
    try{await registeredUi?.dispose?.();}catch{}
    registeredUi=null;
  },
};
