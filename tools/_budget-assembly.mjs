/**
 * 人格/插件预算的**同一套装配** —— 回归测试（`prompt-budget-test.mjs`）与量具
 * （`measure-persona-budget.mjs`）共用，免得两边各装一套、印出来的数字对不上。
 *
 * 装配三件事，各有各的"为什么"：
 *   ① **真实人格**：`~/.shen2/persona/{identity,discipline}.md` **只读复制**进临时 home。
 *      不复制的话 `openKnowledge()` 只会写内置默认人格，量到的永远是"默认 1,197"，
 *      真实人格（1,404）根本进不了断言 —— 上一轮那条"1200 贴着过"的绿就是这么假的。
 *      只读：`copyFileSync`，原件一个字节都不动（用户的文件不归测试管）。
 *   ② **真的内置插件**：`plugins.json` 里显式打开 `connector-wechat` / `tools-browser`。
 *      临时 home 里的 `plugins.json` 是空的 → 两个会注册工具的插件都按 `defaultEnabled:false`
 *      落到 `disabled`，于是"0 个工具"在 0 上通过（上一轮的假绿 ②）。
 *      `tools-browser` 在本机因冲突规则不挂工具也是真事，日志里会说，别当失败。
 *   ③ **一个会注册提示词段的插件**：产品里**没有任何内置插件**注册提示词段（见
 *      `registerPromptSection` 只有宿主和这个夹具在用），所以段数天然是 0。
 *      为了让"单段 ≤1200 / 合计 ≤4000"这两条断言**量得到东西**，装 `hello` 夹具
 *      （走的是同一个发现→装配→登记路径，不是特制后门）。
 */
import {copyFileSync,existsSync,mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {installFixturePlugins} from './fixture-plugins.mjs';

export const PERSONA_NAMES=['identity','discipline'];
/** 真实人格目录（只读来源）。 */
export function realPersonaDir(){return join(homedir(),'.shen2','persona');}

/**
 * 把真实人格文件复制进 `home/persona/`。
 * @returns {{rows:Array<{name:string,from:string,copied:boolean,chars?:number,bytes?:number}>,used:boolean}}
 *   `used=false` 表示本机没有 `~/.shen2/persona`（量到的就是内置默认值，调用方必须**明说**）。
 */
export function seedPersona(home,fromDir=realPersonaDir()){
 mkdirSync(join(home,'persona'),{recursive:true});
 const rows=[];
 for(const name of PERSONA_NAMES){
  const from=join(fromDir,`${name}.md`);
  if(!existsSync(from)){rows.push({name,from,copied:false});continue;}
  copyFileSync(from,join(home,'persona',`${name}.md`));
  rows.push({name,from,copied:true,
   chars:readFileSync(from,'utf8').replace(/^\uFEFF/,'').length,
   bytes:statSync(from).size});
 }
 return {rows,used:rows.some(row=>row.copied)};
}

/**
 * 在这个 home 的 `plugins.json` 里显式打开两个"会注册工具"的内置插件。
 * 为什么是这两个：内置的另外三个（mcp-desktop / mcp-servers / ui-web）只声明 MCP 服务器
 * 或界面，**不注册工具**——所以只开它们的话工具数还是 0。
 */
export function enableBuiltinToolPlugins(home,{extra={}}={}){
 const plugins={
  'connector-wechat':{enabled:true,config:{},source:''},
  'tools-browser':{enabled:true,config:{},source:''},
  ...extra,
 };
 writeFileSync(join(home,'plugins.json'),JSON.stringify({version:1,plugins},null,2));
 return Object.keys(plugins);
}

/** 装会注册提示词段 + 工具的夹具插件（`hello`）。 */
export function installBudgetFixtures(home){
 return installFixturePlugins(home,['hello']);
}
