// Offline release builder. Run from this checkout; see PUBLISH.md.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire, isBuiltin, stripTypeScriptTypes } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = dirname(import.meta.dirname);
const production = process.argv[2] ? resolve(process.argv[2]) : null; // read-only dependency fallback
const moduleRoot = join(root, 'node_modules');
const productionModules = production && join(production, 'node_modules');
const acorn = createRequire(import.meta.url)('internal/deps/acorn/acorn/dist/acorn');
const source = /\.(?:mjs|cjs|js|jsx|mts|cts|ts)$/;
const readJSON = p => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const json = (p, data) => writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
const slash = p => p.replaceAll(sep, '/');
const under = (base, p) => { const r = relative(base, p); return !isAbsolute(r) && r.split(sep)[0] !== '..'; };
const manifest = readJSON(join(root, 'package.json'));
const generated = 'THIRD-PARTY-LICENSES.md';
const appFiles = new Set(), packages = new Map(), specifiers = new Set(), computed = new Set();
const skipped = new Set(), manifestEdges = new Set(), dshEntries = new Set(), files = new Map();
const omittedArtifacts = new Map();
const allFilePaths = new Map();
const runtimeReferences = new Set(), runtimeMetadata = new Set(), typeMetadata = new Set(), retainedCandidates = new Map(), stageImports = new Map();
const sdkNames=new Set(['openai','@anthropic-ai/sdk','@google/genai']);
const artifactGroup=file=>/\.d\.[cm]?ts$/i.test(file)?'declarations':/\.[cm]?ts$/i.test(file)?'ts':/\.(?:map|tsbuildinfo)$/i.test(file)?'maps':/\.md$/i.test(file)?'md':null;
const sdkGroup=file=>/\.d\.ts$/i.test(file)?'d.ts':/\.d\.mts$/i.test(file)?'d.mts':/\.d\.cts$/i.test(file)?'d.cts':artifactGroup(file);
const classes=['declarations','ts','maps','md'];
const sdkClasses=['d.ts','d.mts','d.cts','ts','maps','md'];
function trimSelection(value,allowed) {
 const selected=new Set((value??allowed.join(',')).split(',').filter(Boolean));
 for (const group of selected) if (!allowed.includes(group))throw Error('Unknown trim class: '+group);
 return selected;
}
// Rolling back means building a new stage with fewer selected classes. Every
// input, including SDK resource JS and all license texts, is left untouched.
const artifactTrim=trimSelection(process.env.A2P2A_ARTIFACT_TRIM,classes);
const sdkTrim=trimSelection(process.env.A2P2A_SDK_TRIM,sdkClasses);
const sdkOmitted={};
const artifactOmittedByClass={};
const excludedDominoTests={files:0,w3c:0};
const dependencyNotices=new Map();
const distPath=(pkg,file)=>slash(join(pkg.path,relative(pkg.dir,file)));
function protectedMarkdown(file) {
 return file.split('/').some(x=>/^(?:licen[sc]es?|notice|copying|copyright|unlicense|attribution|third[-_ ]?party)(?:$|[._ -])/i.test(x));
}
const kernelModules = 'vendor/kernel/node_modules';
const releasePluginIds = ['connector-wechat','desktop-win','driver-echo','ui-web','web-search'];
const catalog = 'plugins/_catalog/';
const catalogEntries = new Map([
 ['browser-cdp',[]], ['code-search',['@vscode/ripgrep']],
 ['pdf-edit',['pdf-lib','@pdf-lib/fontkit']], ['vision-gemini',[]],
]);
const pluginFiles = [...releasePluginIds.map(id=>`plugins/${id}/`),catalog].sort();
if (JSON.stringify(manifest.files.filter(x=>x.startsWith('plugins/')).sort()) !== JSON.stringify(pluginFiles)) {
 throw Error('Release plugin allowlist must contain the five built-ins and the catalog');
}
const catalogFiles = new Set(['index.mjs','copy.mjs','README.md','shen-plugin.json']);
for (const id of catalogEntries.keys()) {
 for (const file of ['index.mjs','shen-plugin.json']) {
  if (!existsSync(join(root,catalog,id,file))) throw Error(`Missing catalog entry: ${id}/${file}`);
 }
}
for (const key of ['dependencies','optionalDependencies','peerDependencies','bundledDependencies']) {
 if (Object.keys(manifest[key]??{}).length) throw Error(`Unexpected root ${key}; portable runtime stays in vendor/kernel`);
}
const unusedPtc = '@deepseek-ai/dsh-ptc-runtime';
const packageName = spec => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
// Only type packages are dropped from the declared closure. UI packages are not
// seeded from the installed tree; an actual runtime edge to one still wins.
function* walk(p) {
 const st = lstatSync(p);
 if (st.isSymbolicLink()) throw Error(`Will not follow link: ${p}`);
 if (!st.isDirectory()) { yield p; return; }
 for (const entry of readdirSync(p).sort()) {
  if (['node_modules','.git','.npmrc','.npmignore','.gitignore'].includes(entry) || /(?:\.backup$|\.bak(?:-|$)|\.backup-)/.test(entry)) continue;
  yield* walk(join(p, entry));
 }
}
for (const item of ['LICENSE', ...manifest.files]) {
 if (item === generated) continue;
 const path = join(root, item);
 if (!existsSync(path) && /^(?:vendor[\\/]|vendor$)/.test(item)) continue;
 if (item===catalog) {
  for (const id of catalogEntries.keys()) for (const file of walk(join(path,id))) {
   if (catalogFiles.has(slash(relative(join(path,id),file)))) appFiles.add(file);
  }
 } else for (const file of walk(path)) appFiles.add(file);
}

