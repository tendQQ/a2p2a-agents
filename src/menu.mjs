import {t} from './i18n.mjs';
/**
 * 极简终端菜单：
 *  · 真终端：↑↓（或 j/k）移动，空格/回车进入，←/q/Esc 返回，Ctrl+C 退出
 *  · 管道/脚本：打印编号，输编号回车（同一套逻辑，方便自动化测）
 * 键解析是纯函数，能单独测。
 */

export function decodeKey(data){
 const text=String(data??'');
 if(text.startsWith('\u001b[A')||text.startsWith('\u001bOA'))return 'up';
 if(text.startsWith('\u001b[B')||text.startsWith('\u001bOB'))return 'down';
 if(text==='\r'||text==='\n')return 'enter';
 if(text===' ')return 'space';
 if(text==='\u0003')return 'quit';
 if(text==='\u001b'||text==='q'||text==='Q')return 'back';
 if(text==='k')return 'up';
 if(text==='j')return 'down';
 if(text.length===1)return `char:${text}`;
 return 'other';
}

/** 把一次按键作用到选中位置上。纯函数。 */
export function applyKey({index,count,key,wrap=true}){
 if(key==='up')return {index:wrap?((index-1+count)%count):Math.max(0,index-1)};
 if(key==='down')return {index:wrap?((index+1)%count):Math.min(count-1,index+1)};
 return {index};
}

export function renderMenu({title,items,index,footer=t('menu.render-menu.up-down-select-space')}){
 const lines=[];
 if(title)lines.push(title);
 const width=Math.max(...items.map(item=>String(item.label).length),10);
 for(let i=0;i<items.length;i++){
  const item=items[i];
  const mark=i===index?'›':' ';
  const label=`${mark} ${String(item.label).padEnd(width)}`;
  lines.push(item.hint?`${label}  ${item.hint}`:label);
 }
 if(footer)lines.push('',footer);
 return lines.join('\n');
}

function clearBlock(stream,lineCount){
 if(!lineCount)return;
 stream.write(`\u001b[${lineCount}A\u001b[0J`);
}

/**
 * 把终端还给 readline。
 * 这里的重点是**绝对不能 stdin.pause()**：readline 之后再也收不到按键，
 * 表现就是"输入框没了、打不了字"。只做：摘监听 → 关原始模式 → 恢复 readline → 重画提示符。
 */
export function releaseTerminal(io,stdin,onData,wasRaw){
 try{stdin.removeListener('data',onData);}catch{}
 if(wasRaw){try{stdin.setRawMode(false);}catch{}}
 try{io.restore?.();}catch{}
 try{io.prompt?.();}catch{}
}

/**
 * 从列表里选一个。
 * @returns 选中的 item；返回 null 表示用户返回上一步。
 */
export async function chooseFromList({title,items,io,footer,allowBack=true}){
 if(!items.length)throw new Error(t('menu.choose-from-list.menu-has-no-options'));
 const interactive=Boolean(io.isTTY);

 if(!interactive){
  io.print('');
  io.print(renderMenu({title,items,index:-1,footer:t('menu.choose-from-list.enter-item-number-press')}));
  io.print('');
  const answer=String(await io.readLine()).trim();
  if(!answer)return null;
  const number=Number(answer);
  if(Number.isInteger(number)&&number>=1&&number<=items.length)return items[number-1];
  const byValue=items.find(item=>String(item.value)===answer||item.label===answer);
  if(byValue)return byValue;
  io.print(t('menu.choose-from-list.invalid-selection-answer', {answer: `${answer}`}));
  return null;
 }

 const stdin=process.stdin;
 let index=0;
 let lines=0;
 let rawModeOn=false;
 const draw=()=>{
  clearBlock(process.stdout,lines);
  const text=renderMenu({title,items,index,footer});
  lines=text.split('\n').length;
  process.stdout.write(text+'\n');
 };
 return new Promise(resolve=>{
  let settled=false;
  const cleanup=()=>releaseTerminal(io,stdin,onData,rawModeOn);
  const finish=value=>{
   if(settled)return;
   settled=true;
   clearBlock(process.stdout,lines);
   cleanup();
   resolve(value);
  };
  const onData=data=>{
   try{
    const key=decodeKey(data);
    if(key==='quit'){finish(null);return;}
    if(key==='back'){if(allowBack)finish(null);return;}
    if(key==='up'||key==='down'){index=applyKey({index,count:items.length,key}).index;draw();return;}
    if(key==='enter'||key==='space'){finish(items[index]);return;}
   }catch{finish(null);}
  };
  io.suspend?.();
  try{
   stdin.setRawMode(true);
   rawModeOn=true;
  }catch{
   // 拿不到原始模式：把终端还回去，别把输入卡死
   cleanup();
   resolve(null);
   return;
  }
  stdin.resume();
  stdin.on('data',onData);
  draw();
 });
}

/** 文本输入：交给外面的 readline 就行。 */
export async function askText({io,question,current=''}){
 const suffix=current?t('menu.suffix.current-current', {current: `${current}`}):'';
 const answer=String(await io.ask(`${question}${suffix}：`)).trim();
 return answer||current;
}
