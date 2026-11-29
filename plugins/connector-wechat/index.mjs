/**
 * 微信连接器：把 iLink 报文转换成标准通道消息，登录、媒体和队列留在插件内。
 * 前端回复走登记的 send，通道自己处理协议状态和控制消息。
 *
 * 状态口径（docs/PLUGIN.md §1）：没配好就是 not_configured + 一句"怎么办"，
 * 不许在 README 说支持、在状态里说 ready。
 */
import {resolvePluginSettings} from 'a2p2a-agents/host';
import {t} from './translate.mjs';
import * as wechat from './protocol.mjs';
import * as store from './store.mjs';
import {existsSync,readFileSync,rmSync,statSync} from 'node:fs';
import {join,resolve,basename,extname} from 'node:path';

/** 工具描述纪律：英文、一行、≤120 字符（docs/PLUGIN.md §6）。 */const TOOLS=[
  {name:'wechat_status',scope:'both',
   description:'Show WeChat login, channel state, last contact, pending outbox and last send error.',
   parameters:{},required:[]},
  {name:'wechat_login',scope:'frontend',
   description:'Log in by WeChat QR: returns the QR URL to scan. Already logged in? pass relogin=true.',
   parameters:{relogin:{type:'boolean'}},required:[]},
  {name:'wechat_logout',scope:'frontend',
   description:'Stop the WeChat channel and delete the stored login on this machine.',
   parameters:{},required:[]},
  {name:'wechat_open',scope:'frontend',
   description:'Open the WeChat channel so incoming messages run a frontend turn.',
   parameters:{},required:[]},
  {name:'wechat_close',scope:'frontend',
   description:'Close the WeChat channel without deleting the login.',
   parameters:{},required:[]},
  {name:'wechat_send',scope:'both',
   description:'Send a WeChat message; defaults to the last person who wrote. Reports real failures.',
   parameters:{text:{type:'string'},to:{type:'string'}},required:['text']},
  {name:'wechat_send_file',scope:'both',
   description:'Send a local file through WeChat.',
   parameters:{path:{type:'string'},to:{type:'string'}},required:['path']},
  {name:'wechat_send_image',scope:'both',
   description:'Send a local image through WeChat.',
   parameters:{path:{type:'string'},to:{type:'string'}},required:['path']},
  {name:'wechat_interrupt',scope:'both',
   description:'Interrupt the WeChat turn that is currently running.',
   parameters:{},required:[]},
];

