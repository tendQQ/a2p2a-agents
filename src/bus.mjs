/** 极简同步事件总线：内核事件 → 终端渲染 + 任务捕获。 */
export function createBus(){
 const listeners=new Set();
 return {
  on(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
  emit(event){for(const fn of [...listeners]){try{fn(event);}catch{}}},
 };
}
