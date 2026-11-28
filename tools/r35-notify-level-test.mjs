/**
 * r35 单测：派活那一刻就把**通知等级**定死。
 *
 * 用户口径（任务书 r35）：「每次都要我去问，有没有发给我？」
 *   · 人派的活（byPerson / origin='person'）→ 默认 urgent：后端一结束就唤醒前端转述
 *   · 触发器派出去的（origin='trigger:<id>'）→ 必须留在 normal：别半夜炸用户
 *   · 显式传 notify 就按显式的那一档来，非法值当场抛（不许静默退回默认）
 *   · 落库写 **notify_level**（notify_override 只留给人工强制改口，watchdog 两列都读）
 *
 * 全程替身内核，不联网、不睡觉等真模型。
 */
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createDispatcher,defaultNotifyLevel,resolveNotifyLevel,NOTIFY_LEVELS} from '../src/dispatch.mjs';
import {workspaceTools} from '../src/workspace-tools.mjs';

const home=mkdtempSync(join(tmpdir(),'shen-r35-'));
console.log(`临时 SHEN_HOME：${home}`);
const knowledge=openKnowledge(home);
knowledge.addWorkspace({id:'w1',name:'一',path:join(home,'w1')});
const bus=createBus();
const kernel={
 createAgent:async()=>{},
 closeAgent:async()=>{},
 submit:async()=>{},          // 后端"跑"完什么都不做 → 走"没调 finish_task"那条，不影响等级断言
 cancel:()=>true,
};
const dispatcher=createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});

const fail=[];
const check=async(name,fn)=>{
 try{await fn();console.log(`  ✔ ${name}`);}
 catch(error){fail.push(`${name}: ${error.message}`);console.log(`  ✘ ${name}\n     ${error.message}`);}
};

// ── ① 纯函数：默认值与显式覆盖 ────────────────────────────────────────────
await check('三档词不变：silent / normal / urgent',()=>{
 assert.deepEqual(NOTIFY_LEVELS,['silent','normal','urgent']);
});
await check('人派（byPerson）默认 urgent',()=>{
 assert.equal(defaultNotifyLevel({byPerson:true}),'urgent');
});
await check("origin='person' 也默认 urgent（byPerson 没传的两条路要一致）",()=>{
 assert.equal(defaultNotifyLevel({origin:'person'}),'urgent');
});
await check("触发器（origin='trigger:1'）默认 normal",()=>{
 assert.equal(defaultNotifyLevel({origin:'trigger:1'}),'normal');
});
await check('触发器的活即使带了 byPerson 也还是 normal（触发器优先，绝不半夜叫人）',()=>{
 assert.equal(defaultNotifyLevel({origin:'trigger:1',byPerson:true}),'normal');
});
await check('来历不明（既没 origin 也没 byPerson）默认 normal —— 说不清谁派的就不许吵人',()=>{
 assert.equal(defaultNotifyLevel({}),'normal');
});
await check('显式 silent / normal / urgent 都原样生效',()=>{
 for(const level of NOTIFY_LEVELS)assert.equal(resolveNotifyLevel({notify:level,byPerson:true}),level);
});
await check('显式值大小写/空格容错（URGENT → urgent）',()=>{
 assert.equal(resolveNotifyLevel({notify:' URGENT '}),'urgent');
});
await check('非法等级当场抛（不许静默退回默认值）',()=>{
 assert.throws(()=>resolveNotifyLevel({notify:'loud',byPerson:true}),/silent \/ normal \/ urgent/);
});

