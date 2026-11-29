/**
 * 「一切都能在命令行里配」的回归测试。
 *
 * 用户口径：进了这个智能体之后，所有配置与操作都要能在 CLI（以后再加上插件 UI）里完成，
 * **不用手改文件**。所以这里逐条验：
 *   · `shen2 config` 能看到配置文件与所有键（并标出哪些是文件里写的、哪些是默认值）
 *   · `config set/unset` 能改、能删（**真删掉**：这是修过的 bug —— saveConfig 是合并语义，
 *     用它删键会被默认值/旧值填回来）
 *   · 已知键**类型写错当场拒**（写进去再静默失效比报错坏得多）
 *   · `shen2 mcp add/list/remove` 能管外部 MCP（写的是 mcp.json，不是让用户手改）
 *   · 出错要**非零退出**（脚本里才拦得住）
 */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-clicfg-'));
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}
function shen(...args){
 const result=spawnSync(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
  cwd:home,env:childEnv({SHEN_HOME:home,SHEN_API_KEY:'mock-key',NO_COLOR:'1'}),encoding:'utf8',timeout:60000});
 return {code:result.status,out:`${result.stdout||''}${result.stderr||''}`};
}
const configFile=join(home,'config.json');
const mcpFile=join(home,'mcp.json');
const pluginFile=join(home,'plugins.json');
const readConfig=()=>existsSync(configFile)?JSON.parse(readFileSync(configFile,'utf8')):{};
const readMcp=()=>existsSync(mcpFile)?JSON.parse(readFileSync(mcpFile,'utf8')):[];
const readPlugins=()=>existsSync(pluginFile)?JSON.parse(readFileSync(pluginFile,'utf8')).plugins||{}:{};

let r=shen('config');
check('shen2 config 能起来并显示配置文件路径',r.code===0&&r.out.includes('config.json'),r.out.slice(0,200));

r=shen('config','set','customRoot',join(home,'交付'));
check('config set 写入成功',r.code===0&&/✔/.test(r.out),r.out.slice(0,160));
check('文件里确实有 customRoot',readConfig().customRoot===join(home,'交付'),JSON.stringify(readConfig()));

r=shen('config','set','mcpSlim.enabled','yes');
check('已知键类型写错 → 报错',/要是 boolean/.test(r.out),r.out.slice(0,160));
check('类型写错时**非零退出**',r.code!==0,`退出码 ${r.code}`);
check('类型写错时不落盘',readConfig().mcpSlim?.enabled===undefined,JSON.stringify(readConfig().mcpSlim));

r=shen('config','set','mcpSlim.enabled','true');
check('config set 布尔值成功',r.code===0&&readConfig().mcpSlim?.enabled===true,JSON.stringify(readConfig()));

r=shen('config','unset','mcpSlim.enabled');
check('config unset 成功',r.code===0&&/已从文件里删掉/.test(r.out),r.out.slice(0,160));
check('unset 是**真删掉**（没被默认值/旧值填回来）',readConfig().mcpSlim?.enabled===undefined,JSON.stringify(readConfig()));

r=shen('config','unset','customRoot');
check('unset 第二个键也真删掉',readConfig().customRoot===undefined,JSON.stringify(readConfig()));

r=shen('config','set','language','en');
check('config set 后该键在列表里被标成"文件里写的"',r.code===0&&(()=>{const out=shen('config').out;return /\*\s+language = "en"/.test(out);})(),shen('config').out.slice(0,240));

assert.match(shen('--help').out,/a2p2a \[command \| question\]/,'saved language applies on the next process');
r=shen('config','unset','language');
assert.equal(r.code,0);
assert.equal(readConfig().language,undefined);

// ── MCP ─────────────────────────────────────────────────────────────────────
r=shen('mcp');
check('shen2 mcp 能起来（空清单也给说法）',r.code===0&&/mcp\.json/.test(r.out),r.out.slice(0,200));

// Previously persisted plugin state must not gate or be rewritten by built-in MCP.
writeFileSync(pluginFile,JSON.stringify({version:1,plugins:{'mcp-servers':{enabled:false}}}),'utf8');
r=shen('mcp-servers');
check('内置 MCP 空配置提示',r.code===0&&/没有配置 MCP/.test(r.out),r.out);
r=shen('mcp','add','fs','--stdio','node','server.mjs');
check('mcp add（stdio）成功',r.code===0&&/✔/.test(r.out),r.out.slice(0,200));
check('不会回写旧插件开关',readPlugins()['mcp-servers']?.enabled===false,JSON.stringify(readPlugins()));
r=shen('mcp-servers');
check('旧开关不影响内置 MCP 清单',r.code===0&&/已登记 1 个 MCP 服务器.*fs \(stdio\)/.test(r.out),r.out);
const fsEntry=readMcp().find(row=>row.serverName==='fs');
check('mcp.json 内容正确（command + args）',fsEntry?.command==='node'&&JSON.stringify(fsEntry?.args)===JSON.stringify(['server.mjs']),JSON.stringify(fsEntry));

r=shen('mcp','add','fs','--url','http://127.0.0.1:1234/mcp');
check('重名添加 → 报错并非零退出',r.code!==0&&/已经有叫 fs/.test(r.out),r.out.slice(0,160));

r=shen('mcp','add','bad/name','--stdio','node');
check('非法名字 → 报错并非零退出',r.code!==0&&/不合法/.test(r.out),r.out.slice(0,160));

r=shen('mcp','add','web','--url','http://127.0.0.1:1234/mcp');
check('mcp add（streamable-http）成功',r.code===0&&readMcp().find(row=>row.serverName==='web')?.transport==='streamable-http',JSON.stringify(readMcp()));

r=shen('mcp');
check('mcp 列表能看到两个服务器',/fs · stdio/.test(r.out)&&/web · streamable-http/.test(r.out),r.out.slice(0,240));

r=shen('mcp','remove','fs');
check('mcp remove 成功',r.code===0&&!/serverName":"fs/.test(readFileSync(mcpFile,'utf8')),r.out.slice(0,160));

r=shen('mcp','remove','不存在');
check('删不存在的 → 报错并非零退出',r.code!==0&&/没有叫/.test(r.out),r.out.slice(0,160));

if(fail.length){
 process.stdout.write(`\nshen2 cli config/mcp tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\nshen2 cli config/mcp tests: OK（配置与 MCP 都能在命令行里改，类型错当场拒，出错非零退出）\n');
