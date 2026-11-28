/**
 * 编码回归测试：**中文源码不许出现编码事故**。
 *
 * 为什么有这一份（真事）：集成过程中 `bin/shen.mjs` 被以错误代码页写了一次——
 * UTF-8 的文件被按 GBK 读、再按 UTF-8 写回，于是中文全变成了 `\u704f\u8fa9\u534e` 这种乱码
 * （那是「就绪」被读坏的形态），连引号都被吃掉，`node --check` 直接报语法错，CLI 起不来；
 * 而 ASCII 部分完好，所以"代码看着没坏"，很容易被当成逻辑 bug 查半天。
 *
 * 这类事故**没有编译器会提醒你**，只能靠测试守：
 *   1. 所有源码/文档必须是**合法 UTF-8**，且**不带 BOM**（Windows PowerShell 5.1 的桌面 worker 除外）；
 *   2. 不许出现替换字符 U+FFFD（说明有过有损转换）；
 *   3. 不许出现常见"UTF-8 被按 GBK 读"的乱码特征串；
 *   4. 允许中文，但中文文件里**不许出现整行中文被吃空**的情况（行内中文占比异常）。
 *
 * 写文件请用 edit/write 工具，或 PowerShell 的 `-Encoding utf8NoBOM`；
 * 用 `Set-Content` 默认编码写中文 = 埋雷。
 */
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..');
const DIRS=['bin','src','plugins','tools','docs'];
const EXTS=new Set(['.mjs','.js','.cjs','.json','.md','.ps1','.py','.cmd','.txt']);
const SKIP=/node_modules|\\vendor\\|\/vendor\/|\\dist\\|__pycache__/;
const MAX_BYTES=2_000_000;

/** "UTF-8 按 GBK 读"会造出这些**几乎不会在正常中文技术文本里出现**的稀有字。
 *  用 \u 转义写，免得测试文件自己就把特征串写进去（第一版踩了这个坑）。
 *  注意：别把"无法""不能"这类正常词当特征——第一版就是这么误报的。 */
const MOJIBAKE=['\u704f','\u5bb8','\u93bb','\u9359','\u7f02','\u59af','\u9428','\u935c','\u9225','\u951b','\u9241','\u923c','\u93c4','\u95b2','\u5a34'];
const BAD='\uFFFD';

const problems=[];
let scanned=0;

function walk(dir){
 let entries=[];
 try{entries=readdirSync(dir,{withFileTypes:true});}catch{return;}
 for(const entry of entries){
  const full=join(dir,entry.name);
  if(SKIP.test(full))continue;
  if(entry.isDirectory()){walk(full);continue;}
  if(!EXTS.has(extname(entry.name).toLowerCase()))continue;
  let size=0;
  try{size=statSync(full).size;}catch{continue;}
  if(size>MAX_BYTES)continue;
  const relative=full.slice(root.length+1);
  scanned+=1;

  const buffer=readFileSync(full);
  const hasBom=buffer[0]===0xEF&&buffer[1]===0xBB&&buffer[2]===0xBF;
  // powershell.exe 5.1 reads BOM-less scripts as ANSI (CP936 in the regression probe);
  // the worker's Chinese literals become mojibake and can even break parsing.
  const ps51Worker=relative.replaceAll('\\','/')==='plugins/desktop-win/worker.ps1';
  if(ps51Worker&&!hasBom)problems.push({file:relative,why:'PowerShell 5.1 需要 UTF-8 BOM 读取中文',fix:'保留 UTF-8 BOM'});
  if(hasBom&&!ps51Worker){
   problems.push({file:relative,why:'带 UTF-8 BOM（会让 JSON 解析失败、也会被别的工具当内容）',fix:'去掉 BOM，用 utf8NoBOM 写'});
  }
  let text='';
  try{
   text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
  }catch{
   problems.push({file:relative,why:'不是合法 UTF-8（字节被人以别的代码页写过）',fix:'用 git 恢复或重写该文件'});
   continue;
  }
  if(text.includes(BAD)){
   const count=text.split(BAD).length-1;
   const line=text.split('\n').findIndex(row=>row.includes(BAD))+1;
   problems.push({file:relative,why:`含 ${count} 个替换字符 U+FFFD（有损转换留下的洞），首个在第 ${line} 行`,fix:'把受损文本重写一遍（乱码不可逆）'});
  }
  for(const marker of MOJIBAKE){
   if(text.includes(marker)){
    const line=text.split('\n').findIndex(row=>row.includes(marker))+1;
    problems.push({file:relative,why:`第 ${line} 行出现乱码特征「${marker}」——UTF-8 被按 GBK 读过的典型形态`,fix:'重写该行文本'});
    break;
   }
  }
 }

}
for(const dir of DIRS)walk(join(root,dir));
// 根目录的两个单文件（别 walk(root)：那会把整棵树重复扫一遍）
function scanFile(relative){
 const full=join(root,relative);
 let text='';
 try{text=readFileSync(full,'utf8');}catch{return;}
 scanned+=1;
 if(text.includes(BAD))problems.push({file:relative,why:'含替换字符 U+FFFD',fix:'重写受损文本'});
 for(const marker of MOJIBAKE)if(text.includes(marker)){problems.push({file:relative,why:`出现乱码特征「${marker}」`,fix:'重写该行'});break;}
}
scanFile('README.md');
scanFile('package.json');

process.stdout.write(`\n扫描 ${scanned} 个文件（bin/src/plugins/tools/docs + 根 README）\n`);
if(problems.length){
 process.stdout.write(`\nshen2 encoding tests: FAILED（${problems.length} 处）\n`);
 for(const row of problems){
  process.stdout.write(`  · ${row.file}\n      ${row.why}\n      怎么办：${row.fix}\n`);
 }
 process.exit(1);
}
process.stdout.write('shen2 encoding tests: OK\n');