// Copy packages into the same relative Node lookup positions as their offline inputs.
const rootInputs = [moduleRoot, productionModules].filter(Boolean).map(dir => ({dir,slot:kernelModules}));
const isFile = p => !!statSync(p,{throwIfNoEntry:false})?.isFile();
const key = (slot, name) => slash(join(slot,name));
function findInput(name, inputs) {
 for (const {dir, slot} of inputs) {
  const pkg = join(dir,name);
  if (isFile(join(pkg,'package.json'))) return {dir:pkg, slot, path:key(slot,name)};
 }
}
function lookup(name, parent, importer=parent.dir) {
 const nested = [];
 let dir=importer, slot=join(parent.path,relative(parent.dir,dir));
 while (under(parent.inputRoot,dir) && dir!==parent.inputRoot) {
  if (!dir.endsWith(sep+'node_modules')) nested.push({dir:join(dir,'node_modules'),slot:slash(join(slot,'node_modules'))});
  dir=dirname(dir);slot=dirname(slot);
 }
 return findInput(name,[...nested,...rootInputs]);
}
const isTypeOnly = name => name.startsWith('@types/') || name === 'undici-types';
const fits = (allowed,value) => !allowed?.length || (!allowed.includes('!'+value) && (allowed.includes(value) || allowed.every(x=>x.startsWith('!'))));
function usePackage(input) {
 const existing = packages.get(input.path);
 if (existing) {
  if (existing.dir !== input.dir) throw Error(`Package layout collision: ${existing.dir} and ${input.dir} → ${input.path}`);
  return existing;
 }
 const meta = readJSON(join(input.dir, 'package.json'));
 const inputRoot = rootInputs.find(x=>under(x.dir,input.dir))?.dir;
 if (!inputRoot) throw Error(`Input outside dependency roots: ${input.dir}`);
 if (!fits(meta.os,process.platform) || !fits(meta.cpu,process.arch)) throw Error(`Wrong platform package: ${input.path}`);
 const row = {...input,meta,inputRoot,bytes:0};
 packages.set(input.path,row);
 const own=[...walk(input.dir)];allFilePaths.set(row.path,own);
 for (const f of own) {
  const dest=slash(join(input.path,relative(input.dir,f)));
  files.set(dest,f);
  row.bytes+=statSync(f).size;
 }
 const declarations = {...meta.peerDependencies,...meta.dependencies,...meta.optionalDependencies};
 for (const name of Object.keys(declarations)) {
  const label = `${input.path} → ${name}`;
  if (isTypeOnly(name)) { skipped.add('type-only declaration: '+label); continue; }
  // This build config uses only native tools. dsh-tools declares the PTC
  // service seam but has no executable import of it (verified by edge()).
  if (meta.name === '@deepseek-ai/dsh-tools' && name === unusedPtc) {
   skipped.add('unused native-mode declaration: '+label); continue;
  }
  const found = lookup(name,row);
  const optional=Object.hasOwn(meta.optionalDependencies??{},name) || (!Object.hasOwn(meta.dependencies??{},name)&&meta.peerDependenciesMeta?.[name]?.optional);
  if (!found) {
   if (optional) {
    skipped.add('not installed (upstream optional): '+label); continue;
   }
   throw Error(`Required offline dependency missing: ${label}`);
  }
  const target = readJSON(join(found.dir,'package.json'));
  if (optional && (!fits(target.os,process.platform) || !fits(target.cpu,process.arch))) {
   skipped.add('foreign platform optional: '+label);continue;
  }
  manifestEdges.add(`${label} = ${found.path}`);
  usePackage(found);
 }
 return row;
}
function addRoot(name, inputs, why) {
 const found = findInput(name,inputs);
 if (!found) throw Error(`Offline entry missing: ${name} (${why})`);
 return usePackage(found);
}
const requiredDsh = [
 'cordis','dsh-attachment-local','dsh-compaction-basic','dsh-launch-environment','dsh-llm',
 'dsh-llm-pi-ai','dsh-mcp-client','dsh-session-persistence-jsonl','dsh-system-prompt','dsh-tool-web','dsh-web','dsh-web-fetch-http',
];
const runtimeQueue=new Map();
const runtimeEdges=new Set();
function queue(file,pkg) {
 if(!isFile(file))return;
 runtimeReferences.add(distPath(pkg,file));
 if (source.test(file)&&!/\.d\.[cm]?ts$/i.test(file))runtimeQueue.set(file,pkg);
}
function dsh(name) {
 if (!/^[a-z0-9-]+$/.test(name)) throw Error(`Bad loadDsh entry: ${name}`);
 dshEntries.add(name);
 const spec='@deepseek-ai/'+name;
 const row=addRoot(spec,rootInputs,'loadDsh');
 const target=createRequire(join(dirname(row.inputRoot),'package.json')).resolve(spec);
 if (!under(row.dir,target)) throw Error(`Wrong DSH export resolution: ${spec} → ${target}`);
 queue(target,row);
}
for (const name of requiredDsh) dsh(name);
for (const id of releasePluginIds) {
 const file=join(root,'plugins',id,'package.json');
 if (!appFiles.has(file))continue;
 const meta=readJSON(file);
 for (const name of Object.keys({...meta.dependencies,...meta.peerDependencies,...meta.optionalDependencies})) {
  throw Error(`Unexpected external dependency in bundled plugin ${id}: ${name}; declare its runtime resolver before adding it`);
 }
}

