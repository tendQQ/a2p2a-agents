/**
 * 内置工具组：打开网页 / 跟随抓取 / 读图 / 模型管理。搜索由插件独立注册。
 *
 * 纪律（与插件侧完全一致）：
 *   · 描述一律**英文一行、≤120 字符**；缺描述或超长**当场抛**，不许把长中文说明塞给模型。
 *   · scope 按老口径：模型管理只给前端，其余两侧都要。
 *   · 相对路径跟**调用方的工作目录**走（前端=当前目录，后端=它自己的工作区）——写死会踩坑。
 *   · 模型工具的内核句柄**每次调用现取**：取不到就如实说"没热生效、要重启"，**不许假装成功**。
 */
import {t} from './i18n.mjs';
import {webPageTools} from './web-tools.mjs';
import {modelTools} from './model-tools.mjs';

const WEB_DESCRIPTION={
 web_open:'Open a URL in the system browser for the user to look at.',
 web_fetch_follow:'Fetch a page and follow cross-domain redirects, revalidating every hop.',
};
const IMAGE_DESCRIPTION={
};
const MODEL_DESCRIPTION={
 model_list:'List registered models and the current frontend/backend choice.',
 model_add:'Register a model: id, endpoint, model name, key env, note, effort.',
 model_update:'Update a registered model; pass apiKey to replace its key.',
 model_remove:'Remove a registered model (at least one must remain).',
 model_use:'Choose which model the frontend or the backend runs on.',
};
/** 这五个模型工具改完要热生效；失败必须如实说。 */
const MODEL_NEEDS_KERNEL=new Set(['model_add','model_update','model_remove']);

function wire(decl,descriptions,scope='both'){
 const description=descriptions[decl.name];
 if(!description)throw new Error(t('builtin-tools.wire.builtin-tools-missing-english', {arg1: `${decl.name}`}));
 if(description.length>120)throw new Error(t('builtin-tools.wire.description-builtin-tools-entry', {arg1: `${decl.name}`, arg2: `${description.length}`}));
 return {...decl,description,scope};
}

/**
 * @param side 'frontend' | 'backend'
 * @param cwd  调用方工作目录（相对路径基准）
 * @param home ~/.shen2（模型登记表；只有前端要）
 * @param kernel 内核活口（有 reloadModels 才能热改模型）
 * @param onFrontendModelChange 换前端模型后的回调
 */
export function builtinToolGroups({
 side='frontend',
 cwd=process.cwd(),
 home='',
 kernel=null,
 onFrontendModelChange=null,
}={}){
 const tools=[];

 // ① 网页打开与抓取（搜索由独立插件提供）
 for(const decl of webPageTools({home}))tools.push(wire(decl,WEB_DESCRIPTION));

 // ③ 模型管理：只给前端；内核句柄每次现取，缺了就如实说
 if(side==='frontend'){
  if(!home)throw new Error(t('builtin-tools.builtin-tool-groups.builtin-tools-model-management'));
  const reload={hot:false,error:''};
  const kernelHandle={
   async reloadModels(items){
    const handle=kernel;
    if(typeof handle?.reloadModels!=='function'){
     reload.hot=false;
     reload.error='内核句柄还没到位';
     return;
    }
    try{
     await handle.reloadModels(items);
     reload.hot=true;
     reload.error='';
    }catch(error){
     reload.hot=false;
     reload.error=String(error?.message||error);
    }
   },
  };
  for(const decl of modelTools({home,kernel:kernelHandle,onFrontendModelChange})){
   const wired=wire(decl,MODEL_DESCRIPTION,'frontend');
   if(!MODEL_NEEDS_KERNEL.has(decl.name)){tools.push(wired);continue;}
   tools.push({...wired,
    async execute(args,ctx){
     reload.hot=false;
     reload.error='';
     const value=await wired.execute(args,ctx);
     if(reload.hot||!value||typeof value!=='object')return value;
     return {...value,已生效:false,
      note:`已写进模型登记表与凭据文件，但热加载失败（${reload.error||'原因未知'}）：重启 a2p2a 后才生效`};
    }});
  }
 }
 return tools;
}
