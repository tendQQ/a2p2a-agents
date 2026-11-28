import {t} from './i18n.mjs';
/**
 * 工具定义统一入口。
 * 这里必须把 schema 规范化——曾经因为零参数工具的 required 传了 {} 而不是 []，
 * 被模型接口直接拒掉：`{} is not of type "array"`。所有工具一律走这里。
 * 写错就当场报错，不静默修正（静默修正会把错误藏起来）。
 */
export function tool(name,description,properties={},required=[],execute){
 if(!properties||typeof properties!=='object'||Array.isArray(properties)){
  throw new Error(t('tool-helper.tool.tool-name-must-have', {name: `${name}`}));
 }
 if(!Array.isArray(required)){
  throw new Error(t('tool-helper.tool.tool-name-must-have.2', {name: `${name}`, arg2: `${JSON.stringify(required)}`}));
 }
 const requiredList=required.map(String);
 for(const key of requiredList){
  if(!Object.prototype.hasOwnProperty.call(properties,key)){
   throw new Error(t('tool-helper.tool.tool-name-lists-undeclared', {name: `${name}`, key: `${key}`}));
  }
 }
 if(typeof execute!=='function')throw new Error(t('tool-helper.tool.tool-name-has-no', {name: `${name}`}));
 return {
  name,
  description,
  parameters:{type:'object',properties,required:requiredList},
  output:{schema:{},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  execute,
 };
}

// Paging is advertised only for explicitly bounded, opt-in tool surfaces.
export function pageProperties(enabled){
 // The bundled kernel only accepts a JSON Schema subset. pageArgs enforces these bounds.
 return enabled?{limit:{type:'integer',description:'Positive page size.'},offset:{type:'integer',description:'Nonnegative row offset.'}}:{};
}
export function pageArgs(enabled,args,size){
 if(!enabled)return {};
 const {limit=size,offset=0}=args;
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(offset)||offset<0)
  throw Error('Invalid pagination: limit must be a positive integer and offset a nonnegative integer');
 return {limit:Math.min(limit,size),offset};
}
