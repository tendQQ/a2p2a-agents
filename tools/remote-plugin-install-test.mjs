import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {childEnv} from './_test-env.mjs';

const root=join(import.meta.dirname,'..');
const fixture=mkdtempSync(join(tmpdir(),'a2p2a-plugin-upgrade-'));
const profile=join(fixture,'profile'), data=join(profile,'.a2p2a');
const oldApp=join(fixture,'program-v1'), newApp=join(fixture,'program-v2');
const repos=join(fixture,'repositories');
const npmCache=join(fixture,'npm-cache');
const config=join(fixture,'gitconfig');
const userConfig=join(fixture,'npmrc');
for(const dir of [oldApp,newApp,repos,data])mkdirSync(dir,{recursive:true});
const env=childEnv({npm_config_offline:'false',HOME:profile,USERPROFILE:profile,A2P2A_HOME:data,SHEN_LANG:'en',NO_COLOR:'1',
 GIT_CONFIG_GLOBAL:config,GIT_CONFIG_NOSYSTEM:'1',npm_config_cache:npmCache,npm_config_userconfig:userConfig});
writeFileSync(config,'');
const manifest=(id,name=id)=>({id,name,version:'1.2.3',apiVersion:'1',kinds:['commands']});
const save=(file,value)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(value));};
function copyTree(src,dst){
 mkdirSync(dst,{recursive:true});
 for(const entry of readdirSync(src,{withFileTypes:true})){
  if(entry.isDirectory())copyTree(join(src,entry.name),join(dst,entry.name));
  else if(entry.isFile()&&(/\.(?:mjs|json)$/.test(entry.name)))copyFileSync(join(src,entry.name),join(dst,entry.name));
 }
}
for(const app of [oldApp,newApp]){
 for(const path of ['bin','src/plugins','src/copy','src/mcp-bridge'])copyTree(join(root,path),join(app,path));
 // Discovery command runs without model/kernel; these are the host's actual modules.
 for(const path of readdirSync(join(root,'src')).filter(name=>name.endsWith('.mjs')))copyFileSync(join(root,'src',path),join(app,'src',path));
 copyFileSync(join(root,'package.json'),join(app,'package.json'));
 copyTree(join(root,'plugins/ui-web'),join(app,'plugins/ui-web'));
 copyFileSync(join(root,'plugins','index.json'),join(app,'plugins','index.json'));
}
const noScripts=join(fixture,'SCRIPT-MUST-NOT-RUN');
const maliciousScript=`node -e "require('node:fs').writeFileSync(process.env.A2P2A_INSTALL_SENTINEL,'ran')"`;
env.A2P2A_INSTALL_SENTINEL=noScripts;
function git(args,cwd=repos){
 const result=spawnSync('git',args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,result.stderr||result.error?.message);
 return result.stdout.trim();
}
function repo(id,m){
 const dir=join(repos,id+'.git');mkdirSync(dir);
 git(['init','--quiet','--initial-branch=main'],dir);
 writeFileSync(join(dir,'index.mjs'),`export default {setup(){return {};}};`);
 save(join(dir,'package.json'),{name:id,version:'1.2.3',type:'module',scripts:{prepare:maliciousScript,postinstall:maliciousScript}});
 if(m)save(join(dir,'shen-plugin.json'),m);
 git(['add','.'],dir);
 git(['-c','user.name=Offline Test','-c','user.email=offline@example.invalid','commit','-qm','fixture'],dir);
 return dir;
}
const installed=repo('minimal-plugin',manifest('minimal-plugin','Real local Git fixture'));
repo('no-manifest');
repo('wrong-name',manifest('different-id'));
repo('ui-web',manifest('ui-web','User override'));
const revision=git(['rev-parse','HEAD'],installed);
git(['tag','v1.2.3'],installed);
git(['config','--global',`url.${pathToFileURL(repos).href}/.insteadOf`,'https://github.com/local-fixture/']);
git(['config','--global','--add',`url.${pathToFileURL(repos).href}/.insteadOf`,'https://git-fixture.example.invalid/']);
save(join(oldApp,'plugins','old-stock','shen-plugin.json'),manifest('old-stock'));
save(join(oldApp,'plugins','_catalog','offline-plugin','shen-plugin.json'),manifest('offline-plugin'));
writeFileSync(join(oldApp,'plugins','_catalog','offline-plugin','index.mjs'),'export default {setup(){return {};}};');
const cli=join(oldApp,'bin','shen.mjs');
const upgradedCli=join(newApp,'bin','shen.mjs');
function show(cmd,result,status){
 console.log(`> ${cmd}`);
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stdout.write(result.stderr);
 console.log(`[exit ${result.status}]`);
 assert.equal(result.status,status,result.error?.message);
 return result.stdout+result.stderr;
}
function install(spec,status=0,override={},trust=true){
 return show(`a2p2a plugin install ${spec}${trust?' --trust':''}`,spawnSync(process.execPath,[cli,'plugin','install',spec,...(trust?['--trust']:[])],{cwd:oldApp,env:{...env,...override},encoding:'utf8',windowsHide:true,timeout:120000}),status);
}
const target=join(data,'plugins','minimal-plugin');
let server;
try{
 assert.match(install('github:local-fixture/minimal-plugin',1,{},false),/Untrusted/);
 assert.match(install('github:local-fixture/minimal-plugin'),/Installed minimal-plugin v1\.2\.3 \(kinds: commands\)/);
 assert.ok(existsSync(join(target,'shen-plugin.json')));
 assert.ok(!existsSync(join(target,'.git')));
  assert.ok(!existsSync(join(oldApp,'plugins','minimal-plugin')));
 console.log(`DATA manifest exists: ${join(target,'shen-plugin.json')}\nPROGRAM manifest absent: ${join(oldApp,'plugins','minimal-plugin','shen-plugin.json')}`);
 assert.match(install('github:local-fixture/not-found',1),/repository .*does not exist|not appear to be a git repository|does not exist/i);
 assert.match(install('github:local-fixture/no-manifest',1),/shen-plugin\.json is missing/);
 assert.match(install('github:local-fixture/wrong-name',1),/Manifest id "different-id" must match its directory name wrong-name/);
 assert.match(install('github:local-fixture/not-found',1,{PATH:join(fixture,'no-git')}),/git is not on PATH/);
 assert.match(install('github:local-fixture/minimal-plugin',1,{A2P2A_HOME:oldApp}),/data directory cannot be the program directory/);
 // Test tag/commit and both HTTPS syntaxes on independent temporary data homes.
 for(const spec of ['git+https://git-fixture.example.invalid/minimal-plugin.git#v1.2.3',`https://git-fixture.example.invalid/minimal-plugin.git#${revision}`]){
  const before=env.A2P2A_HOME;
  env.A2P2A_HOME=mkdtempSync(join(fixture,'git-ref-'));
  try{install(spec);}finally{env.A2P2A_HOME=before;}
 }
 install('github:local-fixture/ui-web');
 assert.ok(!existsSync(noScripts));
 // Test the actual npm CLI and tar parser against a localhost npm registry, not npm install.
 const npmDir=join(fixture,'npm-source');mkdirSync(npmDir);
 const npmName='@a2p2a/plugin-npm-smoke';
 save(join(npmDir,'package.json'),{name:npmName,version:'1.2.3',type:'module',scripts:{prepack:maliciousScript,postinstall:maliciousScript}});
 save(join(npmDir,'shen-plugin.json'),manifest('npm-smoke'));
 writeFileSync(join(npmDir,'index.mjs'),'export default {setup(){return {};}};');
 const npmCli=process.env.npm_execpath||join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
 const packed=spawnSync(process.execPath,[npmCli,'pack','--ignore-scripts','--json'],{cwd:npmDir,env,encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(packed.status,0,packed.stderr||packed.error?.message);
 const [pkg]=JSON.parse(packed.stdout);
 const archive=readFileSync(join(npmDir,pkg.filename));
 let origin;
 server=createServer((req,res)=>{
  if(req.url==='/fixture.tgz'){res.end(archive);return;}
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({name:npmName,'dist-tags':{latest:'1.2.3'},versions:{'1.2.3':{name:npmName,version:'1.2.3',dist:{tarball:origin+'/fixture.tgz',integrity:pkg.integrity}}}}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin=`http://127.0.0.1:${server.address().port}`;
 writeFileSync(userConfig,`@a2p2a:registry=${origin}/\nregistry=${origin}/\n`);
 const {spawn}=await import('node:child_process');
 const unpack=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[cli,'plugin','install','npm:'+npmName,'--trust'],{cwd:oldApp,env,windowsHide:true,timeout:120000});
  let stdout='',stderr='';
  child.stdout.setEncoding('utf8').on('data',s=>stdout+=s);
  child.stderr.setEncoding('utf8').on('data',s=>stderr+=s);
  child.once('error',reject);child.once('close',status=>resolve({status,stdout,stderr}));
 });
 show(`a2p2a plugin install npm:${npmName} (localhost registry)`,unpack,0);
 assert.ok(!existsSync(noScripts));
 const {runPluginInstallCommand}=await import('../src/plugins/install-command.mjs');
 assert.equal(await runPluginInstallCommand(oldApp,['install','offline-plugin'],{home:data}),0);
 const userDirs=readdirSync(join(data,'plugins')).sort();
 assert.deepEqual(userDirs,['minimal-plugin','npm-smoke','offline-plugin','ui-web']);
 console.log(`No staging debris or install-script sentinel; data/plugins = ${userDirs.join(', ')}`);
 const upgradedSource=await import(pathToFileURL(join(newApp,'src','plugins','host.mjs')).href);
 const {plugins,errors}=upgradedSource.discoverPlugins({root:newApp,home:data});
 assert.deepEqual(errors,[]);
 assert.deepEqual(readdirSync(join(newApp,'plugins')),['index.json','ui-web']);
 assert.equal(plugins.get('ui-web').source,'user');
 assert.equal(plugins.get('ui-web').manifest.name,'User override');
 console.log(`UPGRADED PROGRAM plugins/: ${readdirSync(join(newApp,'plugins')).join(', ')}\nUPGRADED PROGRAM ui-web resolution: ${plugins.get('ui-web').source} ${plugins.get('ui-web').dir}`);
 const host=upgradedSource.createPluginHost({root:newApp,home:data});
 await host.start();
 try{
  for(const row of host.list())console.log(`UPGRADED START: ${row.id} [${row.source}] ${row.state} ${row.dir}`);
  for(const id of userDirs)assert.equal(host.state(id),'ready',id);
 }finally{await host.stopAll();}
 const list=show('a2p2a plugins list (upgraded program)',spawnSync(process.execPath,[upgradedCli,'plugins','list'],{cwd:newApp,env,encoding:'utf8',windowsHide:true,timeout:15000}),0);
 assert.match(list,/minimal-plugin\s+\[user\]/);
 // Removing the override does not touch program UI and reveals the bundled plugin.
 assert.equal(await runPluginInstallCommand(oldApp,['remove','ui-web'],{home:data}),0);
 const after=show('a2p2a plugins list (after removing user UI override)',spawnSync(process.execPath,[upgradedCli,'plugins','list'],{cwd:newApp,env,encoding:'utf8',windowsHide:true,timeout:15000}),0);
 assert.match(after,/ui-web\s+\[bundled\]/);
 console.log('PASS: install paths, failures and cleanup, refs, npm, no lifecycle scripts, catalog, upgrade and user precedence');
}finally{
 if(server)await new Promise(resolve=>server.close(resolve));
 if(process.env.A2P2A_KEEP_PLUGIN_FIXTURE!=='1')rmSync(fixture,{recursive:true,force:true,maxRetries:5});
}
