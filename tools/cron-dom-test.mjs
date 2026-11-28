import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {createTriggers,parseTriggerSpec,triggerDue} from '../src/triggers.mjs';

const local=(y,m,d,h=0,min=0,s=0)=>new Date(y,m-1,d,h,min,s);
function schedule(spec,hits,misses){
 parseTriggerSpec(spec);
 for(const at of hits)assert.equal(triggerDue({spec},at),at.getTime(),`${spec} should fire: ${at}`);
 for(const at of misses)assert.equal(triggerDue({spec},at),null,`${spec} should not fire: ${at}`);
}

test('01 | 0 9 * * 1 | 星期一 09:00',()=>{
 schedule('0 9 * * 1',[local(2026,11,2,9),local(2026,11,9,9)],
  [local(2026,11,1,9),local(2026,11,3,9),local(2026,11,2,9,1)]);
});
test('02 | 0 9 * * 0 和 0 9 * * 7 | 周日等价',()=>{
 for(const spec of ['0 9 * * 0','0 9 * * 7'])schedule(spec,[local(2026,11,1,9),local(2026,11,8,9)],
  [local(2026,11,2,9),local(2026,11,1,8),local(2026,11,7,9)]);
});
test('03 | 0 0 1 * * | 每月 1 号',()=>{
 schedule('0 0 1 * *',[local(2026,11,1),local(2026,12,1),local(2027,1,1)],
  [local(2026,11,2),local(2026,12,1,0,1)]);
});
test('04 | 0 0 1,15 * * | 每月 1、15 号',()=>{
 schedule('0 0 1,15 * *',[local(2026,11,1),local(2026,11,15)],
  [local(2026,11,2),local(2026,11,14),local(2026,11,16)]);
});
test('05 | 0 0 * * 1-5 | 周一至周五',()=>{
 schedule('0 0 * * 1-5',[2,3,4,5,6].map(d=>local(2026,11,d)),[local(2026,11,1),local(2026,11,7)]);
});
test('06 | 0 0 29 2 * | 仅闰年 2 月 29 日',()=>{
 schedule('0 0 29 2 *',[local(2024,2,29),local(2000,2,29)],
  [local(2024,2,28),local(2024,3,1),local(2025,2,28),local(2025,3,1),local(2025,2,29),local(2100,3,1)]);
});
test('07 | 0 0 31 4 * | 四月无 31 日，不报错',()=>{
 const april=Array.from({length:30},(_,i)=>local(2026,4,i+1));
 schedule('0 0 31 4 *',[],[local(2026,3,31),...april,local(2026,4,31),local(2026,5,31)]);
});
test('08 | 0 9 1 * 1 | 1 号或周一',()=>{
 schedule('0 9 1 * 1',[local(2026,11,1,9),local(2026,11,2,9),local(2027,2,1,9)],
  [local(2026,11,3,9),local(2026,11,2,10)]);
 schedule('0 9 1 11 1',[local(2026,11,1,9),local(2026,11,2,9)],
  [local(2026,12,1,9),local(2026,12,7,9)]);
});
test('09 | */15 9-18 * * * | 每天 09:00–18:45；加 1-5 可限定工作日',()=>{
 const sunday=local(2026,11,1,9),monday=local(2026,11,2,9);
 schedule('*/15 9-18 * * *',[sunday,monday,local(2026,11,2,9,15),local(2026,11,2,9,30),local(2026,11,2,18,45)],
  [local(2026,11,2,8,45),local(2026,11,2,9,14),local(2026,11,2,19)]);
 schedule('*/15 9-18 * * 1-5',[monday],[sunday,local(2026,11,7,18,45)]);
});
test('10 | 0 9 32 * * | 报错指明日字段及越界值',t=>{
 assert.throws(()=>parseTriggerSpec('0 9 32 * *'),error=>{
  t.diagnostic(error.message);
  return /日字段 值 32 越界，允许 1–31/.test(error.message);
 });
});

