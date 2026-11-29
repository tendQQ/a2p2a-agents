import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {queueOutbox,drainOutbox,saveOwner,outboxPath}=await import('../plugins/connector-wechat/store.mjs');

/**
 * 回归：**媒体项必须能从队列里发出去**。
 *
 * 用户实测"微信上发不过来"的根因就在这条链路上：
 *   queueOutbox(media) → drainOutbox → parseOutboxLine
 * 而 parseOutboxLine 原来用 `!text.trim()` 判"不可发" —— 图片/文件本来就没文字，
 * 于是**被当坏行静默丢掉**；返回的对象里也没有 media 字段。
 *
 * 这个测试专门钉住这条路径（原来只测了媒体模块本身，漏了队列这一段，
 * 所以代码看着对、线上就是发不出去）。
 */
const home=mkdtempSync(join(tmpdir(),'shen-outbox-media-'));
saveOwner(home,'wx-owner-9');
const file=join(home,'报表.txt');
writeFileSync(file,'内容','utf8');

// ① 只有媒体、没有文字的项，必须能进队列、也必须能被读出来
queueOutbox(home,{to:'wx-owner-9',media:file,kind:'file',fileName:'报表.txt'});
const first=await drainOutbox(home,async()=>true);
assert.equal(first.items.length,1,`媒体项不能被丢掉（实际读出 ${first.items.length} 条）`);
assert.equal(first.items[0].media,file,'要带出 media 路径');
assert.equal(first.items[0].kind,'file','要带出 kind');
assert.equal(first.items[0].fileName,'报表.txt','要带出文件名');
assert.equal(first.sent,1,'要真的发给发送回调');
console.log('  媒体项（无文字）能进队列、能发出去 ✔');

// ② 发失败要重排，且**重排不许丢 media**（否则失败一次就永远发不出去）
queueOutbox(home,{to:'wx-owner-9',media:file,kind:'image'});
const failed=await drainOutbox(home,async()=>false);
assert.equal(failed.failed,1,'这次应当失败');
const retry=await drainOutbox(home,async()=>true);
assert.equal(retry.items.length,1,'重排后还要能读出来');
assert.equal(retry.items[0].media,file,'**重排不能丢 media**');
assert.equal(retry.items[0].kind,'image','重排不能丢 kind');
console.log('  失败重排仍然保留 media（下次还能发）✔');

// ③ 纯文本老行为不能坏
queueOutbox(home,{to:'wx-owner-9',text:'一句普通的话'});
const text=await drainOutbox(home,async()=>true);
assert.equal(text.items.length,1,'纯文本照旧');
assert.equal(text.items[0].text,'一句普通的话');
assert.equal(text.items[0].media,'','纯文本项的 media 是空的');
assert.equal(text.items[0].kind,'auto');
console.log('  纯文本（老路径）没被改坏 ✔');

// ④ 真正不可发的（没 to、也没文字也没媒体）还是要丢，不能堵住队列
const outbox=outboxPath(home);
writeFileSync(outbox,`${JSON.stringify({to:'',text:''})}\n${JSON.stringify({to:'wx-owner-9',text:'后面这条要能发出去'})}\n`,'utf8');
const mixed=await drainOutbox(home,async()=>true);
assert.equal(mixed.items.length,1,'坏行要丢，好行要留');
assert.equal(mixed.items[0].text,'后面这条要能发出去');
console.log('  不可发的坏行仍然被丢掉（不堵队列）✔');

// ⑤ 空文本 + 无媒体 = 不可发；有媒体 = 可发（这条区分就是本次修的核心）
queueOutbox(home,{to:'wx-owner-9',text:'带文字的图片',media:file,kind:'image'});
const both=await drainOutbox(home,async()=>true);
assert.equal(both.items[0].text,'带文字的图片','图片也可以带一句说明');
assert.equal(both.items[0].media,file);
console.log('  图片带说明文字也对 ✔');

assert.ok(existsSync(outbox),'outbox 文件仍在');
assert.equal(readFileSync(outbox,'utf8').trim(),'','发完应当清空');
console.log('shen outbox-media tests: OK（图片/文件能从队列真正发出去）');
