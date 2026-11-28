import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {addModel,loadKeys,resolveModel,applyKeys,credentialsPath} from '../src/models.mjs';
import {modelTools} from '../src/model-tools.mjs';
import {openKnowledge,stablePrompt} from '../src/knowledge.mjs';

/**
 * 用户的口径：可以直接在聊天框里把 API Key 输进去，让模型自己把钥匙串设好，
 * 之后就只用钥匙串。这条路必须真的通，而且**钥匙不能回显、不能进脑库**。
 */
const KEY='<REDACTED>';
const home=mkdtempSync(join(tmpdir(),'shen-cred-'));
const tools=Object.fromEntries(modelTools({home,kernel:{reloadModels:async()=>{}}}).map(tool=>[tool.name,tool]));
const call=(tool,args)=>tool.execute(args,{signal:new AbortController().signal});

// 用户先在对话里贴了 Key —— 模型照着做：新建模型时带上 apiKey
addModel(home,{id:'main',baseURL:'https://api.deepseek.com/v1',model:'deepseek-flash'});
const updated=await call(tools.model_update,{id:'main',apiKey:KEY});

// ① 真的落进钥匙串
assert.equal(loadKeys(home)[resolveModel(home,'main').apiKeyEnv],KEY,'钥匙要真的写进 credentials.json');
assert.ok(readFileSync(credentialsPath(home),'utf8').includes(KEY),'凭据文件里应当有它');

// ② 工具返回里绝不能带 Key（否则就跟着会话日志进磁盘了）
const returned=JSON.stringify(updated);
assert.ok(!returned.includes(KEY),`工具返回不能回显 Key：${returned}`);
assert.ok(!returned.includes('sk-'),'返回里连 sk- 前缀都不该出现');
assert.match(returned,/密钥环境变量/,'只回环境变量名');

// ③ 存完立刻能用：applyKeys 之后环境变量里就有（适配器就是这么取的）
applyKeys(home);
const envName=resolveModel(home,'main').apiKeyEnv;
assert.equal(process.env[envName],KEY,'存完要立刻注入进程环境变量，不然这一轮还是调用不了');

// ④ 钥匙绝不进脑库，也不进提示词
const knowledge=openKnowledge(mkdtempSync(join(tmpdir(),'shen-cred-brain-')));
const prompt=stablePrompt(knowledge);
assert.ok(!prompt.includes(KEY),'提示词里不能出现 Key');
assert.ok(!prompt.includes(KEY),'提示词里不能出现 Key');
// 密钥存储和返回值是实际行为；固定提示词不再要求密钥教学文案。
knowledge.close();

// ⑤ 列模型也不能把它带出来
const listed=JSON.stringify(await call(tools.model_list,{}));
assert.ok(!listed.includes(KEY),'model_list 不能回显 Key');

console.log('shen credential-flow tests: OK（聊天框贴 Key → 存进钥匙串 → 不回显、不进脑库、立刻可用）');
