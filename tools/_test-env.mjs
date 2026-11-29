/**
 * 测试脚手架：给子进程一个**干净**的环境。
 *
 * ★ 为什么需要它（2026-10-17 实测）：
 *   `env:{...process.env,SHEN_HOME:临时home}` 会把**本机 shell 里的 SHEN_*** 一起带进子进程。
 *   于是本机设了一个真的 SHEN_API_KEY，测出来的"未配置时应失败"变成"已配置所以正常退出"，
 *   cli-smoke / onboarding / first-run 三条测试全红 —— 而且红得看不出原因（上一轮是靠
 *   `SHEN_API_KEY=` 空跑一遍才反证出来）。临时 home 是为了隔离，只隔离 SHEN_HOME 不够：
 *   **凡是能影响配置的 SHEN_ 变量都得摘掉。**
 *
 * 口径：**按前缀一刀切**（`/^(?:SHEN|A2P2A)_/i`）。代码里真正被读的 SHEN_ 变量是这些
 * （2026-10-17 全仓 grep 出来的，含 models.mjs 推导出来的 SHEN_KEY_<模型ID>）：
 *   SHEN_HOME（config.mjs）、SHEN_API_KEY（config/models/runtime/settings）、
 *   SHEN_KEY_*（models.mjs 按模型 id 推导的密钥变量名）、
 *   SHEN_FORCE_WIZARD / SHEN_DEBUG / SHEN_COMPACT_AT / SHEN_NO_WINDOWS_MCP（bin/shen.mjs）、
 *   SHEN_DSH_ANCHOR（dsh-loader）、SHEN_ILINK_BASE / SHEN_WECHAT_CHUNK（wechat）、
 *   SHEN_SEARCH_URL（web-tools）、SHEN_SHELL（command-tools）、SHEN_BROWSER（browser）、
 *   SHEN_PDF_FONT（office-tools）。
 *   SHEN_BASE_URL / SHEN_MODEL 这一版代码里没人读（cli-e2e 里写了 `SHEN_MODEL:undefined` 当保险），
 *   但它们是**过去被读过**的名字，别指望下一个人记得 —— 所以不列白名单，直接按前缀清空。
 *
 * 用法：`env:childEnv({SHEN_HOME:home,SHEN_FORCE_WIZARD:'1'})`
 *   —— 先清掉全部 SHEN_* / A2P2A_*，再把这次测试**故意要的**放进 overrides。
 */
export function childEnv(overrides={}){
 const env={...process.env};
 for(const name of Object.keys(env))if(/^(?:SHEN|A2P2A)_/i.test(name))delete env[name];
 const anchor=process.env.SHEN_DSH_ANCHOR; // explicit test-only dependency override
 return {...env,A2P2A_PLUGIN_INDEX_OFFLINE:'1',SHEN_NO_BROWSER:'1',...(anchor?{SHEN_DSH_ANCHOR:anchor}:{}),...overrides};
}

/** 这次从环境里摘掉了哪些名字（只用于在测试输出里说清楚，不参与运行）。 */
export function droppedNames(){
 return Object.keys(process.env).filter(name=>/^(?:SHEN|A2P2A)_/i.test(name)).sort();
}
