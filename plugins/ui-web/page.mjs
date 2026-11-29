export function escapeHtml(text){
  return String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

const en={
  chat:'Conversation', local:'Local workspace', models:'Models', front:'Frontend', back:'Backend default',
  tasks:'Backend tasks', refresh:'Refresh', task:'Task', workspace:'Workspace', status:'Status', notes:'Notes',
  goal:'Goal', result:'Result path', missing:'Question / missing', updated:'Updated', model:'Model',
  none:'No backend tasks yet.', checking:'Connecting to the event stream…', connected:'Connected · live events',
  offline:'Local server is not responding. Reconnecting…', broken:'Event stream disconnected. Reconnecting…',
  unauthorized:'Invalid token. Open the complete launch URL again.', unavailable:'Chat backend is unavailable.',
  modelError:'Model request failed · event stream connected', noBus:'The host does not provide live events.', noSwitch:'This host does not support model switching.',
  greeting:'Start a conversation', intro:'Send a message to the frontend model. Tool calls will appear here as they run.',
  placeholder:'Message or /lang en', keys:'Enter to send · Shift+Enter for a new line', send:'Send', stop:'Stop',
  you:'You', assistant:'Assistant', system:'System', tool:'Tool', working:'Using', used:'Completed',
  failedTool:'Failed', unfinished:'Unfinished', args:'Arguments', output:'Result',
  responding:'Waiting for the assistant…', sendError:'Could not send message', actionError:'Action failed',
  sentNoReply:'The turn finished without a text reply.', interrupted:'Turn stopped.', limit:'Model output limit reached.',
  lost:'Live updates were interrupted. Part of the reply may be missing.',
  waitExpired:'The chat backend did not finish in time. Check the session before retrying.',
  cancelTask:'Cancel task', answerTask:'Send answer', answer:'Answer to this task', confirm:'Cancel task #',
  unknown:'Not set', pending:'Pending', running:'Running', waiting:'Waiting for answer', done:'Done',
  blocked:'Blocked', cancelled:'Cancelled', failed:'Failed',
};
const zh={
  chat:'对话', local:'本机工作台', models:'模型', front:'前端', back:'后端默认模型',
  tasks:'后端任务', refresh:'刷新', task:'任务', workspace:'工作区', status:'状态', notes:'备注',
  goal:'目标', result:'结果位置', missing:'提问 / 还差', updated:'更新时间', model:'模型',
  none:'暂无后端任务。', checking:'正在连接事件流…', connected:'已连接 · 实时事件',
  offline:'本机服务未响应，正在重连…', broken:'事件流已断开，正在重连…',
  unauthorized:'令牌无效，请重新打开完整的启动地址。', unavailable:'聊天后端不可用。',
  modelError:'模型请求失败 · 事件流仍已连接', noBus:'宿主不提供实时事件。', noSwitch:'此宿主不支持切换模型。',
  greeting:'开始对话', intro:'向前端模型发送消息。工具开始运行时，会显示在这里。',
  placeholder:'输入消息或 /lang en', keys:'回车发送 · Shift+Enter 换行', send:'发送', stop:'停止',
  you:'你', assistant:'助手', system:'系统', tool:'工具', working:'正在用', used:'已完成',
  failedTool:'执行失败', unfinished:'未完成', args:'参数', output:'结果',
  responding:'正在等待助手回复…', sendError:'发送失败', actionError:'操作失败',
  sentNoReply:'回合已结束，未返回正文。', interrupted:'回合已停止。', limit:'模型已达到输出上限。',
  lost:'实时更新已中断，回复可能显示不完整。',
  waitExpired:'聊天后端未在限时内结束，请检查会话后再重试。',
  cancelTask:'取消任务', answerTask:'提交回答', answer:'回答该任务', confirm:'取消任务 #',
  unknown:'未设置', pending:'排队中', running:'运行中', waiting:'待回答', done:'已完成',
  blocked:'受阻', cancelled:'已取消', failed:'失败',
};

// Serialized at render time. No imports or dependencies are needed in the browser.
function browser(catalog){
  const $=id=>document.getElementById(id);
  const token=new URLSearchParams(location.search).get('token')||'';
  const auth=token?{Authorization:'Bearer '+token}:{};
  const feed=$('feed'), form=$('compose'), input=$('prompt');
  const selectors={frontend:$('front-model'),backend:$('back-model')};
  let language=document.documentElement.lang, connection=$('connection').dataset.state, state=null, sending=false, switching=false;
  let active=null, waitingForEcho=null, lastFrame=0, heartbeatMs=15000, reconnect=null, refreshing=false;
  let taskSignature='', modelSignature='', modelFailed=false;
  const tools=new Map();
  const tr=key=>catalog[language]?.[key]||key;
  const element=(tag,className,text)=>{
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  };
  function label(node,key){node.dataset.copy=key;node.textContent=tr(key);return node;}
  function setLanguage(value){
    if(!catalog[value]||value===language)return;
    language=value;
    document.documentElement.lang=value;
    document.querySelectorAll('[data-copy]').forEach(node=>{node.textContent=tr(node.dataset.copy);});
    document.querySelectorAll('[data-placeholder]').forEach(node=>{node.placeholder=tr(node.dataset.placeholder);});
    document.querySelectorAll('[data-tool-label]').forEach(updateToolLabel);
    taskSignature=''; modelSignature='';
    renderTasks(); renderModels(); renderStatus();
  }
  function renderStatus(){
    const core=state?.core;
    let status=connection;
    if(connection==='connected'){
      if(core?.kernelReady===false||core?.submit===false)status='unavailable';
      else if(core?.bus===false)status='noBus';
      else if(modelFailed)status='modelError';
    }
    $('connection').dataset.state=status;
    $('connection-text').textContent=tr(status);
    $('send').disabled=sending||switching||connection==='unauthorized';
    $('stop').hidden=!sending||!core?.cancel;
    $('waiting').hidden=!sending;
    for(const select of Object.values(selectors)){
      select.disabled=!core?.modelSwitch||connection!=='connected'||sending||switching;
    }
    $('switch-note').hidden=!state||Boolean(core?.modelSwitch);
  }
  function setConnection(value){connection=value;renderStatus();}
  function appendToFeed(node){
    $('empty').hidden=true;
    const follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<96;
    feed.append(node);
    if(follow)feed.scrollTop=feed.scrollHeight;
  }
  function bubble(role,text,error=false){
    const node=element('article','message '+role+(error?' error':''));
    node.append(label(element('div','sender'),role));
    const body=element('div','message-body',text);
    node.append(body);
    appendToFeed(node);
    return body;
  }
  function textContent(content){
    if(typeof content==='string')return content;
    if(!Array.isArray(content))return '';
    return content.filter(block=>block?.type==='text'&&typeof block.text==='string').map(block=>block.text).join('\n');
  }
  function keepFollowing(update){
    const follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<96;
    update();
    if(follow)feed.scrollTop=feed.scrollHeight;
  }
  function showDelta(text){
    if(!text)return;
    active??=bubble('assistant','');
    keepFollowing(()=>active.append(document.createTextNode(text)));
  }
  function finalizeText(text){
    if(text){
      if(active)keepFollowing(()=>{active.textContent=text;});
      else bubble('assistant',text);
    }
    active=null;
  }
  function structured(value){
    if(value===undefined||value===null)return '';
    return (typeof value==='string'?value:JSON.stringify(value,null,2)).slice(0,65536);
  }
  function updateToolLabel(summary){
    summary.textContent=tr(summary.dataset.toolLabel)+' '+summary.dataset.toolName;
  }
  function toolSection(card,key,value){
    if(!value)return;
    const block=element('div','tool-body');
    block.append(label(element('div','field-label'),key),element('pre','',value));
    card.append(block);
  }
  function toolCall(id,name,args){
    active=null;
    const card=element('details','tool-card');
    const summary=element('summary');
    summary.dataset.toolLabel='working';
    summary.dataset.toolName=name||tr('tool');
    updateToolLabel(summary);
    card.append(summary);
    toolSection(card,'args',structured(args));
    appendToFeed(card);
    if(id)tools.set(id,card);
    return card;
  }
  function toolResult(data){
    const message=data.message||{};
    const callId=message.toolCallId||message.callId||message.source?.callId||data.callId;
    const card=tools.get(callId)||toolCall(null,data.name);
    tools.delete(callId);
    card.firstChild.dataset.toolLabel=message.isError?'failedTool':'used';
    updateToolLabel(card.firstChild);
    toolSection(card,'output',textContent(message.content).slice(0,65536)||structured(message.content||data.result));
  }
  function finishPendingTools(){
    for(const card of tools.values()){
      card.firstChild.dataset.toolLabel='unfinished';
      updateToolLabel(card.firstChild);
    }
    tools.clear();
  }
  function onBus(event){
    if(event.type==='task'||event.type?.startsWith('task/')){void refresh();return;}
    if(event.type==='stream'){
      const chunk=event.chunk?.chunk||event.chunk;
      const who=event.sessionId||event.chunk?.sessionId;
      if(chunk?.type==='text-delta'&&!state?.core?.scopedStream&&who&&who===state?.session?.id)showDelta(chunk.text);
      return;
    }
    if(event.type!=='session'||event.sessionId!==state?.session?.id)return;
    const {type,data={}}=event.event||{};
    if(type==='user/message'){
      const message=data.message||data;
      const text=textContent(message.content);
      if(text&&message.source?.kind!=='shen-task'){
        if(waitingForEcho===text)waitingForEcho=null;
        else bubble('you',text);
      }
    }else if(type==='assistant/message'){
      finalizeText(textContent(data.message?.content||data.content));
    }else if(type==='assistant/attempt'){
      // The host can retry an upstream failure within the same turn.
      if(active){active.closest('.message').remove();active=null;}
    }else if(type==='tool/call'){
      toolCall(data.callId,data.name,data.arguments);
    }else if(type==='tool/result'){
      toolResult(data);
    }else if(type==='turn/end'){
      active=null;
      finishPendingTools();
      const reason=data.reason?.kind;
      if(reason==='error'){
        modelFailed=true;
        if(!sending)bubble('system',data.reason.error?.message||tr('unavailable'),true);
      }else if(reason==='completed')modelFailed=false;
      renderStatus();
    }
  }
  function renderModels(){
    const models=state?.models;
    if(!models)return;
    const signature=JSON.stringify(models);
    if(signature===modelSignature)return;
    modelSignature=signature;
    for(const [role,select] of Object.entries(selectors)){
      const current=models[role]||{};
      const options=(models.items||[]).map(item=>new Option(item.label||item.model||item.id,item.id));
      if(!options.some(option=>option.value===current.id))options.unshift(new Option(current.name||current.id||tr('unknown'),current.id||''));
      select.replaceChildren(...options);
      select.value=current.id||'';
    }
    renderStatus();
  }
  function setActionError(message=''){$('action-error').textContent=message;}
  function taskDetail(fields,key,value){
    if(!value)return;
    fields.append(label(element('dt'),key),element('dd','',value));
  }
  function renderTasks(){
    const rows=state?.tasks||[];
    const permissions=[state?.core?.cancelEntry,state?.core?.answerEntry];
    const signature=JSON.stringify([rows,permissions]);
    if(signature===taskSignature)return;
    taskSignature=signature;
    const list=$('task-list');
    const previous=new Map([...list.querySelectorAll('details')].map(node=>[
      node.dataset.id,{open:node.open,draft:node.querySelector('input')?.value||''},
    ]));
    list.replaceChildren();
    $('task-count').textContent=rows.length||'';
    if(!rows.length)list.append(label(element('p','empty-tasks'),'none'));
    for(const row of rows){
      const detail=element('details','task-card');
      detail.dataset.id=row.id;
      detail.open=Boolean(previous.get(String(row.id))?.open);
      const summary=element('summary','task-summary');
      const line=element('span','task-top');
      line.append(element('strong','','#'+row.id),element('span','task-status',tr(row.status)||'—'));
      summary.append(line,element('span','task-workspace',row.workspace||'—'),element('span','task-note',row.note||row.missing||row.goal));
      const fields=element('dl','task-fields');
      for(const [key,value] of [['workspace',row.workspace],['status',tr(row.status)],['goal',row.goal],['notes',row.note],['missing',row.missing],['result',row.resultPath],['model',row.model],['updated',row.updatedAt]]){
        taskDetail(fields,key,value);
      }
      detail.append(summary,fields);
      if(permissions[1]&&row.status==='waiting'){
        const answerForm=element('form','answer');
        const answer=element('input');
        answer.dataset.placeholder='answer';
        answer.placeholder=tr('answer');
        answer.setAttribute('aria-label',tr('answer'));
        answer.required=true;
        answer.value=previous.get(String(row.id))?.draft||'';
        const submit=label(element('button','subtle'),'answerTask');
        submit.type='submit';
        answerForm.append(answer,submit);
        answerForm.addEventListener('submit',async e=>{
          e.preventDefault();
          const value=answer.value.trim();
          if(!value||submit.disabled)return;
          submit.disabled=true;
          if(await action('/task/answer',{id:Number(row.id),text:value}))answer.value='';
          submit.disabled=false;
        });
        detail.append(answerForm);
      }
      if(permissions[0]&&['pending','running','waiting'].includes(row.status)){
        const cancel=label(element('button','task-cancel'),'cancelTask');
        cancel.type='button';
        cancel.addEventListener('click',async()=>{
          if(!window.confirm(tr('confirm')+row.id+'?'))return;
          cancel.disabled=true;
          await action('/task/cancel',{id:Number(row.id)});
          cancel.disabled=false;
        });
        detail.append(cancel);
      }
      list.append(detail);
    }
  }
  function apply(snapshot){
    if(!snapshot?.ok)return;
    if(state?.session?.id&&snapshot.session?.id!==state.session.id){active=null;modelFailed=false;finishPendingTools();}
    state=snapshot;
    heartbeatMs=Math.max(1000,Number(state.heartbeatMs)||15000);
    setLanguage(state.language);
    $('session').textContent=state.session?.id||'';
    renderModels(); renderTasks(); renderStatus();
  }
  async function request(path,{body,timeout=5000}={}){
    const response=await fetch(path,{
      cache:'no-store',headers:{...auth,...(body!==undefined?{'Content-Type':'application/json'}:{})},
      method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),
      signal:AbortSignal.timeout(timeout),
    });
    if(response.status===401){setConnection('unauthorized');throw new Error(tr('unauthorized'));}
    const data=await response.json();
    if(!response.ok||data.ok===false){
      const error=new Error(data.error||('HTTP '+response.status));
      error.status=response.status;
      throw error;
    }
    return data;
  }
  async function refresh(showError=false){
    if(refreshing||connection==='unauthorized')return;
    refreshing=true;
    try{apply(await request('/state'));}
    catch(error){if(showError)setActionError(tr('actionError')+' · '+error.message);}
    finally{refreshing=false;}
  }
  async function action(path,body){
    setActionError();
    try{const data=await request(path,{body,timeout:15000});await refresh();return data;}
    catch(error){setActionError(tr('actionError')+' · '+error.message);return null;}
  }
  for(const [role,select] of Object.entries(selectors)){
    select.addEventListener('change',async()=>{
      switching=true;
      renderStatus();
      const data=await action('/model',{role,id:select.value});
      if(data)apply({...state,models:data.models});
      else select.value=state?.models?.[role]?.id||'';
      switching=false;
      renderStatus();
    });
  }
  $('refresh').addEventListener('click',()=>{setActionError();void refresh(true);});
  $('stop').addEventListener('click',async()=>{
    try{await request('/cancel',{body:{}});}
    catch(error){bubble('system',tr('actionError')+' · '+error.message,true);}
  });
  input.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){
      event.preventDefault();form.requestSubmit();
    }
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const text=input.value.trim();
    if(!text||sending||switching||connection==='unauthorized')return;
    input.value='';
    bubble('you',text);
    if(connection!=='connected'||state?.core?.submit===false||state?.core?.kernelReady===false||state?.core?.bus===false){
      const reason=connection==='connected'?tr(state?.core?.bus===false?'noBus':'unavailable'):tr(connection==='checking'?'offline':connection);
      bubble('system',tr('sendError')+' · '+reason,true);
      input.value=text;
      return;
    }
    const initial=feed.childElementCount;
    sending=true;waitingForEcho=text;renderStatus();
    try{
      const receipt=await request('/say',{body:{text},timeout:180000});
      if(receipt.command){
        setLanguage(receipt.language);
        if(receipt.output)bubble('system',receipt.output.trim());
        void refresh();
      }else if(receipt.turnEnd?.kind==='aborted')bubble('system',tr('interrupted'));
      else if(receipt.turnEnd?.kind==='max-tokens')bubble('system',tr('limit'),true);
      else if(receipt.turnEnd&&feed.childElementCount===initial)bubble('system',tr('sentNoReply'));
    }catch(error){
      if(error.status>=500||error.name==='TimeoutError')modelFailed=true;
      const reason=error.name==='TimeoutError'?tr('waitExpired')
        :connection==='offline'||connection==='broken'?tr(connection)
        :error instanceof TypeError?tr('offline'):error.message;
      bubble('system',tr('sendError')+' · '+reason,true);
      if(!input.value)input.value=text;
    }finally{
      waitingForEcho=null;sending=false;renderStatus();
    }
  });
  function frame(value){
    lastFrame=Date.now();
    const name=value.match(/^event:\s*(\S+)/m)?.[1];
    const raw=value.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
    if(!raw)return;
    let data;
    try{data=JSON.parse(raw);}catch{return;}
    if(name==='snapshot'&&data?.ok){apply(data);setConnection('connected');}
    if(name==='health'){setLanguage(data.language);void refresh();}
    if(name==='bus')onBus(data);
    if(name==='delta'&&data.sessionId===state?.session?.id)showDelta(data.text);
  }
  async function connect(){
    const controller=new AbortController();
    let opened=false;
    const timeout=setTimeout(()=>controller.abort(),5000);
    const watchdog=setInterval(()=>{
      if(opened&&Date.now()-lastFrame>Math.max(5000,heartbeatMs*2+2000))controller.abort();
    },1000);
    try{
      const response=await fetch('/events',{headers:auth,cache:'no-store',signal:controller.signal});
      if(response.status===401){setConnection('unauthorized');return;}
      if(!response.ok||!response.headers.get('content-type')?.includes('text/event-stream'))throw new Error('SSE '+response.status);
      clearTimeout(timeout);
      opened=true;lastFrame=Date.now();
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending='';
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        pending+=value;
        let end;
        while((end=pending.indexOf('\n\n'))>=0){
          frame(pending.slice(0,end));
          pending=pending.slice(end+2);
        }
        if(pending.length>8*1024*1024)throw new Error('SSE frame limit');
      }
    }catch{}finally{
      clearTimeout(timeout);clearInterval(watchdog);controller.abort();
      if(connection!=='unauthorized'){
        if(connection==='connected'&&(sending||active))bubble('system',tr('lost'),true);
        active=null;
        finishPendingTools();
        setConnection(opened?'broken':'offline');
        clearTimeout(reconnect);
        reconnect=setTimeout(connect,2000);
      }
    }
  }
  renderStatus();
  if(connection!=='unauthorized')void connect();
}

