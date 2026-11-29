import {t} from './i18n.mjs';
import {loadRegistry,updateModel,addModel,removeModel,resolveModel,useModel,saveKey,loadKeys,modelsPath,credentialsPath} from './models.mjs';
import {chooseFromList} from './menu.mjs';
import {marketDescription,marketDetails} from './plugins/market.mjs';

/**
 * 设置界面（上下选择、空格进入）。
 * 心智模型只有四件事：
 *   ① 接口与密钥：一个 API 只配一次，所有模型共用
 *   ② 前端模型：固定一个，用来跟你对话
 *   ③ 思考预设：每个预设 = 一个模型 + 一个思考强度；后端按预设干活，前端来挑
 *   ④ 微信
 */
const EFFORTS=[
 {value:'off',label:'off',hint:t('settings.efforts.fastest-no-reasoning')},
 {value:'low',label:'low',hint:t('settings.efforts.light-reasoning')},
 {value:'medium',label:'medium',hint:t('settings.efforts.balanced')},
 {value:'high',label:'high',hint:t('settings.efforts.slower-difficult-problems')},
 {value:'',label:t('settings.efforts.provider-default'),hint:t('settings.efforts.let-provider-choose')},
];
const effortLabel=value=>value||t('settings.efforts.provider-default');

export async function runSettings({home,io,knowledge,wechat,probe,onModelChange,presetsApi={},pluginsApi=null}){
 const registryNow=()=>loadRegistry(home);
 const frontNow=()=>resolveModel(home,registryNow().frontend);
 const modelIds=()=>registryNow().items.map(item=>item.id);
 const changed=async()=>{try{await onModelChange?.();}catch(error){io.print(t('settings.changed.could-apply-immediately-arg1', {arg1: `${error.message}`}));}};

 async function pick(title,items,footer){
  return chooseFromList({title,items,io,footer:footer||t('settings.pick.up-down-select-space')});
 }
 async function pickModel(title,{allowNone=false}={}){
  const items=registryNow().items.map(item=>({label:item.id,value:item.id,hint:item.model}));
  if(allowNone)items.unshift({label:t('settings.pick-model.use-backend-default'),value:'',hint:t('settings.pick-model.do-select-model-explicitly')});
  items.push({label:t('settings.pick-model.back'),value:'__back'});
  const choice=await pick(title,items);
  return !choice||choice.value==='__back'?null:choice.value;
 }
 async function pickEffort(title,current){
  const items=EFFORTS.map(item=>({label:item.label,value:`e:${item.value}`,hint:item.value===current?t('settings.items.current'):item.hint}));
  items.push({label:t('settings.pick-model.back'),value:'__back'});
  const choice=await pick(title,items);
  if(!choice||choice.value==='__back')return null;
  return choice.value.slice(2);
 }

 /** ① 接口与密钥：一个 API 只配一次。 */
 async function apiMenu(){
  while(true){
   const reg=registryNow();
   const base=reg.items[0]?.baseURL||'';
   const env=reg.items[0]?.apiKeyEnv||'SHEN_API_KEY';
   const hasKey=Boolean(loadKeys(home)[env]);
   const choice=await pick(t('settings.choice.endpoint-api-key-shared'),[
    {label:t('settings.choice.current'),value:'noop',hint:t('settings.choice.arg1-api-key-arg2', {arg1: `${base||t('settings.choice.configured')}`, arg2: `${hasKey?t('settings.choice.configured.2'):t('settings.choice.configured.3')}`})},
    {label:t('settings.choice.change-endpoint-url'),value:'url',hint:t('settings.choice.use-when-changing-gateways')},
    {label:t('settings.choice.change-api-key'),value:'key',hint:t('settings.choice.stored-only-device-written')},
    {label:t('settings.choice.test-connection'),value:'test',hint:t('settings.choice.check-whether-current-model')},
    {label:t('settings.pick-model.back'),value:'back'},
   ]);
   if(!choice||choice.value==='back'||choice.value==='noop')return;
   try{
    if(choice.value==='url'){
     const answer=String(await io.ask(t('settings.answer.new-endpoint-url-current', {base: `${base}`}))).trim();
     if(answer&&answer!==base){
      for(const item of registryNow().items)updateModel(home,item.id,{baseURL:answer.replace(/\/$/,'')});
      io.print(t('settings.api-menu.endpoint-url-updated-answer', {answer: `${answer}`}));
      await changed();
     }else io.print(t('settings.api-menu.no-change'));
    }else if(choice.value==='key'){
     const answer=String(await io.ask(t('settings.answer.new-api-key-enter'))).trim();
     if(answer){saveKey(home,env,answer);io.print(t('settings.api-menu.api-key-updated-environment', {env: `${env}`}));await changed();}
     else io.print(t('settings.api-menu.no-change'));
    }else if(choice.value==='test'){
     const id=registryNow().items[0]?.id;
     if(!id){io.print(t('settings.api-menu.no-models-configured'));continue;}
     const key=loadKeys(home)[env]||'';
     if(!key){io.print(t('settings.api-menu.no-api-key-configured'));continue;}
     io.print(t('settings.api-menu.testing'));
     const result=await probe({baseURL:base,model:resolveModel(home,id).model,apiKey:key});
     io.print(result.ok?t('settings.api-menu.connected-arg1-ms', {arg1: `${result.ms}`}):t('settings.api-menu.connection-failed-http-arg1', {arg1: `${result.status}`, arg2: `${result.ms}`, arg3: `${result.body}`}));
    }
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(300);
  }
 }

 /** ② 前端模型：固定一个 + 它的思考强度。 */
 async function frontMenu(){
  while(true){
   const front=frontNow();
   const choice=await pick(t('settings.choice.frontend-model-chat'),[
    {label:t('settings.choice.current'),value:'noop',hint:t('settings.choice.arg1-arg2-effort-arg3', {arg1: `${front?.id||t('settings.choice.configured')}`, arg2: `${front?.model||''}`, arg3: `${effortLabel(front?.reasoningEffort)}`})},
    {label:t('settings.choice.switch-model'),value:'use',hint:t('settings.choice.choose-configured-model')},
    {label:t('settings.choice.change-reasoning-effort'),value:'effort',hint:t('settings.choice.use-higher-effort-harder')},
    {label:t('settings.choice.add-model'),value:'add',hint:t('settings.choice.provide-only-model-name')},
    {label:t('settings.choice.remove-model'),value:'remove'},
    {label:t('settings.pick-model.back'),value:'back'},
   ]);
   if(!choice||choice.value==='back'||choice.value==='noop')return;
   try{
    if(choice.value==='use'){
     const id=await pickModel(t('settings.id.select-frontend-model'));
     if(id){useModel(home,id,'frontend');io.print(t('settings.front-menu.frontend-now-uses-id', {id: `${id}`}));await changed();}
    }else if(choice.value==='effort'){
     const effort=await pickEffort(t('settings.effort.frontend-reasoning-effort'),front?.reasoningEffort||'');
     if(effort!==null){
      updateModel(home,registryNow().frontend,{reasoningEffort:effort});
      io.print(t('settings.front-menu.effort-set-arg1', {arg1: `${effortLabel(effort)}`}));
      await changed();
     }
    }else if(choice.value==='add'){
     const name=String(await io.ask(t('settings.name.model-name-deepseek-chat'))).trim();
     if(!name){io.print(t('settings.front-menu.no-model-name-provided'));continue;}
     const reg=registryNow();
     let id=name.replace(/[^\w.-]/g,'-').slice(0,24)||'model';
     while(reg.items.some(item=>item.id===id))id=`${id}-2`;
     addModel(home,{id,baseURL:reg.items[0]?.baseURL||'',model:name,apiKeyEnv:reg.items[0]?.apiKeyEnv});
     io.print(t('settings.front-menu.added-id-name-using', {id: `${id}`, name: `${name}`}));
     await changed();
    }else if(choice.value==='remove'){
     if(registryNow().items.length<=1){io.print(t('settings.front-menu.least-one-model-must'));continue;}
     const id=await pickModel(t('settings.id.select-model-remove'));
     if(id){
      const answer=io.isTTY?String(await io.ask(t('settings.answer.remove-id-type-yes', {id: `${id}`}))).trim():'yes';
      if(answer==='yes'){removeModel(home,id);io.print(t('settings.front-menu.removed-id', {id: `${id}`}));await changed();}
      else io.print(t('settings.front-menu.canceled'));
     }
    }
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(300);
  }
 }

 /** ③ 思考预设：每个 = 模型 + 强度；后端按它干活，前端来挑。 */
 async function presetMenu(){
  while(true){
   const list=presetsApi.list?.()||[];
   const choice=await pick(t('settings.choice.reasoning-presets-chosen-by'),[
    ...list.map(item=>({label:item.name,value:`view:${item.name}`,hint:`${item.model||t('settings.pick-model.use-backend-default')} · ${effortLabel(item.effort)}${item.note?` · ${item.note}`:''}`})),
    {label:t('settings.choice.add-preset'),value:'add',hint:t('settings.choice.choose-model-effort-then')},
    {label:t('settings.choice.remove-preset'),value:'remove'},
    {label:t('settings.pick-model.back'),value:'back'},
   ]);
   if(!choice||choice.value==='back'||choice.value.startsWith?.('view:'))return;
   try{
    if(choice.value==='add'){
     const model=await pickModel(t('settings.model.select-model-preset'),{allowNone:true});
     if(model===null)continue;
     const effort=await pickEffort(t('settings.effort.select-reasoning-effort-preset'),null);
     if(effort===null)continue;
     const suggested=`${model||'默认'}·${effort||'Provider default'}`;
     const name=String(await io.ask(t('settings.name.preset-name-enter-suggested', {suggested: `${suggested}`}))).trim()||suggested;
     presetsApi.add?.({name,note:'',model,effort});
     io.print(t('settings.preset-menu.added-name-arg2-arg3', {name: `${name}`, arg2: `${model||'跟随后端默认'}`, arg3: `${effortLabel(effort)}`}));
    }else if(choice.value==='remove'){
     if(!list.length){io.print(t('settings.preset-menu.no-presets-yet'));continue;}
     const choice=await pick(t('settings.choice.select-preset-remove'),[...list.map(item=>({label:item.name,value:item.name})),{label:t('settings.pick-model.back'),value:'__back'}]);
     if(!choice||choice.value==='__back')continue;
     presetsApi.remove?.(choice.value);
     io.print(t('settings.preset-menu.removed-arg1', {arg1: `${choice.value}`}));
    }
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(300);
  }
 }

 async function wechatMenu(){
  while(true){
   const status=wechat?.status?.()||{};
   // 插件没起来就别摆"扫码/开关通道"——那几项必然失败；给一个**就地启用**的动作。
   const up=wechat?.pluginUp?Boolean(wechat.pluginUp()):status.up!==false;
   const choice=await pick(t('settings.choice.we-chat'),up?[
    {label:t('settings.choice.current'),value:'noop',hint:t('settings.choice.login-arg1-channel-arg2', {arg1: `${status.accountId||t('settings.choice.signed-out')}`, arg2: `${status.channel?t('settings.choice.open'):t('settings.choice.closed')}`})},
    {label:t('settings.choice.sign-by-qr-code'),value:'login',hint:t('settings.choice.open-qr-code-browser')},
    {label:t('settings.choice.open-channel'),value:'on'},
    {label:t('settings.choice.close-channel'),value:'off'},
    {label:t('settings.choice.sign-out'),value:'logout'},
    {label:t('settings.pick-model.back'),value:'back'},
   ]:[
    {label:t('settings.choice.current'),value:'noop',hint:t('settings.choice.we-chat-plugin-disabled-by')},
    {label:t('settings.choice.enable-we-chat-plugin'),value:'enable-plugin',hint:t('settings.choice.enable-once-scan-login')},
    {label:t('settings.pick-model.back'),value:'back'},
   ]);
   if(!choice||choice.value==='back'||choice.value==='noop')return;
   try{
    if(choice.value==='enable-plugin'){
     if(!wechat?.enablePlugin)throw new Error(t('settings.wechat-menu.entry-point-cannot-enable'));
     await wechat.enablePlugin();
     io.print(t('settings.wechat-menu.we-chat-plugin-enabled-you'));
    }
    else if(choice.value==='login')await wechat.login();
    else if(choice.value==='on')await wechat.on();
    else if(choice.value==='off')await wechat.off();
    else if(choice.value==='logout')await wechat.logout();
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(300);
  }
 }

 /**
  * 插件页：**就在设置里开关**（用户口径：一切操作都要能在界面里做完，不用退出去敲命令）。
  * 名单与 `/plugins` 同一份真相（注入的 pluginsApi.list 就是 hostRef.list()）。
  * 如实说明生效时机：开关立刻生效，但已经挂上的会话要 /new 才带得上新工具/命令。
  */
 async function downloadMenu(market){
  void market.refresh();
  while(true){
   const {rows}=market.snapshot();
   const choice=await pick(t('market.download'),[
    ...rows.map(row=>({label:row.id,value:row.id,hint:`${marketDescription(row)} ${marketDetails(row)}`})),
    {label:t('settings.pick-model.back'),value:'__back'},
   ]);
   if(!choice||choice.value==='__back')return;
   const row=rows.find(item=>item.id===choice.value);
   if(!row.supported){io.print(t('market.unsupported',{id:row.id}));await io.beat?.(350);continue;}
   if(row.installed){io.print(t('cli.plugin.already-installed',{id:row.id}));await io.beat?.(350);continue;}
   const confirmation=await pick(market.preview(row),[
    {label:t('settings.pick-model.back'),value:'__back'},
    {label:t('market.confirm',{id:row.id}),value:'confirm'},
   ]);
   if(confirmation?.value!=='confirm')continue;
   try{
    const status=await market.install(row.id,{reviewed:row,preview:false,write:line=>io.print(line),warn:line=>io.print(line)});
    if(status===0)io.print(t('market.restart'));
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(350);
  }
 }

 async function pluginsMenu(){
  if(!pluginsApi?.list){io.print(t('settings.plugins-menu.plugin-list-unavailable-run'));return;}
  // 状态**如实**显示：不许把 broken/缺运行环境 说成"已关"（那是两回事，用户分得清）
  const STATE_LABEL={ready:t('settings.state-label.ready'),disabled:t('settings.state-label.disabled'),not_configured:t('settings.state-label.configured'),unsupported:t('settings.state-label.unsupported-platform'),
   missing_runtime:t('settings.state-label.missing-runtime'),denied:t('settings.state-label.denied'),broken:t('settings.state-label.broken')};
  while(true){
   const rows=pluginsApi.list();
   const choice=await pick(t('settings.choice.plugins'),[
    ...rows.map(row=>({label:`${row.state==='ready'?'●':'○'} ${row.id}`,value:`toggle:${row.id}`,
     hint:`${row.name}${row.version?` v${row.version}`:''}｜${STATE_LABEL[row.state]||row.state}${row.tools?t('settings.choice.arg1-tools', {arg1: `${row.tools}`}):''}${row.commands?t('settings.choice.arg1-commands', {arg1: `${row.commands}`}):''}${row.detail?`｜${row.detail}`:''}`})),
    ...(pluginsApi.market?[{label:t('market.download'),value:'download'}]:[]),
    {label:t('settings.pick-model.back'),value:'back'},
   ]);
   if(!choice||choice.value==='back')return;
   if(choice.value==='download'){await downloadMenu(pluginsApi.market);continue;}
   const id=String(choice.value).replace(/^toggle:/,'');
   const row=rows.find(item=>item.id===id);
   const on=row?.state!=='ready';
   try{
    const state=await pluginsApi.enable(id,on);
    io.print(t('settings.plugins-menu.arg1-id-status-state', {arg1: `${on?t('settings.plugins-menu.enabled'):t('settings.plugins-menu.disabled')}`, id: `${id}`, state: `${state}`, arg4: `${on&&state==='ready'?t('settings.plugins-menu.tools-commands-refreshed-new'):''}`}));
   }catch(error){io.print(`✖ ${error.message}`);}
   await io.beat?.(200);
  }
 }

 // 主菜单
 while(true){
  const reg=registryNow();
  const front=frontNow();
  const base=reg.items[0]?.baseURL||t('settings.choice.configured');
  const hasKey=Boolean(loadKeys(home)[reg.items[0]?.apiKeyEnv||'SHEN_API_KEY']);
  const presets=presetsApi.list?.()||[];
  const choice=await pick(t('settings.choice.shen-settings'),[
   {label:t('settings.choice.endpoint-api-key'),value:'api',hint:t('settings.choice.base-api-key-arg2', {base: `${base}`, arg2: `${hasKey?t('settings.choice.configured.2'):t('settings.choice.configured.3')}`})},
   {label:t('settings.choice.frontend-model'),value:'front',hint:t('settings.choice.arg1-effort-arg2', {arg1: `${front?.id||t('settings.choice.configured')}`, arg2: `${effortLabel(front?.reasoningEffort)}`})},
   {label:t('settings.choice.reasoning-presets'),value:'presets',hint:t('settings.choice.arg1-presets-choose-one', {arg1: `${presets.length}`})},
   {label:t('settings.choice.we-chat'),value:'wechat',hint:(()=>{const ws=wechat?.status?.()||{};return ws.up===false?t('settings.choice.plugin-disabled'):(ws.accountId||t('settings.choice.signed-out.2'));})()},
   {label:t('settings.choice.plugins'),value:'plugins',hint:t('settings.choice.arg1-enabled-manage-plugins', {arg1: `${pluginsApi?.list?pluginsApi.list().filter(row=>row.state==='ready').length:0}`})},
   {label:t('settings.choice.exit-settings'),value:'back'},
  ]);
  if(!choice||choice.value==='back')return;
  if(choice.value==='api')await apiMenu();
  else if(choice.value==='front')await frontMenu();
  else if(choice.value==='presets')await presetMenu();
  else if(choice.value==='wechat')await wechatMenu();
  else if(choice.value==='plugins')await pluginsMenu();
 }
 void knowledge;void modelsPath;void credentialsPath;
}
