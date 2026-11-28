/**
 * 退出兜底：给收尾留一段**真实**的时间；真退不掉，就把还挂着的句柄报出来再强制退出。
 *
 * ★ 为什么单独一个文件（改进清单 #10）：
 *   `bin/shen.mjs` 末尾原来是 `setTimeout(()=>process.exit(...),500).unref()` ——
 *   500ms 硬切。A1 已经保证"关库之前先 checkpoint"，可这个定时器完全可能**切在
 *   checkpoint 之前**（大库 checkpoint 要上百毫秒，机器一忙就超），于是 checkpoint
 *   等于没做，下次打开又得从 WAL 里恢复。所以要给更长的时间窗。
 *   但"更长"不能是盲等：真退不掉是要看得见**是谁不退**，否则下次还是只能猜。
 *
 * ★ 为什么独立成模块而不是留在 bin 里：`bin/shen.mjs` 是顶层脚本（import 就带一堆副作用），
 *   里面的定时器在测试里根本碰不到 —— 碰不到就等于没有（这条教训本轮已经吃过一次：
 *   量具量到的东西不是你以为的那个东西）。机制搬出来，`tools/exit-guard-test.mjs`
 *   才能**真的**用活句柄证明"报得出来、退得掉、退出码不变"。
 *
 * 口径：
 *   · 退出码**完全由调用方给**（`code`），这里只搬运，不改语义；
 *   · 定时器 unref：正常情况下进程自己就该退，兜底不该反过来把进程多留一会儿；
 *   · stdio 三件套不算"没释放的句柄"——它们本来就在，也不钉住事件循环。
 */
const STD_STREAMS=new Set(['stdout','stderr','stdin']);

/** 现在还有哪些活跃句柄（类型 → 数量）。只报类型，不碰句柄本身。 */
export function describeActiveHandles(){
 const list=typeof process._getActiveHandles==='function'?process._getActiveHandles():[];
 const counts=new Map();
 let total=0;
 for(const handle of list){
  if(handle===process.stdout||handle===process.stderr||handle===process.stdin)continue;
  const name=handle?.constructor?.name||typeof handle;
  if(STD_STREAMS.has(name))continue;
  counts.set(name,(counts.get(name)||0)+1);
  total++;
 }
 return {total,counts:[...counts].map(([name,count])=>({name,count}))};
}

/**
 * 装上退出兜底，返回定时器（调用方可以 clearTimeout）。
 * @param {{graceMs?:number,code?:number,exit?:(code:number)=>void,stderr?:{write:Function}}} options
 */
export function armExitWatchdog({graceMs=2000,code=0,exit=value=>process.exit(value),stderr=process.stderr}={}){
 const wait=Math.max(0,Number(graceMs)||0);
 const timer=setTimeout(()=>{
  const {total,counts}=describeActiveHandles();
  if(total){
   const detail=counts.map(row=>`${row.name}×${row.count}`).join('、');
   try{
    stderr.write(`(On exit, ${total} active handles remained: ${detail}; after ${wait} ms, forcing exit with code ${code}）\n`);
   }catch{}
  }
  exit(code);
 },wait);
 timer.unref?.();
 return timer;
}
