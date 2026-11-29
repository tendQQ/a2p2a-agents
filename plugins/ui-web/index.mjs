/**
 * 网页界面插件（kind: "ui"、kind: "web"）。
 *
 * 纪律（都是这个插件存在的理由）：
 *   · **零依赖**：只用 node:http，页面自包含（见 page.mjs）——断网也能开。
 *   · **只绑本机**：127.0.0.1，默认端口 7788。
 *   · **必须有令牌**：启动时随机生成，带令牌的地址由 start() 返回给宿主；插件日志不记录它。
 *   · **不许假装**：`api.core.submit` 不在就如实说（/state 标出来，/say 回 503），
 *     不做"看起来提交成功"的假动作。
 *   · **能摘掉**：dispose() 关服务器、断开所有 SSE 连接、摘总线订阅，端口必须放掉。
 */
import {resolvePluginSettings,resolveCoreSettings,t,language} from 'a2p2a-agents/host';
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {renderPage} from './page.mjs';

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
      if(size>maxBodyBytes){reject(Object.assign(new Error(t('plugin.ui-web.read-body.request-body-too-large')),{statusCode:413}));return;}
      chunks.push(chunk);
    });
    request.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error',reject);
    request.on('aborted',()=>reject(new Error('Request aborted')));
  });
}

