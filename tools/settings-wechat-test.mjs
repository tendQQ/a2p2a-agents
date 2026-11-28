/**
 * 设置界面 · 微信页 的回归测试。
 *
 * 用户报的问题（他贴的真实屏幕）：
 *   插件（connector-wechat）默认是关的，进 `/settings → 微信` 只看到一句
 *   "✖ 微信插件没起来：shen2 plugins show … shen2 plugins enable …"，可菜单里照样摆着
 *   "扫码登录 / 打开通道 / 退出登录" —— 那几项**必然失败**，等于把人赶出去敲命令。
 *   用户口径：一切操作都要能在界面里做完。
 *
 * 菜单结构（settings.mjs 主菜单）：1 接口与密钥 · 2 前端模型 · 3 思考预设 · 4 微信 · 5 退出设置
 * 非 TTY 时 chooseFromList 走"输编号"那条路，所以这里能用脚本喂编号驱动整个界面。
 *
 * 验收点：
 *   1. 插件没起 → 菜单给"**启用微信插件**"，且不摆注定失败的项
 *   2. 选它 → 真的调用了启用，并给出"已启用"回执
 *   3. 启用后**同一次菜单循环里**就变成正常的扫码/开关项（不重启、不退出界面）
 *   4. 插件已起 → 正常项，且没有多余的"启用"
 *   5. 主菜单"微信"那行的提示：插件没开时说"插件没开"，而不是含糊的"未登录"
 */
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge} from '../src/knowledge.mjs';
import {runSettings} from '../src/settings.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-settings-wechat-'));
writeFileSync(join(home,'models.json'),JSON.stringify({version:1,frontend:'m',backend:'m',
 items:[{id:'m',model:'m',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'SHEN_API_KEY',contextWindow:8192}]}),'utf8');
const knowledge=openKnowledge(home);
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}

/** 非交互 io：脚本喂编号，输出全记下来（非 TTY 时整帧是 io.print 打的）。 */
function scriptedIo(answers){
 return {
  isTTY:false,out:[],answers:[...answers],
  print(text){this.out.push(String(text));},
  async readLine(){return this.answers.shift()??'';},
  async beat(){},
  prompt(){},suspend(){},restore(){},
 };
}
const run=io=>runSettings({home,io,knowledge,wechat:io.wechat,probe:async()=>({ok:true}),onModelChange:async()=>{}});

// ── ① 插件没起 ──────────────────────────────────────────────────────────────
{
 let enabled=0;
 const io=scriptedIo(['4','2','6','']);      // 4=微信 → 2=启用微信插件 → 6=返回 → 空=退出
 Object.assign(io,{wechat:{
  pluginUp:()=>enabled>0,
  enablePlugin:async()=>{enabled+=1;return 'ready';},
  status:()=>({accountId:enabled?'已登录':'未登录',channel:false,up:enabled>0,detail:'（还没有微信通道插件）'}),
  login:async()=>{throw new Error('不该走到扫码');},
  on:async()=>{},off:async()=>{},logout:async()=>{},
 }});
 await run(io);
 const text=io.out.join('\n');
 const before=text.split('微信插件已启用')[0]||'';
 const after=text.split('微信插件已启用')[1]||'';
 check('插件没起时给出"启用微信插件"',/启用微信插件/.test(before));
 check('插件没起时**不摆**"扫码登录"',!/扫码登录/.test(before),before.slice(0,300));
 check('插件没起时**不摆**"打开通道/退出登录"',!/打开通道/.test(before)&&!/退出登录/.test(before));
 check('当前状态行说明白了：插件没启用',/微信插件没启用/.test(before));
 check('选它 → 真的调用了启用',enabled===1,`enabled=${enabled}`);
 check('选它 → 有"已启用"回执',/微信插件已启用/.test(text));
 check('启用后同一次菜单里出现"扫码登录"（不用重启/退出）',/扫码登录/.test(after),after.slice(0,300));
}

// ── ② 插件已起 ──────────────────────────────────────────────────────────────
{
 const io=scriptedIo(['4','6','']);
 Object.assign(io,{wechat:{
  pluginUp:()=>true,
  enablePlugin:async()=>{throw new Error('不该被调用');},
  status:()=>({accountId:'已登录',channel:true,up:true,detail:'通道就绪'}),
  login:async()=>{},on:async()=>{},off:async()=>{},logout:async()=>{},
 }});
 await run(io);
 const text=io.out.join('\n');
 check('插件已起时正常项都在',/扫码登录/.test(text)&&/打开通道/.test(text)&&/关闭通道/.test(text)&&/退出登录/.test(text));
 check('插件已起时**没有**"启用微信插件"这个多余项',!/启用微信插件/.test(text));
 check('状态行显示"登录：已登录 · 通道：开着"',/登录：已登录/.test(text)&&/通道：开着/.test(text),text.slice(0,300));
}

// ── ③ 主菜单提示 ───────────────────────────────────────────────────────────
{
 const io=scriptedIo(['']);
 Object.assign(io,{wechat:{
  pluginUp:()=>false,enablePlugin:async()=>'ready',
  status:()=>({accountId:'未登录',channel:false,up:false,detail:'（还没有微信通道插件）'}),
  login:async()=>{},on:async()=>{},off:async()=>{},logout:async()=>{},
 }});
 await run(io);
 const text=io.out.join('\n');
 check('主菜单微信那行说"插件没开"（不是含糊的"未登录"）',/插件没开/.test(text),text.slice(0,400));
 check('主菜单只列真实存在的项（没有"工作区/MCP"这种不存在的入口）',
  /接口与密钥/.test(text)&&!/MCP/.test(text)&&!/工作区/.test(text),text.slice(0,400));
}

knowledge.close();
if(fail.length){
 process.stdout.write(`\nshen2 settings-wechat tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 settings-wechat tests: OK（插件没起就给"可点的启用"，不摆注定失败的项）\n');
