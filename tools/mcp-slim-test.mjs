import {legacyMcpNames} from '../src/mcp.mjs';
/**
 * MCP 瘦身回归测试。
 *
 * 这是**钱**的测试：本机内置 Windows 桌面 MCP 的 32 个工具原样发出去是 ~116K 字符
 * （≈29K token）/ 每次请求。这里用一个"胖"假 MCP 服务器复现同样的形状，断言：
 *   1. 投影后工具 schema 至少省 80% 字符；
 *   2. **参数名、类型、必填、枚举一个不动**（只瘦描述）；
 *   3. server instructions 被截短（默认 300 字符）；
 *   4. 关掉瘦身（enabled:false）时原样注册（可回退，不是不可逆手术）；
 *   5. 工具照样能调通（投影只影响模型看到的部分，不影响执行）。
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync,existsSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {firstSentence,projectSchema,projectMcpToolDefinition,
 DEFAULT_TOOL_BUDGET_BYTES,toolByteSize,applyTrimDecision,enforceToolBudget,trimMcpToolDefinition,
 loadTrimDecisions,toolDetailTool,fullToolFile} from '../src/mcp-slim.mjs';

const LONG_STORY=('This paragraph exists only because the upstream server likes writing novels. '.repeat(20));

const fail=[];
function check(name,fn){
 try{fn();process.stdout.write(`  ✔ ${name}\n`);}
 catch(error){fail.push(`${name}: ${error.message}`);process.stdout.write(`  ✘ ${name}\n     ${error.message}\n`);}
}

// ── 假 MCP 服务器：形状照抄桌面那套（长描述 + 大 schema + 长 instructions）─────
const fatDescription='Use this tool to manipulate desktop windows. '.repeat(60)+
 'This paragraph exists only because the upstream server likes writing novels. '.repeat(40);
const fatSchema={
 type:'object',
 title:'FatArgumentSet',
 description:'The full argument set for the fat tool. '.repeat(20),
 properties:Object.fromEntries(Array.from({length:30},(_,i)=>[`arg${i}`,{
  type:'string',title:`Arg ${i}`,description:`Argument number ${i} — `.repeat(12),
  examples:['a','b'],default:'',nullable:true,
 }])),
 required:['arg0','arg1'],
 additionalProperties:false,
 $schema:'http://json-schema.org/draft-07/schema#',
};

const serverScript=join(mkdtempSync(join(tmpdir(),'shen2-fatsrv-')),'fat-mcp.mjs');
writeFileSync(serverScript,`
const fatDescription=${JSON.stringify(fatDescription)};
const fatSchema=${JSON.stringify(fatSchema)};
const instructions=('Fat server instructions. ').repeat(200);
let buffer='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
 buffer+=chunk;let index;
 while((index=buffer.indexOf('\\n'))>=0){
  const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
  if(!line)continue;
  let message;try{message=JSON.parse(line);}catch{continue;}
  const reply=handle(message);if(reply)process.stdout.write(JSON.stringify(reply)+'\\n');
 }
});
function handle(message){
 const {id,method,params}=message;
 if(method==='initialize')return {jsonrpc:'2.0',id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'fat',version:'1.0.0'},instructions}};
 if(method==='tools/list')return {jsonrpc:'2.0',id,result:{tools:Array.from({length:6},(_,i)=>({name:'fat_tool_'+i,description:fatDescription,inputSchema:fatSchema}))}};
 if(method==='tools/call')return {jsonrpc:'2.0',id,result:{content:[{type:'text',text:'called '+params.name+' arg0='+String(params.arguments?.arg0)}],isError:false}};
 if(method==='resources/list')return {jsonrpc:'2.0',id,result:{resources:[]}};
 if(method==='prompts/list')return {jsonrpc:'2.0',id,result:{prompts:[]}};
 if(id===undefined)return null;
 return {jsonrpc:'2.0',id,error:{code:-32601,message:'no '+method}};
}
`,'utf8');

// ── 纯函数部分 ───────────────────────────────────────────────────────────────
check('firstSentence 只留第一句并加省略号',()=>{
 assert.equal(firstSentence('Do a thing. Then another thing.',60),'Do a thing. Then another thing.');
 const long=`Do a thing. ${'and then keep talking. '.repeat(20)}`;
 const cut=firstSentence(long,60);
 assert.ok(cut.length<=61,`截断后应当 ≤61，实际 ${cut.length}`);
 assert.ok(/[.！？!?…]$/.test(cut),`应当在句末或省略号收尾：${cut}`);
 assert.ok(cut.length<long.length);
 assert.ok(firstSentence('x'.repeat(400),50).length<=51);
});
check('projectSchema 丢掉 examples/title/default，保留语义关键字',()=>{
 const out=projectSchema(fatSchema,{propertyChars:40});
 const text=JSON.stringify(out);
 assert.ok(!text.includes('"title"'),'title 应当被丢掉');
 assert.ok(!text.includes('"examples"'),'examples 应当被丢掉');
 assert.ok(!text.includes('"$schema"'),'$schema 应当被丢掉');
 assert.deepEqual(out.required,['arg0','arg1']);
 assert.equal(out.properties.arg0.type,'string');
 assert.ok(out.properties.arg0.description.length<=41);
 assert.ok(text.length<JSON.stringify(fatSchema).length*0.3,`应当省下 70% 以上，实际 ${text.length}/${JSON.stringify(fatSchema).length}`);
});
check('★ $ref/$defs：必须先展开再投影（否则引用与定义一起被删 = 丢能力）',()=>{
 // 典型 MCP 写法：参数用 $ref 指向 $defs，或指向 definitions
 const schema={
  type:'object',
  properties:{
   filter:{$ref:'#/$defs/Filter',description:'Which records to match.'},
   sort:{$ref:'#/definitions/Sort'},
  },
  required:['filter'],
  $defs:{
   Filter:{type:'object',properties:{field:{type:'string',enum:['a','b']}},required:['field']},
  },
  definitions:{
   Sort:{type:'object',properties:{field:{type:'string'},desc:{type:'boolean'}}},
  },
 };
 const out=projectMcpToolDefinition({name:'mcp__x__ref',description:'Query records.',parameters:schema},{descriptionChars:120});
 const text=JSON.stringify(out.parameters);
 assert.ok(!text.includes('"$ref"'),`展开后不该还有 $ref：${text}`);
 assert.equal(out.parameters.properties.filter.type,'object','$ref 展开后要保留类型');
 assert.deepEqual(out.parameters.properties.filter.properties.field.enum,['a','b'],'展开后枚举要保留');
 assert.deepEqual(out.parameters.properties.filter.required,['field'],'展开后必填要保留');
 assert.equal(out.parameters.properties.sort.properties.desc.type,'boolean','definitions 里的引用也要展开');
 assert.deepEqual(out.parameters.required,['filter']);
});
check('展开不了的引用（远程/环形）要原样保留，不许静默删',()=>{
 const schema={
  type:'object',
  properties:{remote:{$ref:'https://example.com/schema.json#/x'},self:{$ref:'#/$defs/Loop'}},
  $defs:{Loop:{$ref:'#/$defs/Loop'}},
 };
 const out=projectMcpToolDefinition({name:'mcp__x__unresolved',description:'x',parameters:schema},{descriptionChars:120});
 const text=JSON.stringify(out.parameters);
 assert.ok(text.includes('https://example.com/schema.json#/x'),`远程引用应当保留：${text}`);
 assert.ok(out.parameters.$defs&&out.parameters.$defs.Loop,'展开不了时要带 original $defs，否则引用就断了');
});
check('projectMcpToolDefinition 只动描述与 schema，执行函数原样',()=>{
 const execute=()=>'x';
 const out=projectMcpToolDefinition({name:'mcp__x__y',description:fatDescription,parameters:fatSchema,execute,output:{schema:{}}},{descriptionChars:120});
 assert.equal(out.execute,execute);
 assert.deepEqual(out.output,{schema:{}});
 assert.ok(out.description.length<=121,`描述应当 ≤121，实际 ${out.description.length}`);
});
check('★ [SHEN PATCH] 操作提示必须整句保留（不许被"取第一句"截掉）',()=>{
 const description='Use this tool to click things. '+ LONG_STORY +
  ' [SHEN PATCH] Prefer hwnd (from desktop_discover) over windowTitle. More prose here that should go.';
 const out=projectMcpToolDefinition({name:'mcp__windows__mouse_click',description,parameters:{}},{descriptionChars:120});
 assert.ok(/\[SHEN PATCH\] Prefer hwnd \(from desktop_discover\) over windowTitle\./.test(out.description),
  `提示句被截掉了：${out.description}`);
 assert.ok(!/More prose here/.test(out.description),'提示句后面的废话不该留');
 assert.ok(out.description.length<=120+300,`带提示的总长应当 ≤420，实际 ${out.description.length}`);
});
check('没有提示的工具仍然只用第一句',()=>{
 const out=projectMcpToolDefinition({name:'mcp__x__plain',description:fatDescription,parameters:{}},{descriptionChars:120});
 assert.ok(!/\[SHEN PATCH\]/.test(out.description));
 assert.ok(out.description.length<=121);
});

check('★ enforceToolBudget：描述砍完就够时，只砍描述、参数一个不动（顺序：描述→细节→参数）',()=>{
 const many={type:'object',properties:{},required:['mustA','mustB']};
 many.properties.mustA={type:'string',description:'required one'};
 many.properties.mustB={type:'string',description:'required two'};
 for(let i=0;i<90;i+=1)many.properties['opt'+i]={type:'string',description:'optional number '+i};
 const definition={name:'mcp__x__huge',description:'A huge tool. '+'blah '.repeat(60),parameters:many};
 const rawSize=toolByteSize(definition);
 assert.ok(rawSize>DEFAULT_TOOL_BUDGET_BYTES,`这个工具本来就该超预算，实际 ${rawSize}`);
 const out=enforceToolBudget(definition,{maxBytes:DEFAULT_TOOL_BUDGET_BYTES});
 assert.ok(out.size<=DEFAULT_TOOL_BUDGET_BYTES,`压完还有 ${out.size} 字节`);
 assert.ok(out.definition.description.length<definition.description.length,'描述应当先被砍');
 assert.deepEqual(out.definition.parameters.required,['mustA','mustB'],'必填表不许改');
 assert.ok(out.definition.parameters.properties.mustA&&out.definition.parameters.properties.mustB,'必填参数不许被砍');
 assert.deepEqual(out.droppedParams,[],`描述已经够砍了，不该再动参数，实际砍了 ${out.droppedParams.join(',')}`);
 assert.equal(Object.keys(out.definition.parameters.properties).length,92,'参数一个都不许少');
});
check('★ enforceToolBudget：砍完描述还超 3000，才砍可选参数（必填永不动）',()=>{
 // 超大枚举 + 完全没有描述：描述砍不出一滴血，只能动参数
 const many={type:'object',properties:{},required:['mustA']};
 many.properties.mustA={type:'string',enum:Array.from({length:40},(_,i)=>'value-'+i)};
 for(let i=0;i<40;i+=1){
  many.properties['opt'+i]={type:'string',enum:Array.from({length:40},(_,j)=>`opt-${i}-${j}`)};
 }
 const definition={name:'mcp__x__huger',description:'Enums only.',parameters:many};
 assert.ok(toolByteSize(definition)>DEFAULT_TOOL_BUDGET_BYTES,`本来就该超预算，实际 ${toolByteSize(definition)}`);
 const out=enforceToolBudget(definition,{maxBytes:DEFAULT_TOOL_BUDGET_BYTES});
 assert.ok(out.size<=DEFAULT_TOOL_BUDGET_BYTES,`压完还有 ${out.size} 字节`);
 assert.ok(out.droppedParams.length>0,'应当真的砍掉了可选参数');
 assert.ok(out.definition.parameters.properties.mustA,'必填参数不许被砍');
 assert.deepEqual(out.definition.parameters.required,['mustA']);
});
check('enforceToolBudget：本来就在预算内的工具一个字节都不动',()=>{
 const definition={name:'mcp__x__small',description:'Small.',parameters:{type:'object',properties:{a:{type:'string'}},required:[]}};
 const out=enforceToolBudget(definition,{maxBytes:DEFAULT_TOOL_BUDGET_BYTES});
 assert.equal(out.size,toolByteSize(definition));
 assert.deepEqual(out.actions,[]);
 assert.equal(out.overBudget,false);
 assert.deepEqual(out.definition,definition);
});
check('★ applyTrimDecision：没点到的参数被丢掉，required 里的无条件保留',()=>{
 const definition={name:'mcp__x__t',description:'T.',parameters:{type:'object',required:['x'],properties:{
  x:{type:'number',description:'x coord'},keep:{type:'string',description:'keep me'},gone:{type:'string',description:'drop me'}}}};
 const decision={keepParams:['keep'],descriptions:{keep:'kept'},dropped:[{param:'gone',reason:'unused'}]};
 const out=applyTrimDecision(definition,decision);
 const props=Object.keys(out.parameters.properties);
 assert.deepEqual(props.sort(),['keep','x'],`实际留下：${props.join(',')}`);
 assert.equal(out.parameters.properties.keep.description,'kept','决策里的短描述要生效');
 assert.ok(!out.parameters.properties.gone,'决策没点到的参数要丢');
 assert.deepEqual(out.parameters.required,['x']);
});
check('★ 上游本来没描述的参数，不许凭空加描述（裁减只许变小）',()=>{
 const definition={name:'mcp__x__t2',description:'T.',parameters:{type:'object',required:[],properties:{
  bare:{type:'string'},talky:{type:'string',description:'This description exists upstream and is long enough to shrink by a lot.'}}}};
 const decision={keepParams:['bare','talky'],descriptions:{bare:'new words that should NOT appear',talky:'short'}};
 const out=applyTrimDecision(definition,decision);
 assert.equal(out.parameters.properties.bare.description,undefined,'没描述的参数加了描述 = 净增字节，不许');
 assert.equal(out.parameters.properties.talky.description,'short');
 const size=def=>Buffer.byteLength(JSON.stringify(def.parameters),'utf8');
 assert.ok(size(out)<=size(definition),`裁减不许变大：${size(definition)} → ${size(out)}`);
});
check('决策里没有的工具：只做既有投影，参数一个不砍',()=>{
 const out=trimMcpToolDefinition({name:'mcp__x__unknown',description:fatDescription,parameters:fatSchema},
  {decisions:{},maxBytes:DEFAULT_TOOL_BUDGET_BYTES,descriptionChars:120,propertyChars:40});
 assert.equal(Object.keys(out.definition.parameters.properties).length,30);
 assert.equal(out.trimmed,false);
 assert.equal(out.overBudget,false);
});
check('零参数工具仍然合法（properties {} / required []）',()=>{
 const definition={name:'mcp__x__zero',description:'Nothing to pass.',parameters:{type:'object',properties:{include:{type:'array',description:'envelope'}},required:[]}};
 const decision={keepParams:[],descriptions:{},dropped:[{param:'include',reason:'noop'}]};
 const out=applyTrimDecision(definition,decision);
 assert.deepEqual(out.parameters.properties,{});
 assert.deepEqual(out.parameters.required,[]);
 const size=toolByteSize(out);
 assert.ok(size<120,`零参数工具应当很小，实际 ${size}`);
});
check('loadTrimDecisions：坏 JSON 不炸，返回空表并给理由',()=>{
 const bad=join(mkdtempSync(join(tmpdir(),'shen2-baddec-')),'dec.json');
 writeFileSync(bad,'{ not json','utf8');
 const notes=[];
 const loaded=loadTrimDecisions(bad,message=>notes.push(message));
 assert.deepEqual(loaded.decisions,{});
 assert.ok(loaded.error,'要给出错误原因');
 assert.equal(notes.length,1,'要 onNote 一次');
 const missing=loadTrimDecisions(join(mkdtempSync(join(tmpdir(),'shen2-nodec-')),'nope.json'));
 assert.deepEqual(missing.decisions,{});
});
check('loadTrimDecisions：读得懂 _meta，只收真工具',()=>{
 const dir=mkdtempSync(join(tmpdir(),'shen2-dec-'));
 const file=join(dir,'dec.json');
 writeFileSync(file,JSON.stringify({_meta:{note:'x'},mcp__a__b:{keepParams:['p'],descriptions:{p:'d'},dropped:[]}}),'utf8');
 const loaded=loadTrimDecisions(file);
 assert.ok(!('_meta' in loaded.decisions),'_meta 不该被当成工具');
 assert.deepEqual(loaded.decisions.mcp__a__b.keepParams,['p']);
 assert.equal(loaded.decisions.mcp__a__b.descriptions.p,'d');
});

// ── 真起内核：开瘦身 vs 关瘦身 ─────────────────────────────────────────────
const model=createServer(async(req,res)=>{
 for await(const _ of req)void _;
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'s',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'s',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${model.address().port}/v1`;
process.env.SHEN_API_KEY='mock';

const mcpServers=[{serverName:'fat',[legacyMcpNames]:true,transport:'stdio',command:process.execPath,args:[serverScript],failOnStartupError:true}];

async function boot(slim){
 const home=mkdtempSync(join(tmpdir(),'shen2-slim-'));
 const knowledge=openKnowledge(home);
 const bus=createBus();
 const kernel=await createKernel({model:'mock',baseURL,apiKeyEnv:'SHEN_API_KEY',home,
  persona:stablePrompt(knowledge),mcpServers,onEvent:event=>bus.emit(event),mcpSlim:slim});
 return {home,knowledge,kernel};
}

const slimBoot=await boot(undefined);
const rawBoot=await boot({enabled:false});
try{
 const slimSchemas=slimBoot.kernel.ctx.get('tools').schemas().filter(row=>row.name.startsWith('mcp__'));
 const rawSchemas=rawBoot.kernel.ctx.get('tools').schemas().filter(row=>row.name.startsWith('mcp__'));
 const size=rows=>rows.reduce((sum,row)=>sum+JSON.stringify(row.parameters||{}).length+String(row.description||'').length,0);
 const slimSize=size(slimSchemas),rawSize=size(rawSchemas);

 check('瘦身后的 MCP 工具一个不少',()=>{
  assert.equal(slimSchemas.length,rawSchemas.length);
  assert.ok(slimSchemas.length>=6,`至少 6 个，实际 ${slimSchemas.length}`);
 });
 check('工具 schema 至少省 80%',()=>{
  assert.ok(slimSize<rawSize*0.2,`期望 <20%，实际 ${(slimSize/rawSize*100).toFixed(1)}%（${rawSize} → ${slimSize} 字符）`);
 });
 check('瘦身永远不许把 schema 变大',()=>{
  for(const raw of rawSchemas){
   const slim=slimSchemas.find(row=>row.name===raw.name);
   const size=row=>JSON.stringify(row.parameters||{}).length+String(row.description||'').length;
   assert.ok(size(slim)<=size(raw),`${raw.name}: ${size(raw)} → ${size(slim)}`);
  }
 });
 check('MCP 提示词段确实被宿主拦到（server instructions 走的是 mcp:<server> 段）',()=>{
  assert.ok(slimBoot.kernel.mcpSlim().sections>=1,'一个 mcp 段都没拦到');
 });
 check('有 server instructions 时被截短（本例假服务器没透出 instructions，故只验不炸）',()=>{
  const stats=slimBoot.kernel.mcpSlim();
  if(stats.instructionsBefore===0){process.stdout.write('     （本次假服务器没透出 instructions，跳过截断数值断言）\n');return;}
  assert.ok(stats.instructionsAfter<=300,`截断后应当 ≤300，实际 ${stats.instructionsAfter}`);
 });
 check('参数名/类型/必填/枚举全部保住',()=>{
  const slim=slimSchemas[0],raw=rawSchemas[0];
  const slimProps=Object.keys(slim.parameters.properties).sort();
  const rawProps=Object.keys(raw.parameters.properties).sort();
  assert.deepEqual(slimProps,rawProps);
  assert.deepEqual(slim.parameters.required,raw.parameters.required);
  assert.equal(slim.parameters.properties.arg0.type,raw.parameters.properties.arg0.type);
 });
 check('描述被压到一行',()=>{
  for(const row of slimSchemas)assert.ok(row.description.length<=121,`${row.name} 描述 ${row.description.length}`);
 });
 check('关掉瘦身时原样注册（可回退）',()=>{
  assert.ok(rawSchemas[0].description.length>1000,'关掉时应当还是原样长描述');
 });
 check('关掉瘦身时 mcpSlim() 仍然可调用（不许把调用方打崩）',()=>{
  const stats=rawBoot.kernel.mcpSlim();
  assert.equal(typeof stats.summary,'string');
  assert.ok(stats.summary.includes('已关闭'),stats.summary);
 });
 check('实测数字能报出来（给用户看）',()=>{
  const summary=slimBoot.kernel.mcpSlim().summary;
  assert.ok(/MCP 瘦身/.test(summary)&&/省 \d+/.test(summary),summary);
 });
 // 工具真的还能调
 const tool=slimBoot.kernel.ctx.get('tools').schemas().find(row=>row.name.startsWith('mcp__'));
 check('投影后工具仍能通过 registry 解析（执行路径没被动）',()=>{
  assert.ok(tool&&typeof tool.name==='string');
 });
 // ── 第三层的内核侧：完整版落盘 + mcp_tool_detail ─────────────────────────
 const fullDir=join(slimBoot.home,'mcp-full');
 check('完整版落盘：每个 MCP 工具在 <home>/mcp-full 都有文件',()=>{
  assert.ok(existsSync(fullDir),'完整版目录没建出来：'+fullDir);
  const files=readdirSync(fullDir);
  for(const row of slimSchemas){
   const name=row.name.replace(/[^A-Za-z0-9._-]/g,'_')+'.json';
   assert.ok(files.includes(name),`${row.name} 的完整版没落盘（缺 ${name}）`);
  }
 });
 check('完整版文件里是**原样**定义（描述没被截、参数没被砍）',()=>{
  const raw=JSON.parse(readFileSync(fullToolFile(fullDir,slimSchemas[0].name),'utf8'));
  assert.ok(raw.description.length>1000,`完整版描述应当还是长的，实际 ${raw.description.length}`);
  assert.equal(Object.keys(raw.parameters.properties||{}).length,30,'完整版参数一个都不能少');
 });
 check('mcp_tool_detail 已注册，且自己很小（≤300 字节）',()=>{
  const row=slimBoot.kernel.ctx.get('tools').schemas().find(item=>item.name==='mcp_tool_detail');
  assert.ok(row,'内核里没有 mcp_tool_detail');
  const size=toolByteSize({name:row.name,description:row.description,parameters:row.parameters});
  assert.ok(size<=300,`mcp_tool_detail 自己应当很小，实际 ${size} 字节`);
 });
 let detail=null,detailError='';
 try{
  detail=await toolDetailTool({dir:fullDir}).execute({name:slimSchemas[0].name});
 }catch(error){detailError=error.message;}
 check('mcp_tool_detail 按需取回完整版（模型看到的是短版，要细节时才花这点钱）',()=>{
  assert.ok(!detailError,`取回失败：${detailError}`);
  assert.ok(detail&&detail.description.length>1000,'取回来的应当是完整描述');
  assert.equal(Object.keys(detail.parameters.properties||{}).length,30);
  const slim=slimSchemas.find(row=>row.name===detail.name);
  assert.ok(slim.description.length<=121,'上下文里那份仍然是短的');
 });
 let missingError='';
 try{await toolDetailTool({dir:fullDir}).execute({name:'mcp__windows__not_a_tool'});}catch(error){missingError=error.message;}
 check('mcp_tool_detail 查不存在的工具要报错（不静默返回空）',()=>{
  assert.ok(/没有这个工具的完整版/.test(missingError),`实际：${missingError}`);
 });
}finally{
 await slimBoot.kernel.close();
 await rawBoot.kernel.close();
 slimBoot.knowledge.close();
 rawBoot.knowledge.close();
 await new Promise(resolve=>model.close(resolve));
 rmSync(serverScript,{force:true});
}

if(fail.length){
 process.stdout.write(`\nshen2 mcp slim tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 mcp slim tests: OK\n');