export default {
  async setup(api){
    const core=api.core||{};
    const home=api.home||core.home;
    const config=resolvePluginSettings({home,id:'ui-web',user:api.config});
    const {port,maxBodyBytes,sseHeartbeatMs}=config;
    const {listPageSize}=resolveCoreSettings('tasks',home);
    const host=String(config.host||'127.0.0.1');
    if(host!=='127.0.0.1')throw new Error(t('plugin.ui-web.loopback-only'));
    // The host can change the frontend session without restarting this plugin.
    const sessionId=()=>String(api.core?.session?.id||core.session?.id||core.sessionId
      ||valueOf(core.models,'frontend',null)?.sessionId||'main');
    const modelTool=()=>{
      const kernel=api.core?.kernel;
      const agent=kernel?.agent?.(sessionId());
      // model_use already implements registry updates and the host's frontend remount.
      return agent&&kernel.ctx?.get?.('tools')?.get?.('model_use',agent);
    };
    let switching=false;
    let submissions=0;
    const pendingAnswers=new Set();
    let offScopedStream=null;
    let starting=null;
    let disposed=false;

    /** 内核能力盘点：缺什么就如实说什么，不写"假装有"。 */
    function capabilities(){
      const canSubmit=typeof core.submit==='function';
      const kernel=api.core?.kernel;
      const hasFrontend=typeof kernel?.agent!=='function'||Boolean(safeCall(()=>kernel.agent(sessionId()),null));
      const canCancel=typeof core.cancel==='function';
      const gaps=[];
      if(!canSubmit)gaps.push(t('plugin.ui-web.capabilities.kernel-does-provide-api'));
      if(!canCancel)gaps.push(t('plugin.ui-web.capabilities.kernel-does-provide-api.2'));
      return {
        submit:canSubmit,
        cancel:canCancel,
        bus:typeof core.bus?.on==='function',
        kernelReady:canSubmit&&(!('kernel' in core)||(Boolean(kernel)&&(switching||hasFrontend))),
        scopedStream:Boolean(offScopedStream),
        modelSwitch:typeof safeCall(modelTool,null)?.execute==='function',
        tasks:Boolean(core.tasks),
        // C8：插件层只拿三个窄入口（派单 / 取消 / 回答）。有哪个报哪个，缺了就如实缺。
        dispatchEntry:Boolean(core.dispatchEntry),
        cancelEntry:typeof core.cancelEntry?.cancelTask==='function',
        answerEntry:typeof core.answerEntry?.answer==='function',
        // 这一项现在会如实报 false：核心不再把整个 knowledge 交给插件层
        knowledge:Boolean(core.knowledge),
        plugins:Boolean(core.plugins),
        warning:[...gaps,valueOf(core,'submissionWarning','')].filter(Boolean).join('；'),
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

    function taskView(row){
      return {
        id:row.id,
        workspace:String(row.workspace||''),
        goal:String(row.goal||row.note||''),
        status:String(row.status||''),
        model:String(row.model||''),
        note:String(row.note||''),
        missing:String(row.missing||''),
        resultPath:String(row.result_path||row.resultPath||''),
        createdAt:String(row.created_at||row.createdAt||''),
        updatedAt:String(row.updated_at||row.updatedAt||''),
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
      return rows.map(taskView);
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
        language:language(),
        session:{id:sessionId()},
        heartbeatMs:sseHeartbeatMs,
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
    function sendSse(client,payload){
      // A client that stops reading cannot retain an unbounded queue of events.
      if(client.destroyed||client.writableLength>1024*1024){client.destroy();return;}
      try{client.write(payload);}catch{client.destroy();}
    }
    function broadcast(eventName,data){
      if(!clients.size)return;
      const payload=`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
      for(const client of clients)sendSse(client,payload);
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
    let closing=null;
    const sockets=new Set();

    function authorized(request,url){
      if(!token)return false;
      const header=String(request.headers['authorization']||'');
      const headerToken=header.toLowerCase().startsWith('bearer ')?header.slice(7).trim():'';
      return tokenEquals(url.searchParams.get('token'),token)||tokenEquals(headerToken,token);
    }

    function fail(response,status,key,vars){
      json(response,status,{ok:false,error:t(key,vars)});
    }

    async function handleAction(request,response,path){
      let input;
      try{input=JSON.parse(await readBody(request,maxBodyBytes));}
      catch(error){
        if(error.statusCode)json(response,error.statusCode,{ok:false,error:error.message});
        else fail(response,400,'plugin.ui-web.handle-say.request-body-valid-json');
        return;
      }
      if(path==='/model'){
        const {role,id}=input||{};
        if(!['frontend','backend'].includes(role)||typeof id!=='string'||!modelView().items.some(item=>item.id===id)){
          fail(response,400,'plugin.ui-web.action.invalid-model');return;
        }
        const choose=safeCall(modelTool,null);
        if(typeof choose?.execute!=='function'){fail(response,503,'plugin.ui-web.action.unavailable');return;}
        if(switching||submissions||api.core?.kernel?.agent?.(sessionId())?.status==='running'){
          fail(response,409,'plugin.ui-web.action.busy');return;
        }
        switching=true;
        const before=modelView()[role].id;
        try{
          if(before!==id)await choose.execute({id,role});
        }catch(error){
          // The host tool updates the registry before remounting the frontend.
          // Recover the previous selection if the remount failed.
          if(before&&before!==modelView()[role].id){
            try{await choose.execute({id:before,role});}
            catch(rollback){throw new Error(`${error.message} (${rollback.message})`);}
          }
          throw error;
        }finally{switching=false;}
        const models=modelView();
        if(models[role].id!==id){fail(response,500,'plugin.ui-web.action.model-not-applied');return;}
        broadcast('snapshot',stateSnapshot());
        json(response,200,{ok:true,models});
        return;
      }
      const {id,text:answer}=input||{};
      if(!Number.isSafeInteger(id)||id<1){fail(response,400,'plugin.ui-web.action.invalid-task');return;}
      if(path==='/task/cancel'){
        if(typeof core.cancelEntry?.cancelTask!=='function'){fail(response,503,'plugin.ui-web.action.unavailable');return;}
        const result=await core.cancelEntry.cancelTask(id);
        broadcast('snapshot',stateSnapshot());
        json(response,200,{ok:true,result});
        return;
      }
      if(typeof answer!=='string'||!answer.trim()){fail(response,400,'plugin.ui-web.action.empty-answer');return;}
      if(typeof core.answerEntry?.answer!=='function'){fail(response,503,'plugin.ui-web.action.unavailable');return;}
      if(pendingAnswers.has(id)){fail(response,409,'plugin.ui-web.action.busy');return;}
      pendingAnswers.add(id);
      try{
        const result=await core.answerEntry.answer(id,answer.trim());
        broadcast('snapshot',stateSnapshot());
        json(response,200,{ok:true,result:result?.id?taskView(result):result});
      }finally{pendingAnswers.delete(id);}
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
      if(switching){fail(response,409,'plugin.ui-web.action.busy');return;}
      submissions++;
      const session=sessionId();
      try{
        const result=await core.submit(message);
        if(result?.ok===false){
          json(response,500,{ok:false,error:String(result.failure?.message||result.error||'submit failed')});
          return;
        }
        if(result?.command){
          json(response,200,result);
          broadcast('snapshot',stateSnapshot());
          return;
        }
        json(response,200,{ok:true,submitted:true,session,...(result?.turnEnd?{turnEnd:result.turnEnd}:{})});
      }catch(error){
        json(response,500,{ok:false,error:String(error?.message||error)});
      }finally{submissions--;}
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

    function handleEvents(response){
      const snapshot=JSON.stringify(stateSnapshot());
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
      response.write(`event: snapshot\ndata: ${snapshot}\n\n`);
      clients.add(response);
      response.on('close',()=>clients.delete(response));
    }

    function servePage(response,status=200){
      response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      text(response,status,renderPage({lang:language(),title:core.uiTitle,authorized:status===200}),{contentType:'text/html; charset=utf-8'});
    }

    async function handle(request,response){
      let url;
      try{url=new URL(request.url||'/',`http://${host}`);}
      catch{text(response,400,t('plugin.ui-web.handle.invalid-request-url'));return;}
      response.setHeader('Referrer-Policy','no-referrer');
      response.setHeader('X-Content-Type-Options','nosniff');
      const bound=server?.address()?.port||port;
      const suppliedHost=request.headers.host?.toLowerCase();
      const localHosts=[`${host}:${bound}`,`localhost:${bound}`];
      if(bound===80)localHosts.push(host,'localhost');
      if(!localHosts.includes(suppliedHost)){
        text(response,400,t('plugin.ui-web.handle.invalid-request-url'));
        return;
      }
      const pageRequest=request.method==='GET'&&['/','/index.html'].includes(url.pathname);
      if(!authorized(request,url)){
        if(pageRequest&&request.headers.accept?.includes('text/html')){servePage(response,401);return;}
        json(response,401,{ok:false,error:t('plugin.ui-web.handle.invalid-token-use-full')});
        return;
      }
      const path=url.pathname;
      try{
        if(request.method==='GET'&&(path==='/'||path==='/index.html')){
          servePage(response);
          return;
        }
        if(request.method==='GET'&&path==='/events'){handleEvents(response);return;}
        if(request.method==='GET'&&path==='/state'){json(response,200,stateSnapshot());return;}
        if(request.method==='POST'&&path==='/say'){await handleSay(request,response);return;}
        if(request.method==='POST'&&path==='/cancel'){await handleCancel(request,response);return;}
        if(request.method==='POST'&&['/model','/task/cancel','/task/answer'].includes(path)){await handleAction(request,response,path);return;}
        json(response,404,{ok:false,error:t('plugin.ui-web.handle.unknown-route-path', {path: `${path}`})});
      }catch(error){
        try{json(response,500,{ok:false,error:String(error?.message||error)});}catch{}
      }
    }

    async function startUi(){
      if(disposed)throw new Error('UI disposed');
      if(starting){await starting;return startUi();}
      starting=openServer();
      try{return await starting;}finally{starting=null;}
    }

    async function openServer(){
      const fixed=String(config.token||'').trim();
      if(closing)await closing;
      if(server)return {url:`http://${host}:${server.address()?.port||port}/?token=...`,port:server.address()?.port||port,already:true,tokenSource:fixed?'config':'random'};
      if(fixed&&(fixed.length<16||!/^[A-Za-z0-9_-]+$/.test(fixed)))throw new Error(t('plugin.ui-web.start-ui.invalid-fixed-token-use'));
      token=fixed||randomBytes(24).toString('base64url');
      const created=createServer((request,response)=>{
        handle(request,response).catch(()=>response.destroy());
      });
      created.on('connection',socket=>{
        sockets.add(socket);
        socket.on('close',()=>sockets.delete(socket));
      });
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
        if(!clients.size)return;
        const ping=`: ping\n\nevent: health\ndata: ${JSON.stringify({language:language()})}\n\n`;
        for(const client of clients)sendSse(client,ping);
      },sseHeartbeatMs);
      heartbeat.unref?.();
      const ctx=api.core?.kernel?.ctx;
      if(typeof ctx?.on==='function'){
        // The legacy bus flattens chunks and discards their session identity.
        // Publish an additive event for the browser, leaving the existing bus untouched.
        offScopedStream=safeCall(()=>ctx.on('agent/assistant-stream',({frame})=>{
          if(!clients.size||frame?.type!=='chunk'||frame.chunk?.type!=='text-delta')return;
          const session=sessionId();
          const attempt=String(frame.attemptId);
          const delimiter=attempt.lastIndexOf(':');
          if(delimiter!==-1&&attempt.slice(0,delimiter)===session){
            broadcast('delta',{sessionId:session,text:frame.chunk.text});
          }
        }),null);
      }
      const bound=server.address()?.port||port;
      const url=`http://${host}:${bound}/?token=${token}`;
      // Return the launch address to the host. Never copy credentials to the plugin log sink.
      return {url,port:bound,token,tokenSource:fixed?'config':'random',ok:true};
    }

    async function stopUi(){
      if(starting)await starting.catch(()=>{});
      if(closing)return closing;
      const target=server;
      if(!target)return {ok:true,state:'stopped'};
      server=null;
      token='';
      try{offScopedStream?.();}catch{}
      offScopedStream=null;
      clearInterval(heartbeat);
      heartbeat=null;
      closing=new Promise(resolve=>{
        target.close(()=>resolve({ok:true,state:'stopped'}));
        for(const client of clients)client.end();
        clients.clear();
        for(const socket of sockets)socket.destroy();
      });
      try{return await closing;}finally{closing=null;}
    }

    api.registerUi({
      id:'ui-web',
      kind:'web',
      description:t('plugin.ui-web.setup.local-web-interface-chat'),
      start:startUi,
      stop:stopUi,
    });

    api.emit({type:'channel-status',channel:'ui-web',state:'ready',detail:t('plugin.ui-web.setup.web-interface-waiting-start', {host: `${host}`, port: `${port}`})});
    return async()=>{
      disposed=true;
      if(offBus){try{offBus();}catch{}offBus=null;}
      await stopUi();
    };
  },
};
