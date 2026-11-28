/**
 * 示例通道插件（kind: "channel"）——**故意没有任何外部服务**。
 *
 * 它存在的唯一目的：证明「换一个 IM，写个 channel 插件即可，核心不动」
 * （docs/PLUGIN.md §5）不是口号。这里一个 HTTP 请求都不发、一个子进程都不起，
 * 收发全在内存里，走的却是和微信**完全同一个**通道接口：
 *
 *   `api.registerChannel({id, name, description, start, stop, send, status})`
 *
 * 所以插件列表里同时出现"微信"和"示例通道"，就是这条接口真的通用了的证据。
 * 默认关闭：示例不该在用户机器上自己跑起来。
 */

/** 内存里的收发记录。stop() 会清掉自己那一份（摘插件不留痕）。 */
function createDemoChannel({prefix,autoReply=false,failNextSend=false,emit=()=>{}}){
  const inbox=[];
  const outbox=[];
  const subscribers=new Set();
  let open=false;
  let nextFail=Boolean(failNextSend);

  function notify(event){
    for(const fn of [...subscribers]){
      try{fn(event);}catch{}
    }
  }

  const channel={
    id:'demo',
    inbox,
    outbox,
    get open(){return open;},
    /** 内核（或测试）用它订阅"收到的消息"。返回退订函数。 */
    subscribe(fn){subscribers.add(fn);return ()=>subscribers.delete(fn);},
    /**
     * 外部世界把消息送进来 → 走 onIncoming（与微信完全同一条路）。
     * 有内核回调就**只**交给内核（回复由内核走 send 出去，这里不插嘴，
     * 否则同一句话会有两个来源）；没有回调才用自动回声兜底（给人手动试）。
     */
    async receive(sender,text){
      if(!open)throw new Error('示例通道没开：先 start()');
      const message={sender:String(sender||'someone'),text:String(text??''),at:new Date().toISOString()};
      inbox.push(message);
      emit({type:'channel-status',channel:'demo',state:'ready',detail:`收到 ${message.sender} 的一条消息`});
      const handlers=[...subscribers];
      for(const fn of handlers){
        try{await fn({...message});}catch(error){
          emit({type:'channel-status',channel:'demo',state:'error',detail:String(error?.message||error)});
        }
      }
      if(handlers.length||!autoReply)return null;
      const reply=`${prefix}：${message.text}`;
      await channel.send({to:message.sender,text:reply});
      return reply;
    },
    async start(){
      if(open)return {state:'ready',already:true};
      open=true;
      emit({type:'channel-status',channel:'demo',state:'ready',detail:'示例通道已开（纯内存，不连任何服务）'});
      return {state:'ready'};
    },
    async stop(){
      if(!open)return {state:'offline',already:true};
      open=false;
      // ★ 订阅者**不清**：关通道不等于"没人再想收消息了"。
      // 清了的话，关一次再开就再也收不到消息（这个坑踩过一次）。
      inbox.length=0;   // 内存里的收发记录一起清掉：摘插件/关通道不留痕
      outbox.length=0;
      emit({type:'channel-status',channel:'demo',state:'offline',detail:'示例通道已关（内存里的收发记录也清了）'});
      return {state:'offline'};
    },
    async send({to,text}={}){
      if(!open)return {ok:false,state:'offline',error:'示例通道没开，什么都没发出去（没假装成功）'};
      if(nextFail){
        nextFail=false;
        const error=`示例通道：这一条故意发失败（to=${to||'?'}）`;
        emit({type:'channel-status',channel:'demo',state:'send_failed',detail:error});
        return {ok:false,state:'send_failed',error};
      }
      const message={to:String(to||'someone'),text:String(text??''),at:new Date().toISOString()};
      if(!message.text.trim())return {ok:false,state:'empty',error:'内容为空，没有发出去'};
      outbox.push(message);
      emit({type:'channel-status',channel:'demo',state:'ready',detail:`已发出 1 条给 ${message.to}`});
      return {ok:true,sent:1,to:message.to,bytes:Buffer.byteLength(message.text)};
    },
    status(){
      return {
        state:open?'ready':'offline',
        detail:open?`示例通道已开：收到 ${inbox.length} 条 · 发出 ${outbox.length} 条`
          :'示例通道没开（这是本机内存里的示例，不需要任何配置）',
      };
    },
  };
  return channel;
}

/** setup 里建的通道（dispose 时收尾；模块级 = 不与别的实例串）。 */
let active=null;
/** 已登记的通道对象：setIncoming / receive / recorded 这些口子挂在它上面。
 *  注意宿主只投影 {id,name,description,start,stop,send,status}，
 *  这些口子从 `host.channels()` 里看不到（要验它们得自己装配插件）。 */
let registered=null;

export default {
  async setup(api){
    const config=api.config||{};
    const channel=createDemoChannel({
      prefix:String(config.prefix||'回声'),
      autoReply:Boolean(config.autoReply),
      failNextSend:Boolean(config.failNextSend),
      emit:event=>api.emit(event),
    });
    let incoming=null;

    // registerChannel 只回 id（宿主的口径）；收尾/投递句柄挂在自己这个对象上
    registered={
      id:'demo',
      name:'示例通道',
      description:'演示用通道：没有任何外部服务，纯内存回声（证明新 IM 只要写一个通道插件）',
      start:()=>channel.start(),
      stop:()=>channel.stop(),
      send:payload=>channel.send(payload),
      status:()=>channel.status(),
    };
    api.registerChannel(registered);

    // 收到的消息经订阅回调交给内核（与微信插件同一个形状：setIncoming(fn)）。
    // 订阅**只做一次、且只在 setup 里做**：stop() 会清订阅，若在 setIncoming 里订阅，
    // 关一次通道再打开就再也收不到消息了（这个坑踩过一次）。
    channel.subscribe(async message=>{
      if(typeof incoming!=='function')return;
      await incoming(message);
    });
    registered.setIncoming=fn=>{incoming=typeof fn==='function'?fn:null;};

    // 示例插件的"外部世界"就是自己：给测试和用户一个投递入口
    registered.receive=(sender,text)=>channel.receive(sender,text);
    registered.recorded=()=>({inbox:[...channel.inbox],outbox:[...channel.outbox]});

    api.registerTool({
      name:'demo_channel_send',
      description:'Send one message through the in-memory demo channel; returns whether it really sent.',
      parameters:{text:{type:'string'},to:{type:'string'}},required:['text'],
      scope:'frontend',
      async execute(args){return channel.send({to:args?.to||'someone',text:args?.text});},
    });

    api.registerCommand({
      name:'demo-channel',
      description:'示例通道：status / on / off / say <文本>',
      usage:'demo-channel <status|on|off|say>',
      async run({args,write}){
        const action=String(args?.[0]||'status').toLowerCase();
        if(action==='on'){await channel.start();write(channel.status().detail);return;}
        if(action==='off'){await channel.stop();write(channel.status().detail);return;}
        if(action==='say'){
          const text=args.slice(1).join(' ')||'你好';
          const reply=await channel.receive('owner',text);
          write(`示例通道回声：${reply??'（没有自动回复）'}`);
          return;
        }
        write(channel.status().detail);
      },
    });

    api.log('info',`示例通道已登记（${channel.status().detail}）`);
    active=async()=>{await channel.stop();incoming=null;};
  },

  async dispose(){
    try{await active?.();}catch{}
    active=null;
    registered=null;
  },
};
