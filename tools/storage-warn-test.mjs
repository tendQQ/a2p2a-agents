/**
 * 坏 JSON 不许再"静默变成没配"：读坏一份配置要**喊一次**，但仍然按默认值继续。
 *
 * 为什么单独一条（改进清单「收尾修复」③）：
 *   `src/storage.mjs` 的 `readJson` 原来读坏就 `catch{return fallback}` —— 对
 *   `credentials.json` 来说是"看起来没配密钥"，对 `wechat.json` 来说是"还没登录"，
 *   日志里一个字节都没有，用户只能猜。行为（回落）是对的，缺的是**说得出口**。
 *
 * 断言：
 *   ① 坏 JSON → 回落成 {}，且 stderr 有一条含**路径**的警告；
 *   ② 同一条消息只喊一次（再读同一个文件静默）——不然一次启动被读十几遍就成刷屏；
 *   ③ 换个坏文件还会喊（去重是按文件的，不是"这辈子只喊一次"）；
 *   ④ 正常文件 / 带 BOM 的正常文件 / 不存在的文件 → 一条警告都不产生；
 *   ⑤ 警告里**不许出现文件内容**（凭据文件里装的是密钥）。
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {readJson}=await import('../src/storage.mjs');
const {loadKeys}=await import('../src/models.mjs');

const dir=mkdtempSync(join(tmpdir(),'shen2-json-warn-'));

/** 把 process.stderr.write 抓住（只在这条测试里，跑完还原）。 */
const captured=[];
const original=process.stderr.write;
process.stderr.write=(chunk)=>{
 captured.push(String(chunk));
 return true;
};
function take(){
 const rows=captured.slice();
 captured.length=0;
 return rows.join('');
}

try{
 // —— ① 坏 JSON：回落到 {} 且喊一次 ——
 const broken=join(dir,'credentials.json');
 writeFileSync(broken,'{"keys": {"SHEN_API_KEY": "sk-should-not-leak"');
 const value=readJson(broken,{});
 assert.deepEqual(value,{},'坏 JSON 必须回落到兜底值（控制流不变）');
 const first=take();
 assert.match(first,/JSON 读不出来/,`stderr 必须有一条警告，实际：${JSON.stringify(first)}`);
 assert.ok(first.includes(broken),`警告里必须有文件路径，实际：${JSON.stringify(first)}`);
 assert.match(first,/JSON|Unexpected|position|end of/i,`警告里要有解析错误摘要，实际：${JSON.stringify(first)}`);
 assert.ok(!first.includes('sk-should-not-leak'),`警告里**不许**出现文件内容（里面有密钥）：${JSON.stringify(first)}`);

 // —— ② 同一个文件再读三次：不再喊（防刷屏）——
 for(let i=0;i<3;i++)readJson(broken,{});
 const repeat=take();
 assert.equal(repeat,'',`同一个坏文件只该喊一次，第二次开始必须安静，实际：${JSON.stringify(repeat)}`);

 // —— ③ 另一个坏文件：还要喊（去重是按文件的）——
 const broken2=join(dir,'models.json');
 writeFileSync(broken2,'not json at all');
 assert.deepEqual(readJson(broken2,null),null,'兜底值要原样返回（这里故意用 null）');
 const second=take();
 assert.ok(second.includes(broken2),`换了文件要重新喊一次，实际：${JSON.stringify(second)}`);

 // —— ④ 正常文件 / BOM / 不存在 → 零警告 ——
 const good=join(dir,'good.json');
 writeFileSync(good,'{"a":1}');
 assert.deepEqual(readJson(good,{}),{a:1});
 const bom=join(dir,'bom.json');
 writeFileSync(bom,'\uFEFF{"b":2}');
 assert.deepEqual(readJson(bom,{}),{b:2},'带 BOM 的正常文件必须照旧剥掉 BOM 读出来');
 assert.deepEqual(readJson(join(dir,'missing.json'),{d:1}),{d:1},'不存在的文件照旧给兜底值');
 const quiet=take();
 assert.equal(quiet,'',`正常文件 / BOM / 不存在的文件都不许产生警告，实际：${JSON.stringify(quiet)}`);

 // —— ⑤ 真用户路径：凭据文件坏了，`loadKeys` 看得见（而不是"没配密钥"）——
 const home=mkdtempSync(join(tmpdir(),'shen2-json-warn-home-'));
 writeFileSync(join(home,'credentials.json'),'{oops');
 assert.deepEqual(loadKeys(home),{},'坏凭据文件照样回落成"没有密钥"（行为不变）');
 const viaLoader=take();
 assert.match(viaLoader,/credentials\.json/,`通过 loadKeys 读坏凭据也要喊出来，实际：${JSON.stringify(viaLoader)}`);

 console.log('shen2 json warning test: OK（坏文件喊一次、正常文件不吭声、内容不外泄）');
}finally{
 process.stderr.write=original;
}