// ── ② 真 dispatcher：等级要**落进库**，不只是返回值好看 ────────────────────
const cases=[
 {goal:'人派的活（默认）',args:{byPerson:true},level:'urgent',origin:'person'},
 {goal:'触发器派的活',args:{origin:'trigger:1'},level:'normal',origin:'trigger:1'},
 {goal:'显式 silent',args:{byPerson:true,notify:'silent'},level:'silent',origin:'person'},
 {goal:'显式 normal（人派但不想吵）',args:{byPerson:true,notify:'normal'},level:'normal',origin:'person'},
 {goal:'程序化派活（来历不明）',args:{},level:'normal',origin:''},
];
const dispatched=[];
for(const row of cases){
 const result=dispatcher.dispatch({workspaceId:'w1',goal:row.goal,...row.args});
 dispatched.push({...row,result});
}
for(const row of dispatched){
 await check(`dispatch「${row.goal}」→ 库里 notify_level=${row.level}`,()=>{
  const task=knowledge.task(row.result.taskId);
  assert.equal(task.notify_level,row.level,`实际 notify_level=${JSON.stringify(task.notify_level)}`);
  assert.equal(task.notify_override,'','不许碰 notify_override（那是人工强制改口的列）');
  assert.equal(task.origin,row.origin,`实际 origin=${JSON.stringify(task.origin)}`);
  assert.equal(row.result.notify,row.level,'返回值里的 notify 要和库里一致');
 });
}
await check('非法等级：任务根本没落库（不留半条假任务）',()=>{
 const before=knowledge.listTasks({workspace:'w1'}).length;
 assert.throws(()=>dispatcher.dispatch({workspaceId:'w1',goal:'等级写错',byPerson:true,notify:'loud'}),/silent \/ normal \/ urgent/);
 assert.equal(knowledge.listTasks({workspace:'w1'}).length,before,'抛错之后不该多出一条任务');
});

// ── ③ 工具那一层：task_dispatch 的 notify 参数真的往下传 ──────────────────
const tools=workspaceTools({knowledge,dispatcher,workspacesRoot:home});
const taskDispatch=tools.find(row=>row.name==='task_dispatch');
await check('task_dispatch 的 schema 里声明了 notify（三档枚举，非必填）',()=>{
 const prop=taskDispatch.parameters.properties.notify;
 assert.ok(prop,'schema 里没有 notify 参数');
 assert.deepEqual(prop.enum,['silent','normal','urgent']);
 assert.ok(!taskDispatch.parameters.required.includes('notify'),'notify 必须可选');
});
await check('前端调 task_dispatch 不传 notify → 人派的活落 urgent',async()=>{
 const out=await taskDispatch.execute({workspace:'w1',goal:'工具派活（默认）'});
 assert.equal(out.notify,'urgent');
 assert.equal(knowledge.task(out.taskId).notify_level,'urgent');
 assert.equal(knowledge.task(out.taskId).origin,'person');
});
await check('前端调 task_dispatch 传 notify=silent → 落 silent',async()=>{
 const out=await taskDispatch.execute({workspace:'w1',goal:'工具派活（silent）',notify:'silent'});
 assert.equal(out.notify,'silent');
 assert.equal(knowledge.task(out.taskId).notify_level,'silent');
});

// ── ④ setNotificationLevel 的两列语义没被改坏 ─────────────────────────────
await check('setNotificationLevel 默认写 notify_level，override:true 才写 notify_override',()=>{
 const id=dispatched[0].result.taskId;
 knowledge.setNotificationLevel(id,'normal');
 assert.equal(knowledge.task(id).notify_level,'normal');
 assert.equal(knowledge.task(id).notify_override,'');
 knowledge.setNotificationLevel(id,'silent',{override:true});
 assert.equal(knowledge.task(id).notify_level,'normal','override 不该改写 notify_level');
 assert.equal(knowledge.task(id).notify_override,'silent');
 // watchdog 的取值顺序：override || level || 'normal'（它一个字都没改）
 const task=knowledge.task(id);
 assert.equal(task.notify_override||task.notify_level||'normal','silent');
});

// ── ⑤ 默认等级不挡活：队照样跑完（等级只决定叫不叫醒，不影响干活）──────────
await check('派出去的活全部跑完（等级不影响执行）',async()=>{
 await dispatcher.waitAll();
 const rows=knowledge.listTasks({workspace:'w1'}).filter(row=>row.status==='running'||row.status==='pending');
 assert.equal(rows.length,0,`还有没跑完的：${rows.map(row=>`#${row.id} ${row.status}`).join('、')}`);
});

knowledge.close();
if(fail.length){
 console.log(`\nshen2 r35 notify-level tests: FAILED（${fail.length}）`);
 for(const row of fail)console.log('  · '+row);
 process.exit(1);
}
console.log('\nshen2 r35 notify-level tests: OK（人派=urgent、触发器=normal、显式覆盖照办、落 notify_level）');