export function renderPage({title='a2p2a-agents',lang='zh-CN',authorized=true}={}){
  const locale=lang==='en'?'en':'zh-CN';
  const strings=locale==='en'?en:zh;
  const words=(key)=>escapeHtml(strings[key]);
  const script=`(${browser.toString()})(${JSON.stringify({en,'zh-CN':zh}).replace(/</g,'\\u003c')});`;
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<link rel="icon" href="data:,">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light;--base:#f4f6f8;--white:#fff;--paper:#fbfcfe;--line:#e2e7ee;--ink:#152235;--muted:#526177;--blue:#234ece;--soft:#eaf0ff;--red:#a52836;--r:14px;font:15px/1.55 system-ui,"Microsoft YaHei UI",sans-serif}

*{box-sizing:border-box}
body{margin:0;background:var(--base);color:var(--ink)}
[hidden]{display:none!important}
button,textarea,input,select{font:inherit}
button,select{cursor:pointer}
button:disabled,select:disabled{cursor:default;opacity:.55}
button:focus-visible,textarea:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
button{border:0;border-radius:10px}
p,h1,h2,h3{margin:0}
h1{font-size:19px;letter-spacing:-.025em}
h2,h3{font-size:15px}
pre{font:12px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;max-height:240px;overflow:auto}

.top{height:76px;display:flex;justify-content:space-between;align-items:center;gap:16px;padding:0 max(24px,calc((100vw - 1440px)/2));background:var(--white);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:12px;min-width:0}
.mark{display:grid;place-items:center;width:37px;height:37px;border-radius:11px;background:#182c55;color:#fff;font-size:23px;font-weight:650}
.brand p,.session,.hint,.field-label{color:var(--muted);font-size:12px}
.connection{font-size:13px;display:flex;align-items:center;gap:8px;color:var(--muted);text-align:right}
.connection:before{content:"";border-radius:50%;width:8px;height:8px;flex:none;background:#a06a13}
.connection[data-state=connected]:before{background:#147350}
.connection[data-state=offline],.connection[data-state=broken],.connection[data-state=unauthorized],.connection[data-state=unavailable]{color:var(--red)}
.connection[data-state=offline]:before,.connection[data-state=broken]:before,.connection[data-state=unauthorized]:before,.connection[data-state=unavailable]:before{background:var(--red)}

.layout{max-width:1488px;margin:auto;padding:24px;display:grid;grid-template-columns:minmax(0,1fr) 322px;gap:20px;height:calc(100vh - 76px);height:calc(100dvh - 76px);min-height:550px}
.chat,.panel{background:var(--white);border:1px solid var(--line);border-radius:var(--r);min-width:0}
.chat{display:flex;flex-direction:column;overflow:hidden}
.chat-head,.panel-head{padding:15px 19px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:8px}
.session{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.feed{flex:1;overflow:auto;padding:25px clamp(16px,5vw,68px);background:var(--paper);min-height:0}
.empty{max-width:440px;margin:clamp(35px,12vh,130px) auto;text-align:center;color:var(--muted)}
.empty h2{font-size:24px;color:var(--ink);margin-bottom:7px}
.message,.tool-card{max-width:680px;margin:0 0 17px;overflow-wrap:anywhere}
.message{width:fit-content;max-width:min(90%,680px)}
.message.you{margin-left:auto}
.sender{font-size:12px;font-weight:650;color:var(--muted);margin:0 0 5px 3px}
.you .sender{text-align:right;margin-right:4px}
.message-body{white-space:pre-wrap;padding:11px 14px;border:1px solid var(--line);background:var(--white);border-radius:12px}
.you .message-body{background:var(--soft);border-color:#dce6ff;color:#182f71}
.system .message-body{background:#f1f4f8}
.error .message-body{background:#fff0f1;color:var(--red);border-color:#f4d5db}
.tool-card{background:#f1f5ff;border:1px solid #dce5fa;border-radius:10px;color:#263e73}
.tool-card summary{padding:9px 11px;cursor:pointer;font-size:13px;font-weight:650}
.tool-body{padding:8px 12px;border-top:1px solid #dce5fa}
.field-label{margin-bottom:3px;font-weight:650}
.composer{padding:14px 19px 12px;border-top:1px solid var(--line)}
.composer textarea{width:100%;resize:vertical;display:block;min-height:65px;max-height:210px;border:1px solid #cfd8e6;border-radius:11px;padding:10px 12px;color:var(--ink);background:var(--white)}
.compose-bottom{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}
.compose-actions{display:flex;gap:8px}
.send{background:var(--blue);color:white;padding:8px 20px;font-weight:650}
.subtle{background:#eef2f7;color:#293954;padding:6px 10px;font-size:12px}
.waiting{color:var(--muted);font-size:13px;padding:0 0 7px}

aside{display:flex;flex-direction:column;gap:15px;min-width:0;min-height:0}
.models-body{display:grid;gap:10px;padding:13px 16px}
.models-body label{display:grid;gap:4px;font-size:12px;color:var(--muted)}
.models-body select,.answer input{min-width:0;width:100%;padding:7px 8px;border:1px solid #d7e0ec;background:var(--white);color:var(--ink);border-radius:8px;font-size:13px}
.task-panel{min-height:0;display:flex;flex-direction:column}
.task-count{margin-left:5px;color:var(--muted);font-size:12px}
.task-list{overflow:auto;padding:9px 12px}
.task-card{border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.task-card:last-child{border:0}
.task-summary{padding:8px 4px;cursor:pointer;font-size:13px}
.task-top{display:inline-flex;align-items:center;gap:9px}
.task-status{font-size:12px;color:#24457c;background:#edf2fb;border-radius:5px;padding:0 5px}
.task-workspace,.task-note{display:block;margin:2px 0 0 17px;color:var(--muted)}
.task-note{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.task-fields{margin:3px 4px 9px;padding:8px;background:#f5f7fa;border-radius:8px;font-size:12px}
.task-fields dt{font-weight:650}
.task-fields dd{margin:0 0 4px;white-space:pre-wrap}
.empty-tasks,#action-error{padding:6px 5px;color:var(--muted);font-size:13px}
#action-error{color:var(--red);padding:6px 15px}
#action-error:empty{display:none}
.task-cancel{margin:0 4px 8px;color:var(--red);background:#fff0f1;padding:5px 8px;font-size:12px}
.answer{display:flex;gap:5px;margin:0 4px 8px}
.answer button{white-space:nowrap}

@media(max-width:760px){
.top{height:60px;padding:0 12px}
.layout{height:auto;min-height:0;grid-template-columns:1fr;padding:10px;gap:12px}
.chat{height:calc(100dvh - 80px);min-height:440px}
.task-list{max-height:390px}
.composer,.chat-head,.panel-head{padding-left:12px;padding-right:12px}
.brand p{display:none}
.mark{width:30px;height:30px}
.connection{font-size:12px}
}
</style>
</head>
<body>
<header class="top">
  <div class="brand"><span class="mark" aria-hidden="true">◌</span><div><h1>${escapeHtml(title)}</h1><p data-copy="local">${words('local')}</p></div></div>
  <div id="connection" class="connection" data-state="${authorized?'checking':'unauthorized'}" role="status"><span id="connection-text">${words(authorized?'checking':'unauthorized')}</span></div>
</header>
<main class="layout">
  <section class="chat" aria-labelledby="chat-title">
    <div class="chat-head"><h2 id="chat-title" data-copy="chat">${words('chat')}</h2><span class="session" id="session"></span></div>
    <div class="feed" id="feed" role="log" aria-live="polite"><div class="empty" id="empty"><h2 data-copy="greeting">${words('greeting')}</h2><p data-copy="intro">${words('intro')}</p></div></div>
    <form class="composer" id="compose">
      <div class="waiting" id="waiting" data-copy="responding" hidden>${words('responding')}</div>
      <textarea id="prompt" rows="2" data-placeholder="placeholder" placeholder="${words('placeholder')}" aria-labelledby="chat-title"></textarea>
      <div class="compose-bottom"><span class="hint" data-copy="keys">${words('keys')}</span><span class="compose-actions"><button class="subtle" id="stop" type="button" data-copy="stop" hidden>${words('stop')}</button><button class="send" id="send" type="submit" ${authorized?'':'disabled'} data-copy="send">${words('send')}</button></span></div>
    </form>
  </section>
  <aside>
    <section class="panel" aria-labelledby="models-title">
      <div class="panel-head"><h2 id="models-title" data-copy="models">${words('models')}</h2></div>
      <div class="models-body">
        <label><span data-copy="front">${words('front')}</span><select id="front-model" disabled><option>${words('unknown')}</option></select></label>
        <label><span data-copy="back">${words('back')}</span><select id="back-model" disabled><option>${words('unknown')}</option></select></label>
        <p class="hint" id="switch-note" data-copy="noSwitch" hidden>${words('noSwitch')}</p>
      </div>
    </section>
    <section class="panel task-panel" aria-labelledby="tasks-title">
      <div class="panel-head"><h2 id="tasks-title"><span data-copy="tasks">${words('tasks')}</span><span id="task-count" class="task-count"></span></h2><button type="button" class="subtle" id="refresh" data-copy="refresh">${words('refresh')}</button></div>
      <div id="action-error" role="alert"></div>
      <div class="task-list" id="task-list"><p class="empty-tasks" data-copy="none">${words('none')}</p></div>
    </section>
  </aside>
</main>
<script>${script}</script>
</body>
</html>`;
}
