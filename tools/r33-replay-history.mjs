/**
 * r33 复算：拿**历史 6 条任务**的真实形态，跑 R1 的判定函数，证明「现在会是 done/waiting，而不是 blocked」。
 *
 * 口径：
 *   · 任务状态取 **r32 报告附录 A.3** 里 `finish_task` 那一刻的**回执状态**（done / waiting）——
 *     那就是"活干完"的时刻，之后那次多余的收尾请求才挂掉；
 *   · `result_path` 取**生产库现在的值**（打开方式是 readOnly:true，一个字节都不写）；
 *   · 然后调 dispatch.decideFailureOutcome({current,resultPath})，看它判 append 还是 block。
 *
 * 跑法：node tools/r33-replay-history.mjs "<USER_APPROVED_BRAIN_DB>"
 */
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {decideFailureOutcome,truncatedUsageLine} from '../src/dispatch.mjs';

const dbPath=process.argv[2];
if(!dbPath)throw new Error('请显式传入已获授权且允许读取的脑库文件路径');
// r32 附录 A.3：finish_task 的回执 + 收尾步的失败（这 6 条就是"活干完却标失败"）
const receipts=[
 {id:89,receipt:'done',death:'EMPTY_RESPONSE',steps:48},
 {id:91,receipt:'done',death:'CONTEXT_WINDOW_EXCEEDED',steps:65},
 {id:92,receipt:'waiting',death:'EMPTY_RESPONSE',steps:128},
 {id:93,receipt:'waiting',death:'EMPTY_RESPONSE',steps:127},
 {id:94,receipt:'waiting',death:'EMPTY_RESPONSE×5 + TIMEOUT',steps:103},
 {id:95,receipt:'waiting',death:'EMPTY_RESPONSE',steps:71},
];

console.log(`r33 历史回放（只读）：${dbPath}`);
if(!existsSync(dbPath))throw new Error('库不存在');
const db=new DatabaseSync(dbPath,{readOnly:true});
const rows=new Map();
for(const receipt of receipts){
 const row=db.prepare('SELECT id,status,result_path,missing,note,finished_at,updated_at FROM tasks WHERE id=?').get(receipt.id);
 if(!row){console.log(`  #${receipt.id}  库里没有这条（跳过）`);continue;}
 rows.set(receipt.id,row);
}
db.close();

let rescued=0;
console.log('\n编号 | 库里现在   | finish_task 回执 | result_path | 判定 | 结论');
console.log('-----|-----------|-----------------|-------------|------|------------------------------');
for(const receipt of receipts){
 const row=rows.get(receipt.id);
 if(!row)continue;
 const fileOnDisk=Boolean(row.result_path)&&existsSync(row.result_path);
 const decision=decideFailureOutcome({current:receipt.receipt,resultPath:row.result_path});
 const verdict=decision.action==='append'
  ?`保持 ${decision.status}（错误只进备注，交付不受影响）`
  :`会被改成 blocked`;
 if(decision.action==='append')rescued+=1;
 console.log(`#${receipt.id} | ${row.status} | ${receipt.receipt} | ${fileOnDisk?'文件在':'文件不在'} | ${decision.action} | ${verdict}`);
}
console.log(`\n结论：${rescued}/${receipts.length} 条现在会**保持 done/waiting**，不再被那次收尾请求失败降级成 blocked。`);
console.log('（对照：改前 reportModelFailure 不看状态，一律 updateTask({status:\'blocked\'}) —— 这就是 r32 里那 6 条的成因）');

// #102：真死因是 max-tokens，不是"没调 finish_task"。把新旧两句文案并排贴出来。
const old102='后端没有调用 finish_task：没有交付说明，也没报告结果位置';
const new102='回合被单步输出上限截断（max-tokens）：单步输出预算被思考吃光，正文没写完，收尾工具没来得及调';
console.log('\n#102 文案对照：');
console.log(`  改前 missing：${old102}`);
console.log(`  改后 missing：${new102}`);
console.log(`  改后 note 追加：${truncatedUsageLine({input:762,output:32768,total:88787})}`);
console.log(`  含"输出预算"=${new102.includes('输出预算')}  含"没有调用 finish_task"=${new102.includes('没有调用 finish_task')}`);
