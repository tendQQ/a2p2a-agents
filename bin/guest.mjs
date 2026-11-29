#!/usr/bin/env node
import {t} from '../src/i18n.mjs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPermissionGuard} from '../src/permission-guard.mjs';
import {initLanguage,loadConfigFile} from '../src/config.mjs';
import {holdHome} from '../src/home.mjs';
import {createGuestApp,createGuestPluginHost} from '../src/guest-app.mjs';

const GUEST_HOME=process.env.SHEN_GUEST_HOME||process.env.A2P2A_HOME||process.env.SHEN_HOME;

export async function runGuest({home=GUEST_HOME,args=process.argv.slice(2),guard}={}){
 if(!home)throw Error(t('cli.guest.run-guest.select-home'));
 initLanguage(home);
 holdHome(home);
 guard??=loadPermissionGuard({home,requiredGuest:true});
 process.title='A2P2A-GUEST';
 if(args.length>1||!['start','wechat-login'].includes(args[0]||'start'))throw Error(t('cli.guest.run-guest.usage-node-bin-guest'));
 const root=dirname(dirname(fileURLToPath(import.meta.url)));
 if(args[0]==='wechat-login'){
  if(!guard.mayStartChannel('wechat'))throw Error(t('cli.guest.run-guest.guest-we-chat-disabled'));
  const host=createGuestPluginHost({root,home,guard});
  try{
   await host.start();
   const channel=host.channel('wechat');
   if(typeof channel?.login!=='function')throw Error(t('cli.guest.run-guest.guest-we-chat-disabled'));
   const result=await channel.login({initialOnly:true,onQr:qr=>console.log(t('cli.guest.on-event.scan-guest-own-we-chat',{arg1:qr}))});
   if(result?.alreadyConfigured)throw Error(t('cli.guest.run-guest.guest-we-chat-already-has'));
   if(!result?.loggedIn)throw Error(t('cli.guest.run-guest.qr-code-login-was'));
   console.log(t('cli.guest.run-guest.guest-we-chat-login-succeeded'));
  }finally{await host.stopAll();}
  return;
 }
 const app=await createGuestApp({root,home,guard,config:loadConfigFile(home),
  onEvent:event=>{if(event.type==='warning')console.error(event.message);}});
 try{
  const {ui,wx}=await app.start();
  console.log(t('cli.guest.run-guest.guest-instance-arg1', {arg1: `${ui.url}`}));
  console.log(t('cli.guest.run-guest.shen-home-home-workspace', {home: `${home}`, arg2: `${guard.roots[0]}`, arg3: `${app.sessionId}`}));
  if(!wx?.ok)console.log(t('cli.guest.run-guest.we-chat-signed-use-web'));
  await new Promise(resolve=>{
   const close=()=>{process.off('SIGINT',close);process.off('SIGTERM',close);resolve();};
   process.once('SIGINT',close);process.once('SIGTERM',close);
  });
 }finally{await app.stop();}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 runGuest().catch(error=>{console.error(t('cli.guest.error-arg1', {arg1: `${error.message}`}));process.exitCode=1;});
}
