/**
 * 触发系统**真跑**验收（P0）。人工跑：`node tools/triggers-accept.mjs`
 *
 * 跟 tools/triggers-test.mjs 的分工：
 *   - triggers-test：单测，把 last_fired_at 往回拨，一秒内跑完
 *   - 这个：**真等 70 秒 ×2**，用**真** createDispatcher（不是替身），看 tasks 表里
 *     是不是真的多出整行、goal 里有没有触发标记、下一分钟会不会再来一发。
 *
 * 纪律：一律用临时 SHEN_HOME，绝不碰真实的 ~/.shen2；开跑先打印解析出的 db 路径。
 */
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';
import {createBus} from '../src/bus.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {createTriggers} from '../src/triggers.mjs';
import {DatabaseSync} from 'node:sqlite';

const home=mkdtempSync(join(tmpdir(),'shen-accept-'));
const dbPath=join(home,'brain','knowledge.db');
const wsRoot=join(home,'workspaces','accept');
mkdirSync(wsRoot,{recursive:true});
console.log(`临时 SHEN_HOME：${home}`);
console.log(`实际解析出的 db 路径：${dbPath}`);
console.log(`工作区目录：${wsRoot}`);
console.log('');

const knowledge=openKnowledge(home);
const bus=createBus();
knowledge.addWorkspace({id:'accept',name:'验收工作区',path:wsRoot});

// ── 内核替身：不真的调模型（没密钥），但**createDispatcher 是真的** ──────────
// 这样派活走的仍是生产代码：pickModel → addTask → 串行链 → runTask → 状态机。
const kernel={
 createAgent:async()=>{},
 submit:async()=>{},
 closeAgent:async()=>{},
 hasWebSearch:()=>false,
 notify:()=>'deferred',
};
const dispatcher=createDispatcher({kernel,knowledge,bus,home,
 resolveBackendModel:()=>({id:'stub',route:'stub',name:'stub-model',entry:{id:'stub',model:'stub-model',baseURL:'http://127.0.0.1:1'}}),
 resolvePreset:()=>null,hasWebSearch:false});

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const nowText=()=>new Date().toISOString().slice(11,19);

// 直接读表拿**原始行**（taskList 是给人看的，验收要看原始列）。
// openKnowledge 不导出 db，所以另开一条只读连接（同一个库文件，WAL 模式允许并发读）。
const query=sql=>{const db=new DatabaseSync(dbPath,{readOnly:true});try{return db.prepare(sql).all();}finally{db.close();}};

// ══════════════════════════════════════════════════════════════════════════
// 1) 注册一条 `every 1m`
// ══════════════════════════════════════════════════════════════════════════
const spec='every 1m';
const goalText='巡检：把队列里积压的单子过一遍';
const trigger=knowledge.addTrigger({kind:'cron',spec,goal:goalText,workspace:'accept'});
console.log('=== 1) 注册定时触发器（every 1m）===');
console.log(`调用：knowledge.addTrigger({kind:'cron',spec:'${spec}',goal:'${goalText}',workspace:'accept'})`);
console.log(`SQL：INSERT INTO triggers(kind,spec,goal,workspace,model,enabled,created_at) VALUES('cron','${spec}','${goalText}','accept','',1,<now>)`);
console.log('插入后的行：'+JSON.stringify(query('SELECT * FROM triggers WHERE id='+trigger.id)[0]));

const triggers=createTriggers({knowledge,bus,dispatcher,intervalMs:1000,
 onError:(error,row)=>console.log(`触发器 ${row?.id} 派活失败：${error.message}`)});
triggers.start();
console.log(`t=0（${nowText()}）触发器已启动，tick 每 1 秒一次；等到 70 秒看有没有真派活`);

const t0=Date.now();
for(let step=1;step<=14;step+=1){
 await sleep(5000);
 console.log(`t=${Math.round((Date.now()-t0)/1000)}s  tasks=${query('SELECT COUNT(*) AS n FROM tasks')[0].n}  last_fired_at=${query('SELECT last_fired_at FROM triggers WHERE id='+trigger.id)[0].last_fired_at||'（空）'}`);
}
const waitedA=((Date.now()-t0)/1000).toFixed(1);

// ══════════════════════════════════════════════════════════════════════════
// 2) 第一发验收
// ══════════════════════════════════════════════════════════════════════════
const rowsA=query('SELECT id,workspace,status,origin,goal,created_at FROM tasks ORDER BY id');
console.log('');
console.log(`=== 2) 第一发验收（实际等待 ${waitedA} 秒）===`);
console.log('SQL：SELECT id,workspace,status,origin,goal,created_at FROM tasks ORDER BY id');
console.log(`行数：${rowsA.length}`);
for(const row of rowsA){
 console.log(` #${row.id} status=${row.status} origin=${JSON.stringify(row.origin)}`);
 console.log(`    goal=${JSON.stringify(row.goal)}`);
}
const first=rowsA[0];
console.log('判定：');
console.log(`  tasks 真的多出一行：${rowsA.length===1?'是':'否（'+rowsA.length+' 行）'}`);
console.log(`  原目标原样保留在最前：${first?first.goal.startsWith(goalText):false}`);
console.log(`  goal 带触发标记：${first?/\[由触发器 1（cron：every 1m）于 .+ 自动派发\]/.test(first.goal):false}`);
console.log(`  tasks.origin = trigger:${trigger.id}：${first?first.origin===`trigger:${trigger.id}`:false}`);

