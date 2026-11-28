import {t} from './i18n.mjs';
import {addModel,updateModel,removeModel,useModel,listModels,saveKey,applyKeys} from './models.mjs';
import {tool} from './tool-helper.mjs';

/**
 * 模型管理：增删改查 + 指定前端/后端用哪个。
 * 密钥只写进凭据文件，工具返回里永远只有环境变量名。
 */
export function modelTools({home,kernel,onFrontendModelChange}){
 return [
  tool('model_list','List registered models and the current frontend/backend choice.',
   {},[],async()=>{
    const registry=listModels(home);
    return {前端:{当前:registry.frontend},后端:{当前:registry.backend},
     模型:registry.items.map(item=>({id:item.id,名称:item.label,模型名:item.model,接口:item.baseURL,备注:item.note||t('model-tools.model-tools.no-notes'),密钥环境变量:item.apiKeyEnv}))};
   }),
  tool('model_add','Register a model: id, endpoint, model name, key env, note, effort (default off).',
   {id:{type:'string'},label:{type:'string'},baseURL:{type:'string'},model:{type:'string'},apiKey:{type:'string'},apiKeyEnv:{type:'string'},contextWindow:{type:'integer'},note:{type:'string'},reasoningEffort:{type:'string'}},
   ['id','baseURL','model'],async args=>{
    const registry=addModel(home,{id:args.id,label:args.label,baseURL:args.baseURL,model:args.model,apiKeyEnv:args.apiKeyEnv,contextWindow:args.contextWindow,note:args.note,reasoningEffort:args.reasoningEffort??'off'});
    const entry=registry.items.find(x=>x.id===String(args.id));
    if(args.apiKey)saveKey(home,entry.apiKeyEnv,String(args.apiKey));
    applyKeys(home);
    await kernel.reloadModels(registry.items);
    return {已登记:entry.id,模型名:entry.model,思考强度:entry.reasoningEffort,备注:entry.note||t('model-tools.model-tools.no-notes'),密钥环境变量:entry.apiKeyEnv,已生效:true};
   }),
  tool('model_update','Update a registered model; pass apiKey to replace its key.',
   {id:{type:'string'},label:{type:'string'},baseURL:{type:'string'},model:{type:'string'},apiKey:{type:'string'},note:{type:'string'},reasoningEffort:{type:'string'},contextWindow:{type:'integer'}},['id'],async args=>{
    const {id,apiKey,...patch}=args;
    const registry=updateModel(home,String(id),patch);
    const entry=registry.items.find(x=>x.id===String(id));
    if(apiKey)saveKey(home,entry.apiKeyEnv,String(apiKey));
    applyKeys(home);
    await kernel.reloadModels(registry.items);
    return {已更新:entry.id,模型名:entry.model,思考强度:entry.reasoningEffort,备注:entry.note||t('model-tools.model-tools.no-notes'),密钥环境变量:entry.apiKeyEnv,已生效:true};
   }),
  tool('model_remove','Remove a registered model (at least one must remain).',
   {id:{type:'string'}},['id'],async args=>{
    const registry=removeModel(home,String(args.id));
    await kernel.reloadModels(registry.items);
    return {已删除:String(args.id),剩下:registry.items.map(x=>x.id),前端:registry.frontend,后端:registry.backend};
   }),
  tool('model_use','Choose which model the frontend or the backend runs on.',
   {id:{type:'string'},role:{type:'string'}},['id'],async args=>{
    const role=String(args.role||'frontend');
    const registry=useModel(home,String(args.id),role);
    if(role==='frontend'&&onFrontendModelChange)await onFrontendModelChange();
    return {[role]:registry[role],已生效:true};
   }),
 ];
}
