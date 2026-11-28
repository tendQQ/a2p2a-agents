import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync,readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

process.env.SHEN_LANG='en';
const {commandTools,irreversibleReason}=await import('../src/command-tools.mjs');
const {basicTools}=await import('../src/basic-tools.mjs');
const {openKnowledge}=await import('../src/knowledge.mjs');
const home=mkdtempSync(join(tmpdir(),'shen-guard-'));
const workspace=mkdtempSync(join(tmpdir(),'shen-guard-ws-'));
const knowledge=openKnowledge(home);
const [read,write] = basicTools({cwd:workspace,knowledge});
const [runCommand] = commandTools({cwd:workspace});
const call=(tool,args)=>tool.execute(args,{signal:new AbortController().signal});

// 1. 不可逆命令识别
assert.ok(irreversibleReason('rm -rf build'),'rm -rf 必须识别');
assert.ok(irreversibleReason('git push --force origin main'),'强推必须识别');
assert.ok(irreversibleReason('npm publish'),'发布必须识别');
assert.equal(irreversibleReason('node --version'),'','普通命令不应误判');

// 2. 未确认时必须拦住，并且真的没有执行（目录仍在）
const victim=join(workspace,'victim-dir');
mkdirSync(victim,{recursive:true});
writeFileSync(join(victim,'a.txt'),'不要删我');
const destructive=process.platform==='win32'
 ? `Remove-Item -Recurse -Force "${victim}"`
 : `rm -rf "${victim}"`;
const blocked=await call(runCommand,{command:destructive});
assert.equal(blocked.blocked,true,'不可逆操作未确认时必须拦住');
const expectedReason=process.platform==='win32'?'recursive deletion':'delete files or directories';
assert.equal(blocked.instruct,`Explain this command (${expectedReason}) and its impact to the user first. Only retry with confirmed=true after they agree.`);
assert.ok(existsSync(victim),'被拦下的删除绝不能真的执行');

// 3. 确认后才执行；不弹窗，靠文字确认
const removed=await call(runCommand,{command:destructive,confirmed:true});
assert.equal(removed.blocked,undefined);
assert.equal(removed.exitCode,0,`确认后应当真的执行：${removed.output}`);
assert.ok(!existsSync(victim),'确认后目录应当被删除');

// 4. 普通命令直接跑，不要求确认
const echo=await call(runCommand,{command:'node -e "console.log(123+456)"'});
assert.equal(echo.exitCode,0);
assert.match(echo.output,/579/,'普通命令必须直接执行并回传输出');

// 5. 输出上限：截断要标记，而且**完整输出要能引用**（用户口径 2026-10-17：不许只给尾部）
const big=await call(runCommand,{command:'node -e "for(let i=0;i<6000;i++)console.log(\'x\'.repeat(60))"'});
assert.match(big.note,/^Output was truncated to the last \d+ characters \(of \d+ total\);/,'超过上限必须截断并标记');
assert.ok(big.outputFile,`超长输出必须给出完整输出文件，实际 ${JSON.stringify(Object.keys(big))}`);
const {readFileSync:readFull}=await import('node:fs');
const fullText=readFull(big.outputFile,'utf8');
assert.ok(fullText.length>200_000,`完整输出文件里要是全部内容，实际 ${fullText.length} 字符`);

// 6. 工作区越界必须拒绝
await assert.rejects(()=>call(read,{path:'../../etc/passwd'}),/^Error: Path is outside the allowed roots:/);
await assert.rejects(()=>call(read,{path:'C:/Windows/win.ini'}),/^Error: Path is outside the allowed roots:/);

// 7. 写入留快照（可回滚），并且内容正确
writeFileSync(join(workspace,'keep.txt'),'旧内容');
const written=await call(write,{path:'keep.txt',content:'新内容'});
assert.equal(readFileSync(join(workspace,'keep.txt'),'utf8'),'新内容');
assert.ok(written.backup&&existsSync(written.backup),'覆盖前必须留快照');
assert.equal(readFileSync(written.backup,'utf8'),'旧内容','快照必须是旧内容');
assert.ok(readdirSync(workspace).some(f=>f.endsWith('.backup')));

// 8. 脑库记忆：写入、检索、进入稳定前缀
const {stablePrompt}=await import('../src/knowledge.mjs');
knowledge.remember({title:'语气偏好',summary:'先给结论'});
assert.ok(knowledge.search('语气').length>=1);
assert.match(stablePrompt(knowledge),/先给结论/);
assert.throws(()=>knowledge.remember({title:'',summary:''}),{message:'A memory needs a title and summary.'});

knowledge.close();
console.log('shen guard tests: OK');
