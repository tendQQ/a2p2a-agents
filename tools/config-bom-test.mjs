import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

/**
 * 回归：**带 UTF-8 BOM 的配置文件必须能读**。
 *
 * 怎么发现的：写"微信里能打斜杠命令"的端到端测试时，用 PowerShell 造了一个
 * `wechat.json`，结果 `/wechat on` 回一句"还没登录微信"——查了半天，
 * 因为 PowerShell 的 `Set-Content -Encoding UTF8` 会**加 BOM**，
 * 而 `readJson` 直接 `JSON.parse` 带 BOM 的文本会抛，然后**静默**返回兜底值。
 *
 * 为什么这值得单独钉住：记事本和 PowerShell **默认都会加 BOM**，
 * 所以用户手改一次配置就可能撞上，表现是"明明配了，它却说没配"，
 * 而且错误信息完全不指向真因。测试里用 writeFileSync 是复现不出来的——
 * 必须**显式**造一个带 BOM 的文件。
 */
const home=mkdtempSync(join(tmpdir(),'shen-bom-'));
// ★ 必须在 import config.mjs **之前**设好：HOME 是模块加载时算出来的，
// 不设就会读到用户真实的 ~/.shen（第一版就踩了这个，读到了真实配置）。
process.env.SHEN_HOME=home;
const BOM='\uFEFF';
const withBom=(file,value)=>writeFileSync(join(home,file),BOM+JSON.stringify(value,null,2),'utf8');

try{
 // ---------- ① config.json ----------
 withBom('config.json',{baseURL:'https://example.com/v1',model:'m',sessionId:'shen-bom1'});
 const {loadConfig,HOME}=await import('../src/config.mjs');
 assert.equal(HOME,home,`必须用临时目录，实际 ${HOME}`);
 const config=loadConfig();
 assert.equal(config.sessionId,'shen-bom1',`带 BOM 的 config.json 要能读：${JSON.stringify(config)}`);
 assert.equal(config.model,'m');

 // ---------- ② models.json ----------
 withBom('models.json',{version:1,frontend:'main',backend:'main',
  items:[{id:'main',label:'默认',baseURL:'https://example.com/v1',model:'m',apiKeyEnv:'SHEN_BOM_KEY'}]});
 const {loadRegistry}=await import('../src/models.mjs');
 const registry=loadRegistry(HOME);
 assert.equal(registry.items.length,1,'带 BOM 的 models.json 要能读出模型');
 assert.equal(registry.items[0].id,'main');
 assert.equal(registry.frontend,'main');

 // ---------- ③ wechat.json（就是踩到的那个）----------
 withBom('wechat.json',{token:'t',base_url:'https://example.com',account_id:'<CONTACT>'});
 const {loadWechat}=await import('../plugins/connector-wechat/protocol.mjs');
 const wechat=loadWechat(HOME);
 assert.ok(wechat,`带 BOM 的 wechat.json 要能读（不然会误报"还没登录微信"）：${JSON.stringify(wechat)}`);
 assert.equal(wechat.accountId,'<CONTACT>');

 // ---------- ④ 没 BOM 的照旧能读（别把正常路径改坏）----------
 writeFileSync(join(home,'wechat.json'),JSON.stringify({token:'t2',base_url:'https://x',account_id:'<CONTACT>'}),'utf8');
 assert.equal(loadWechat(HOME).accountId,'<CONTACT>','不带 BOM 的照旧');

 // ---------- ⑤ 真的坏文件还是回兜底，不能抛 ----------
 writeFileSync(join(home,'wechat.json'),'这不是 JSON','utf8');
 assert.equal(loadWechat(HOME),null,'坏文件要回兜底而不是抛');

 // ---------- ⑥ 我们自己写的文件不许带 BOM（不然自己都读不回来）----------
 const {atomicJson}=await import('../src/storage.mjs');
 atomicJson(join(home,'self.json'),{ok:true});
 const bytes=readFileSync(join(home,'self.json'));
 assert.notDeepEqual([...bytes.slice(0,3)],[0xEF,0xBB,0xBF],'atomicJson 不能写 BOM');
 console.log('  配置文件：带 BOM 能读、不带照旧、坏文件回兜底、自己写的不带 BOM ✔');

 console.log('shen config-bom tests: OK（记事本/PowerShell 改过的配置也读得回来）');
}catch(error){
 console.error('shen config-bom tests: FAILED');
 throw error;
}
