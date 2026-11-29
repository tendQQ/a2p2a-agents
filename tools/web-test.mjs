import './host-peer-test-setup.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKernel} from '../src/runtime.mjs';
import {webPageTools} from '../src/web-tools.mjs';

const {parseSearchHtml,parseBingHtml}=await import('../plugins/web-search/index.mjs');

/** 基础联网：抓取工具要挂上、要拦内网；搜索解析器继续通过样本测试。 */
const home=mkdtempSync(join(tmpdir(),'shen-webt-'));

// Bing 结果页解析（默认引擎）
const bingSample='<ol id="b_results">'
 +'<li class="b_algo"><h2><a href="https://example.com/a">标题一 &amp; 说明</a></h2><p>这是摘要一</p></li>'
 +'<li class="b_algo"><h2><a href="https://example.org/b">标题二</a></h2><p>摘要二</p></li>'
 +'</ol>';
const bingParsed=parseBingHtml(bingSample);
assert.equal(bingParsed.length,2,'Bing 要能解析出两条结果');
assert.equal(bingParsed[0].url,'https://example.com/a');
assert.equal(bingParsed[0].title,'标题一 & 说明','HTML 实体要还原');
assert.match(bingParsed[0].snippet,/这是摘要一/,'摘要要抽出来');
assert.equal(bingParsed[1].title,'标题二');

// 搜索结果页解析（纯函数）
const sample=`<div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa">第一条 &amp; 标题</a>
<a class="result__snippet">这是第一条的片段</a></div>
<div class="result"><a rel="nofollow" class="result__a" href="https://example.org/b">第二条</a></div>`;
const parsed=parseSearchHtml(sample);
assert.equal(parsed.length,2,'要能解析出两条结果');
assert.equal(parsed[0].url,'https://example.com/a','跳转链接要还原成真地址');
assert.equal(parsed[0].title,'第一条 & 标题','HTML 实体要还原');
assert.match(parsed[0].snippet,/第一条的片段/);

// Search requests and provider failures are covered by web-search-plugin-test.mjs.
const opened=[];
const tools=Object.fromEntries(webPageTools({openURL:url=>{opened.push(url);return true;}}).map(t=>[t.name,t]));
const call=(t,args)=>t.execute(args,{signal:new AbortController().signal});

 const open=await call(tools.web_open,{url:'https://example.com/x'});
 assert.equal(open.opened,'https://example.com/x');
 assert.deepEqual(opened,['https://example.com/x']);
 await assert.rejects(()=>call(tools.web_open,{url:'file:///etc/passwd'}),/http\/https/,'只许 http/https');

 // 内核里的联网：抓取工具要挂上，且必须拒绝内网地址（SSRF 防护）
 const kernel=await createKernel({
  models:[{id:'m',baseURL:'http://127.0.0.1:1/v1',model:'x',apiKeyEnv:'K',contextWindow:8192,maxTokens:1024}],
  home,persona:'x',onEvent:()=>{},web:{fetch:true,search:false}});
 try{
  assert.equal(kernel.hasWeb(),true,'联网要挂上');
  const names=kernel.ctx.get('tools').schemas().map(s=>s.name);
  assert.ok(names.includes('web_fetch'),`要有 web_fetch：${names.join(',')}`);
  await assert.rejects(()=>kernel.ctx.get('web').fetch({url:'http://127.0.0.1:1/'}),/non-public|内网|private/i,
   'web_fetch 必须拒绝内网地址');
 }finally{await kernel.close();}
 console.log('shen web tests: OK');
