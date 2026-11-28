import {resolve} from 'node:path';

export const DRIVER_API_VERSION=1;
export const BUILTIN_DRIVER='dsh';
const ID=/^[a-z][a-z0-9-]{0,40}$/;
const CAPABILITIES=['stream','cancel','mcp','presets'];
const RESULT_STATES=['done','blocked','failed'];
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const nonempty=value=>typeof value==='string'&&Boolean(value.trim());
const invalid=(context,field,expected)=>new TypeError(`${context}: ${field} must be ${expected}`);

export function validateDriver(decl,context='driver'){
 if(!object(decl))throw invalid(context,'export','a driver object');
 if(typeof decl.id!=='string'||!ID.test(decl.id)||decl.id===BUILTIN_DRIVER){
  throw invalid(context,'id','a non-reserved lowercase identifier ([a-z][a-z0-9-]{0,40}; dsh is reserved)');
 }
 context+=` (${decl.id})`;
 if(!nonempty(decl.name))throw invalid(context,'name','a non-empty string');
 if(typeof decl.run!=='function')throw invalid(context,'run','a function');
 if(decl.probe!==undefined&&typeof decl.probe!=='function')throw invalid(context,'probe','a function');
 const capabilities={};
 if(decl.capabilities!==undefined){
  if(!object(decl.capabilities))throw invalid(context,'capabilities','an object');
  for(const [key,value] of Object.entries(decl.capabilities)){
   if(!CAPABILITIES.includes(key))throw new TypeError(`${context}: unknown capabilities.${key}`);
   if(typeof value!=='boolean')throw invalid(context,`capabilities.${key}`,'a boolean');
   capabilities[key]=value;
  }
 }
 return Object.freeze({id:decl.id,name:decl.name.trim(),capabilities:Object.freeze(capabilities),
  run:decl.run.bind(decl),...(decl.probe?{probe:decl.probe.bind(decl)}:{})});
}

export function createDriverRegistry(){
 const rows=new Map();
 return Object.freeze({
  register(decl,plugin){
   const spec=validateDriver(decl,`driver plugin ${plugin}`);
   const previous=rows.get(spec.id);
   if(previous)throw new Error(`driver plugin ${plugin}: id "${spec.id}" is already registered by ${previous.plugin}`);
   rows.set(spec.id,{spec,plugin});
   return spec.id;
  },
  get(id,available=()=>true){const row=rows.get(id);return row&&available(row.plugin)?row.spec:undefined;},
  unregister(plugin){for(const [id,row] of rows)if(row.plugin===plugin)rows.delete(id);},
  list:plugin=>[...rows.values()].filter(row=>plugin===undefined||row.plugin===plugin)
   .map(({spec})=>({id:spec.id,name:spec.name,capabilities:spec.capabilities})),
 });
}

export function validateDriverProbe(value,id){
 const context=`driver ${id} probe()`;
 if(!object(value))throw invalid(context,'return value','an object');
 if(typeof value.ok!=='boolean')throw invalid(context,'ok','a boolean');
 for(const key of ['version','reason']){
  if(value[key]!==undefined&&typeof value[key]!=='string')throw invalid(context,key,'a string');
 }
 return value;
}

export function validateDriverResult(value,id){
 const context=`driver ${id} run()`;
 if(!object(value))throw invalid(context,'return value','an object');
 const {status,resultPath='',note='',missing='',usage}=value;
 if(!RESULT_STATES.includes(status))throw invalid(context,'status',RESULT_STATES.join(' | '));
 for(const [key,text] of Object.entries({resultPath,note,missing})){
  if(typeof text!=='string')throw invalid(context,key,'a string');
 }
 let cleanUsage;
 if(usage!==undefined){
  if(!object(usage))throw invalid(context,'usage','a JSON object');
  try{cleanUsage=JSON.parse(JSON.stringify(usage));}catch{throw invalid(context,'usage','a JSON object');}
  if(!object(cleanUsage))throw invalid(context,'usage','a JSON object');
 }
 return {status,resultPath,note,missing,...(cleanUsage===undefined?{}:{usage:cleanUsage})};
}

export function validateDriverEvent(value,id){
 const context=`driver ${id} onEvent()`;
 if(!object(value))throw invalid(context,'event','an object');
 const {type,message,percent}=value;
 if(!['log','progress','result'].includes(type))throw invalid(context,'type','log | progress | result');
 if(!nonempty(message))throw invalid(context,'message','a non-empty string');
 if(percent!==undefined&&(type!=='progress'||!Number.isFinite(percent)||percent<0||percent>100)){
  throw invalid(context,'percent','a number from 0 to 100 on a progress event');
 }
 return {type,message,...(percent===undefined?{}:{percent})};
}

export function resolveDriverAttachments(attachments,workspacePath){
 if(attachments===undefined)return [];
 if(!Array.isArray(attachments)||!attachments.every(nonempty)){
  throw invalid('task_dispatch','attachments','an array of non-empty file paths');
 }
 return attachments.map(file=>resolve(workspacePath,file));
}