test('五个字段均支持 *、具体值、范围、列表、通配步进、范围步进',()=>{
 const fields=[
  {pos:0,make:v=>local(2026,11,2,0,v),min:0,first:1,last:5},
  {pos:1,make:v=>local(2026,11,2,v),min:0,first:1,last:5},
  {pos:2,make:v=>local(2026,11,v),min:1,first:2,last:6},
  {pos:3,make:v=>local(2026,v,1),min:1,first:2,last:6},
  {pos:4,make:v=>local(2026,11,1+v),min:0,first:1,last:5},
 ];
 for(const {pos,make,min,first,last} of fields){
  for(const [text,hit,miss] of [
   ['*',[min,first,last],[]],[`${first}`,[first],[min,last]],
   [`${first}-${last}`,[first,first+1,last],[min,last+1]],
   [`${first},${last}`,[first,last],[min,first+1]],
   ['*/2',[min,min+2,min+4],[min+1,min+3]],
   [`${first}-${last}/2`,[first,first+2,last],[min,first+1,last+1]],
  ]){
   const parts=['*','*','*','*','*'];parts[pos]=text;
   schedule(parts.join(' '),hit.map(make),miss.map(make));
  }
 }
 schedule('0,15-45/15 9 * * 1-7/2',[local(2026,11,1,9),local(2026,11,2,9,15),local(2026,11,4,9,30)],
  [local(2026,11,3,9,30),local(2026,11,4,9,20)]);
});
test('标准 cron：日/周前导 *（含 */n）与另一侧字段取 AND，数字全范围仍受限',()=>{
 schedule('0 0 */2 * 1',[local(2026,11,9)],[local(2026,11,2),local(2026,11,3)]);
 schedule('0 0 1-31 * 1',[local(2026,11,3)],[local(2026,11,3,1)]);
});
test('非法分、时、日、月、周；降序、零步长、空列表成员及不支持的写法',()=>{
 for(const [spec,message] of [
  ['60 * * * *',/分字段 值 60 越界/],['0 24 * * *',/时字段 值 24 越界/],
  ['0 0 0 * *',/日字段 值 0 越界/],['0 0 * 1-13 *',/月字段 值 13 越界/],
  ['0 0 * * 0,8',/周字段 值 8 越界/],['0 9-1 * * *',/时字段 范围 9-1 倒序/],
  ['*/0 * * * *',/分字段 步进 0/],['0 0 * */9007199254740992 *',/月字段 步进/],
  ['0 0 15, * *',/日字段 写法无效/],['0 0 * * MON',/周字段 写法无效/],
  ['0 0 * * 7/2',/周字段 步进须用于/],
 ])assert.throws(()=>parseTriggerSpec(spec),message,spec);
});
test('时区：同一 UTC 时刻按子进程服务器本地时间匹配全部日历字段',()=>{
 const url=new URL('../src/triggers.mjs',import.meta.url).href;
 const code=`import {triggerDue} from ${JSON.stringify(url)};
 const at=new Date('2026-11-01T00:30:00Z');
 const specs=['30 8 1 11 0','30 17 31 10 6','30 0 1 11 0','30 8 * 11 *','30 17 * 10 *'];
 console.log(JSON.stringify(specs.map(spec=>triggerDue({spec},at)===at.getTime())));`;
 for(const [TZ,expected] of [
  ['Asia/Shanghai',[true,false,false,true,false]],['America/Los_Angeles',[false,true,false,false,true]],
 ]){
  const result=spawnSync(process.execPath,['--input-type=module','-e',code],{env:{...process.env,TZ},encoding:'utf8'});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),expected,TZ);
 }
});
test('同一分钟多次 tick / 同轮重复行只派活一次；下分钟恢复',t=>{
 const spec='* 9 1 11 1';
 let at=local(2026,11,2,9,0,0),marked=0,dispatched=0;
 const row={id:1,kind:'cron',spec,workspace:'test',goal:'test'};
 t.mock.method(Date,'now',()=>at.getTime());
 const triggers=createTriggers({clock:()=>at,knowledge:{
  listTriggers:()=>[{...row},{...row}],
  markFired:(id,iso)=>{assert.equal(id,1);row.last_fired_at=iso;marked++;},
 },dispatcher:{dispatch:()=>({taskId:++dispatched})},onError:error=>assert.fail(error.message)});
 assert.equal(triggers.tick().length,1);
 at=local(2026,11,2,9,0,59);
 assert.equal(triggerDue(row,at),null);
 assert.equal(triggers.tick().length,0);
 at=local(2026,11,2,9,1,0);
 assert.equal(triggers.tick().length,1);
 assert.equal(marked,2);
 assert.equal(dispatched,2);
});
