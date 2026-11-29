import {t} from './i18n.mjs';
import {addModel,updateModel,removeModel,useModel,loadRegistry,resolveModel,saveKey,loadKeys} from './models.mjs';

/**
 * 交互式配置模型的公共流程（命令行、斜杠命令、设置界面三处共用）。
 * io：{ask, print, isTTY, readLine, pause, resume}
 */

export async function pickModelId({home,io,question=t('model-wizard.pick-model-id.which-model-enter-number')}){
 const registry=loadRegistry(home);
 if(!registry.items.length)throw new Error(t('model-wizard.pick-model-id.no-models-configured-add'));
 io.print('');
 registry.items.forEach((item,index)=>{
  const mark=item.id===registry.frontend?'*':' ';
  const extras=[item.reasoningEffort?t('model-wizard.extras.effort-arg1', {arg1: `${item.reasoningEffort}`}):'',item.note].filter(Boolean).join(' · ');
  io.print(`  ${mark} ${index+1}. ${String(item.id).padEnd(14)} ${String(item.model).padEnd(20)} ${extras}`);
 });
 io.print('');
 const answer=String(await io.ask(question)).trim();
 if(!answer)throw new Error(t('model-wizard.pick-model-id.no-selection-was-made'));
 const number=Number(answer);
 if(Number.isInteger(number)&&number>=1&&number<=registry.items.length)return registry.items[number-1].id;
 if(registry.items.some(item=>item.id===answer))return answer;
 throw new Error(t('model-wizard.pick-model-id.invalid-selection-answer', {answer: `${answer}`}));
}

