/**
 * WAL checkpoint 回归测试（改进清单 #5）。
 *
 * 断言的核心不是"close() 没报错"，而是**主 .db 自己就能被单独打开**：
 *   · 写入 N 条 → 只把主 .db 拷到另一个目录（不带 -wal/-shm）→ 打开能读到全部 N 条；
 *   · close() 返回的 checkpoint 结果里 log=0，-wal 被截断/删除（0 帧）；
 *   · 对照组：不调 close()（等于进程被硬切）时，只拷主 .db **读不到**这些行 ——
 *     这就是修复前本机主库的形状（主库 4,096 字节、改动全压在 -wal 里，连表都还没有）。
 */
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,statSync,existsSync,copyFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKnowledge} from '../src/knowledge.mjs';

const size=file=>existsSync(file)?statSync(file).size:0;
/** WAL 帧数：文件头 32 字节，每帧 = 页大小 + 24 字节帧头。 */
const framesOf=(walFile,pageSize)=>size(walFile)<=32?0:Math.round((size(walFile)-32)/(pageSize+24));

/** 只拷主 .db 打开，数 wal-probe-* 有几条（表都不在就算 0 条，并把话说清楚）。 */
function readMainOnlyCopy(fromFile,toDir){
 mkdirSync(toDir,{recursive:true});
 copyFileSync(fromFile,join(toDir,'knowledge.db'));
 assert.ok(!existsSync(join(toDir,'knowledge.db-wal')),'这份拷贝里不该有 -wal');
 const db=new DatabaseSync(join(toDir,'knowledge.db'),{readOnly:true});
 const hasItems=Boolean(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='items'").get().n);
 const rows=hasItems?db.prepare("SELECT title FROM items WHERE kind='skill' AND title LIKE 'wal-probe-%' ORDER BY title").all():[];
 db.close();
 return {rows:rows.map(row=>row.title),hasItems};
}

const dir=mkdtempSync(join(tmpdir(),'shen-wal-'));
const home=join(dir,'home');
const knowledge=openKnowledge(home);
const dbFile=join(home,'brain','knowledge.db');
const walFile=`${dbFile}-wal`;
const pageSize=knowledge.db.prepare('PRAGMA page_size').get().page_size;
const N=25;

for(let i=0;i<N;i++){
 knowledge.skillWrite({name:`wal-probe-${i}`,summary:`第 ${i} 条，用来证明 WAL 里的改动真的搬回主库了`});
}

const beforeMain=size(dbFile),beforeWal=size(walFile),beforeFrames=framesOf(walFile,pageSize);
console.log(`  写入 ${N} 条后：主库 ${beforeMain} 字节 · -wal ${beforeWal} 字节 / ${beforeFrames} 帧`);
assert.ok(beforeFrames>0,`写完应该还有帧压在 -wal 里（实测 ${beforeFrames} 帧）`);

// ── 对照组：不关库，只拷主 .db（= 修复前本机主库的样子：进程被硬切）
const crash=readMainOnlyCopy(dbFile,join(dir,'crash-copy'));
console.log(`  对照（不 checkpoint 只拷主库）：items 表${crash.hasItems?'在':'都不在'}，读到 ${crash.rows.length} 条`);
assert.equal(crash.rows.length,0,'对照组必须读到 0 条：证明改动确实还在 -wal 里，主库是老的');

// ── 修复路径：close() 关库前 checkpoint
const closed=knowledge.close();
console.log(`  close() 返回：${JSON.stringify(closed)}`);
assert.equal(closed.closed,true);
assert.ok(closed.checkpoint,'close() 必须真的跑过 checkpoint');
assert.equal(closed.checkpoint.busy,0,'checkpoint 不能是被占着没做完');
assert.equal(closed.checkpoint.log,0,'checkpoint 之后 -wal 里应该 0 帧');

const afterWal=size(walFile),afterFrames=framesOf(walFile,pageSize);
console.log(`  close() 之后：主库 ${size(dbFile)} 字节 · -wal ${afterWal} 字节 / ${afterFrames} 帧`);
assert.equal(afterFrames,0,`-wal 应该被截断到 0 帧，实测 ${afterFrames} 帧`);
assert.ok(afterWal<=32,`-wal 应该被 TRUNCATE 掉（≤ 32 字节），实测 ${afterWal} 字节`);
assert.ok(size(dbFile)>beforeMain,'数据必须搬进主 .db：主库应该变大');

// ── 验收：只拿主 .db 单独打开，能读到全部 N 条
const alone=readMainOnlyCopy(dbFile,join(dir,'main-only'));
assert.equal(alone.rows.length,N,`只拷主 .db 也应该读到全部 ${N} 条，实测 ${alone.rows.length} 条`);

// 再关一次不能炸（退出路径可能兜底再调一次）
assert.deepEqual(knowledge.close(),{closed:true,alreadyClosed:true});
console.log(`  ✔ 主 .db 单独可读（${alone.rows.length} 条）、-wal 已截断、重复 close 安全`);
console.log('shen knowledge WAL checkpoint tests: OK');
