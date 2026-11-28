/**
 * 设置界面 · 插件页 的回归测试。
 *
 * 用户口径：「插件给我改成和设置一样——设置里面加一个插件页面，插件可以选择开和关」。
 *
 * 验收点：
 *   1. 主菜单里有「插件」这一项，并报出"几个已开"
 *   2. 插件页列出**全部**插件：● 已开 / ○ 已关，带工具数、命令数、detail
 *   3. 选一个已关的 → 调 enable(id, true)；选一个已开的 → 调 enable(id, false)
 *   4. 开关失败 → 如实打 ✖（不许吞）
 *   5. 名单来自注入的 pluginsApi（= hostRef.list()，与 /plugins 同一份真相）——没有注入时如实说读不到
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge} from '../src/knowledge.mjs';
import {runSettings} from '../src/settings.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-settings-plugins-'));
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'m',backend:'m',
 items:[{id:'m',model:'m',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY',contextWindow:8192}]}),'utf8');
const knowledge=openKnowledge(home);
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

/** 非交互 io：脚本喂编号，输出全记下（非 TTY 时整帧由 io.print 打）。 */
function scriptedIo(answers){
 return {
  isTTY:false,out:[],answers:[...answers],
  print(text){this.out.push(String(text));},
  async readLine(){return this.answers.shift()??'';},
  async beat(){},
  prompt(){},suspend(){},restore(){},
 };
}
const rows=[
 {id:'mcp-desktop',name:'内置 Windows 桌面操控',state:'ready',detail:'',tools:32,commands:0,kinds:['mcp']},
 {id:'tools-browser',name:'浏览器操控',state:'disabled',detail:'',tools:3,commands:0,kinds:['tools']},
 {id:'broken-one',name:'坏掉的插件',state:'broken',detail:'装配失败：x',tools:0,commands:0,kinds:['tools']},
];
const calls=[];
const pluginsApi={
 list:()=>rows.map(row=>({...row})),
 enable:async(id,on)=>{
  calls.push({id,on});
  if(id==='broken-one')throw new Error('装配失败：x');
  const row=rows.find(item=>item.id===id);
  row.state=on?'ready':'disabled';
  return row.state;
 },
};
const run=io=>runSettings({home,io,knowledge,wechat:{status:()=>({accountId:'未登录',channel:false,up:false})},
 pluginsApi,probe:async()=>({ok:true}),onModelChange:async()=>{}});

// ① 主菜单里有「插件」，并报"几个已开"（rows 里 ready 的有 1 个）
{
 const io=scriptedIo(['']);
 await run(io);
 const text=io.out.join('\n');
 check('主菜单有「插件」这一项',/插件/.test(text));
 check('主菜单报出"几个已开"',/1 个已开/.test(text),text.slice(0,500));
}

// ② 插件页列出全部插件与开关状态（插件页里：1..3 = 插件，4 = 返回）
{
 const io=scriptedIo(['5','4','']);   // 5=插件（微信是 4）；4=返回；空=退出主菜单
 await run(io);
 const text=io.out.join('\n');
 check('插件页列出已开的（●）',/●\s*mcp-desktop/.test(text),text.slice(0,600));
 check('插件页列出已关的（○）',/○\s*tools-browser/.test(text),text.slice(0,600));
 check('broken 的显示"坏了"，不许说成"已关"',/broken-one[^\n]*坏/.test(text)&&/broken-one[^\n]*装配失败/.test(text),text.slice(0,700));
 check('插件页带工具数',/32 个工具/.test(text)&&/3 个工具/.test(text));
}

// ③ 选已关的 → enable(id,true)
{
 calls.length=0;
 const io=scriptedIo(['5','2','4','']);   // 插件页里第 2 项 = tools-browser；4 = 返回
 await run(io);
 const text=io.out.join('\n');
 check('选已关的 → 调用 enable(id,true)',calls.some(call=>call.id==='tools-browser'&&call.on===true),JSON.stringify(calls));
 check('开关成功有回执（含新会话提示）',/✔ 已开 tools-browser/.test(text)&&/新会话/.test(text),text.slice(-300));
}

// ④ 选已开的 → enable(id,false)
{
 calls.length=0;
 const io=scriptedIo(['5','1','4','']);   // 第 1 项 = mcp-desktop（已开）；4 = 返回
 await run(io);
 check('选已开的 → 调用 enable(id,false)',calls.some(call=>call.id==='mcp-desktop'&&call.on===false),JSON.stringify(calls));
}

// ⑤ 失败如实报
{
 calls.length=0;
 const io=scriptedIo(['5','3','4','']);   // 第 3 项 = broken-one；4 = 返回
 await run(io);
 const text=io.out.join('\n');
 check('开关失败 → 打 ✖ 并带原因',/✖ 装配失败/.test(text),text.slice(-300));
}

// ⑥ 没注入 pluginsApi → 如实说读不到（不许假装列出空名单）
{
 const io=scriptedIo(['5','4','']);
 await runSettings({home,io,knowledge,wechat:{status:()=>({accountId:'',channel:false,up:false})},
  probe:async()=>({ok:true}),onModelChange:async()=>{}});
 const text=io.out.join('\n');
 check('没注入名单时如实说读不到',/读不到插件名单/.test(text),text.slice(-300));
}

knowledge.close();
if(fail.length){
 process.stdout.write(`\nshen2 settings-plugins tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 settings-plugins tests: OK（设置里能看全部插件、能开能关、失败如实报）\n');