export async function wizardAddModel({home,io,patch={},id,wizard=false}){
 const registry=loadRegistry(home);
 // wizard=true 才逐项问；参数已经给全就别再问——否则会把后面的输入吃掉
 const askOr=async(question,options)=>{
  if(!wizard)return '';
  return String(await io.ask(question,options)).trim();
 };
 let wanted=String(id||'').trim();
 if(!wanted)wanted=await askOr(t('model-wizard.wizard-add-model.model-id-short-name'));
 if(!wanted)throw new Error(t('model-wizard.wizard-add-model.id-required'));
 if(registry.items.some(item=>item.id===wanted))throw new Error(t('model-wizard.wizard-add-model.model-named-wanted-already', {wanted: `${wanted}`}));
 const defaults=await import('./config.mjs').then(m=>m.loadConfig()).catch(()=>({baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash'}));
 const baseURL=(patch.baseURL||await askOr(t('model-wizard.base-url.endpoint-url-arg1', {arg1: `${defaults.baseURL}`}))||defaults.baseURL).replace(/\/$/,'');
 const modelName=patch.model||await askOr(t('model-wizard.model-name.model-name-deepseek-chat'));
 if(!modelName)throw new Error(t('model-wizard.wizard-add-model.model-name-required'));
 const apiKey=patch.apiKey||await askOr(t('model-wizard.api-key.api-key-stored-only'),{secret:true});
 const effort=patch.reasoningEffort!==undefined?patch.reasoningEffort:(await askOr(t('model-wizard.effort.reasoning-effort-enter-off'))||'off');
 const note=patch.note!==undefined?patch.note:await askOr(t('model-wizard.note.notes-when-should-model'));
 const next=addModel(home,{id:wanted,label:patch.label,baseURL,model:modelName,apiKeyEnv:patch.apiKeyEnv,contextWindow:patch.contextWindow,note,reasoningEffort:effort});
 const entry=next.items.find(item=>item.id===wanted);
 if(apiKey)saveKey(home,entry.apiKeyEnv,apiKey);
 io.print('');
 io.print(t('model-wizard.wizard-add-model.added-arg1-arg2-arg3', {arg1: `${entry.id}`, arg2: `${entry.model}`, arg3: `${entry.baseURL}`}));
 io.print(t('model-wizard.wizard-add-model.reasoning-effort-arg1', {arg1: `${entry.reasoningEffort}`}));
 io.print(t('model-wizard.wizard-add-model.notes-arg1', {arg1: `${entry.note||t('model-wizard.wizard-add-model.none')}`}));
 io.print(t('model-wizard.wizard-add-model.api-key-arg1-environment', {arg1: `${loadKeys(home)[entry.apiKeyEnv]?t('model-wizard.wizard-add-model.configured'):t('model-wizard.wizard-add-model.configured.2')}`, arg2: `${entry.apiKeyEnv}`}));
 if(!loadKeys(home)[entry.apiKeyEnv])io.print(t('model-wizard.wizard-add-model.model-cannot-used-without'));
 return next;
}

export async function wizardUpdateModel({home,io,id,patch={},wizard=false}){
 const current=resolveModel(home,id);
 if(!current)throw new Error(t('model-wizard.wizard-update-model.unknown-model-id', {id: `${id}`}));
 const askOr=async(question,fallback)=>{
  if(!wizard)return fallback;
  return String(await io.ask(question)).trim()||fallback;
 };
 if(wizard)io.print(t('model-wizard.wizard-update-model.update-id-press-enter', {id: `${id}`}));
 const baseURL=patch.baseURL!==undefined?patch.baseURL:await askOr(t('model-wizard.base-url.endpoint-url-current-arg1', {arg1: `${current.baseURL}`}),current.baseURL);
 const modelName=patch.model!==undefined?patch.model:await askOr(t('model-wizard.model-name.model-name-current-arg1', {arg1: `${current.model}`}),current.model);
 const currentEffort=current.reasoningEffort||'off';
 const effort=patch.reasoningEffort!==undefined?patch.reasoningEffort:await askOr(t('model-wizard.effort.reasoning-effort-enter-current-effort', {currentEffort: `${currentEffort}`}),currentEffort);
 const note=patch.note!==undefined?patch.note:await askOr(t('model-wizard.note.notes-current-arg1', {arg1: `${current.note||t('model-wizard.wizard-add-model.none')}`}),current.note);
 const keyAnswer=patch.apiKey||await askOr(t('model-wizard.key-answer.new-api-key-enter'),'');
 const next=updateModel(home,id,{baseURL,model:modelName,reasoningEffort:effort,note,label:patch.label,contextWindow:patch.contextWindow});
 const entry=next.items.find(item=>item.id===id);
 if(keyAnswer)saveKey(home,entry.apiKeyEnv,keyAnswer);
 io.print('');
 io.print(t('model-wizard.wizard-update-model.updated-arg1-arg2-arg3', {arg1: `${entry.id}`, arg2: `${entry.model}`, arg3: `${entry.baseURL}`}));
 io.print(t('model-wizard.wizard-add-model.reasoning-effort-arg1', {arg1: `${entry.reasoningEffort}`}));
 io.print(t('model-wizard.wizard-add-model.notes-arg1', {arg1: `${entry.note||t('model-wizard.wizard-add-model.none')}`}));
 return next;
}

export async function testModelConnection({home,id,io,probe}){
 const entry=resolveModel(home,id);
 if(!entry)throw new Error(t('model-wizard.wizard-update-model.unknown-model-id', {id: `${id}`}));
 const apiKey=loadKeys(home)[entry.apiKeyEnv]||process.env[entry.apiKeyEnv]||'';
 if(!apiKey){io.print(t('model-wizard.test-model-connection.id-has-no-api', {id: `${id}`}));return false;}
 io.print(t('model-wizard.test-model-connection.testing-id-arg2-arg3', {id: `${id}`, arg2: `${entry.model}`, arg3: `${entry.baseURL}`}));
 const result=await probe({baseURL:entry.baseURL,model:entry.model,apiKey});
 if(result.ok){io.print(t('model-wizard.test-model-connection.connected-arg1-ms', {arg1: `${result.ms}`}));return true;}
 io.print(t('model-wizard.test-model-connection.connection-failed-http-arg1', {arg1: `${result.status}`, arg2: `${result.ms}`}));
 io.print(`  ${result.body}`);
 return false;
}

export async function removeModelInteractive({home,id,io}){
 const registry=loadRegistry(home);
 if(registry.items.length<=1)throw new Error(t('model-wizard.remove-model-interactive.least-one-model-must'));
 const entry=resolveModel(home,id);
 if(!entry)throw new Error(t('model-wizard.wizard-update-model.unknown-model-id', {id: `${id}`}));
 const answer=io.isTTY?String(await io.ask(t('model-wizard.answer.remove-id-arg2-type', {id: `${id}`, arg2: `${entry.model}`}))).trim():'yes';
 if(answer!=='yes'){io.print(t('model-wizard.remove-model-interactive.canceled-nothing-was-deleted'));return null;}
 const next=removeModel(home,id);
 io.print(t('model-wizard.remove-model-interactive.removed-id-remaining-arg2', {id: `${id}`, arg2: `${next.items.map(item=>item.id).join('、')}`}));
 io.print(t('model-wizard.remove-model-interactive.frontend-arg1-backend-arg2', {arg1: `${next.frontend}`, arg2: `${next.backend}`}));
 return next;
}

export function switchModel({home,id,role}){
 const next=useModel(home,id,role);
 return next;
}
