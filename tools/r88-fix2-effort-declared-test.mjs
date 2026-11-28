/**
 * r88-fix2：四条**请求体**证据 —— 「显式档位」与「声明表校验」两种语义并存。
 *
 * 口径（用户定的三种情况）：
 *   · reasoningEfforts:false            + 任何档位      → 拒绝（reasoningEfforts:false 明确不是推理模型）
 *   · 有内容的声明表 + 档位**在**表里    → 按表映射（有映射优先，如 minimal→none）；没映射按名直传
 *   · 有内容的声明表 + 档位**不在**表里  → 拒绝，错误信息列出全部可选项
 *   · null / 缺字段（未声明/未测）       + 任何非 off 档位 → 按名直传
 *   · 任何状态 + 未显式选档              → off，请求体里不带思考字段
 *
 * 全部走本地 127.0.0.1 fixture（真实的内核 + 真实的适配器 HTTP 序列化），不碰线上、不花钱。
 * 用法：node tools/r88-fix2-effort-declared-test.mjs
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-r88fix2-'));
process.env.SHEN_TEST_KEY='sk-r88fix2-mock-0000';

const bodies=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;
 let parsed=null;
 try{parsed=JSON.parse(body);}catch{}
 bodies.push({url:req.url,body:parsed,raw:body});
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'t',choices:[{index:0,delta:{role:'assistant',content:'好。'},finish_reason:null}]});
 send({id:'t',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:1}});
 res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const baseURL=`http://127.0.0.1:${server.address().port}/v1`;

const {createKernel,providersFor,declaresEffortTable}=await import('../src/runtime.mjs');

// 声明过能力表的模型（真实形状：DeepSeek 那条 minimal 的线上值是 none）
const declared={
 id:'declared',label:'声明过能力表',baseURL,model:'m-declared',apiKeyEnv:'SHEN_TEST_KEY',
 reasoningEffort:'off',
 reasoningEfforts:{off:null,minimal:'none',low:'low',high:'high'},
};
// 未声明能力的模型（null = 没测过，按名直传）
const undeclared={
 id:'undeclared',label:'未声明能力',baseURL,model:'m-undeclared',apiKeyEnv:'SHEN_TEST_KEY',
 reasoningEffort:'off',reasoningEfforts:null,
};

const kernel=await createKernel({models:[declared,undeclared],home,persona:'',web:false,browser:false});
const lastBody=()=>bodies[bodies.length-1]?.body||null;
const stamp=()=>bodies.length;

const evidence=[];
async function turn({sessionId,entry,effort}){
 await kernel.createAgent({sessionId,cwd:here,modelEntry:entry,effort,tools:[]});
 const before=stamp();
 const outcome=await kernel.submit(sessionId,'你好');
 assert.ok(outcome.ok,`这一轮必须成功：${JSON.stringify(outcome.failure||outcome)}`);
 assert.equal(stamp(),before+1,'必须真的发出一次请求');
 return lastBody();
}

try{
 // ── 证据 1：有声明表 + 选了表里的档位（minimal 有映射 none）→ 发出 "none" ──────────
 const one=await turn({sessionId:'e1',entry:declared,effort:'minimal'});
 evidence.push(['1 声明表 + 表内档位 minimal（映射 none）',one]);
 assert.equal(one.model,'m-declared');
 assert.equal(one.reasoning_effort,'none','声明表里的映射必须优先：minimal → none');

 // 表内但没映射（high:'high'）→ 按名直传
 const oneB=await turn({sessionId:'e1b',entry:declared,effort:'high'});
 evidence.push(['1b 声明表 + 表内档位 high（同名直传）',oneB]);
 assert.equal(oneB.reasoning_effort,'high','表里有这一档就按表发：high → high');

 // ── 证据 2：有声明表 + 选了表外的档位 → 抛错，且列出可选项 ────────────────────────
 const before=stamp();
 let rejected=null;
 try{await kernel.createAgent({sessionId:'e2',cwd:here,modelEntry:declared,effort:'medium',tools:[]});}
 catch(error){rejected=error.message;}
 assert.ok(rejected,'声明表里没有 medium，必须抛错（不许静默发出去）');
 assert.match(rejected,/不支持思考档位「medium」/);
 assert.match(rejected,/可选：off \/ minimal \/ low \/ high/,`错误信息必须列出可选项：${rejected}`);
 assert.equal(stamp(),before,'抛错时不许真的发请求');
 // 基座路由的 reasoning 是登记表里的默认值（'off'），不算档位变体；这里只数真正的档位变体。
 const variantsNow=kernel.routes().filter(route=>route.reasoning&&route.reasoning!=='off');
 assert.deepEqual(variantsNow.map(route=>route.reasoning).sort(),['high','minimal'],
  `报错时不许留半成品路由（medium 不许出现在 routes() 里）：${JSON.stringify(variantsNow)}`);
 evidence.push(['2 声明表 + 表外档位 medium → 拒绝（不发请求）',{error:rejected}]);

 // 同一个判据在 providersFor 那一层也生效（绕过 createAgent 直接喂一条显式档位路由）
 let directError=null;
 try{
  providersFor([{route:'direct',model:'m-direct',baseURL,apiKeyEnv:'SHEN_TEST_KEY',
   efforts:{off:null,low:'low'},reasoning:'medium'}]);
 }catch(error){directError=error.message;}
 assert.ok(directError,'providersFor 也必须拒绝表外档位');
 assert.match(directError,/可选：off \/ low/,directError);
 evidence.push(['2b providersFor 同一判据（表外档位）',{error:directError}]);

 // ── 证据 3：未声明（null）+ 选了 high → 按名直传 "high" ──────────────────────────
 const three=await turn({sessionId:'e3',entry:undeclared,effort:'high'});
 evidence.push(['3 未声明（null）+ high → 按名直传',three]);
 assert.equal(three.model,'m-undeclared');
 assert.equal(three.reasoning_effort,'high','未声明能力的模型必须按档位名直传');

 // ── 证据 4：默认（没显式选档）→ off，请求体里没有思考字段 ────────────────────────
 const four=await turn({sessionId:'e4',entry:declared,effort:undefined});
 evidence.push(['4 默认 off（有声明表也不主动要档位）',four]);
 assert.equal(Object.hasOwn(four,'reasoning_effort'),false,
  `默认档位不该往请求体里放思考字段：${JSON.stringify(Object.keys(four))}`);
 assert.equal(Object.hasOwn(four,'reasoning'),false,
  `默认档位不该往请求体里放思考字段：${JSON.stringify(Object.keys(four))}`);

 // 未声明 + 默认 → 同样不带思考字段（两边一致）
 const fourB=await turn({sessionId:'e4b',entry:undeclared,effort:''});
 evidence.push(['4b 未声明 + 默认 → 仍不带思考字段',fourB]);
 assert.equal(Object.hasOwn(fourB,'reasoning_effort'),false,JSON.stringify(Object.keys(fourB)));

 // 纯函数判据自检（不依赖内核）
 assert.equal(declaresEffortTable(undefined),false);
 assert.equal(declaresEffortTable(null),false);
 assert.equal(declaresEffortTable({}),false,'{ } = 没有任何一档被声明，等于不知道');
 assert.equal(declaresEffortTable(false),false);
 assert.equal(declaresEffortTable({off:null}),true);

 const dump={fixture:`127.0.0.1（本地 mock，无线上调用）`,requestCount:bodies.length,
  evidence:evidence.map(([label,body])=>[label,body])};
 writeFileSync(join(here,'..','out','r88-fix2-request-bodies.json'),JSON.stringify(dump,null,1),'utf8');
 console.log('=== 请求体证据（原文） ===');
 for(const [label,body] of evidence){
  console.log(`\n--- ${label} ---`);
  console.log(JSON.stringify(body));
 }
 console.log('\nr88-fix2 effort declared-table tests: OK（4 组证据 + 判据自检全过）');
}finally{
 await kernel.close();
 await new Promise(resolve=>server.close(resolve));
}
