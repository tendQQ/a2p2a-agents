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
const syncInline = process.argv.includes('--sync-inline');
const inlineSource = join(root, 'src/kernel');
const inlinePrefix = 'src/kernel/';
const appFiles = new Set(), packages = new Map(), specifiers = new Set(), computed = new Set();
const skipped = new Set(), manifestEdges = new Set(), dshEntries = new Set(), files = new Map();
const inlineEdits = new Map(), inlineEntries = {};
const omittedArtifacts = new Map();
const allFilePaths = new Map();
const runtimeReferences = new Set(), runtimeMetadata = new Set(), typeMetadata = new Set(), retainedCandidates = new Map();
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
const dependencyNotices=new Map(), licenseExcerpts=new Map();
const distPath=(pkg,file)=>slash(join(pkg.path,relative(pkg.dir,file)));
function protectedMarkdown(file) {
 return file.split('/').some(x=>/^(?:licen[sc]es?|notice|copying|copyright|unlicense|attribution|third[-_ ]?party)(?:$|[._ -])/i.test(x));
}
const kernelModules = 'vendor/kernel/node_modules';
const releasePluginIds = readJSON(join(root,'plugins/index.json')).plugins
 .filter(row=>row.bundled===true).map(row=>row.id).sort();
const pluginFiles = ['plugins/index.json',...releasePluginIds.map(id=>`plugins/${id}/`)].sort();
if (JSON.stringify(manifest.files.filter(x=>x.startsWith('plugins/')).sort()) !== JSON.stringify(pluginFiles)) {
 throw Error('Release plugin allowlist differs from bundled entries in plugins/index.json');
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
 for (const file of walk(path)) if (!under(inlineSource,file)) appFiles.add(file);
}

// Copy packages into the same relative Node lookup positions as their offline inputs.
const rootInputs = [moduleRoot, productionModules].filter(Boolean).map(dir => ({dir,slot:kernelModules}));
const isFile = p => !!statSync(p,{throwIfNoEntry:false})?.isFile();
const key = (slot, name) => slot === kernelModules && name.startsWith('@deepseek-ai/')
 ? inlinePrefix + name.slice('@deepseek-ai/'.length) : slash(join(slot,name));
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
// Keep the existing loader index stable when an application caller is removed.
// These shipped compatibility entries are not inferred from product call sites.
const compatibleDsh = ['dsh-scope','dsh-timeout','schemastery'];
const requiredDsh = [
 'cordis','dsh-attachment-local','dsh-compaction-basic','dsh-launch-environment','dsh-llm',
 'dsh-llm-pi-ai','dsh-session-persistence-jsonl','dsh-system-prompt','dsh-tool-web','dsh-web','dsh-web-fetch-http',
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
 inlineEntries[name] = './'+distPath(row,target).slice(inlinePrefix.length);
 queue(target,row);
}
for (const name of [...requiredDsh,...compatibleDsh]) dsh(name);
for (const id of releasePluginIds) {
 const file=join(root,'plugins',id,'package.json');
 if (!appFiles.has(file))continue;
 const meta=readJSON(file);
 for (const name of Object.keys({...meta.dependencies,...meta.peerDependencies,...meta.optionalDependencies})) {
  if (name===manifest.name && meta.peerDependencies?.[name] && !meta.dependencies?.[name] && !meta.optionalDependencies?.[name]) continue;
  throw Error(`Unexpected external dependency in bundled plugin ${id}: ${name}; declare its runtime resolver before adding it`);
 }
}

const literal = n => n?.type === 'Literal' && typeof n.value === 'string' ? n.value
 : n?.type === 'TemplateLiteral' && n.expressions.length === 0 ? n.quasis[0].value.cooked : null;
