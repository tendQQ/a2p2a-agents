// Standalone release check. Run with the package to be packed as the working directory.
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';

const directory=path=>statSync(path,{throwIfNoEntry:false})?.isDirectory();
const file=path=>statSync(path,{throwIfNoEntry:false})?.isFile();
const readJson=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const kernel='vendor/kernel';

try{
 if(!directory(kernel)&&!file('.self-contained'))throw Error('没有自包含 stage 标记');
 const pkg=readJson('package.json');
 if(!pkg.files?.includes(`${kernel}/`))throw Error(`打包白名单缺少 ${kernel}/`);
 if(!file(`${kernel}/package.json`))throw Error(`缺少内核入口 ${kernel}/package.json`);
 // The release builder's explicit DSH roots. A checkout's node_modules never satisfy these.
 for(const name of ['cordis','dsh-attachment-local','dsh-compaction-basic','dsh-launch-environment','dsh-llm',
  'dsh-llm-pi-ai','dsh-session-persistence-jsonl','dsh-system-prompt','dsh-tool-web','dsh-web','dsh-web-fetch-http']){
  const dependency=join('src/kernel',name,'package.json');
  if(!file(dependency))throw Error(`缺少随包依赖 ${dependency}`);
 }
 if(!file('src/kernel/entries.json')||directory(join(kernel,'node_modules','@deepseek-ai')))throw Error('Kernel layout is not fully inlined');
 const declared=Object.keys({...pkg.dependencies,...pkg.optionalDependencies});
 const bundle=pkg.bundledDependencies??pkg.bundleDependencies;
 const bundled=new Set(bundle===true?declared:Array.isArray(bundle)?bundle:[]);
 for(const name of new Set([...declared,...bundled])){
  if(!bundled.has(name)||!file(join('node_modules',name,'package.json')))throw Error(`缺少随包依赖 ${name}`);
 }
 // bundle.mjs writes its dependency inventory next to the staged package, not inside the tarball.
 const graph=join('..','graph.json');
 if(file(graph)){
  for(const path of Object.keys(readJson(graph).hashes)){
   if(!file(path))throw Error(`缺少随包文件 ${path}`);
  }
 }
 console.log('Release guard: stage and bundled dependencies OK');
}catch(error){
 console.error(`请从 stage 目录打包，见 PUBLISH.md（${error.message}）`);
 process.exitCode=1;
}
