import {t} from './i18n.mjs';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {readJson,atomicJson} from './storage.mjs';

/**
 * 多模型登记表：~/.shen/models.json
 * 密钥不在这里，只放“环境变量名”；真实密钥在 credentials.json 的 keys 里。
 */
const ID_PATTERN=/^[A-Za-z0-9_-]{1,32}$/;

/** 短哈希（FNV-1a 取 4 位十六进制）：只在"推导出的密钥环境变量名撞车"时加后缀用。 */
function shortHash(text){
 let hash=2166136261;
 for(const char of String(text)){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619);}
 return (hash>>>0).toString(16).padStart(8,'0').slice(0,4);
}

export function modelsPath(home){return join(home,'models.json');}
export function credentialsPath(home){return join(home,'credentials.json');}

function empty(){return {version:1,items:[],frontend:'',backend:''};}

export function loadRegistry(home){
 const raw=readJson(modelsPath(home),null);
 if(!raw||!Array.isArray(raw.items))return empty();
 // 逐条带上"已占用的环境变量名"：新字段缺省时才推导，已写的一律原样保留
 const taken=new Set();
 const items=raw.items.filter(Boolean).map(item=>{
  const normalized=normalize(item,{taken});
  taken.add(normalized.apiKeyEnv);
  return normalized;
 });
 return {version:1,items,frontend:String(raw.frontend||''),backend:String(raw.backend||'')};
}

function normalize(entry,{taken=[]}={}){
 const id=String(entry.id||'').trim();
 const explicit=String(entry.apiKeyEnv||'').trim();
 // ★ 密钥环境变量名（用户口径 2026-10-17，另一模型指出"合法模型 ID 会映射成同一个密钥名，覆盖彼此密钥"）：
 //   · 已经写过 apiKeyEnv 的**原样保留**（绝不重算，否则会跟旧密钥脱钩 = 要求用户全部重配）
 //   · 新模型才从 id 推导；推导结果撞上已有名字就加短哈希后缀（`a-b` 与 `a_b` 不再互撞）
 //   · 这里**从不写密钥**，只决定"去哪个环境变量名取"；撞名不会覆盖任何旧密钥
 let apiKeyEnv=explicit;
 if(!apiKeyEnv){
  const base=`SHEN_KEY_${id.toUpperCase().replace(/[^A-Z0-9]/g,'_')}`;
  const used=new Set(taken);
  apiKeyEnv=used.has(base)?`${base}_${shortHash(id)}`:base;
 }
 return {
  id,
  label:String(entry.label||id),
  baseURL:String(entry.baseURL||entry.base_url||'').replace(/\/$/,''),
  model:String(entry.model||''),
  apiKeyEnv,
  ...(typeof entry.vision==='boolean'?{vision:entry.vision}:{}),
  // ★ 窗口/输出上限**不写默认值**：登记表没填就交给 pi-ai 的模型表（跟 DSH 完全一致）。
  //   pi-ai 内置：deepseek-flash = contextWindow 1,000,000 / maxTokens 384,000。
  //   我们以前在这里写死 65536，等于自己把 1M 窗口砍成 64K（用户实测撑爆就是这么来的）。
  ...(Number(entry.contextWindow)>0?{contextWindow:Number(entry.contextWindow)}:{}),
  ...(Number(entry.maxTokens)>0?{maxTokens:Number(entry.maxTokens)}:{}),
  /** 旧表空值读作 off，不回写；仅在缺少新字段时读取旧名 effort。 */
  reasoningEffort:String(entry.reasoningEffort??entry.effort??'').trim()||'off',
  /** false = 明确非推理模型；null = 未声明，显式档位按名称直传。 */
  reasoningEfforts:entry.reasoningEfforts===false?false:
   entry.reasoningEfforts&&typeof entry.reasoningEfforts==='object'&&!Array.isArray(entry.reasoningEfforts)?{...entry.reasoningEfforts}:null,
  // 两条超时（可选，毫秒）：登记表没填就吃 config.json 的 modelTimeouts 默认值，
  // 由 runtime.mjs 的 timeoutsFor() 合并成真正交给适配器的那一份（只在那里合并一次）。
  ...(Number(entry.streamIdleTimeoutMs)>0?{streamIdleTimeoutMs:Number(entry.streamIdleTimeoutMs)}:{}),
  ...(Number(entry.timeoutMs)>0?{timeoutMs:Number(entry.timeoutMs)}:{}),
  note:String(entry.note||''),
 };
}