function edge(file, spec, kind, pkg, arg, rawOffsets = true) {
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
   if (!appFiles.has(target)) throw Error('Missing release file: '+label);
   return;
  }
  if (spec==='a2p2a-agents/host') {
   const target=manifest.exports?.['./host'];
   if (!target || !appFiles.has(join(root,target))) throw Error('Missing public host API export: '+label);
   return;
  }
  // npm-source extracts with the npm CLI's own tar dependency; it is never resolved from the host.
  if (path==='src/plugins/remote-source.mjs' && kind==='require' && spec==='tar') return;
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
 if (owner!==pkg && (pkg.path.startsWith(inlinePrefix) || owner.path.startsWith(inlinePrefix))) {
  if(!arg)throw Error(`Inline import cannot be translated safely: ${label}`);
  const from=distPath(pkg,file), to=distPath(owner,target);
  const rel=slash(relative(dirname(from),to));
  const edits=inlineEdits.get(from)??[];
  edits.push({start:arg.start,end:arg.end,spec,rawOffsets,value:rel.startsWith('.')?rel:'./'+rel});inlineEdits.set(from,edits);
 }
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
   const targets=new Set();
   for (const get of [()=>createRequire(anchor).resolve(spec),()=>fileURLToPath(import.meta.resolve(spec,pathToFileURL(anchor).href))]){
    let target;try{target=get();}catch{continue;}
    if(under(pkg.dir,target)&&isFile(target)){
     const dest=distPath(pkg,target);runtimeReferences.add(dest);runtimeMetadata.add(dest);
     targets.add(target);
     if(artifactGroup(target)==='ts')queue(target,pkg);
    }
   }
   // Both sides of a dual export must be relocated, even when no current
   // application call site reaches one side. Pure ESM packages keep the
   // existing reachability rules; retained but unused public subpaths can
   // belong to optional features outside this build's runtime closure.
   if(pkg.path.startsWith(inlinePrefix)&&targets.size>1)for(const target of targets)queue(target,pkg);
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
   // Domino ships Yarn maintainer files, not runtime plugins for this host.
   if(pkg.meta.name==='@mixmark-io/domino'&&rel.startsWith('.yarn/')&&!protectedMarkdown(rel)){
    if(runtimeReferences.has(dest))throw Error('Domino Yarn metadata became a runtime target: '+dest);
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
   // Keep only the complete MIT grant embedded in this exact dependency's README.
   // The license generator copies it into the release inventory, then indexes this file.
   if (pkg.meta.name==='data-uri-to-buffer'&&pkg.meta.version==='4.0.1'&&rel==='README.md') {
    const notice=distPath(pkg,join(pkg.dir,'LICENSE-from-README.txt'));
    if(files.has(notice))throw Error('Unexpected license collision: '+notice);
    const readme=readFileSync(f,'utf8');
    const grant=/(?:^|\n)(\(The MIT License\)\r?\n\r?\nCopyright \(c\) 2014 Nathan Rajlich[\s\S]*?(?:OUT OF OR IN CONNECTION WITH THE|OUT OF OR IN CONNECTION WITH)\s+SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE\.)(?=\r?\n)/.exec(readme)?.[1];
    if(!grant)throw Error('Missing expected MIT grant in '+f);
    const bytes=Buffer.from(grant+'\n');
    files.set(notice,f);licenseExcerpts.set(notice,bytes);dependencyNotices.set(notice,dest);pkg.bytes+=bytes.length;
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
 const ts=/\.[cm]?ts$/i.test(file);
 const body=ts?stripTypeScriptTypes(text,{mode:'transform'}):text;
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
   else edge(file,spec,kind,pkg,arg,!ts);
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
const bytesOf = (dest,f) => {
 if(licenseExcerpts.has(dest))return licenseExcerpts.get(dest);
 const edits=inlineEdits.get(dest);
 if(!edits)return readFileSync(f);
 let text=readFileSync(f,'utf8');
 const patched=new Map();
 for(const {start,end,value,spec,rawOffsets} of edits){
  if(rawOffsets){patched.set(start,{start,end,value});continue;}
  // Node's TS transform changes offsets. Locate only exact quoted specifiers
  // in source import/from/require sites. Type-only references to the same
  // package also follow the relocated specifier.
  const pattern=new RegExp(`(?:\\bfrom\\s*|\\bimport\\s*(?:\\(\\s*)?|\\brequire\\s*\\(\\s*)(["'])${RegExp.escape(spec)}\\1`,'g');
  const matches=[...text.matchAll(pattern)];
  if(!matches.length)throw Error(`Unaccounted inline TypeScript import: ${dest} → ${spec}`);
  for(const match of matches){
   const last=match.index+match[0].length, first=last-spec.length-2;
   patched.set(first,{start:first,end:last,value});
  }
 }
 for(const {start,end,value} of [...patched.values()].sort((a,b)=>b.start-a.start)) text=text.slice(0,start)+JSON.stringify(value)+text.slice(end);
 return Buffer.from(text);
};
for(const pkg of packages.values())if(pkg.path.startsWith(inlinePrefix)&&!files.has(pkg.path+'/LICENSE'))throw Error(`Missing original license: ${pkg.path}`);
const entryPath=inlinePrefix+'entries.json';
const inlineIndex=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(inlineEntries).sort(([a],[b])=>a.localeCompare(b,'en'))),null,2)+'\n');
const inlineBytes=new Map([[entryPath,inlineIndex]]);
for (const [dest,f] of files) if(dest.startsWith(inlinePrefix))inlineBytes.set(dest,bytesOf(dest,f));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
if(syncInline){
 if(existsSync(inlineSource)||existsSync(join(root,'vendor/kernel')))throw Error('Refusing to overwrite src/kernel; materialize into a fresh checkout');
}else{
 const differences=[];
 for(const [dest,bytes] of inlineBytes){
  const file=join(root,dest);
  if(!existsSync(file)){differences.push(`${dest}: missing, expected sha256=${digest(bytes)}`);continue;}
  const actual=readFileSync(file);
  if(!actual.equals(bytes))differences.push(`${dest}: actual sha256=${digest(actual)}, expected sha256=${digest(bytes)}${files.has(dest)?` (source ${files.get(dest)})`:''}`);
 }
 if(existsSync(inlineSource))for(const f of walk(inlineSource)){
  const dest=slash(relative(root,f));
  if(!inlineBytes.has(dest))differences.push(`${dest}: unexpected file`);
 }
 if(differences.length)throw Error('Inline tree differs from offline input:\n'+differences.sort().join('\n'));
 console.log(`Inline tree verified: ${inlineBytes.size} files including ${entryPath}; no byte or path differences.`);
}

