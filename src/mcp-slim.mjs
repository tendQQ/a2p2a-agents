import {t} from './i18n.mjs';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));

/**
 * MCP 瘦身：**只管瘦，不管功能**。
 *
 * 为什么需要它（实测数字）：本机内置的 Windows 桌面 MCP 挂 **32 个工具**，
 * 它们的 schema 加起来约 116K 字符（≈29K token），**每次请求**都发；
 * 另外它的 server instructions 还有 5.3K 字符，直接进系统提示词。
 * 而深自己的人格只有 ~700 字符——钱全花在 MCP 的说明文字上。
 *
 * 做法：在 MCP 工具**注册那一刻**投影：
 *   · description → 只留第一句（默认 ≤120 字符）
 *   · 参数描述 → 截断（默认 ≤40 字符）
 *   · JSON Schema → 只留语义关键字（type/enum/const/required/properties/items/oneOf…），
 *     丢掉 title/$schema/examples/nullable 这类模型用不上、但很占地方的东西
 *   · server instructions（提示词段 `mcp:<server>`）→ 截到前若干字符
 *
 * 第一层（本项目原有）：语义上唯一的变化是"描述变短"，参数名/类型/枚举一个不动。
 *
 * 第二层（2026-11-01，用户口径："单个工具 ≤3000 字节，砍掉的就别占我上下文了"）：
 *   · 按 `mcp-trim-decisions.json`（**模型离线裁减判断的固化结果**）砍掉可选参数、替换参数描述；
 *   · 每个工具序列化后**硬上限 3000 字节**，超了继续砍，顺序是：先砍描述 → 再砍可选参数的
 *     schema 细节 → 最后才砍参数本身（从决策里排在最后的开始，也就是最不重要的先走）；
 *   · **必填参数永不砍**：砍掉必填 = 这个工具从此永远调不动；
 *   · 完整版**不进上下文**：原样落到 `<home>/mcp-full/<tool>.json`，模型需要时调
 *     `mcp_tool_detail(name)` 按需查（那个查询工具自己只有两百来字节）。
 *
 * 所以第二层之后，语义变化不只是"描述变短"——还少了若干**可选**参数。
 * 这是用户明确要的取舍（省上下文优先），代价写在 `MCP-工具体积表.md` 的风险一节。
 */
const KEEP_KEYS=new Set([
 'type','enum','const','required','properties','items','oneOf','anyOf','allOf','not',
 'minimum','maximum','minLength','maxLength','minItems','maxItems','pattern','format','additionalProperties',
 // 万一有展开不了的远程/环形引用：保留引用本身，绝不静默删掉（丢语义比变短更糟）
 '$ref',
]);

/** 手写操作提示的标记：这些句子是**故意加进去的避坑知识**，瘦身不许把它们截掉。
 *  （实测踩过：mouse_click / mouse_drag / keyboard / desktop_act 四个工具的
 *   `[SHEN PATCH]` 提示被"取第一句"直接丢了——那是拿省 token 换掉了避坑知识。） */
export const PATCH_MARKER='[SHEN PATCH]';

/** 抽出所有 `[SHEN PATCH]` 提示句（到句号/分号为止），拼成一段；没有就返回空串。 */
export function patchHints(text){
 const source=String(text??'');
 if(!source.includes(PATCH_MARKER))return '';
 const out=[];
 for(const chunk of source.split(PATCH_MARKER).slice(1)){
  const clean=chunk.replace(/\s+/g,' ').trim();
  const stop=clean.search(/[.。；;]/);
  const sentence=(stop>=0?clean.slice(0,stop+1):clean).trim();
  if(sentence)out.push(`${PATCH_MARKER} ${sentence}`);
 }
 return out.join(' ');
}

/** 去掉提示句后的正文（用来取"第一句"当总述，避免提示句被当成总述）。 */
function withoutPatchHints(text){
 const source=String(text??'');
 if(!source.includes(PATCH_MARKER))return source;
 return source.split(PATCH_MARKER)[0].replace(/\s+/g,' ').trim();
}

