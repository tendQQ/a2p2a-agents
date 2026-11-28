import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import * as fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {openKnowledge,workspaceNoteSection,workspaceLibraryIndex,LIBRARY_INDEX_LIMIT,LIBRARY_INDEX_MAX_ENTRIES} from '../src/knowledge.mjs';
import {childEnv} from './_test-env.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const home=fs.mkdtempSync(join(tmpdir(),'shen-r13-home-'));
process.env.SHEN_HOME=home;
console.log('SHEN_HOME='+home);console.log('db='+join(home,'brain','knowledge.db'));
const {addModel,useModel,saveKey}=await import('../src/models.mjs');
const captures=[];
const server=createServer(async(req,res)=>{
 let raw='';for await(const c of req)raw+=c;
 const body=JSON.parse(raw);const backend=raw.includes('You are the backend of');
 const lastUser=(body.messages||[]).findLastIndex(m=>m.role==='user');
 const tools=(body.messages||[]).slice(lastUser+1).some(m=>m.role==='tool');
 if(backend&&!tools)captures.push(body);
 res.writeHead(200,{'content-type':'text/event-stream'});
 let delta,finish;
 if(!tools){delta={role:'assistant',tool_calls:[{index:0,id:backend?'bt':'ft',type:'function',function:{name:backend?'finish_task':'task_dispatch',arguments:JSON.stringify(backend?{summary:'资料索引验收完成'}:{workspace:'demo',goal:'验收资料索引'})}}]};finish='tool_calls';}
 else {delta={role:'assistant',content:'验收完成。'};finish='stop';}
 for(const o of [{id:'mock',choices:[{index:0,delta,finish_reason:null}]},{id:'mock',choices:[{index:0,delta:{},finish_reason:finish}],usage:{prompt_tokens:10,completion_tokens:5}}])res.write('data: '+JSON.stringify(o)+'\n\n');
 res.end('data: [DONE]\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const reg=addModel(home,{id:'main',baseURL:`http://127.0.0.1:${server.address().port}/v1`,model:'mock'});
saveKey(home,reg.items[0].apiKeyEnv,'mock-key');useModel(home,'main','frontend');useModel(home,'main','backend');
const k=openKnowledge(home);
const work=join(home,'workspace');fs.mkdirSync(work);k.addWorkspace({id:'demo',name:'验收项目',path:work});k.writeNote(work,'核心必读保持原样。\r\n');
const original=fs.readFileSync(k.notePath(work));
const section=workspaceNoteSection({workspace:{path:work},knowledge:k});assert.equal(section.order,400);
const lib=join(work,'library');
const put=(name,text)=>{fs.mkdirSync(dirname(join(lib,name)),{recursive:true});fs.writeFileSync(join(lib,name),text);};
const systems=body=>body.messages.filter(m=>m.role==='system');
async function cli(label){
 const at=captures.length;
 const result=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(root,'bin/shen.mjs')],{cwd:work,env:childEnv({SHEN_HOME:home,SHEN_NO_WINDOWS_MCP:'1',NO_COLOR:'1'}),windowsHide:true,stdio:['pipe','pipe','pipe']});
  let out='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('CLI timeout '+label));},45000);
  child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);child.on('error',reject);child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});child.stdin.end('请验收资料索引\n/exit\n');
 });
 fs.writeFileSync(join(home,label+'.cli.log'),result.out+'\nSTDERR\n'+result.err);
 assert.equal(result.code,0,result.out+result.err);assert.ok(captures.length>at,'必须捕获真实 CLI 后端请求');
 const body=captures[at];fs.writeFileSync(join(home,label+'.request.json'),JSON.stringify(body,null,2));
 console.log(label+' CLI exit=0，捕获后端请求');
 return {body,json:JSON.stringify(systems(body)),text:systemText(body)};
}
/** system 消息的**正文**（拼起来看，方便做"只多了一段"的差异断言）。 */
function systemText(body){
 return systems(body).map(message=>typeof message.content==='string'
  ?message.content
  :(Array.isArray(message.content)?message.content.map(part=>part.text||'').join(''):'')).join('\n---\n');
}
/** b 相对 a 多了哪一段（最长公共前缀/后缀夹出来的中段），以及 a 少了什么。 */
function insertedBetween(a,b){
 let head=0;
 while(head<a.length&&head<b.length&&a[head]===b[head])head+=1;
 let tail=0;
 while(tail<a.length-head&&tail<b.length-head&&a[a.length-1-tail]===b[b.length-1-tail])tail+=1;
 return {head,tail,inserted:b.slice(head,b.length-tail),removed:a.slice(head,a.length-tail)};
}
try{
 // ★ 自比式（2026-11-14 整改）：不再跟 `knowledge.mjs.orig-r13` 那份**冻结的旧源码快照**比。
 //   旧写法的问题是：它想验的是"加不加 library 目录，system 消息不变"这条**相对**不变量，
 //   却靠"跟 r13 比"来实现 —— 于是任何与 library 无关的提示词改动（例如改造 D 加的那行
 //   输出规则）都会把它打红，B 批的验收就整个失效了（实测红在第 56 行）。
 //   现在三跑：①没有 library 目录 ②目录在但是空的 ③目录里有 3 个 .md，
 //   断言 ① == ②（空目录不产生任何注入），且 ③ 相对 ① 的差异**正好是那段索引**（不多不少）。
 const noLib=await cli('04-no-library');
 assert.equal(workspaceLibraryIndex(work),'','没有 library 目录时索引必须是空串');
 const noLibHash=createHash('sha256').update(noLib.json).digest('hex');
 console.log('验收4a PASS：无 library 目录时索引为空串，system 消息 bytes='+Buffer.byteLength(noLib.json)+'，sha256='+noLibHash);

 fs.mkdirSync(lib,{recursive:true});
 const emptyLib=await cli('04-empty-library');
 assert.equal(JSON.stringify(systems(emptyLib.body)),JSON.stringify(systems(noLib.body)),
  '空的 library 目录不许改变 system 消息（逐字节相同）');
 console.log('验收4b PASS：库目录存在但空 → system 消息与"没有目录"逐字节相同（bytes='+Buffer.byteLength(emptyLib.json)+'）');
 put('design/游戏设计.md','<!-- summary: 世界观、关卡结构、美术方向 -->\n正文哨兵_BODY_DESIGN_ONLY\n');
 put('history/2026-01.md','<!-- summary: 1 月财务流水与对账结论 -->\n正文哨兵_BODY_JAN_ONLY\n');
 put('history/2026-02.md','<!-- summary: 2 月财务流水与对账结论 -->\n正文哨兵_BODY_FEB_ONLY\n');
 const actual=await cli('01-three-summary');
 for(const summary of ['世界观、关卡结构、美术方向','1 月财务流水与对账结论','2 月财务流水与对账结论'])assert.ok(actual.json.includes(summary));
 assert.ok(!actual.json.includes('正文哨兵_BODY_'));assert.ok(actual.json.includes('核心必读保持原样'));
 // ★ 差异必须**正好**是那段索引：多一个字符不行（说明别的地方也被改了），
 //   少一个字符也不行（说明索引没完整进去）。
 const index=workspaceLibraryIndex(work);
 const diff=insertedBetween(noLib.text,actual.text);
 assert.equal(diff.removed,'','除了索引之外，不许有别的东西被改掉/删掉');
 // 差异两端只允许是**换行**（内核装配提示词时会归一化分隔符的空行数量），
 // 中间那一段必须**正好**是这段索引：多一个字符不行、少一个字符也不行。
 const lead=diff.inserted.match(/^\n*/)[0];
 const trail=diff.inserted.match(/\n*$/)[0];
 const middle=diff.inserted.slice(lead.length,diff.inserted.length-trail.length);
 assert.equal(middle,index,
  `有 library 时的 system 消息相对"没有 library"必须只多出这段索引（两端只允许换行）；实际多出的是：${JSON.stringify(diff.inserted.slice(0,400))}`);
 assert.ok(diff.inserted.length-middle.length<=4,
  `索引两侧的换行太多了（前 ${lead.length} / 后 ${trail.length}）：${JSON.stringify(diff.inserted.slice(0,60))}`);
 console.log('验收1 PASS：相对无目录只多出这段索引（前导换行 '+lead.length+' / 结尾换行 '+trail.length+'，索引本体 '
  +index.length+' 字符，合计 '+diff.inserted.length+' 字符），3 个正文哨兵均未进入上下文');
 console.log(workspaceLibraryIndex(work));
 put('fallback.md','# 第一行正文兜底说明\n正文哨兵_BODY_FALLBACK_ONLY');
 const fallback=await cli('02-fallback');assert.ok(fallback.json.includes('第一行正文兜底说明'));assert.ok(!fallback.json.includes('正文哨兵_BODY_'));
 console.log('验收2 PASS：'+workspaceLibraryIndex(work).split('\n').find(l=>l.includes('fallback.md')));
 const fifty=join(home,'fifty');fs.mkdirSync(join(fifty,'library'),{recursive:true});
 for(let i=0;i<50;i++)fs.writeFileSync(join(fifty,'library',String(i).padStart(2,'0')+'.md'),'<!-- summary: x -->\nBODY_FIFTY_ONLY');
 const idx=workspaceLibraryIndex(fifty);assert.equal(idx.split('\n').filter(l=>l.startsWith('  ')).length,40);assert.match(idx,/10 条未列出$/);assert.ok(Buffer.byteLength(idx)<=1200);
 console.log('验收3 PASS：50 文件，列出40，10 条未列出，bytes='+Buffer.byteLength(idx)+'，预算='+LIBRARY_INDEX_LIMIT+'，条目上限='+LIBRARY_INDEX_MAX_ENTRIES);console.log(idx);
 k.db.prepare('UPDATE workspaces SET path=? WHERE id=?').run(fifty,'demo');
 const fiftyPrompt=await cli('03-fifty');assert.ok(fiftyPrompt.json.includes('10 条未列出'));assert.ok(!fiftyPrompt.json.includes('BODY_FIFTY_ONLY'));
 k.db.prepare('UPDATE workspaces SET path=? WHERE id=?').run(work,'demo');
 console.log('验收3 CLI PASS：真实模型请求有截断计数，无50份正文');
 // 独立检验字节预算（中文长说明使字节约束先于条目约束触发）。
 for(let i=0;i<50;i++)fs.writeFileSync(join(fifty,'library',String(i).padStart(2,'0')+'.md'),'<!-- summary: '+('长'.repeat(100))+' -->\nBODY_FIFTY_ONLY');
 const long=workspaceLibraryIndex(fifty);assert.ok(Buffer.byteLength(long)<=1200);assert.ok(long.split('\n').length<42);console.log('附加 PASS：长中文说明触发字节预算，bytes='+Buffer.byteLength(long)+'，'+long.split('\n').at(-1));
 const limitWork=join(home,'limit');k.writeNote(limitWork,'a'.repeat(2000));assert.equal(Buffer.byteLength(k.readNote(limitWork)),2000);
 assert.throws(()=>k.writeNote(limitWork,'a'.repeat(2001)),/2001 > 2000/);assert.equal(k.readNote(limitWork),'a'.repeat(2000));
 assert.throws(()=>k.writeNote(limitWork,'中'.repeat(667)),/2001 > 2000/);
 console.log('验收5 PASS：2000 字节写入成功；2001 ASCII 字节、667 个中文字（2001 字节）拒写；拒写后原文未变');
 const {basicTools}=await import('../src/basic-tools.mjs');
 const tools=basicTools({cwd:work,knowledge:k});
 const text='<!-- summary: 按需读取测试 -->\n仅按需读取的完整资料正文';
 await tools.find(t=>t.name==='write').execute({path:'library/write-test.md',content:text});
 const read=await tools.find(t=>t.name==='read').execute({path:'library/write-test.md'});assert.equal(read.text,text);assert.ok(workspaceLibraryIndex(work).includes('按需读取测试'));
 console.log('附加 PASS：现有 write 写入资料并自动索引；read 按需读取完整正文；零新增工具');
 assert.deepEqual(fs.readFileSync(k.notePath(work)),original);console.log('核心必读文件逐字节未变，order=400；ALL 5 PASS');
}finally{k.close();await new Promise(r=>server.close(r));}