export default {
  async setup(api){
    const config=resolvePluginSettings({home:api.home||api.core?.home,id:'connector-wechat',user:api.config});
    const core=api.core||{};
    const home=String(config.home||'')||String(core.home||'')||String(api.dataDir||'');
    const baseURL=String(config.baseURL||'');
    const insecure=Boolean(config.insecure);

    let channel=null;     // startWechatChannel(...) 的返回值
    let onIncoming=null;  // 内核给的回调（宿主接上来的那一个）
    let starting=null;
    let lastError='';
    let turns=0;
    let lastQrUrl='';     // 最近一次登录拿到的二维码**地址**（http(s) 或 data:，直接给人打开）
    let loginError='';
    /** 被别处占用而没能注册的工具名（重名不该让通道插件变 broken）。 */
    const skippedTools=new Map();

    function configured(){
      if(!home)return {ok:false,why:t('plugin.connector-wechat.configured.cannot-locate-data-directory')};
      const file=join(home,'wechat.json');
      if(!existsSync(file))return {ok:false,why:t('plugin.connector-wechat.configured.we-chat-signed-run-shen',{file})};
      let raw;
      try{raw=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));}
      catch(error){return {ok:false,why:t('plugin.connector-wechat.configured.could-read-we-chat-settings',{arg1:String(error.message||error)})};}
      const token=String(raw?.token||'').trim();
      if(!token)return {ok:false,why:t('plugin.connector-wechat.configured.file-has-no-usable',{file})};
      return {ok:true,config:{token,baseURL:baseURL||raw.base_url||raw.baseURL||'',accountId:String(raw.account_id||raw.accountId||'').trim()}};
    }

    /**
     * 真的问一次服务端：token 还能不能用（缓存 30 秒，避免状态查询刷接口）。
     * ★ 光看 wechat.json 存在就报"已登录"会骗人：token 过期时用户看到的是
     *   "显示已连接、微信里发消息没反应"（2026-10-31 实测踩到）。
     */
    let healthCache={at:0,result:null};
    async function loginHealth({force=false,timeoutMs=8_000,signal}={}){
      if(!force&&healthCache.result&&Date.now()-healthCache.at<30_000)return healthCache.result;
      const ready=configured();
      if(!ready.ok)return {ok:false,expired:false,verified:false,reason:ready.why};
      const userId=String(store?.getOwner?.(home)||'');
      let result;
      try{result=await wechat.probeLogin({token:ready.config.token,baseURL:ready.config.baseURL||undefined,insecure,userId,timeoutMs,signal});}
      catch(error){result={ok:false,expired:false,verified:false,reason:t('plugin.connector-wechat.login-health.login-check-failed-arg1', {arg1: `${String(error?.message||error)}`})};}
      healthCache={at:Date.now(),result};
      if(result.expired)expired=true;
      else if(result.ok)expired=false;
      return result;
    }
    /** 登录过期标记：事件里看到过 / 探活看到过，就一直显示过期，直到重新登录成功。 */
    let expired=false;

    function statusView(){
      const view=localStatus();
      return {...view,open:Boolean(channel),configured:view.state!=='not_configured',loggedIn:view.state!=='not_configured'&&view.state!=='expired',label:wechat.wechatStateLabel(view.state)};
    }

    function localStatus(){
      const ready=configured();
      if(!ready.ok)return {state:'not_configured',detail:t('plugin.connector-wechat.status-view.arg1-ready-channel-configured', {arg1: `${ready.why}`})};
      const who=ready.config.accountId?t('plugin.connector-wechat.who.account-arg1', {arg1: `${ready.config.accountId}`}):t('plugin.connector-wechat.who.account-recorded');
      if(expired)return {state:'expired',detail:t('plugin.connector-wechat.status-view.login-expired-who-server', {who: `${who}`})};
      if(!channel)return {state:'offline',detail:t('plugin.connector-wechat.status-view.signed-who-channel-closed', {who: `${who}`})};
      const stats=store?.outboxStats?.(home)||{count:0};
      const live=channel.outboxState?.()||{};
      return {
        state:'ready',
        detail:t('plugin.connector-wechat.status-view.channel-open-account-arg1', {arg1: `${channel.accountId||ready.config.accountId||t('plugin.connector-wechat.status-view.recorded')}`, turns: `${turns}`, arg3: `${stats.count}`})
          +(live.lastError?t('plugin.connector-wechat.status-view.last-send-failure-arg1', {arg1: `${String(live.lastError).slice(0,120)}`}):'')
          +(lastError?t('plugin.connector-wechat.status-view.last-error-arg1', {arg1: `${lastError.slice(0,120)}`}):'')
          +(skippedTools.size?t('plugin.connector-wechat.status-view.tool-names-already-registered', {arg1: `${[...skippedTools.keys()].join('、')}`}):''),
      };
    }

    function reportFromEvent(event){
      if(!event||typeof event!=='object')return;
      const type=String(event.type||'');
      if(type==='wechat-incoming'){
        turns++;
        api.emit({type:'channel-status',channel:'wechat',state:'ready',
          detail:t('plugin.connector-wechat.report-from-event.received-message-turns-arg2', {turns: `${turns}`, arg2: `${String(event.sender||'').slice(0,12)}`})});
        return;
      }
      if(type==='wechat-expired'){
        lastError=t('plugin.connector-wechat.report-from-event.we-chat-login-expired');
        expired=true;
        api.emit({type:'channel-status',channel:'wechat',state:'expired',
          detail:t('plugin.connector-wechat.report-from-event.we-chat-login-expired-call')});
        return;
      }
      if(type==='wechat-send-failed'){
        const lost=Math.max(0,Number(event.total||0)-Number(event.sent||0));
        lastError=t('plugin.connector-wechat.report-from-event.lost-message-parts-were', {lost: `${lost}`, arg2: `${String(event.message||'')}`});
        api.emit({type:'channel-status',channel:'wechat',state:'send_failed',
          detail:t('plugin.connector-wechat.report-from-event.lost-message-parts-were.2', {lost: `${lost}`, arg2: `${String(event.message||'').slice(0,140)}`})});
        return;
      }
      if(type==='wechat-warn'){
        // C4 的第一级：**单次**失败只记 warn —— 不上报成错误，也不把通道状态翻成 error。
        // （用户口径：一次抖动不该弹错误给用户；连续 3 次才升级，那是下面的 wechat-error。）
        api.log?.('warn',`微信通道 ${String(event.scope||'read')} 失败第 ${Number(event.fails)||1} 次：${String(event.message||'').slice(0,140)}`);
        return;
      }
      if(type==='wechat-error'){
        lastError=String(event.message||'');
        api.emit({type:'channel-status',channel:'wechat',state:'error',detail:t('plugin.connector-wechat.report-from-event.we-chat-channel-arg1', {arg1: `${lastError.slice(0,160)}`})});
        return;
      }
      if(type==='wechat-recovered'){
        // 连续失败之后又读通了：把状态翻回 ready，别让用户以为还坏着
        lastError='';
        api.emit({type:'channel-status',channel:'wechat',state:'ready',
          detail:t('plugin.connector-wechat.report-from-event.we-chat-channel-recovered-after', {arg1: `${Number(event.afterFails)||0}`})});
        return;
      }
      if(type==='wechat-channel-dead'){
        // C4 的第四级：连续 24 小时没有一次成功读取 → 这条通道判定废了（不再空转打接口）
        lastError=String(event.message||t('plugin.connector-wechat.report-from-event.we-chat-channel-failed-permanently'));
        api.emit({type:'channel-status',channel:'wechat',state:'error',
          detail:t('plugin.connector-wechat.report-from-event.we-chat-channel-stopped-arg1', {arg1: `${lastError.slice(0,140)}`})});
        return;
      }
    }

    async function outbound(sender,text,id){
      // 回复的唯一出口：排进 outbox，由通道真发出去（有重试、失败如实回报）。
      // ★ 入队之后**立刻**推一次发送（channel.kickOutbox）：原来只有长轮询每轮开头才 drain，
      //   用户在终端里已经看到回复了，微信上还要等四五秒才到（实测踩过）。
      // ★ id 是**幂等键**（核心传来的，一条 assistant 消息一个）：重复入队会被 outbox 直接丢掉，
      //   用来兜住"两个监听器各发一次"这类重复（根因已修，这层是兜底）。
      const to=String(sender||'').trim()||String(store?.getOwner?.(home)||'');
      if(!to)throw new Error(t('plugin.connector-wechat.outbound.no-recipient-known-have'));
      const queued=store.queueOutbox(home,{to,text:String(text),...(id?{id:String(id)}:{})});
      if(queued?.duplicate){
       return {ok:true,to,queued:store.outboxIdState(id)!=='sent',duplicate:true,id:String(id||''),
        note:t('plugin.connector-wechat.outbound.id-already-queued-sent')};
      }
      try{channel?.kickOutbox?.();}catch{}
      return {ok:true,to,queued:true,id:String(id||''),
        note:t('plugin.connector-wechat.outbound.queued-outbox-sending-starts')};
    }

    const IMAGE_EXTENSIONS=new Set(['.jpg','.jpeg','.png','.gif','.webp','.bmp']);

    async function sendMediaTo({to,path,kind='auto'}={}){
      const target=String(to||'').trim()||String(store.getOwner?.(home)||'').trim();
      if(!target)throw new Error(t('plugin.connector-wechat.send-media-to.no-recipient-known-have'));

      const rawPath=String(path??'').trim();
      if(!rawPath)throw new Error(t('plugin.connector-wechat.send-media-to.path-cannot-empty'));
      const absolutePath=resolve(rawPath);
      const info=statSync(absolutePath); // stat 失败时原样抛出真实系统错误
      if(!info.isFile())throw new Error(t('plugin.connector-wechat.send-media-to.cannot-send-directory-absolute-path', {absolutePath: `${absolutePath}`}));
      if(info.size>config.outboundMediaMaxBytes){
        throw new Error(t('plugin.connector-wechat.send-media-to.file-too-large-arg1', {arg1: `${(info.size/1024/1024).toFixed(2)}`, maxMiB:`${config.outboundMediaMaxBytes/1024/1024}`}));
      }

      const requested=String(kind||'auto').toLowerCase();
      const mediaKind=requested==='auto'
        ?(IMAGE_EXTENSIONS.has(extname(absolutePath).toLowerCase())?'image':'file')
        :requested;
      if(mediaKind!=='image'&&mediaKind!=='file'){
        throw new Error(t('plugin.connector-wechat.send-media-to.unsupported-media-type-media-kind', {mediaKind: `${mediaKind}`}));
      }
      const queued=store.queueOutbox(home,{to:target,media:absolutePath,kind:mediaKind,fileName:basename(absolutePath)});
      void queued;
      try{channel?.kickOutbox?.();}catch{}
      return {ok:true,to:target,file:absolutePath,kind:mediaKind,bytes:info.size,queued:true,
        note:t('plugin.connector-wechat.send-media-to.queued-outbox-sending-started')};
    }
    async function start({signal}={}){
      if(channel)return {state:'ready',detail:statusView().detail,already:true};
      if(starting)return starting;
      starting=(async()=>{
        const ready=configured();
        if(!ready.ok)throw new Error(t('plugin.connector-wechat.start.we-chat-channel-configured-arg1', {arg1: `${ready.why}`}));
        // 开通道之前先真的问一次服务端：token 过期了还硬开，用户只会看到"没反应"。
        // 探测超时给 5 秒：网络不好时不能把启动卡在探活上（探不通就照常开，让通道自己报错）。
        const health=await loginHealth({force:true,timeoutMs:5_000,signal});
        signal?.throwIfAborted();
        if(signal&&!health.ok)throw new Error(health.reason);
        if(health.expired){
          throw new Error(t('plugin.connector-wechat.start.we-chat-login-expired-server'));
        }
        const created=wechat.startWechatChannel({
          home,
          baseURL:baseURL||undefined,settings:config,
          insecure,
          onEvent:reportFromEvent,
          onInterrupt:()=>{try{core.cancel?.();}catch{}},
          onMessage:async (text,meta={})=>{
            if(typeof onIncoming!=='function'){
              throw new Error(t('plugin.connector-wechat.on-message.kernel-supplied-no-receive'));
            }
            return onIncoming({sender:String(meta?.sender||store.getOwner?.(home)||''),text,attachments:Array.isArray(meta?.attachments)?meta.attachments:[]});
          },
        });
        channel=created;
        api.emit({type:'channel-status',channel:'wechat',state:'ready',detail:t('plugin.connector-wechat.start.we-chat-channel-opened-account', {arg1: `${created.accountId||ready.config.accountId||t('plugin.connector-wechat.status-view.recorded')}`})});
        return {state:'ready',detail:statusView().detail,accountId:created.accountId||''};
      })();
      try{return await starting;}
      finally{starting=null;}
    }

    async function stop(){
      const current=channel;
      channel=null;
      if(current){
        try{current.stop();}catch(error){lastError=String(error?.message||error);}
        try{await current.done?.();}catch{}
        api.emit({type:'channel-status',channel:'wechat',state:'offline',detail:t('plugin.connector-wechat.stop.we-chat-channel-closed-login')});
      }
      return {state:'offline'};
    }

    /**
     * 主动发一条（通道自己的出口：幂等/重试/失败如实回报都在 outbox 里）。
     *
     * ★ 改造 D（用户口径 2026-11-13）改了这里的**一处行为**：通道没开时**也落 outbox**。
     *   原来这个分支只回 ok:false，正文**根本没进队列**，可 error 里却写着"消息已留在 outbox 里"
     *   —— 那是把"丢了"说成"排着了"。现在结构化工具（send_message）要靠这条路径，
     *   排进队列才算真交付（通道一开就自动发出去，发失败还会退回队列重试）。
     *   "没配好"（连 wechat.json 都没有）仍然**直接抛错、一个字节都不写盘**：
     *   没登录就排队只会在盘上留一堆发不出去的垃圾（plugin-ui-channel-test 也钉着这条）。
     */
    async function send({to,text,id}={}){
      const ready=configured();
      if(!ready.ok){
        // 不许假装成功：没配好就明确报错，并把队列里可能压着的东西说出来
        throw new Error(t('plugin.connector-wechat.send.cannot-send-channel-configured', {arg1: `${ready.why}`}));
      }
      const target=String(to||'').trim()||String(store?.getOwner?.(home)||'');
      // 不知道发给谁就**当场说**（别排一条 to 为空、drain 时被当坏行丢掉的条目）
      if(!target)throw new Error(t('plugin.connector-wechat.send.no-recipient-known-have'));
      if(!channel){
        const queued=store.queueOutbox(home,{to:target,text:String(text),...(id?{id:String(id)}:{})});
        const stats=store.outboxStats?.(home)||{count:0};
        if(queued?.duplicate){
          return {ok:false,state:'offline',queued:true,to:target,duplicate:true,
            pending:stats.count,outbox:String(queued.file||''),
            error:t('plugin.connector-wechat.send.channel-closed-message-id')};
        }
        api.emit({type:'channel-status',channel:'wechat',state:'offline',
          detail:t('plugin.connector-wechat.send.channel-closed-message-was', {arg1: `${stats.count}`})});
        return {ok:false,state:'offline',queued:true,to:target,pending:stats.count,
          outbox:String(queued?.file||''),
          error:t('plugin.connector-wechat.send.channel-closed-message-queued')};
      }
      return outbound(target,text,id);
    }

    /**
     * 普通命令和工具交出二维码即返回。首启向导传入取消信号，等待扫码确认。
     * 二维码归一成**一个地址**（http(s) 或 data: URL —— 不再自己写网页），并顺手用浏览器打开。
     */
    // 登录单飞（第二道保险）：重复点"扫码登录"不会再起第二个轮询，
    // 否则旧轮询拿着作废二维码一直超时，界面上就会刷"iLink 报错：请求超时"。
    let loginInFlight=null;
    async function login({force=false,initialOnly=false,onQr,signal}={}){
     if(initialOnly){
      if(!home)throw new Error(t('plugin.connector-wechat.login.cannot-locate-data-directory'));
      const {alreadyConfigured,result}=await wechat.loginInitial(home,{insecure,onQr,timeoutMs:config.loginTimeoutMs});
      return {alreadyConfigured,loggedIn:Boolean(result)};
     }
     if(loginInFlight&&!signal)return loginInFlight;
     const run=(async()=>{
      if(!home)throw new Error(t('plugin.connector-wechat.login.cannot-locate-data-directory'));
      // ★ 已经登录了就不再起二维码轮询（除非人类明确要换号 force=true）。
      //   踩过（2026-10-17）：通道在跑、微信能收发，却反复刷 `iLink 报错：请求超时（15000ms）`，
      //   最后还冒"二维码过期"——就是又调了一次登录，一个已经没用的二维码在那儿轮询。
      if(!force){
       const existing=wechat.loadWechat(home);
       if(existing){
        // ★ token 过期了还回"已经登录了"就是在骗人：用户以为重新连上了，微信里怎么发都没反应
        //   （2026-10-31 实测：status 说已登录，服务端早就 session timeout）。
        const health=await loginHealth({force:true,signal});
        signal?.throwIfAborted();
        if(!health.expired&&(!signal||health.ok)){
         api.emit({type:'channel-status',channel:'wechat',state:'ready',
          detail:t('plugin.connector-wechat.login.already-signed-account-arg1', {arg1: `${existing.accountId||t('plugin.connector-wechat.login.unknown')}`})});
         return {loggedIn:true,already:true,accountId:existing.accountId,qrUrl:''};
        }
        if(!health.expired)throw new Error(health.reason);
        api.emit({type:'channel-status',channel:'wechat',state:'expired',
         detail:t('plugin.connector-wechat.login.last-login-expired-arg1', {arg1: `${health.reason}`})});
       }
      }
      loginError='';
      lastQrUrl='';
      const pending=wechat.loginWechat(home,{timeoutMs:config.loginTimeoutMs,
        insecure,signal,
        onEvent:event=>{
          if(event?.type==='qr-already-logged-in'){
            api.emit({type:'channel-status',channel:'wechat',state:'ready',
              detail:t('plugin.connector-wechat.login.already-signed-account-arg1', {arg1: `${event.accountId||t('plugin.connector-wechat.login.unknown')}`})});
          }
          if(event?.type==='qr'){
            Promise.resolve()
              .then(()=>wechat.resolveQrTarget(home,{qrImage:event.qrImage,insecure,signal}))
              .then(async target=>{
                if(signal?.aborted)return;
                if(!target?.url){
                  api.emit({type:'channel-status',channel:'wechat',state:'login_pending',
                    detail:t('plugin.connector-wechat.on-event.unrecognized-qr-code-arg1', {arg1: `${target?.note||t('plugin.connector-wechat.on-event.no-explanation')}`, arg2: `${String(target?.raw||'').slice(0,120)}`})});
                  return;
                }
                lastQrUrl=target.url;
                let browserNote='';
                const opened=await wechat.openUrl(target.url,{signal,onFailure:failure=>{browserNote=failure.reason;}});
                if(signal?.aborted)return;
                api.emit({type:'channel-status',channel:'wechat',state:'login_pending',
                  detail:t('plugin.connector-wechat.on-event.qr-code-url-arg1', {arg1: `${opened?t('plugin.connector-wechat.on-event.attempted-open-default-browser'):''}`, arg2: `${target.url}`})+
                   ([target.note,browserNote].filter(Boolean).length?t('plugin.connector-wechat.on-event.note-arg1', {arg1: `${[target.note,browserNote].filter(Boolean).join('；')}`}):'')});
              })
              .catch(error=>{
                if(signal?.aborted)return;
                api.emit({type:'channel-status',channel:'wechat',state:'not_configured',
                  detail:t('plugin.connector-wechat.on-event.could-get-qr-code', {arg1: `${String(error?.message||error)}`})});
              });
          }
          if(event?.type==='qr-confirmed'){
            expired=false;
            healthCache={at:0,result:null};
            api.emit({type:'channel-status',channel:'wechat',state:'ready',detail:t('plugin.connector-wechat.on-event.signed-we-chat')});
            // ★ 换了账号（用户口径 2026-10-17：新号进来旧号直接删掉）：
            //   · 旧账号的 owner/outbox/游标已经清了（由 loginWechat 做）；
            //   · 正在跑的通道**还拿着旧 token**（config 在 start 时被抓走），必须重启一次。
            if(event?.switched){
              const {from,to,cleared}=event.switched;
              api.emit({type:'channel-status',channel:'wechat',state:'ready',
                detail:t('plugin.connector-wechat.on-event.switched-account-cleared-local', {from: `${from}`, to: `${to}`, cleared: `${cleared}`})});
              if(channel){
                void (async()=>{
                  try{
                    await stop();
                    await start();
                  }catch(error){
                    api.emit({type:'channel-status',channel:'wechat',state:'not_configured',
                      detail:t('plugin.connector-wechat.on-event.could-reopen-channel-after', {arg1: `${String(error?.message||error)}`})});
                  }
                })();
              }
            }
          }
          // ★ 扫码过程的每一步都要有回声：不然用户扫了码没反应，或者只看到手机弹错（"网络错误"），
          //   而 PC 这边一片安静 —— 实测踩过。
          if(event?.type==='qr-scaned'){
            api.emit({type:'channel-status',channel:'wechat',state:'login_pending',
              detail:t('plugin.connector-wechat.on-event.qr-code-scanned-confirm')});
          }
          if(event?.type==='qr-error'){
            api.emit({type:'channel-status',channel:'wechat',state:'login_pending',
              detail:t('plugin.connector-wechat.on-event.i-link-error-arg1', {arg1: `${String(event.message||t('plugin.connector-wechat.on-event.no-reason-given'))}`})});
          }
          if(event?.type==='qr-timeout'){
            api.emit({type:'channel-status',channel:'wechat',state:'not_configured',
              detail:t('plugin.connector-wechat.on-event.qr-login-timed-out')});
          }
          if(event?.type==='qr-expired'){
            api.emit({type:'channel-status',channel:'wechat',state:'not_configured',detail:t('plugin.connector-wechat.on-event.qr-code-expired-call')});
          }
        },
      });
      // Setup waits for confirmation before opening the channel. Other callers still return the QR promptly.
      if(signal){
       const result=await pending;
       return {loggedIn:Boolean(result),accountId:result?.accountId,qrUrl:lastQrUrl};
      }
      // 不等它：结果落在磁盘上，稍后用 wechat_status 查
      pending.catch(error=>{loginError=String(error?.message||error);});
      await new Promise(resolve=>setTimeout(resolve,1200));
      return {loggedIn:Boolean(wechat.loadWechat(home)),qrUrl:lastQrUrl,error:loginError};
     })();
     if(signal)return run;
     loginInFlight=run;
     try{return await run;}
     finally{loginInFlight=null;}
    }

    async function logout(){
      await stop();
      const file=home?join(home,'wechat.json'):'';
      if(file&&existsSync(file))rmSync(file,{force:true});
      if(home){try{rmSync(join(home,'wechat'),{recursive:true,force:true});}catch{}}
      api.emit({type:'channel-status',channel:'wechat',state:'not_configured',detail:t('plugin.connector-wechat.logout.signed-out-we-chat-local')});
      return {loggedOut:true};
    }

    // ── 工具 ───────────────────────────────────────────────────────────────
    const implementations={
      async wechat_status(){
        const health=await loginHealth();
        const view=statusView();
        const stats=store?.outboxStats?.(home)||{count:0,file:''};
        const loggedIn=Boolean(home&&existsSync(join(home,'wechat.json')));
        const live=channel?.outboxState?.()||null;
        return {
          state:view.state,
          detail:view.detail,
          loggedIn,
          loginValid:health.verified?health.ok:null,
          ...(health.expired?{loginExpired:true,fixNote:t('plugin.connector-wechat.wechat-status.server-reported-session-timeout')}:{}),
          ...(!health.ok&&!health.expired?{loginProbeNote:health.reason}:{}),
          channelOpen:Boolean(channel),
          lastContact:store?.getOwner?.(home)||t('plugin.connector-wechat.wechat-status.no-incoming-messages-yet'),
          pendingOutbox:stats.count,
          ...(stats.count?{outboxNote:t('plugin.connector-wechat.wechat-status.queued-messages-sent-only')}:{}),
          ...(live?.lastError?{lastSendError:live.lastError,failStreak:live.failStreak||0}:{}),
          ...(lastQrUrl?{qrUrl:lastQrUrl}:{}),
          configFile:home?join(home,'wechat.json'):'',
        };
      },
      async wechat_login(args){
        // 已登录时**不再起新的二维码轮询**（除非显式 relogin:true 换号）
        const result=await login({force:Boolean(args?.relogin)});
        if(result.already||result.alreadyLoggedIn)return {loggedIn:true,already:true,qrUrl:'',
         accountId:result.accountId||'',
         note:t('plugin.connector-wechat.wechat-login.already-signed-no-new')};
        if(result.error)return {loggedIn:false,error:result.error,qrUrl:result.qrUrl||''};
        return result.loggedIn?{loggedIn:true,note:t('plugin.connector-wechat.wechat-login.login-credentials-were-stored')}
          :{loggedIn:false,qrUrl:result.qrUrl||'',note:t('plugin.connector-wechat.wechat-login.qr-code-url-returned')};
      },
      wechat_logout:()=>logout(),
      async wechat_open(){return start();},
      async wechat_close(){return stop();},
      async wechat_send(args){return send({to:args?.to,text:args?.text});},
      async wechat_send_file(args){return sendMediaTo({to:args?.to,path:args?.path,kind:'file'});},
      async wechat_send_image(args){return sendMediaTo({to:args?.to,path:args?.path,kind:'image'});},
      async wechat_interrupt(){
        if(!home)throw new Error(t('plugin.connector-wechat.login.cannot-locate-data-directory'));
        const written=store.requestStop(home,t('plugin.connector-wechat.written.model-requested-interruption'));
        return written?{interrupted:true}:{interrupted:false,error:t('plugin.connector-wechat.wechat-interrupt.could-write-stop-marker')};
      },
    };

    for(const decl of TOOLS){
      try{
        api.registerTool({
          name:decl.name,
          description:decl.description,
          parameters:decl.parameters,
          required:decl.required,
          scope:decl.scope,
          async execute(args){
            const implementation=implementations[decl.name];
            return implementation(args||{});
          },
        });
      }catch(error){
        // 工具名被另一个插件占用时，只跳过冲突工具。
        // 只跳过这一个：**不能**因为重名就让整个通道插件变 broken ——
        // 那样"把微信接成插件"就变成"必须先把核心里的同名工具摘掉"，
        // 而摘核心不在插件的权力范围里。跳过的名字如实记下来，doctor 查得到。
        skippedTools.set(decl.name,String(error?.message||error));
      }
    }

    api.registerCommand({
      name:'wechat',
      description:t('plugin.connector-wechat.setup.we-chat-channel-status-login'),
      usage:'wechat <status|login|logout|on|off|interrupt>',
      async run({args,write,signal}){
        const action=String(args?.[0]||'status').toLowerCase();
        if(action==='status'){
          // 真的问一次服务端：光看配置文件存在就报"已登录"会把过期说成正常（用户被坑过）
          const health=await loginHealth({force:true});
          write(statusView().detail+(health.expired?'':(health.ok?'':(health.reason?t('plugin.connector-wechat.run.login-check-arg1', {arg1: `${health.reason}`}):''))));
          return;
        }
        if(action==='login'){
          const force=['--new','--relogin','换号','relogin'].some(token=>args.includes(token));
          const result=await login({force,signal});
          write(result.alreadyLoggedIn
            ?t('plugin.connector-wechat.run.already-signed-account-arg1', {arg1: `${result.accountId||t('plugin.connector-wechat.login.unknown')}`})
            :result.error?t('plugin.connector-wechat.run.login-failed-arg1', {arg1: `${result.error}`})
            :result.loggedIn?t('plugin.connector-wechat.run.signed')
            :t('plugin.connector-wechat.run.qr-code-url-arg1', {arg1: `${result.qrUrl||t('plugin.connector-wechat.run.unavailable-see-logs')}`}));
          if(signal)return result;
          return;
        }
        if(action==='logout'){await logout();write(t('plugin.connector-wechat.run.signed-out-we-chat'));return;}
        if(action==='on'){write((await start()).detail);return;}
        if(action==='off'){await stop();write(t('plugin.connector-wechat.run.we-chat-channel-closed'));return;}
        if(action==='interrupt'){write((await implementations.wechat_interrupt()).interrupted?t('plugin.connector-wechat.run.interruption-requested'):t('plugin.connector-wechat.run.could-write-stop-marker'));return;}
        write(t('plugin.connector-wechat.run.unknown-subcommand-action-available', {action: `${action}`}));
      },
    });

    const registered={
      id:'wechat',
      name:t('plugin.connector-wechat.setup.we-chat'),
      description:t('plugin.connector-wechat.setup.we-chat-i-link-bot-protocol'),
      start,stop,send,login,
      sendFile:sendMediaTo,
      status:statusView,
      deliveryStatus:store.outboxIdState,
      onMessage(fn){onIncoming=typeof fn==='function'?fn:null;},
    };
    api.registerChannel(registered);

    api.log('info',`微信通道已登记（${statusView().state}）`
      +(skippedTools.size?`；这些工具名被别处占用，已跳过：${[...skippedTools.keys()].join('、')}`:''));

    return async()=>{
      onIncoming=null;
      if(starting)await starting.catch(()=>{});
      await stop();
      api.emit({type:'channel-status',channel:'wechat',state:'not_configured',detail:t('plugin.connector-wechat.setup.we-chat-plugin-removed-channel')});
    };
  },

};