const buildRoot = join(root,'dist');
mkdirSync(buildRoot,{recursive:true});
const build = mkdtempSync(join(buildRoot,'self-contained-'));
const stage = join(build,'package');
const copy = (from,to) => { mkdirSync(dirname(to),{recursive:true}); copyFileSync(from,to); };
const write = (to,bytes,options) => { mkdirSync(dirname(to),{recursive:true}); writeFileSync(to,bytes,options); };
for (const f of appFiles) copy(f,join(stage,relative(root,f)));
for (const id of releasePluginIds) {
 const plugin=readJSON(join(stage,'plugins',id,'shen-plugin.json'));
 if(plugin.id!==id||plugin.defaultEnabled!==(id==='ui-web'))throw Error(`Invalid bundled plugin id or defaultEnabled: ${id}`);
}
for(const [dest,f] of files){
 const bytes=inlineBytes.get(dest)??bytesOf(dest,f);
 if(syncInline)write(join(root,dest),bytes,{flag:'wx'});
 write(join(stage,dest),bytes);
}
if(syncInline)write(join(root,entryPath),inlineIndex,{flag:'wx'});
write(join(stage,entryPath),inlineIndex);

const vendorAnchor={name:'a2p2a-vendored-dependencies',private:true};
json(join(stage,'vendor/kernel/package.json'),vendorAnchor);
if(syncInline)json(join(root,'vendor/kernel/package.json'),vendorAnchor);
const {scripts,os,cpu,...pkg} = manifest;
json(join(stage,'package.json'),{...pkg,private:false,files:[...manifest.files,'vendor/kernel/']});
// The reviewed disclosure is the package index. Inventory generation is audit-only.
const reference = join(root, generated);
const book = readFileSync(reference, 'utf8');
for (const heading of ['## LGPL-3.0-or-later components', '## 来源登记 / Provenance', '## Declared vs. shipped license discrepancies', '## Known gaps (searched, not found)', '## Missing license texts']) {
 if (!book.split(/\r?\n/).includes(heading)) throw Error('Missing reviewed license heading: ' + heading);
}
if (!manifest.files.includes('LICENSES/')) throw Error('Release must include LICENSES/');
copy(reference, join(stage, generated));
const licensing=spawnSync(process.execPath,[join(root,'tools/generate-third-party-licenses.mjs'),stage,join(build,'THIRD-PARTY-LICENSES.generated.md'),join(build,'licenses.json')],{encoding:'utf8'});
if (licensing.status!==0) throw Error(licensing.stderr||String(licensing.error));
console.log(licensing.stdout.trim());
console.log(`Domino: excluded ${excludedDominoTests.files} test files (${excludedDominoTests.w3c} W3C/NIST), retained package LICENSE.`);
const inventory=[...packages.values()].map(({path,meta,bytes,dir})=>({path,name:meta.name,version:meta.version,bytes,input:dir})).sort((a,b)=>a.path.localeCompare(b.path,'en'));
const hashes=Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b,'en')).map(([path,file])=>[path,digest(inlineBytes.get(path)??bytesOf(path,file))]));
hashes[entryPath]=digest(inlineIndex);
json(join(build,'graph.json'),{stage,dependencyNotices:Object.fromEntries(dependencyNotices),excludedDominoTests,requiredDsh,compatibleDsh,dshEntries:[...dshEntries].sort(),packages:inventory,appSources:appSources.length,sdkTrim:[...sdkTrim],artifactTrim:[...artifactTrim],sdkOmitted,artifactOmittedByClass,retainedCandidates:Object.fromEntries(retainedCandidates),manifestRuntimeTargets:[...runtimeMetadata].sort(),manifestTypeTargets:[...typeMetadata].sort(),omittedArtifacts:Object.fromEntries(omittedArtifacts),runtimeSources:runtimeQueue.size,runtimeEdges:[...runtimeEdges].sort(),manifestEdges:[...manifestEdges].sort(),skipped:[...skipped].sort(),computed:[...computed].sort(),specifiers:[...specifiers].sort(),runtimeInputs:[...runtimeQueue].map(([f,p])=>slash(join(p.path,relative(p.dir,f)))).sort(),hashes});
console.log(`DSH roots (${dshEntries.size}; ${requiredDsh.length} explicit, ${compatibleDsh.length} compatibility): ${[...dshEntries].sort().join(', ')}`);
console.log(`Packaged ${packages.size} instances (${new Set(inventory.map(x=>x.name)).size} names); scanned ${appSources.length} product sources and ${runtimeQueue.size} reachable dependency sources, copied ${files.size} dependency files.`);
console.log(`Staged: ${stage}`);
console.log(`Graph: ${join(build,'graph.json')}`);
json(join(buildRoot,'self-contained-latest.json'),{stage});
