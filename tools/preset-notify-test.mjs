import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {addModel,useModel,saveKey,resolveModel,loadRegistry,applyKeys} from '../src/models.mjs';
import {addPreset,loadPresets,removePreset,resolvePreset,ensureDefaultPresets} from '../src/presets.mjs';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createKernel} from '../src/runtime.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {commandTools} from '../src/command-tools.mjs';

/**
 * 这一批：
 *  · 预设：用户定义、模型挑；前后端可以不同强度
 *  · 派活之后不要等：纪律写在前端人格里（工具只执行、不说教）
 *  · 做完要回来提醒（叫醒前端）
 */
const home=mkdtempSync(join(tmpdir(),'shen-preset-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen-preset-ws-'));

const seen=[];
const server=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const parsed=JSON.parse(body);seen.push(parsed);
 res.writeHead(200,{'content-type':'text/event-stream'});
 const send=o=>res.write('data: '+JSON.stringify(o)+'\n\n');
 send({id:'p',choices:[{index:0,delta:{role:'assistant',content:'做完了。'},finish_reason:null}]});
 send({id:'p',choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:3}});
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/v1`;

try{
 // ---------- 1. 预设：增删查、默认一套 ----------
 const seeded=ensureDefaultPresets(home);
 assert.ok(seeded.length>=3,'默认要给几种预设');
 assert.equal(resolvePreset(home,'深思').effort,'high');
 addPreset(home,{name:'我的快',note:'小事用',model:'',effort:'off'});
 assert.equal(loadPresets(home).length,seeded.length+1);
 assert.throws(()=>addPreset(home,{name:'我的快'}),/已经有/);
 assert.throws(()=>resolvePreset(home,'不存在'),/没有叫.*预设/);
 removePreset(home,'我的快');
 assert.equal(loadPresets(home).some(item=>item.name==='我的快'),false);

 // ---------- 2. 同模型不同强度：前端/后端互不影响 ----------
 addModel(home,{id:'main',baseURL:url,model:'m1'});
 saveKey(home,resolveModel(home,'main').apiKeyEnv,'sk-preset-12345678');
 useModel(home,'main','frontend');useModel(home,'main','backend');
 applyKeys(home);

 const knowledge=openKnowledge(home);
 const bus=createBus();
 const registry=loadRegistry(home);
 const kernel=await createKernel({models:registry.items,home,persona:stablePrompt(knowledge),onEvent:e=>bus.emit(e)});
 function resolveBackendModel(id){
  const wanted=(id&&registry.items.some(x=>x.id===id))?id:loadRegistry(home).backend;
  const entry=resolveModel(home,wanted)||loadRegistry(home).items[0];
  return {id:entry.id,route:entry.id,name:entry.model,entry};
 }
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,resolveBackendModel,resolvePreset:name=>resolvePreset(home,name)});
 knowledge.addWorkspace({id:'proj',name:'项目',path:wsRoot});

 // 后端用“深思”（high）：请求体要带 reasoning_effort=high
 seen.length=0;
 const deep=dispatcher.dispatch({workspaceId:'proj',goal:'难问题',presetName:'深思'});
 await dispatcher.waitAll();
 assert.equal(deep.effort,'high','派活要按预设取强度');
 assert.equal(deep.preset,'深思');
 assert.ok(seen.some(body=>body.reasoning_effort==='high'),`深思预设必须带 high：${JSON.stringify(seen.map(b=>b.reasoning_effort))}`);

 // 后端用“快”（off）：同一个模型条目，强度不同，请求体跟着变
 seen.length=0;
 const fast=dispatcher.dispatch({workspaceId:'proj',goal:'小事',presetName:'快'});
 await dispatcher.waitAll();
 assert.equal(fast.effort,'off');
 assert.ok(seen.every(body=>body.reasoning_effort!=='high'),`快预设不能按 high 发：${JSON.stringify(seen.map(b=>b.reasoning_effort))}`);
 assert.ok(seen.some(body=>body.reasoning_effort===undefined||body.reasoning_effort===null),
  `快预设（off）应当不带思考强度：${JSON.stringify(seen.map(b=>b.reasoning_effort))}`);

 // 前端仍然用它自己的强度（没被动过）
 const frontAgent=await kernel.createAgent({sessionId:'front',cwd:wsRoot,modelEntry:resolveModel(home,'main'),effort:''});
 assert.equal(frontAgent.agent.options.provider,'main','前端还是走原路由，没被后端预设带跑');

 // ---------- 3. 工具只执行并回结果；"别 sleep/别轮询"写在人格里 ----------
 const [runCommand]=commandTools({cwd:wsRoot});
 const call=(args)=>runCommand.execute(args,{signal:new AbortController().signal});
 const quick=await call({command:'Start-Sleep -Milliseconds 10; Write-Output "ok"'});
 assert.equal(quick.exitCode,0,`普通等待命令要真的执行：${JSON.stringify(quick).slice(0,200)}`);
 assert.ok(!('instruct' in quick),'工具返回不该带说教（纪律在人格里）');
 assert.ok(!/sleep|轮询/.test(runCommand.description),'工具描述只讲怎么用，不讲纪律');
 assert.match(stablePrompt(knowledge),/Never wait, sleep or poll/,'这条纪律要在前端人格里');

 // ---------- 4. 做完回来提醒：闲着就叫醒（忙/闲的分寸见 notify-mode-test）----------
 const front=knowledge.task(deep.taskId);
 // 这个假后端不调 finish_task → 按新口径（2026-10-17）如实标 blocked，不再兜底 done。
 // 这条测试关心"通知能不能叫醒前端"，任务状态是什么不影响。
 assert.equal(front.status,'blocked','没调 finish_task 的任务要如实标 blocked');
 const beforeNotify=seen.length;
 const mode=kernel.notify('front','【后端任务通知】测试');
 assert.equal(mode,'woken','前端闲着要直接叫醒');
 await new Promise(resolve=>setTimeout(resolve,600));
 assert.ok(seen.length>beforeNotify,'叫醒后必须真的多跑一轮');
 assert.match(JSON.stringify(seen[seen.length-1]),/后端任务通知/,'通知要进上下文');

 // 摘要里能看到模型与强度
 assert.match(JSON.stringify(knowledge.taskList({})),/模型/);

 await kernel.close();
 knowledge.close();
 console.log('shen preset/notify tests: OK');
}finally{
 await new Promise(r=>server.close(r));
}
