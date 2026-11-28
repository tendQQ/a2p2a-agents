/**
 * 测试夹具插件：从 tools/fixtures/plugins/<id> 拷进**临时 home** 的 plugins/ 目录。
 *
 * 为什么不在产品 plugins/ 里放示例：用户口径「示例插件先删掉」——产品插件表里不该有示例；
 * 但测试需要一个"零外部服务"的通道夹具（connector-demo）与一个进程内夹具（hello），
 * 所以它们挪到 tools/fixtures/（用户插件目录 = ~/.shen2/plugins 的同构位置，走完全同一条发现路径）。
 *
 * ★ 别用 `fs.cpSync(src,dst,{recursive:true})`：**这台机器上它会把 Node 直接崩掉**
 *   （退出码 0xC0000409，连两个小文件的目录都崩，stdout 一个字都没有）。
 *   所以这里手写递归复制：mkdir + copyFile。踩过，写在这儿免得下次又踩。
 */
import {copyFileSync,mkdirSync,readdirSync,statSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const FIXTURES=join(dirname(fileURLToPath(import.meta.url)),'fixtures','plugins');

/** 手写递归复制（不用 cpSync：见文件头）。 */
function copyTree(from,to){
 mkdirSync(to,{recursive:true});
 for(const entry of readdirSync(from)){
  const src=join(from,entry);
  const dst=join(to,entry);
  if(statSync(src).isDirectory())copyTree(src,dst);
  else copyFileSync(src,dst);
 }
}

/** 把夹具插件装进这个 home（宿主会发现 home/plugins/*，与用户手写的插件同一条路）。 */
export function installFixturePlugins(home,ids=['hello','connector-demo']){
 const target=join(home,'plugins');
 mkdirSync(target,{recursive:true});
 const installed=[];
 for(const id of ids){
  copyTree(join(FIXTURES,id),join(target,id));
  installed.push(id);
 }
 return installed;
}

/**
 * 夹具插件的 **file:// URL**（给"直接 `import()` 某个文件"的测试用）。
 * ★ 必须给 URL 而不是 Windows 绝对路径：`import('C:\\…')` 会抛
 *   ERR_UNSUPPORTED_ESM_URL_SCHEME（只有 file/data/node 三种 scheme 被支持）。
 */
export function fixturePluginUrl(id,...rest){
 return pathToFileURL(join(FIXTURES,id,...rest)).href;
}

export {FIXTURES};
