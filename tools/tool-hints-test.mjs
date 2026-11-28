import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {childEnv} from './_test-env.mjs';

/**
 * [SHEN PATCH] 桌面操作的用法提示应当**写在工具自己的说明里**，
 * 不占系统提示的共享前缀（用户口径：前缀里那个位置浪费，一句话放工具说明就够）。
 *
 * 这里直接问真的 MCP 要 tools/list，检查那三处补丁真的进了描述。
 */
 // 共享前缀里不该再有那段长解释
 const {openKnowledge,stablePrompt}=await import('../src/knowledge.mjs');
 const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');
 const knowledge=openKnowledge(mkdtempSync(join(tmpdir(),'pfx-')));
 const prompt=stablePrompt(knowledge);
 assert.ok(!/优先传 hwnd/.test(prompt),'共享前缀里不该再放这段（改到工具说明里了）');
 assert.ok(/Do the work with tools/.test(prompt),'其它规则要还在（工具+边干边说）');
 assert.ok(/dispatch to a backend/.test(prompt),'派单规则要在（代码铁律，不跟人格文件重复）');
 knowledge.close();
 console.log('  共享前缀已清空这段（省 token，且前后端都不用背）');
 console.log('shen tool-hints tests: OK');
const vendor=process.env.SHEN_TEST_DESKTOP_VENDOR;
if(!vendor){
 const worker=readFileSync(join(import.meta.dirname,'../plugins/desktop-win/worker.ps1'),'utf8');
 const type=worker.split('\n').find(line=>line.includes("@{name='desktop_type';description="));
 const focusHint='An explicit HWND must already be foreground.';
 assert.ok(type?.includes(focusHint),'Shipped desktop_type description must keep the focus hint');
 assert.ok(!prompt.toLowerCase().includes(focusHint.toLowerCase()),'Focus hint must not bloat the shared prompt');
 console.log('PASS: shipped desktop-win keeps the focus hint in the tool description; legacy vendor hints require SHEN_TEST_DESKTOP_VENDOR.');
 process.exit(0);
}
const server=detectWindowsMcp({root:vendor,env:{}});
assert.equal(server?.cwd,vendor,'Use only the explicit desktop vendor fixture');

const child=spawn(server.command,server.args,{cwd:server.cwd,env:childEnv({...(server.env||{})}),stdio:['pipe','pipe','ignore'],windowsHide:true});
let buffer='';
const pending=new Map();
child.stdout.on('data',chunk=>{
 buffer+=chunk;let index;
 while((index=buffer.indexOf('\n'))>=0){
  const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
  if(!line)continue;
  let message;try{message=JSON.parse(line);}catch{continue;}
  if(message.id!==undefined&&pending.has(message.id)){pending.get(message.id)(message.result);pending.delete(message.id);}
 }
});
const call=(id,method,params)=>new Promise(resolve=>{
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
 pending.set(id,resolve);
 setTimeout(()=>resolve(null),30000).unref?.();
});

try{
 await call(1,'initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'shen',version:'1'}});
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized',params:{}})+'\n');
 const list=await call(2,'tools/list',{});
 const byName=new Map((list?.tools||[]).map(tool=>[tool.name,tool.description||'']));

 const expect=[
  ['keyboard',/Prefer hwnd \(from desktop_discover\) over windowTitle/,'优先传 hwnd'],
  ['keyboard',/do not set abortOnFocusLoss:false/,'别关守卫'],
  ['mouse_click',/Prefer hwnd \(from desktop_discover\) over windowTitle/,'优先传 hwnd'],
  ['mouse_drag',/Prefer hwnd \(from desktop_discover\) over windowTitle/,'优先传 hwnd'],
  ['desktop_act',/If it is not actually a dialog \(e\.g\. NewTabButton\), do NOT click it/,'误报时别照它的建议点'],
 ];
 for(const [name,pattern,why] of expect){
  const text=byName.get(name);
  assert.ok(text!==undefined,`工具 ${name} 应当存在`);
  assert.ok(pattern.test(text),`${name} 的说明里要有「${why}」`);
 }
 // 补丁要短：只量 [SHEN PATCH] 后面那一句，不该塞大段解释
 for(const name of ['keyboard','mouse_click','mouse_drag']){
  const text=byName.get(name);
  const sentence=(text.match(/\[SHEN PATCH\]([^.]*\.)/)||[])[1]||'';
  assert.ok(sentence.trim().length>0,`${name} 的补丁句子应当存在`);
  assert.ok(sentence.length<200,`${name} 的补丁要一句话（实际 ${sentence.length} 字符）：${sentence.trim()}`);
 }
 console.log('  补丁已进工具说明：keyboard / mouse_click / mouse_drag / desktop_act');


}finally{
 try{child.kill();}catch{}
}
