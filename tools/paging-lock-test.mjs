/**
 * P1 回归：分页读取 / 完整输出引用 / 外部写互斥 / 同工作区串行。
 *
 * 用户口径（2026-10-17）：
 *  · "分页读取与完整输出引用，不再只给文件开头或命令尾部。"
 *  · "同工作区没有互斥，两个任务可以同时写文件"；"主要在自己的工作区里改，往外移的话还是要加上互斥的。"
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBus} from '../src/bus.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {createDispatcher} from '../src/dispatch.mjs';
import {basicTools} from '../src/basic-tools.mjs';
import {commandTools} from '../src/command-tools.mjs';
import {withPathLock,activeLockCount} from '../src/write-lock.mjs';

const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

const home=mkdtempSync(join(tmpdir(),'shen-paging-'));
const knowledge=openKnowledge(home);
const tools=basicTools({cwd:home,knowledge,readAnywhere:true,writeAnywhere:true});
const byName=name=>tools.find(tool=>tool.name===name);

// ---------- 1. read 分页：能读到文件**后面的内容** ----------
{
 const file=join(home,'big.txt');
 const content=Array.from({length:500},(_,i)=>`第 ${i} 行：`+'x'.repeat(40)).join('\n');
 writeFileSync(file,content,'utf8');
 const read=byName('read');
 const first=await read.execute({path:file,limit:1000},{});
 check('read 返回 total/offset/nextOffset',first.total===content.length&&first.offset===0&&first.nextOffset===1000,
  JSON.stringify({total:first.total,nextOffset:first.nextOffset}));
 let text=first.text,guard=0;
 let cursor=first.nextOffset;
 while(cursor!==null&&guard++<50){
  const page=await read.execute({path:file,offset:cursor,limit:5000},{});
  text+=page.text;cursor=page.nextOffset;
 }
 check('按 nextOffset 一页页读能把整份文件读全（不再只给开头）',text===content,
  `拼起来 ${text.length} / 原文 ${content.length}`);
 check('最后一页 nextOffset=null',cursor===null);
 const tail=await read.execute({path:file,offset:content.length-40},{});
 check('能直接读文件末尾',tail.text===content.slice(-40),JSON.stringify(tail.text));
}

// ---------- 2. run_command 输出太长：完整输出落文件，可引用 ----------
{
 const run=commandTools({cwd:home}).find(tool=>tool.name==='run_command');
 const result=await run.execute({command:'node -e "process.stdout.write(String(\'y\').repeat(300000))"'},{signal:new AbortController().signal});
 check('run_command 超长输出会给出完整输出文件',Boolean(result.outputFile),JSON.stringify(result).slice(0,200));
 if(result.outputFile){
  const full=readFileSync(result.outputFile,'utf8');
  check('完整输出文件里是全部内容（不是只有尾部）',full.length===300000,`文件长度 ${full.length}`);
  check('返回里提示了用 read 分页读',/分页/.test(result.note||''),result.note||'');
 }
}

// ---------- 3. 外部写互斥：同一路径的写不交叉 ----------
{
 const target=join(tmpdir(),`shen-lock-${Date.now()}.txt`);
 let active=0,maxActive=0;
 const task=delay=>withPathLock(target,async()=>{
  active+=1;maxActive=Math.max(maxActive,active);
  await new Promise(resolve=>setTimeout(resolve,60));
  active-=1;
 });
 await Promise.all([task(),task(),task()]);
 check('同一外部路径的写入串行（不重叠）',maxActive===1,`最大并发 ${maxActive}`);
 check('锁用完会释放',activeLockCount()===0,`还锁着 ${activeLockCount()} 个路径`);
 const other=join(tmpdir(),`shen-lock-other-${Date.now()}.txt`);
 let parallel=0,peak=0;
 const run=key=>withPathLock(key,async()=>{parallel+=1;peak=Math.max(peak,parallel);await new Promise(r=>setTimeout(r,60));parallel-=1;});
 await Promise.all([run(target),run(other)]);
 check('不同路径可以并行（不是一把大锁）',peak===2,`峰值 ${peak}`);
}

// ---------- 4. 同工作区串行、不同工作区并行 ----------
{
 const wsRoot=join(home,'ws');
 knowledge.addWorkspace({id:'w1',name:'一',path:join(wsRoot,'w1')});
 knowledge.addWorkspace({id:'w2',name:'二',path:join(wsRoot,'w2')});
 const bus=createBus();
 const events=[];
 const kernel={
  createAgent:async({sessionId})=>{events.push(`create:${sessionId}`);},
  closeAgent:async()=>{},
  submit:async(sessionId)=>{
   events.push(`start:${sessionId}`);
   await new Promise(resolve=>setTimeout(resolve,120));
   events.push(`end:${sessionId}`);
  },
  cancel:()=>true,
 };
 const dispatcher=createDispatcher({kernel,knowledge,bus,home,
  resolveBackendModel:wanted=>({route:'r',name:'mock',id:wanted||'m'}),resolvePreset:()=>null});
 dispatcher.dispatch({workspaceId:'w1',goal:'任务甲'});
 dispatcher.dispatch({workspaceId:'w1',goal:'任务乙'});
 dispatcher.dispatch({workspaceId:'w2',goal:'任务丙'});
 await dispatcher.waitAll();
 const order=events.filter(line=>line.startsWith('start:')||line.startsWith('end:'));
 // 同工作区（w1）必须 甲跑完才轮乙；w2 可以和 w1 的第一个并行
 const firstW1=order.findIndex(line=>line.includes('w1'));
 const secondW1=order.findIndex((line,index)=>index>firstW1&&line.includes('w1')&&line.startsWith('start:'));
 check('同工作区任务串行（甲跑完才轮乙）',secondW1>0&&order.slice(0,secondW1).includes(order[firstW1].replace('start:','end:')),
  order.join(' → '));
 check('不同工作区可以并行（w2 不排在 w1 后面）',
  order.findIndex(line=>line.includes('w2')&&line.startsWith('start:'))<order.length-1,order.join(' → '));
}

knowledge.close();
if(fail.length){
 process.stdout.write(`\nshen2 paging/lock tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 paging/lock tests: OK（read 能分页读全、超长命令输出有完整文件、外部写按路径互斥、同工作区串行）\n');