// ══════════════════════════════════════════════════════════════════════════
// 3) 再等 70 秒：下一分钟必须**再来一发**（不是重复，也不是一辈子一次）
// ══════════════════════════════════════════════════════════════════════════
console.log('');
console.log(`=== 3) 再等 70 秒（${nowText()}）===`);
console.log('要看两件事：① 这一分钟内不许再多出第二行（同一分钟不重复派活）');
console.log('            ② 过了一分钟必须再多出一行（证明不再是"一辈子只触发一次"）');
const t1=Date.now();
const samples=[];
for(let step=1;step<=14;step+=1){
 await sleep(5000);
 const n=query('SELECT COUNT(*) AS n FROM tasks')[0].n;
 const at=Math.round((Date.now()-t1)/1000);
 samples.push({at,n});
 console.log(`t=${at}s  tasks=${n}  last_fired_at=${query('SELECT last_fired_at FROM triggers WHERE id='+trigger.id)[0].last_fired_at||'（空）'}`);
}
const waitedB=((Date.now()-t1)/1000).toFixed(1);
const rowsB=query('SELECT id,status,origin,goal,created_at FROM tasks ORDER BY id');
const midCounts=[...new Set(samples.filter(row=>row.at<60).map(row=>row.n))];
console.log(`实际等待 ${waitedB} 秒；总行数 ${rowsB.length}`);
console.log(`前 60 秒内的行数取值集合：${JSON.stringify(midCounts)}（只该有 1 个值，且等于第一发之后的 ${rowsA.length}）`);
if(rowsB[1])console.log(`  #${rowsB[1].id} origin=${JSON.stringify(rowsB[1].origin)} goal=${JSON.stringify(rowsB[1].goal)}`);

// ══════════════════════════════════════════════════════════════════════════
// 4) 事件触发：任务 done 时派活
// ══════════════════════════════════════════════════════════════════════════
console.log('');
console.log('=== 4) 事件触发器（任务 done 时自动派活）===');
const eventSpec=JSON.stringify({type:'task',status:'done'});
const eventTrigger=knowledge.addTrigger({kind:'event',spec:eventSpec,goal:'任务完成后的收尾：把结论写进台账',workspace:'accept'});
console.log(`调用：knowledge.addTrigger({kind:'event',spec:'${eventSpec}',goal:'任务完成后的收尾：把结论写进台账',workspace:'accept'})`);
console.log('插入后的行：'+JSON.stringify(query('SELECT * FROM triggers WHERE id='+eventTrigger.id)[0]));
const beforeEvent=query('SELECT COUNT(*) AS n FROM tasks')[0].n;
const manual=knowledge.addTask({workspace:'accept',goal:'一个普通任务（下面手动标 done）'});
console.log(`手动建一个任务 #${manual.id}，然后标 done 并 emit 事件`);
knowledge.updateTask(manual.id,{status:'done',note:'做完了'});
bus.emit({type:'task',taskId:manual.id,status:'done',workspace:'accept'});
await sleep(1200);   // 让派活的串行链跑一步
const afterEvent=query('SELECT COUNT(*) AS n FROM tasks')[0].n;
const eventRows=query(`SELECT id,status,origin,goal FROM tasks WHERE id>${beforeEvent+1} ORDER BY id`);
console.log(`事件前 tasks=${beforeEvent}，标 done 后 tasks=${afterEvent}`);
for(const row of eventRows)console.log(`  触发器派出的 #${row.id} origin=${JSON.stringify(row.origin)} goal=${JSON.stringify(row.goal)}`);
console.log(`判定：done 事件真的多派了一行：${afterEvent===beforeEvent+2?'是':'否'}`);
console.log(`判定：事件派出的行带 origin=trigger:${eventTrigger.id}：${eventRows.some(row=>row.origin===`trigger:${eventTrigger.id}`)}`);

triggers.stop();
console.log('');
console.log('=== 收尾 ===');
console.log(`触发器最后一行：${JSON.stringify(query('SELECT id,kind,spec,last_fired_at FROM triggers ORDER BY id').at(-1))}`);
console.log(`临时目录（用完即删）：${home}`);
knowledge.close();
rmSync(home,{recursive:true,force:true});
console.log('triggers 真跑验收结束');