const literal = n => n?.type === 'Literal' && typeof n.value === 'string' ? n.value
 : n?.type === 'TemplateLiteral' && n.expressions.length === 0 ? n.quasis[0].value.cooked : null;
function edge(file, spec, kind, pkg, arg) {
 if (isBuiltin(spec)) return;
 if (packageName(spec) === unusedPtc) throw Error(`PTC now has a runtime edge: ${file} → ${spec}`);
 const path = pkg ? slash(join(pkg.path,relative(pkg.dir,file))) : slash(relative(root,file));
 const label = `${path} :: ${kind} ${spec}`;
 const req=kind==='require'||kind==='vendored';
 const local=spec.startsWith('.')||spec.startsWith('file:');
 if (!pkg) {
  specifiers.add(label);
  if (local) {
   const target=fileURLToPath(new URL(spec,pathToFileURL(file)));
   if (!appFiles.has(target)) {
    // These catalog files are copied one level up by `plugin install`. Keep
    // their local import paths intact and check the installed layout here.
    const installed=join(root,'plugins',...path.slice(catalog.length).split('/'));
    if (!path.startsWith(catalog)||!appFiles.has(fileURLToPath(new URL(spec,pathToFileURL(installed))))) throw Error('Missing release file: '+label);
   }
   return;
  }
  if (path.startsWith(catalog)) {
   const [id,entry]=path.slice(catalog.length).split('/');
   if (entry!=='index.mjs'||!catalogEntries.get(id)?.includes(spec)||!['import','dynamic-import'].includes(kind)||!arg) {
    throw Error('Unexpected catalog dependency: '+label);
   }
   const row=addRoot(spec,rootInputs,label);
   // Same ESM resolution as the original import, seeded from the offline tree.
   const anchor=pathToFileURL(join(dirname(row.inputRoot),'__a2p2a_catalog_probe__.mjs')).href;
   const target=fileURLToPath(import.meta.resolve(spec,anchor));
   if(!under(row.dir,target))throw Error(`Wrong catalog resolution: ${label} → ${target}`);
   queue(target,row);
   // Only the staged import specifier changes; the checkout and runtime logic
   // are unchanged. Paths are relative to the directory after plugin install.
   const value=slash(relative(join(root,'plugins',id),join(root,distPath(row,target))));
   const replacements=stageImports.get(file)??[];
   replacements.push({start:arg.start,end:arg.end,spec,value});stageImports.set(file,replacements);
   return;
  }
  const name=packageName(spec);
  if (kind!=='vendored')throw Error(`Unexpected unbundled application import: ${label}`);
  const row=addRoot(name,rootInputs,label);
  const target=createRequire(join(dirname(row.inputRoot),'package.json')).resolve(spec);
  if (!under(row.dir,target))throw Error(`Wrong export resolution: ${label} → ${target}`);
  queue(target,row);
  return;
 }
 let target;
 try {
  if (req)target=createRequire(file).resolve(spec);
  else target=fileURLToPath(import.meta.resolve(spec,pathToFileURL(file).href));
 } catch(error) {
  // Optional integrations are resolved only if installed; Node builtin fallbacks
  // and external peer adapters are not dependencies of the selected protocol.
  if (local)throw Error(`Cannot resolve runtime edge ${label}`,{cause:error});
  const name=packageName(spec);
  const declaredOptional=Object.hasOwn(pkg.meta.optionalDependencies??{},name)||pkg.meta.peerDependenciesMeta?.[name]?.optional;
  const sharpBuildOnly=pkg.meta.name==='sharp' && path.endsWith('/dist/libvips.cjs') && /^@img\/sharp-libvips-dev\/(?:cplusplus|include)$/.test(spec);
  const tsxSourceWorker=pkg.meta.name==='@deepseek-ai/dsh-session-persistence-jsonl' && path.endsWith('/lib/index.js') && /^tsx\/(?:esm|cjs)\/api$/.test(spec);
  if (declaredOptional||sharpBuildOnly||tsxSourceWorker) {
   skipped.add(`${tsxSourceWorker?'TS source-only worker: lib/index.js uses worker.cjs':sharpBuildOnly?'native build helper, prebuilt used':'optional runtime edge not installed'}: ${label}`);
   return;
  }
  throw Error(`Undeclared/unresolved runtime import: ${label}`,{cause:error});
 }
 // Some custom `source` export conditions are compiled by downstream TS
 // tooling, which remaps .js/.mjs/.cjs to their original TS source.
 if(!isFile(target)&&local&&/\.[cm]?ts$/i.test(file)) {
  const original=target.replace(/\.([cm]?)js$/i,'.$1ts');
  if(isFile(original))target=original;
 }
 if (!isFile(target))throw Error('Runtime target not a file: '+label+' → '+target);
 let owner=pkg;
 if (!under(pkg.dir,target) || relative(pkg.dir,target).split(sep).includes('node_modules')) {
  const name=packageName(spec);
  if (isTypeOnly(name))throw Error('Runtime import of types: '+label);
  const found=lookup(name,pkg,dirname(file));
  if (!found || !under(found.dir,target))throw Error('Runtime edge resolved outside offline closure: '+label+' → '+target);
  owner=usePackage(found);
 }
 if (owner!==pkg)runtimeEdges.add(`${label} = ${owner.path}`);
 queue(target,owner);
}
// Audit all manifest targets before copying anything pruned. `types`/`typings`
// conditions are metadata only; a separate runtime reference always wins.
// Evaluate literal + wildcard targets (including custom export conditions), and
// ask Node's actual ESM/CJS resolvers about public non-wildcard exports as well.
function protectMetadata(pkg) {
 const own = allFilePaths.get(pkg.path)??[...walk(pkg.dir)];
 const collect=(dir,label,value,isType=false)=>{
  if(typeof value==='string'){
   const note=f=>{
    if(!under(pkg.dir,f)||!isFile(f))return;
    const dest=distPath(pkg,f);
    (isType?typeMetadata:runtimeMetadata).add(dest);
    if(!isType){
     runtimeReferences.add(dest);
     if(artifactGroup(f)==='ts')queue(f,pkg);
    }
   };
   const target=resolve(dir,value);
   if(value.includes('*')){
    const parts=slash(target).split('*');
    const pattern=new RegExp('^'+parts.map(RegExp.escape).join('.*')+'$','i');
    for(const f of own) if(pattern.test(slash(f)))note(f);
   }else{
    note(target);
    try{note(createRequire(join(dir,'package.json')).resolve(target));}catch{}
   }
  }else if(value&&typeof value==='object'){
   for(const [key,item] of Object.entries(value))collect(dir,label,item,isType||(['exports','imports'].includes(label)&&['types','typings'].includes(key)));
  }
 };
 for(const f of own.filter(f=>f.endsWith(sep+'package.json'))){
  const dir=dirname(f), meta=readJSON(f);
  for (const key of ['main','module','bin','exports','imports','types','typings'])collect(dir,key,meta[key],key==='types'||key==='typings');
  if(dir!==pkg.dir)continue;
  const exports=meta.exports;
  const keys=exports&&typeof exports==='object'&&!Array.isArray(exports)&&Object.keys(exports).some(k=>k.startsWith('.'))?Object.keys(exports):['.'];
  const anchor=join(dir,'__a2p2a_manifest_probe__.mjs');
  for(const key of keys.filter(x=>!x.includes('*')&&!x.endsWith('/'))){
   const spec=pkg.meta.name+(key==='.'?'':key.slice(1));
   for (const get of [()=>createRequire(anchor).resolve(spec),()=>fileURLToPath(import.meta.resolve(spec,pathToFileURL(anchor).href))]){
    let target;try{target=get();}catch{continue;}
    if(under(pkg.dir,target)&&isFile(target)){
     const dest=distPath(pkg,target);runtimeReferences.add(dest);runtimeMetadata.add(dest);
     if(artifactGroup(target)==='ts')queue(target,pkg);
    }
   }
  }
 }
}
function pruneArtifacts() {
 for(const pkg of packages.values()){
  for(const f of allFilePaths.get(pkg.path)??[]){
   const dest=distPath(pkg,f), rel=slash(relative(pkg.dir,f)), group=artifactGroup(f);
   // The SDK logo was excluded at 0.1.0 public source release review.
   if (pkg.meta.name==='@anthropic-ai/sdk'&&rel==='.github/logo.svg') {
    if(runtimeReferences.has(dest))throw Error('Logo became a runtime target: '+dest);
    files.delete(dest);pkg.bytes-=statSync(f).size;continue;
   }
   if (pkg.meta.name==='@mixmark-io/domino'&&rel.startsWith('test/')) {
    if (runtimeReferences.has(dest)||protectedMarkdown(rel)) throw Error('Domino test is a runtime target or legal file: '+dest);
    excludedDominoTests.files++;
    if (rel.startsWith('test/w3c/')) excludedDominoTests.w3c++;
    files.delete(dest);pkg.bytes-=statSync(f).size;continue;
   }
   if(!group)continue;
   const sdk=sdkNames.has(pkg.meta.name), selected=sdk?sdkTrim.has(sdkGroup(f)):artifactTrim.has(group);
   if(!selected)continue;
   // A wildcard export (e.g. tslib's './*' or Zod locale) is not a
   // runtime use of types, source maps or docs. Preserve executable TS and
   // keep legal Markdown verbatim, but do not preserve wildcard artifacts.
   if((group==='md'&&protectedMarkdown(rel))||(group==='ts'&&runtimeReferences.has(dest))){
    retainedCandidates.set(dest,group==='ts'?'runtime reference':'legal notice');continue;
   }
   if (/^@img\/sharp-(?:wasm32|win32-x64)$/.test(pkg.meta.name)&&rel==='README.md') {
    // The prebuilt README includes third-party binary attribution not in LICENSE.
    const notice=distPath(pkg,join(pkg.dir,'NOTICE-sharp-prebuilt.txt'));
    if(files.has(notice))throw Error('Unexpected notice collision: '+notice);
    files.set(notice,f);dependencyNotices.set(notice,dest);pkg.bytes+=statSync(f).size;
   }
   const size=statSync(f).size;
   const tally=omittedArtifacts.get(pkg.path)??{files:0,bytes:0};
   const category=artifactOmittedByClass[group]??={files:0,bytes:0};
   tally.files++;tally.bytes+=size;omittedArtifacts.set(pkg.path,tally);
   category.files++;category.bytes+=size;
   if(sdk){
    const t=((sdkOmitted[pkg.meta.name]??={})[sdkGroup(f)]??={files:0,bytes:0});t.files++;t.bytes+=size;
   }
   files.delete(dest);pkg.bytes-=size;
  }
 }
}
function scan(file,pkg) {
 // The persistence plugin starts its bundled verifier by URL rather than import.
 if (pkg?.meta.name==='@deepseek-ai/dsh-session-persistence-jsonl' && file===join(pkg.dir,'lib/index.js')) {
  edge(file,'./worker.cjs','import',pkg);
 }
 const text=readFileSync(file,'utf8');
 const body=/\.[cm]?ts$/i.test(file)?stripTypeScriptTypes(text,{mode:'transform'}):text;
 if (file.endsWith('.jsx')) {
  // These shipped JSX entries use static imports; package.json seeds cover
  // the worker's computed React/Remotion resolution as well.
  for (const m of body.matchAll(/(?:^|[;\n])\s*import\s*(?:[^;"']*?\s+from\s*)?['"]([^'"]+)['"]/g)) edge(file,m[1],'import',pkg);
  return;
 }
 let ast;
 try { ast = acorn.parse(body,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true,locations:true}); }
 catch { ast = acorn.parse(body,{ecmaVersion:'latest',sourceType:'script',allowHashBang:true,locations:true}); }
 function visit(n, ancestors) {
  let arg, kind;
  switch(n.type) {
   case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportAllDeclaration':
    if (n.source) { arg=n.source; kind='import'; } break;
   case 'ImportExpression': arg=n.source; kind='dynamic-import'; break;
   case 'CallExpression': {
    const name = n.callee.name;
    // pi-ai disguises its Node-only Bedrock and OAuth imports from browser bundlers.
    if (pkg?.meta.name==='@earendil-works/pi-ai' && ['importNodeOnlyApi','importOAuthModule'].includes(name)) {
     const spec=literal(n.arguments[0]);
     if (!spec?.startsWith('./'))throw Error(`Unaccounted pi-ai wrapper: ${file}:${n.loc.start.line}`);
     edge(file,spec.replace(/\.ts$/,'.js'),'dynamic-import',pkg);
    }
    if (!pkg && (name === 'loadDsh' || name === 'resolveDsh')) {
     const value = literal(n.arguments[0]);
     const values = value !== null ? [value] : ancestors.findLast(a=>a.type==='ForOfStatement'&&a.left.declarations?.[0]?.id.name===n.arguments[0]?.name)?.right?.elements?.map(literal);
     if (values?.length) for (const v of values) dsh(v);
     else if (file !== join(root,'src/dsh-loader.mjs')) throw Error(`Unaccounted ${name} at ${file}:${n.loc.start.line}`);
    } else if (['require','__require','req','nodeRequire','createLazyRequire','requireBundled','resolveBundled'].includes(name) ||
     (['require','req','nodeRequire'].includes(n.callee.object?.name) || (n.callee.object?.type==='MetaProperty'&&n.callee.object.meta.name==='import')) && n.callee.property?.name==='resolve' ||
     n.callee.type==='CallExpression' && n.callee.callee.name==='createRequire') {
     arg=n.arguments[0]; kind=['requireBundled','resolveBundled'].includes(name) ? 'vendored' : 'require';
    }
    break;
   }
  }
  if (kind) {
   const spec=literal(arg);
   if (spec===null) computed.add(`${pkg ? slash(join(pkg.path,relative(pkg.dir,file))) : slash(relative(root,file))}:${n.loc.start.line} :: ${kind} ${arg ? body.slice(arg.start,arg.end).replace(/\s+/g,' ').slice(0,180) : ''}`);
   else edge(file,spec,kind,pkg,arg);
  }
  const next=[...ancestors,n];
  for (const val of Object.values(n)) {
   if (Array.isArray(val)) { for (const child of val) if (child?.type) visit(child,next); }
   else if (val?.type) visit(val,next);
  }
 }
 visit(ast,[]);
}
const appSources = [...appFiles].filter(p=>source.test(p));
for (const f of appSources) scan(f);
const checkedPkgs=new Set(), checkedSources=new Set();
while (checkedPkgs.size<packages.size||checkedSources.size<runtimeQueue.size) {
 for(const pkg of packages.values())if(!checkedPkgs.has(pkg.path)){checkedPkgs.add(pkg.path);protectMetadata(pkg);}
 for(const [f,pkg] of runtimeQueue)if(!checkedSources.has(f)){checkedSources.add(f);scan(f,pkg);}
}
pruneArtifacts();

if (process.platform!=='win32'||process.arch!=='x64')throw Error('Offline release inputs must be built on Windows x64');
const buildRoot = join(root,'dist');
mkdirSync(buildRoot,{recursive:true});
const build = mkdtempSync(join(buildRoot,'self-contained-'));
const stage = join(build,'package');
const copy = (from,to) => { mkdirSync(dirname(to),{recursive:true}); copyFileSync(from,to); };
for (const f of appFiles) {
 const to=join(stage,relative(root,f));
 const imports=stageImports.get(f);
 if(!imports) {copy(f,to);continue;}
 let text=readFileSync(f,'utf8');
 for(const {start,end,value} of imports.toSorted((a,b)=>b.start-a.start))text=text.slice(0,start)+JSON.stringify(value)+text.slice(end);
 mkdirSync(dirname(to),{recursive:true});writeFileSync(to,text);
}
// Release policy, not a change to the production or checkout plugin source.
const wechatManifest=join(stage,'plugins/connector-wechat/shen-plugin.json');
const wechat=readJSON(wechatManifest);
wechat.defaultEnabled=true;
if(wechat.config?.enabled)wechat.config.enabled.default=true;
wechat.description='Connects WeChat through the iLink bot protocol. Enabled by default; the account owner must sign in by QR code.';
json(wechatManifest,wechat);
for (const id of releasePluginIds.filter(id=>id!=='connector-wechat')) {
 if(readJSON(join(stage,'plugins',id,'shen-plugin.json')).defaultEnabled!==false)throw Error(`Plugin must default off: ${id}`);
}
for (const [dest,f] of files) copy(f,join(stage,dest));
json(join(stage,'vendor/kernel/package.json'),{name:'a2p2a-vendored-kernel',private:true});
const {scripts,os,cpu,...pkg} = manifest;
json(join(stage,'package.json'),{...pkg,private:false,files:[...manifest.files,'vendor/kernel/']});
const licensing=spawnSync(process.execPath,[join(root,'tools/generate-third-party-licenses.mjs'),stage,join(stage,generated),join(build,'licenses.json')],{encoding:'utf8'});
if (licensing.status!==0) throw Error(licensing.stderr||String(licensing.error));
console.log(licensing.stdout.trim());
const licenseDoc=join(stage,generated);
const reference=readFileSync(join(root,generated),'utf8').replace(/\r\n/g,'\n');
const appendix=reference.slice(reference.indexOf('## LGPL-3.0-or-later components'),reference.indexOf('## 自动生成的依赖清单 / Generated dependency inventory'));
if(!appendix.startsWith('## LGPL-3.0-or-later components')||!appendix.includes('## 来源登记 / Provenance'))throw Error('Missing license supplement');
const inventoryMD=readFileSync(licenseDoc,'utf8').replace(/^# Third-party licenses\n+/, '');
writeFileSync(licenseDoc,'# Third-party licenses\n\n'+appendix.trimEnd()+'\n\n<a id="generated-dependency-inventory"></a>\n\n## 自动生成的依赖清单 / Generated dependency inventory\n\n'+inventoryMD);
console.log(`Domino: excluded ${excludedDominoTests.files} test files (${excludedDominoTests.w3c} W3C/NIST), retained package LICENSE.`);
const inventory=[...packages.values()].map(({path,meta,bytes,dir})=>({path,name:meta.name,version:meta.version,bytes,input:dir})).sort((a,b)=>a.path.localeCompare(b.path,'en'));
const hashes=Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b,'en')).map(([path,file])=>[path,createHash('sha256').update(readFileSync(file)).digest('hex')]));
json(join(build,'graph.json'),{stage,catalog:[...catalogEntries.keys()],stageImports:Object.fromEntries([...stageImports].map(([file,items])=>[slash(relative(root,file)),items.map(({spec,value})=>({spec,value}))])),dependencyNotices:Object.fromEntries(dependencyNotices),excludedDominoTests,requiredDsh,dshEntries:[...dshEntries].sort(),packages:inventory,appSources:appSources.length,sdkTrim:[...sdkTrim],artifactTrim:[...artifactTrim],sdkOmitted,artifactOmittedByClass,retainedCandidates:Object.fromEntries(retainedCandidates),manifestRuntimeTargets:[...runtimeMetadata].sort(),manifestTypeTargets:[...typeMetadata].sort(),omittedArtifacts:Object.fromEntries(omittedArtifacts),runtimeSources:runtimeQueue.size,runtimeEdges:[...runtimeEdges].sort(),manifestEdges:[...manifestEdges].sort(),skipped:[...skipped].sort(),computed:[...computed].sort(),specifiers:[...specifiers].sort(),runtimeInputs:[...runtimeQueue].map(([f,p])=>slash(join(p.path,relative(p.dir,f)))).sort(),hashes});
console.log(`DSH roots (${dshEntries.size}; ${requiredDsh.length} explicit): ${[...dshEntries].sort().join(', ')}`);
console.log(`Packaged ${packages.size} instances (${new Set(inventory.map(x=>x.name)).size} names); scanned ${appSources.length} product sources and ${runtimeQueue.size} reachable dependency sources, copied ${files.size} dependency files.`);
console.log(`Staged: ${stage}`);
console.log(`Graph: ${join(build,'graph.json')}`);
json(join(buildRoot,'self-contained-latest.json'),{stage});