/** 取第一句（英文按 . ! ?，中文按 。！？），**结果长度绝不超过 limit**。 */
export function firstSentence(text,limit=120){
 const clean=String(text??'').replace(/\s+/g,' ').trim();
 if(clean.length<=limit)return clean;
 const cut=clean.slice(0,limit);
 let stop=-1;
 for(const mark of ['. ','! ','? ','。','！','？','; ','；']){
  const index=cut.lastIndexOf(mark);
  if(index>stop)stop=index;
 }
 if(stop>limit*0.4&&stop+1<=limit)return cut.slice(0,stop+1).trim();
 // ★ 加省略号会把长度顶出 limit（实测 120 上限变成 121 字符），所以先给省略号留位置。
 return `${cut.trim().slice(0,Math.max(0,limit-1))}…`;
}

/**
 * 展开**本地** `$ref`（`#/$defs/x`、`#/definitions/x`、任意 `#/` JSON pointer）。
 *
 * 为什么必须做（用户口径 2026-10-17，另一模型指出）：瘦身原来只保留语义关键字，
 * `$ref` 和 `$defs` 都不在保留名单里 → **引用被删掉、定义块也被删掉**，
 * 带 `$ref` 的 MCP 工具参数直接变成"没类型/没约束"——这是丢能力，不只是描述变短。
 *
 * 规则：
 *   · 能展开的就地展开（同层的其它键，如 description，保留）；
 *   · 展开不了（远程 ref / 环 / 找不到目标）→ **原样保留 $ref**，整份 $defs/definitions 也留着；
 *   · 万一展开后还有残留 $ref，投影阶段会保留 `$ref/$defs/definitions`，绝不静默丢语义。
 */
