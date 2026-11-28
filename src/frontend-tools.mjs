import {basicTools} from './basic-tools.mjs';
import {commandTools} from './command-tools.mjs';
import {workspaceTools} from './workspace-tools.mjs';
import {skillTools,noteTools} from './learning-tools.mjs';
import {builtinToolGroups} from './builtin-tools.mjs';
import {sendMessageTools} from './send-tool.mjs';

/**
 * 前端**核心**工具清单 —— 只留"没有它 agent 跑不起来"的东西（docs/PLUGIN.md §0）。
 *
 * 核心保留网页打开、抓取、读图和模型管理；搜索等独立插件工具
 * 由 `bin/shen.mjs` 用 `host.toolsFor('frontend')` 追加在这份清单**后面**。
 *
 * ★ 纪律：**同一个工具名在一侧只能出现一次**。
 *   内核的工具登记表一层内重名会当场抛错（`tool "x" is already registered`），
 *   所以这里绝不能再抄一份插件已经提供的工具——抄了就是"同一个东西两个真相"，
 *   而且两边会一起挂掉。同理，`tools/inventory.mjs` 也调这个函数：
 *   清单不可能再和运行时不一致。
 *
 * @param extraRoots 额外允许的根（已登记的工作区目录），让前端能直接读后端产物。
 * @returns 前端核心工具数组（不含插件工具）
 */
export function buildFrontendTools({
 knowledge,
 cwd=process.cwd(),
 extraRoots=()=>[],
 dispatcher,
 workspacesRoot,
 kernel=null,
 home='',
 writeLockTimeoutMs,
 onFrontendModelChange=null,
 cancelTask,
 presetsApi,
 // 通道注册表（活口）：send_message 靠它知道"现在有哪些通道"，加通道不用重启。
 channels=()=>({}),
 // 终端回声：模型把话说给通道之后，终端里的人也得看得见（不给就只发通道）。
 echo=null,
}={}){
 return [
  // 前端对整台电脑：能读能写（用户口径："哪哪都能改"），只挡别人的工作区
  ...basicTools({cwd,knowledge,extraRoots,writeLockTimeoutMs,home,
   readAnywhere:true,
   writeAnywhere:true,
   denyWriteRoots:()=>(extraRoots()||[])}),
  ...commandTools({cwd,home}),
  ...workspaceTools({knowledge,dispatcher,workspacesRoot,cancelTask,
   presetsApi:presetsApi||{list:()=>[],add:()=>[],remove:()=>[]}}),
  ...skillTools({knowledge}),
  ...builtinToolGroups({side:'frontend',cwd,home,kernel,onFrontendModelChange}),
  // 结构化出口（改造 D）：所有要说给用户的话都从这里出去（通道名走注册表，不写死）
  ...sendMessageTools({channels,side:'frontend',echo}),
  // 前端对已登记工作区的项目必读是**只读**的
  ...noteTools({knowledge,readOnly:true,workspacePath:args=>{
   const id=args?.workspace;
   if(!id)return '';
   const row=knowledge.workspace(String(id));
   return row?row.path:'';
  }}),
 ];
}
