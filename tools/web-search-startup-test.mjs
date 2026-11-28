import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {childEnv} from './_test-env.mjs';

const root=join(import.meta.dirname,'..');
const cli=join(root,'bin','shen.mjs');
const home=mkdtempSync(join(tmpdir(),'web-search-startup-'));
const hints={
 en:'Detected an API key; enable the web-search plugin to use DeepSeek search (/plugins enable web-search)',
 'zh-CN':'检测到 API key；启用 web-search 插件即可使用 DeepSeek 搜索（/plugins enable web-search）',
};
const key='web-search-test-placeholder';
const model={id:'test',model:'test',baseURL:'http://127.0.0.1:1/v1',apiKeyEnv:'MODEL_TEST_KEY'};
const save=(name,json)=>writeFileSync(join(home,name),JSON.stringify(json));
function run(label,lang,overrides={},input='/exit\n',args=[]){
 const env=childEnv({A2P2A_HOME:home,SHEN_HOME:home,SHEN_LANG:lang,
  SHEN_DSH_ANCHOR:process.env.SHEN_DSH_ANCHOR,MODEL_TEST_KEY:key,NO_COLOR:'1',
  NODE_OPTIONS:'--no-warnings',NODE_DISABLE_COMPILE_CACHE:'1',...overrides});
 delete env.DEEPSEEK_API_KEY;
 const child=spawnSync(process.execPath,[cli,...args],{
  cwd:home,env,input,encoding:'utf8',timeout:20000,windowsHide:true,
 });
 console.log(`${label} (SHEN_LANG=${lang}) exit=${child.status}`);
 process.stdout.write(child.stdout||'');
 if(child.stderr)process.stderr.write(child.stderr);
 assert.ifError(child.error);
 assert.equal(child.status,0,child.stderr||child.stdout);
 assert.equal(child.stderr,'');
 assert.ok(!child.stdout.includes(key),'must not log a key');
 return child.stdout;
}
function assertHint(output,lang,count){
 const lines=output.split(/\r?\n/);
 assert.equal(lines.filter(line=>line===hints[lang]).length,count);
 assert.equal(lines.filter(line=>Object.values(hints).includes(line)).length,count);
}

try{
 save('models.json',{version:1,frontend:'test',backend:'test',items:[model]});
 save('config.json',{sessionId:'web-search-startup',baseURL:model.baseURL,model:model.model});
 assertHint(run('startup without a search key','en'),'en',0);
 assertHint(run('startup with an empty search key','en',{SHEN_API_KEY:'   '}),'en',0);
 for(const lang of ['en','zh-CN']){
  assertHint(run('startup with SHEN_API_KEY, default off',lang,{SHEN_API_KEY:key}),lang,1);
  const help=run('--help',lang,{},'', ['--help']);
  assert.match(help,lang==='en'?/List MCP servers registered at startup/:/查看本次启动登记的 MCP 服务器/);
  assertHint(help,lang,0);
 }
 assertHint(run('startup with suffixed search key only','en',{SHEN_API_KEY_TEST:key}),'en',1);
 save('credentials.json',{version:1,keys:{SHEN_API_KEY:key}});
 assertHint(run('startup with locally stored search key','en'),'en',1);
 save('credentials.json',{version:1,keys:{}});
 const enable=run('interactive /plugins enable web-search','en',{SHEN_API_KEY:key},
  '/plugins enable web-search\n/plugins show web-search\n/exit\n');
 assertHint(enable,'en',1);
 assert.match(enable,/web_search\b/);
 assert.match(enable,/Frontend tools refreshed\. The session was retained/);
 assert.doesNotMatch(enable,/Could not refresh frontend tools/);
 assert.equal(JSON.parse(readFileSync(join(home,'plugins.json'),'utf8')).plugins['web-search'].enabled,true);
 assertHint(run('startup with search key and plugin explicitly enabled','en',{SHEN_API_KEY:key}),'en',0);
 const disable=run('standalone plugins disable web-search','en',{SHEN_API_KEY:key},'',
  ['plugins','disable','web-search']);
 assert.match(disable,/web-search is disabled/);
 assert.doesNotMatch(disable,/Could not refresh frontend tools/);
 assert.equal(JSON.parse(readFileSync(join(home,'plugins.json'),'utf8')).plugins['web-search'].enabled,false);
 assertHint(run('startup with search key and plugin explicitly disabled','en',{SHEN_API_KEY:key}),'en',1);
 console.log('PASS: localized startup hints, no secrets, real enable command, and --help');
}finally{
 rmSync(home,{recursive:true,force:true});
}