function requireValid(entry){
 if(!ID_PATTERN.test(entry.id))throw new Error(t('models.require-valid.invalid-model-id-arg1', {arg1: `${entry.id}`}));
 if(!entry.baseURL)throw new Error(t('models.require-valid.endpoint-url-required'));
 if(!/^https?:\/\//.test(entry.baseURL))throw new Error(t('models.require-valid.endpoint-url-must-start'));
 if(!entry.model)throw new Error(t('models.require-valid.model-name-required'));
 return entry;
}

export function saveRegistry(home,registry){
 // 已占用的密钥环境变量名先收齐：新模型推导撞车会加哈希后缀，绝不覆盖别人的密钥
 const taken=new Set();
 for(const item of registry.items){
  const env=String(item?.apiKeyEnv||'').trim();
  if(env)taken.add(env);
 }
 const items=registry.items.map(item=>{
  const normalized=normalize(item,{taken});
  taken.add(normalized.apiKeyEnv);
  return normalized;
 });
 const clean={version:1,items,frontend:registry.frontend,backend:registry.backend};
 atomicJson(modelsPath(home),clean);
 return clean;
}

export function listModels(home){
 const registry=loadRegistry(home);
 return {items:registry.items,frontend:registry.frontend,backend:registry.backend};
}

export function addModel(home,entry){
 const registry=loadRegistry(home);
 const taken=registry.items.map(item=>item.apiKeyEnv);
 const next=requireValid(normalize(entry,{taken}));
 if(registry.items.some(x=>x.id===next.id))throw new Error(t('models.add-model.model-id-already-exists', {arg1: `${next.id}`}));
 // 撞上别人的密钥名再加一道保险：绝不覆盖已存在的密钥（宁可报错让人看清）
 if(registry.items.some(x=>x.apiKeyEnv===next.apiKeyEnv)){
  throw new Error(t('models.add-model.api-key-environment-variable', {arg1: `${next.apiKeyEnv}`}));
 }
 registry.items.push(next);
 if(!registry.frontend)registry.frontend=next.id;
 if(!registry.backend)registry.backend=next.id;
 return saveRegistry(home,registry);
}

export function updateModel(home,id,patch){
 const registry=loadRegistry(home);
 const index=registry.items.findIndex(x=>x.id===id);
 if(index<0)throw new Error(t('models.update-model.unknown-model-id', {id: `${id}`}));
 const merged=normalize({...registry.items[index],...patch,id});
 requireValid(merged);
 registry.items[index]=merged;
 return saveRegistry(home,registry);
}

export function removeModel(home,id){
 const registry=loadRegistry(home);
 if(!registry.items.some(x=>x.id===id))throw new Error(t('models.update-model.unknown-model-id', {id: `${id}`}));
 if(registry.items.length===1)throw new Error(t('models.remove-model.least-one-model-must'));
 registry.items=registry.items.filter(x=>x.id!==id);
 if(registry.frontend===id)registry.frontend=registry.items[0].id;
 if(registry.backend===id)registry.backend=registry.items[0].id;
 return saveRegistry(home,registry);
}

export function useModel(home,id,role='frontend'){
 const registry=loadRegistry(home);
 if(!registry.items.some(x=>x.id===id))throw new Error(t('models.update-model.unknown-model-id', {id: `${id}`}));
 // 中英文都收：同一批工作区工具用的是中文名，之前这里只认英文，风格不统一
 // （前端测试报告风险 4：传"后端"直接报错）
 const normalized=({frontend:'frontend',backend:'backend',前端:'frontend',后端:'backend'})[String(role||'').trim().toLowerCase()]
  ||({frontend:'frontend',backend:'backend',前端:'frontend',后端:'backend'})[String(role||'').trim()];
 if(normalized==='frontend')registry.frontend=id;
 else if(normalized==='backend')registry.backend=id;
 else throw new Error(t('models.use-model.role-must-frontend-backend', {role: `${role}`}));
 return saveRegistry(home,registry);
}

export function resolveModel(home,id){
 if(!id)return null;
 return loadRegistry(home).items.find(x=>x.id===id)||null;
}

// ---- 凭据：只在这里出现密钥，且从不回显 ----

/** 读密钥。老的单密钥格式若还在盘上，**就地升级**成新格式，之后只有一种结构。 */
export function loadKeys(home){
 const file=credentialsPath(home);
 const raw=readJson(file,{});
 if(raw?.keys&&typeof raw.keys==='object')return {...raw.keys};
 // 迁移：`{apiKey}`（旧）→ `{version:1,keys:{SHEN_API_KEY}}`（新）。只做这一次。
 if(raw?.apiKey){
  const migrated={version:1,keys:{SHEN_API_KEY:String(raw.apiKey)}};
  // ★ 写盘失败**必须上浮**（改进清单 #2）。原来这里是 `try{atomicJson(…)}catch{}`：
  //   磁盘写不进去时调用方照样拿到密钥，进程一路正常 —— 用户看到"已配置"，
  //   下次打开又变回旧格式，永远迁不完，而且没有任何人知道为什么。
  //   atomicJson 是"先写临时文件再 rename"，失败时**旧文件一个字节都没动**，
  //   所以这里只报错，不删旧凭据、也不假装成功。
  try{atomicJson(file,migrated);}
  catch(error){
   throw new Error(t('models.load-keys.credential-migration-failed-file', {file: `${file}`, arg2: `${error.code||error.message}`}),{cause:error});
  }
  return {...migrated.keys};
 }
 return {};
}
export function saveKey(home,envName,value){
 if(!String(value||'').trim())throw new Error(t('models.save-key.api-key-cannot-empty'));
 const keys=loadKeys(home);
 keys[envName]=String(value).trim();
 atomicJson(credentialsPath(home),{keys});
 return envName;
}
export function removeKey(home,envName){
 const keys=loadKeys(home);
 delete keys[envName];
 atomicJson(credentialsPath(home),{keys});
}
/** 把登记的密钥装进进程环境，供模型适配器按 env 名解析。 */
export function applyKeys(home){
 const keys=loadKeys(home);
 for(const [name,value] of Object.entries(keys))process.env[name]=value;
 // 兼容老变量名
 if(keys.SHEN_API_KEY&&!process.env.SHEN_API_KEY)process.env.SHEN_API_KEY=keys.SHEN_API_KEY;
 return Object.keys(keys);
}
export function maskKnownSecrets(text){
 let out=String(text);
 for(const value of Object.values(loadKeysSafe()))if(value&&value.length>=8)out=out.split(value).join('***');
 return out;
}
let _lastHome='';
export function rememberHome(home){_lastHome=home;}
let _maskWarned=false;
/**
 * 给 maskKnownSecrets 用的"安全读"。
 * ★ 但"安全"不等于"闭嘴"：读不到密钥 ⇒ 输出里的密钥替不掉（掩码失效），
 *   这件事必须让人看见一次（只喊一次，不刷屏）。
 */
function loadKeysSafe(){
 try{return _lastHome?loadKeys(_lastHome):{};}
 catch(error){
  if(!_maskWarned){
   _maskWarned=true;
   process.stderr.write(`[credentials] 读不到密钥，这次输出里的密钥掩码不生效：${error.message}\n`);
  }
  return {};
 }
}

/** 从旧的 config.json 迁移出第一个模型，保证老用户不用重新配。 */
export function ensureRegistry(home,legacy={}){
 if(existsSync(modelsPath(home)))return loadRegistry(home);
 const registry=empty();
 const env=legacy.apiKeyEnv||'SHEN_API_KEY';
 const baseURL=String(legacy.baseURL||'https://api.deepseek.com/v1').replace(/\/$/,'');
 const model=String(legacy.model||'deepseek-flash');
 registry.items.push(normalize({id:'main',label:'默认',baseURL,model,apiKeyEnv:env}));
 registry.frontend='main';
 registry.backend='main';
 return saveRegistry(home,registry);
}
