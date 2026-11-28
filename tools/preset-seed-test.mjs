import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {loadPresets} from '../src/presets.mjs';
import {childEnv} from './_test-env.mjs';

/** 首次配好后必须真的有一套思考预设（否则模型没得挑）。 */
const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen-seed-'));
writeFileSync(join(home,'models.json'),JSON.stringify({
 version:1,
 items:[{id:'main',label:'main',baseURL:'http://127.0.0.1:1/v1',model:'m1',apiKeyEnv:'SHEN_API_KEY',
  contextWindow:65536,maxTokens:8192,reasoningEffort:'',reasoningEfforts:null,note:''}],
 frontend:'main',backend:'main',
}));
writeFileSync(join(home,'credentials.json'),JSON.stringify({keys:{SHEN_API_KEY:'sk-test-not-real'}}));

assert.equal(loadPresets(home).length,0,'起点不该有预设');

/** 跑一次会走完整启动路径的命令（--version 会提前返回，走不到播种那一步）。 */
async function runOnce(){
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning',join(here,'..','bin','shen.mjs'),'说一句话'],{
  env:childEnv({SHEN_HOME:home}),stdio:['ignore','pipe','pipe'],
 });
 let out='';child.stdout.setEncoding('utf8');child.stdout.on('data',c=>{out+=c;});
 child.stderr.setEncoding('utf8');child.stderr.on('data',c=>{out+=c;});
 const timer=setTimeout(()=>{try{child.kill();}catch{}},20000);
 await new Promise(resolve=>child.on('exit',resolve));
 clearTimeout(timer);
 return out;
}

await runOnce();

const seeded=loadPresets(home);
assert.ok(seeded.length>=3,`启动后必须有默认预设，实际：${JSON.stringify(seeded)}`);
assert.ok(seeded.some(item=>item.name==='快'),'要有“快”');
assert.ok(seeded.some(item=>item.name==='深思'),'要有“深思”');
const deep=seeded.find(item=>item.name==='深思');
assert.equal(deep.effort,'high','深思预设要真的是 high');
assert.ok(existsSync(join(home,'presets.json')),'要落盘');

// 再启动一次不能覆盖用户改过的预设
writeFileSync(join(home,'presets.json'),JSON.stringify([{name:'我自己定的',note:'别动我',model:'',effort:'low'}]));
await runOnce();
const after=loadPresets(home);
assert.equal(after.length,1,`用户改过的预设不能被重新播种：${JSON.stringify(after)}`);
assert.equal(after[0].name,'我自己定的');
assert.match(readFileSync(join(home,'presets.json'),'utf8'),/别动我/);

console.log('shen preset-seed tests: OK');