export function derefSchema(schema){
 if(schema===null||typeof schema!=='object')return {value:schema,unresolved:false};
 const defs={};
 for(const key of ['$defs','definitions']){
  if(schema[key]&&typeof schema[key]==='object')Object.assign(defs,schema[key]);
 }
 let unresolved=false;
 const resolvePointer=pointer=>{
  try{
   const path=String(pointer).replace(/^#\//,'').split('/')
    .map(part=>part.replace(/~1/g,'/').replace(/~0/g,'~'));
   if(path[0]!=='$defs'&&path[0]!=='definitions')return undefined;
   let node=defs[path[1]];
   for(const step of path.slice(2))node=node?.[step];
   return node;
  }catch{return undefined;}
 };
 const visit=(node,stack)=>{
  if(Array.isArray(node))return node.map(item=>visit(item,stack));
  if(!node||typeof node!=='object')return node;
  if(typeof node.$ref==='string'&&node.$ref.startsWith('#')){
   if(stack.has(node.$ref)||stack.size>16){unresolved=true;return node;}   // 环：原样留
   const target=resolvePointer(node.$ref);
   if(target===undefined){unresolved=true;return node;}
   const next=new Set(stack);next.add(node.$ref);
   const expanded=visit(target,next);
   const siblings={};
   for(const [key,value] of Object.entries(node))if(key!=='$ref')siblings[key]=visit(value,stack);
   return Object.keys(siblings).length?{...expanded,...siblings}:expanded;
  }
  const out={};
  for(const [key,value] of Object.entries(node))out[key]=visit(value,stack);
  return out;
 };
 return {value:visit(schema,new Set()),unresolved};
}

/** 投影一份 JSON Schema：该留的留，啰嗦的丢。 */
export function projectSchema(schema,{propertyChars=40,depth=0}={}){
 if(schema===null||typeof schema!=='object')return {};
 if(Array.isArray(schema))return schema.map(item=>projectSchema(item,{propertyChars,depth}));
 const out={};
 for(const [key,value] of Object.entries(schema)){
  if(!KEEP_KEYS.has(key))continue;
  if(key==='properties'&&value&&typeof value==='object'){
   const properties={};
   for(const [name,sub] of Object.entries(value)){
    if(sub&&typeof sub==='object'){
     const {description,...rest}=sub;
     const projected=projectSchema(rest,{propertyChars,depth:depth+1});
     if(description&&propertyChars>0)projected.description=firstSentence(description,propertyChars);
     properties[name]=projected;
    }else{
     properties[name]={};
    }
   }
   out.properties=properties;
   continue;
  }
  if(key==='items'&&depth<3){out.items=projectSchema(value,{propertyChars,depth:depth+1});continue;}
  if((key==='oneOf'||key==='anyOf'||key==='allOf')&&Array.isArray(value)&&depth<3){
   out[key]=value.map(item=>projectSchema(item,{propertyChars,depth:depth+1}));
   continue;
  }
  if(key==='not'){out.not=projectSchema(value,{propertyChars,depth:depth+1});continue;}
  out[key]=value;
 }
 // ★ 不许"无中生有"：原来没有的属性不要替上游补上。
 //   补 required:[] / properties:{} 会把**小 schema 撑大**——实测一个 55 字符的工具
 //   被补成 69 字符。瘦身函数永远不该让任何东西变大。
 return out;
}

/** 投影一个 MCP 工具定义（只改 description/parameters，执行路径原样保留）。
 *  ★ 规则：总述取第一句（≤ descriptionChars），但 `[SHEN PATCH]` 操作提示**整句保留**
 *    （允许总长到 descriptionChars + hintChars）——那是避坑知识，不是废话。 */
export function projectMcpToolDefinition(definition,{descriptionChars=120,propertyChars=40,hintChars=300}={}){
 if(!definition||typeof definition!=='object')return definition;
 const hints=patchHints(definition.description);
 const base=firstSentence(withoutPatchHints(definition.description),descriptionChars);
 const description=hints?`${base} ${hints}`.slice(0,descriptionChars+hintChars).trim():base;
 // ★ 先把本地 $ref 展开，再投影：不展开的话 $ref 与 $defs 都会被"只留语义关键字"删掉，
  //   带引用的参数就变成没类型没约束（= 丢能力）。
 const {value:resolved,unresolved}=derefSchema(definition.parameters);
 const parameters=projectSchema(resolved,{propertyChars});
 if(unresolved){
  // 还有展开不了的引用（远程/环）：把原定义块一起带上，宁可大一点也不能丢语义
  if(definition.parameters?.$defs&&typeof definition.parameters.$defs==='object')parameters.$defs=definition.parameters.$defs;
  if(definition.parameters?.definitions&&typeof definition.parameters.definitions==='object')parameters.definitions=definition.parameters.definitions;
 }
 return {...definition,description,parameters};
}

export function schemaChars(definition){
 try{return JSON.stringify(definition.parameters||{}).length+String(definition.description||'').length;}
 catch{return 0;}
}

/** 单个工具的序列化字节上限（用户口径：3000 字节）。 */
export const DEFAULT_TOOL_BUDGET_BYTES=3000;

/** 序列化一个工具（{name,description,parameters}）占多少字节 —— 就是请求里发给模型的那一坨。 */
export function toolByteSize(definition){
 const wire={name:definition?.name??'',description:definition?.description??'',parameters:definition?.parameters??{}};
 try{return Buffer.byteLength(JSON.stringify(wire),'utf8');}catch{return Number.MAX_SAFE_INTEGER;}
}

/** 完整版（未裁减）落盘的文件名：工具名里只可能有这些字符，别的换成下划线。 */
export function fullToolFile(dir,name){
 if(!dir)return '';
 return join(dir,`${String(name).replace(/[^A-Za-z0-9._-]/g,'_')}.json`);
}

/**
 * 读裁减决策文件。读不到 / JSON 坏了 / 文件不在，都**不炸启动**：
 * 返回空表并 onNote 说明，这一轮退化成"只瘦描述"（宁可少省，也别起不来）。
 */
export function loadTrimDecisions(file,onNote=()=>{}){
 const out={path:'',decisions:{},error:''};
 if(!file)return out;
 try{
  const parsed=JSON.parse(readFileSync(file,'utf8'));
  for(const [name,value] of Object.entries(parsed||{})){
   if(name.startsWith('_'))continue;                       // _meta 之类的注释键
   if(!value||typeof value!=='object')continue;
   out.decisions[name]={
    description:typeof value.description==='string'?value.description:'',
    keepParams:Array.isArray(value.keepParams)?value.keepParams.map(String):null,
    descriptions:value.descriptions&&typeof value.descriptions==='object'?value.descriptions:{},
    dropped:Array.isArray(value.dropped)?value.dropped:[],
   };
  }
  out.path=file;
 }catch(error){
  out.error=error.message;
  onNote(`MCP 裁减决策没读成（${file}）：${error.message}；这一轮只做描述瘦身`);
 }
 return out;
}

/**
 * 按一条决策裁一个**已经瘦过描述**的工具定义。
 *
 * 两条铁律：
 *   · 决策里没点到的参数一律**丢掉**（这就是"模型的判断"），但
 *   · `required` 里的参数**无条件保留**——哪怕决策写错了、哪怕上游 schema 里
 *     required 里混进了不存在的名字，都不会让工具变成"永远调不动"。
 */
export function applyTrimDecision(definition,decision,{propertyChars=40,descriptionChars=120}={}){
 if(!definition||!decision)return definition;
 const parameters=definition.parameters;
 if(!parameters||typeof parameters!=='object')return definition;
 const properties=parameters.properties;
 if(!properties||typeof properties!=='object')return definition;
 const keep=Array.isArray(decision.keepParams)?decision.keepParams:null;
 if(!keep)return definition;
 const required=Array.isArray(parameters.required)?parameters.required.map(String):[];
 const next={};
 for(const name of [...keep,...required]){
  if(!Object.prototype.hasOwnProperty.call(properties,name)||next[name])continue;
  const sub=properties[name];
  const copy=sub&&typeof sub==='object'?{...sub}:{};
  const override=decision.descriptions?.[name];
  const hasDescription=typeof copy.description==='string'&&copy.description.trim()!=='';
  if(hasDescription){
   // ★ 只替换**已有**的描述：上游本来没写描述的参数，我们再加一句就是净增字节
   //   （实测踩过：terminal 2318→2825、scroll 1937→2618，"裁减"反而变大）。
   //   本来有描述的就按 propertyChars 这一档压缩 —— 和既有投影同一个预算，
   //   决策里写的那句话只要 ≤40 字符就直接用（上游原文本来就有几百字符，怎么都比它短）。
   const limit=Math.max(propertyChars,40);
   const wanted=typeof override==='string'&&override.trim()? override : copy.description;
   copy.description=firstSentence(wanted,limit);
  }else{
   // 上游没描述就不补：这是"绝不凭空变大"的底线。
   delete copy.description;
  }
  next[name]=copy;
 }
 const description=typeof decision.description==='string'&&decision.description.trim()
  ? withPatchHints(firstSentence(decision.description,descriptionChars),definition.description)
  : definition.description;
 return {...definition,description,parameters:{...parameters,properties:next}};
}

/** 新描述 + 原定义里的 `[SHEN PATCH]` 提示句（裁减不许把避坑知识裁掉）。 */
function withPatchHints(description,original){
 const hints=patchHints(original);
 if(!hints)return description;
 const base=String(description||'').trim();
 return base? `${base} ${hints}` : hints;
}

/** 只留"调用必需的语义"：type / enum / 嵌套 properties 的名字与类型。 */
function stripParamDetail(schema){
 if(!schema||typeof schema!=='object')return {};
 const out={};
 if(schema.type!==undefined)out.type=schema.type;
 if(Array.isArray(schema.enum))out.enum=schema.enum;
 if(schema.properties&&typeof schema.properties==='object'){
  out.properties={};
  for(const [name,sub] of Object.entries(schema.properties)){
   out.properties[name]=sub&&typeof sub==='object'&&sub.type?{type:sub.type}:{};
  }
 }
 if(Array.isArray(schema.required)&&schema.required.length)out.required=schema.required;
 if(schema.items&&typeof schema.items==='object'){
  const item=stripParamDetail(schema.items);
  if(Object.keys(item).length)out.items=item;
 }
 return out;
}

/**
 * 把工具压进 `maxBytes` 预算，砍的顺序是**用户指定的那个顺序**：
 *   ① 先砍描述（工具的总述 → 各参数描述）
 *   ② 再砍可选参数的 schema 细节（format/pattern/min/max/默认值…）
 *   ③ 最后才砍参数本身（从 keepParams 的**尾部**开始，那里是决策里最不重要的）
 * 必填参数永不砍；三样砍完还超预算就原样返回并把 overBudget 标出来（让人看得见，而不是静默）。
 */
export function enforceToolBudget(definition,{maxBytes=DEFAULT_TOOL_BUDGET_BYTES,onAdjust=()=>{}}={}){
 let current=definition;
 const actions=[];
 const droppedParams=[];
 let size=toolByteSize(current);
 if(size<=maxBytes)return {definition:current,size,actions,droppedParams,overBudget:false};
 const step=(name,mutator)=>{
  const next=mutator(current);
  const nextSize=toolByteSize(next);
  if(nextSize<size){current=next;size=nextSize;actions.push(`${name}（${size} 字节）`);}
  return size<=maxBytes;
 };

 // ① 砍描述
 step('砍工具总述到 60 字符',def=>{
  const hints=patchHints(def.description);
  const base=firstSentence(withoutPatchHints(def.description),60);
  return {...def,description:hints?`${base} ${hints}`.trim():base};
 });
 if(size>maxBytes)step('砍参数描述到 20 字符',def=>{
  const props={};
  for(const [name,sub] of Object.entries(def.parameters?.properties||{})){
   props[name]=sub?.description?{...sub,description:firstSentence(sub.description,20)}:{...sub};
  }
  return {...def,parameters:{...def.parameters,properties:props}};
 });
 if(size>maxBytes)step('丢掉所有参数描述',def=>{
  const props={};
  for(const [name,sub] of Object.entries(def.parameters?.properties||{})){
   const copy={...sub};delete copy.description;props[name]=copy;
  }
  return {...def,parameters:{...def.parameters,properties:props}};
 });

 // ② 砍可选参数的 schema 细节
 if(size>maxBytes)step('砍可选参数的 schema 细节',def=>{
  const required=new Set(def.parameters?.required||[]);
  const props={};
  for(const [name,sub] of Object.entries(def.parameters?.properties||{})){
   props[name]=required.has(name)?sub:stripParamDetail(sub);
  }
  return {...def,parameters:{...def.parameters,properties:props}};
 });

 // ③ 最后才砍参数本身（从尾部，即最不重要的开始；必填永不动）
 if(size>maxBytes)step('砍非必填参数（从最不重要的开始）',def=>{
  const required=new Set(def.parameters?.required||[]);
  const names=Object.keys(def.parameters?.properties||{});
  const removable=names.filter(name=>!required.has(name)).reverse();
  const props={...def.parameters?.properties};
  for(const name of removable){
   if(size<=maxBytes)break;
   delete props[name];
   droppedParams.push(name);
   const candidate={...def,parameters:{...def.parameters,properties:props}};
   const candidateSize=toolByteSize(candidate);
   if(candidateSize<size){current=candidate;size=candidateSize;}
  }
  return current;
 });

 return {definition:current,size,actions,droppedParams,overBudget:size>maxBytes};
}

/**
 * 一整个工具的两层瘦身：既有投影（描述取第一句 + 投影 schema）→ 按决策裁参数 → 压进预算。
 * 返回审计信息（体积/砍了哪些/有没有超预算），调用方据此统计。
 */
export function trimMcpToolDefinition(definition,{
 decisions={},maxBytes=DEFAULT_TOOL_BUDGET_BYTES,descriptionChars=120,propertyChars=40,onAdjust=()=>{},
}={}){
 const projected=projectMcpToolDefinition(definition,{descriptionChars,propertyChars});
 const decision=definition?.name? decisions[definition.name] : null;
 const trimmed=decision? applyTrimDecision(projected,decision,{propertyChars,descriptionChars}) : projected;
 const enforced=enforceToolBudget(trimmed,{maxBytes,onAdjust});
 // 决策砍了几个 vs 预算又砍了几个 —— 分开报，免得"砍掉 0 个参数"这种误导性数字
 const projectedProps=Object.keys(projected?.parameters?.properties||{}).length;
 const trimmedProps=Object.keys(trimmed?.parameters?.properties||{}).length;
 const droppedByDecision=Math.max(0,projectedProps-trimmedProps);
 const projectedSize=toolByteSize(projected);
 return {
  definition:enforced.definition,
  size:enforced.size,
  projectedSize,
  rawSize:toolByteSize(definition),
  trimmed:Boolean(decision),
  droppedByDecision,
  droppedParams:enforced.droppedParams,
  actions:enforced.actions,
  overBudget:enforced.overBudget,
 };
}

/** 决策文件的默认位置：显式配置 > `<home>/mcp-trim-decisions.json` > 随包发布的那份。 */
export function resolveTrimDecisionFile({trimFile='',home=''}={}){
 if(trimFile)return trimFile;
 if(home){
  const inHome=join(home,'mcp-trim-decisions.json');
  if(existsSync(inHome))return inHome;
 }
 const shipped=join(here,'..','mcp-trim-decisions.json');
 return existsSync(shipped)?shipped:'';
}

/** `mcp_tool_detail` 的工具定义：几十字节的 schema，换"完整版按需查"。 */
export function toolDetailTool({dir,onNote=()=>{}}={}){
 return {
  name:'mcp_tool_detail',
  description:'Full untrimmed schema of one MCP tool (trimmed params live on disk). name = e.g. mcp__windows__screenshot.',
  parameters:{type:'object',properties:{name:{type:'string',description:'MCP tool name as registered'}},required:['name']},
  output:{schema:{},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  execute:async(args={})=>{
   const name=String(args?.name||'').trim();
   if(!name)throw new Error(t('mcp-slim.execute.specify-tool-name-such'));
   const file=fullToolFile(dir,name);
   if(!file||!existsSync(file)){
    throw new Error(t('mcp-slim.execute.no-full-definition-tool', {name: `${name}`, arg2: `${dir||t('mcp-slim.execute.disabled')}`}));
   }
   let parsed;
   try{parsed=JSON.parse(readFileSync(file,'utf8'));}
   catch(error){throw new Error(t('mcp-slim.execute.could-read-full-definition', {file: `${file}`, arg2: `${error.message}`}));}
   onNote(`mcp_tool_detail 读取完整版：${name}`);
   return parsed;
  },
 };
}

/**
 * 装到内核上：包住 `ctx.tools.register` 与 `ctx.systemPrompt.section`。
 * 必须在 MCP 服务器**mount 之前**调用，否则前面的已经原样注册进去了。
 */
export function installMcpSlimmers(ctx,{
 enabled=true,descriptionChars=120,propertyChars=40,instructionChars=300,
 home='',trimFile='',decisions:injectedDecisions=null,maxToolBytes=DEFAULT_TOOL_BUDGET_BYTES,onNote=()=>{},
}={}){
 const stats={tools:0,sections:0,before:0,after:0,instructionsBefore:0,instructionsAfter:0,promptPatched:false,toolsPatched:false,
  trimmedTools:0,droppedParams:0,droppedByDecision:0,budgetAdjusted:0,overBudget:0,maxToolBytes:0,
  fullDir:'',decisionFile:'',decisionError:'',detailTool:false};
 if(!enabled){
  // ★ 关掉时也要给**同一形状**的返回：早期这里只返回 {stats,restore}，
  //   于是"关掉瘦身"这条合法配置会把调用方（kernel.mcpSlim()）打崩。
  return {
   stats,
   summary:()=>t('mcp-slim.summary.mcp-schema-trimming-disabled'),
   restore(){},
  };
 }
 const restores=[];

 // 裁减决策：显式传入 > 文件。文件读不到就退化成"只瘦描述"，不炸启动。
 let decisions=injectedDecisions;
 if(!decisions){
  const path=resolveTrimDecisionFile({trimFile,home});
  const loaded=loadTrimDecisions(path,onNote);
  decisions=loaded.decisions;
  stats.decisionFile=loaded.path;
  stats.decisionError=loaded.error;
 }
 // 完整版落盘目录（用户口径：砍掉的**不许再进上下文**，但得留在磁盘上能查）
 const fullDir=home?join(home,'mcp-full'):'';
 if(fullDir){
  try{mkdirSync(fullDir,{recursive:true});stats.fullDir=fullDir;}
  catch(error){onNote(`完整版目录建不了（${fullDir}）：${error.message}`);}
 }
 let detailRegistered=false;

 const tools=ctx.tools||ctx.get?.('tools');
 if(tools&&typeof tools.register==='function'){
  // ★ 不许 bind！DSH 的 prompt/tools 服务是**作用域代理**：调用方的 this 决定这次注册
  //   落在哪个会话层。bind 到服务实例会把 this 钉死，于是每次注册都落进内核 root 层 ——
  //   后果实测过：第二个 agent 因段名重复直接起不来，A 会话的段和工具串进 B 会话。
  const original=tools.register;
  const patched=function register(definition){
   if(definition&&typeof definition.name==='string'&&definition.name.startsWith('mcp__')&&!definition.description?.startsWith('[mcp:')){
    try{
     // ① 完整版先落盘（**投影之前**的那份）：砍掉的参数得能在磁盘上查到，不然就是真丢了
     if(fullDir){
      try{
       writeFileSync(fullToolFile(fullDir,definition.name),
        JSON.stringify({name:definition.name,description:definition.description??'',
         parameters:definition.parameters??{}},null,1),'utf8');
      }catch(error){onNote(`MCP 工具 ${definition.name} 的完整版没落盘：${error.message}`);}
     }
     // ② 既有投影 → ③ 按决策裁参数 → ④ 压进 3000 字节预算
     const audit=trimMcpToolDefinition(definition,{decisions,maxBytes:maxToolBytes,descriptionChars,propertyChars,
      onAdjust:message=>onNote(`${definition.name}：${message}`)});
     stats.tools+=1;
     stats.before+=schemaChars(definition);
     stats.after+=schemaChars(audit.definition);
     if(audit.trimmed)stats.trimmedTools+=1;
     stats.droppedByDecision+=audit.droppedByDecision;
     stats.droppedParams+=audit.droppedParams.length;
     if(audit.actions.length)stats.budgetAdjusted+=1;
     if(audit.overBudget)stats.overBudget+=1;
     stats.maxToolBytes=Math.max(stats.maxToolBytes,audit.size);
     if(audit.overBudget){
      onNote(`MCP 工具 ${definition.name} 压不进 ${maxToolBytes} 字节（${audit.size}）：必填参数不能再砍了`);
     }
     // ⑤ 第一条 MCP 工具落地时才注册"按需查完整版"的小工具（没有 MCP 就别占位）
     if(fullDir&&!detailRegistered){
      try{
       original.call(this??tools,toolDetailTool({dir:fullDir,onNote}));
       detailRegistered=true;stats.detailTool=true;
      }catch(error){onNote(`mcp_tool_detail 没注册上：${error.message}`);}
     }
     return original.call(this??tools,audit.definition);
    }catch(error){
     onNote(`MCP 工具 ${definition?.name} 投影/裁减失败，按原样注册：${error.message}`);
    }
   }
   return original.call(this??tools,definition);
  };
  try{tools.register=patched;restores.push(()=>{tools.register=original;});stats.toolsPatched=true;}
  catch(error){onNote(`MCP 工具投影没装上（tools.register 不可改）：${error.message}`);}
 }
 if(!tools)onNote('MCP 工具投影没装上：内核里找不到 tools 服务');

 // 服务名是 `prompt`（类叫 SystemPrompt；`ctx.systemPrompt` 在这个内核里取不到）。
 const prompt=ctx.prompt||(ctx.get?.('prompt'))||ctx.systemPrompt||ctx.get?.('systemPrompt');
 if(prompt&&typeof prompt.section==='function'){
  // 同上：`this` 就是"这一次注册属于哪个会话层"，bind 掉就等于把它焊到 root 上。
  const original=prompt.section;
  const patched=function section(decl){
   if(decl&&typeof decl.name==='string'&&decl.name.startsWith('mcp:')&&typeof decl.text==='function'){
    stats.sections+=1;
    // ★ 这里必须**立刻**求值一次：MCP 的 server instructions 是静态字符串，
    //   而提示词段本身是惰性的（请求装配时才求值）。等请求时才统计，
    //   启动时看到的永远是 0——量不到就管不住。
    let trimmed='';
    try{
     const raw=String(decl.text()||'');
     stats.instructionsBefore=Math.max(stats.instructionsBefore,raw.length);
     trimmed=instructionChars>0?firstSentence(raw.replace(/^###\s*MCP server:[^\n]*\n+/,''),instructionChars):'';
     stats.instructionsAfter=Math.max(stats.instructionsAfter,trimmed.length);
    }catch(error){
     onNote(`MCP 说明读取失败，按空处理：${error.message}`);
    }
    try{return original.call(this??prompt,{...decl,text:()=>trimmed});}
    catch(error){onNote(`MCP 提示词段投影失败，按原样挂：${error.message}`);}
   }
   return original.call(this??prompt,decl);
  };
  try{prompt.section=patched;restores.push(()=>{prompt.section=original;});stats.promptPatched=true;}
  catch(error){onNote(`MCP 提示词段投影没装上（prompt.section 不可改）：${error.message}`);}
 }
 if(!prompt)onNote('MCP 提示词段投影没装上：内核里找不到 prompt 服务');

 return {
  stats,
  summary(){
   const saved=stats.before-stats.after;
   const extra=stats.trimmedTools
    ? t('mcp-slim.extra.parameter-rules-trimmed-arg1', {arg1: `${stats.trimmedTools}`, arg2: `${stats.droppedByDecision}`})+
      (stats.droppedParams?t('mcp-slim.extra.removed-another-arg1-fit', {arg1: `${stats.droppedParams}`}):'')
    :'';
   const budget=stats.budgetAdjusted? t('mcp-slim.budget.adjusted-budget-arg1-tools', {arg1: `${stats.budgetAdjusted}`}):'';
   const worst=stats.maxToolBytes? t('mcp-slim.worst.largest-tool-arg1-bytes', {arg1: `${stats.maxToolBytes}`}):'';
   return t('mcp-slim.summary.mcp-schema-trimming-arg1', {arg1: `${stats.tools}`, arg2: `${stats.before}`, arg3: `${stats.after}`, saved: `${saved}`})+
    t('mcp-slim.summary.instructions-arg1-arg2-extra', {arg1: `${stats.instructionsBefore}`, arg2: `${stats.instructionsAfter}`, extra: `${extra}`, budget: `${budget}`, worst: `${worst}`});
  },
  restore(){for(const fn of restores.reverse()){try{fn();}catch{}}},
 };
}
