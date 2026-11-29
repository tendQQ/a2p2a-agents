#!/usr/bin/env node
import {t} from '../src/i18n.mjs';
import {resolve} from 'node:path';
import {initLanguage} from '../src/config.mjs';
import {holdHome} from '../src/home.mjs';
import {loadPermissionGuard} from '../src/permission-guard.mjs';
import {decideApproval,listApprovals} from '../src/approval-queue.mjs';

try{
 const [action,id,...rest]=process.argv.slice(2);
 if(rest.length||!((action==='--list'&&!id)||(['--yes','--no'].includes(action)&&/^[a-f0-9-]{36}$/i.test(id||''))))
  throw Error(t('cli.approve.usage-node-bin-approve'));
 const selectedHome=process.env.SHEN_GUEST_HOME||process.env.A2P2A_HOME||process.env.SHEN_HOME;
 if(!selectedHome)throw Error(t('cli.approve.select-home'));
 const home=resolve(selectedHome);
 initLanguage(home);
 if(action!=='--list')holdHome(home);
 const {approvalFile}=loadPermissionGuard({home,requiredGuest:true});
 const result=action==='--list'?listApprovals(approvalFile):decideApproval(approvalFile,id,action==='--yes'?'approved':'rejected');
 console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
