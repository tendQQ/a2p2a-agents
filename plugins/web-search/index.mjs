import {resolvePluginSettings,resolveCoreSettings} from '../../src/config.mjs';
import {t} from '../../src/i18n.mjs';
import {tool} from '../../src/tool-helper.mjs';
import {fetchFollowing} from '../../src/web-tools.mjs';

/**
 * 默认搜索端点。
 * 原来用 DuckDuckGo，但它在国内基本连不上（实测报 `fetch failed`，
 * 而同期 web_fetch 抓 example.com/python.org 都是 200 —— 网通、只是这个站不可达）。
 * 换成国内可达的 Bing；要换别的搜索引擎就设 SHEN_SEARCH_URL。
 */
const DEFAULT_SEARCH_URL='https://cn.bing.com/search';
const DDG='https://html.duckduckgo.com/html/';
const BUILTIN_ENDPOINTS={
 bing:'https://cn.bing.com/search',
 ddg:DDG,
 duckduckgo:DDG,
};

/** 按引擎种类解析结果页；认不出来就两种都试一遍（自定义端点常见）。 */
function parseFor(endpoint,html,limit){
 const primary=/duckduckgo/i.test(endpoint)?parseSearchHtml(html,limit):parseBingHtml(html,limit);
 if(primary.length)return primary;
 const fallback=/duckduckgo/i.test(endpoint)?parseBingHtml(html,limit):parseSearchHtml(html,limit);
 return fallback;
}

/** Bing 结果页：<li class="b_algo"> 里 <h2><a href> 与摘要。 */
export function parseBingHtml(html,limit=8){
 const text=String(html||'');
 const results=[];
 const blockPattern=/<li[^>]+class="[^"]*b_algo[^"]*"[\s\S]*?<\/li>/gi;
 const anchorPattern=/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i;
 const snippetPattern=/<p[^>]*>([\s\S]*?)<\/p>/i;
 let block;
 while((block=blockPattern.exec(text))&&results.length<limit){
  const anchor=anchorPattern.exec(block[0]);
  if(!anchor)continue;
  const snippet=snippetPattern.exec(block[0]);
  results.push({
   url:decodeHtml(anchor[1]),
   title:stripTags(decodeHtml(anchor[2])).trim(),
   snippet:snippet?stripTags(decodeHtml(snippet[1])).trim().slice(0,300):'',
  });
 }
 if(!results.length){
  // 退路：任何 <h2><a href="http...">文字</a>
  const anyPattern=/<h2[^>]*>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while((match=anyPattern.exec(text))&&results.length<limit){
   const title=stripTags(decodeHtml(match[2])).trim();
   if(title)results.push({url:decodeHtml(match[1]),title,snippet:''});
  }
 }
 return results;
}

/** 从搜索结果页里抽出链接与片段。写得宽容一点，页面结构变了也不至于全空。 */
export function parseSearchHtml(html,limit=8){
 const text=String(html||'');
 const results=[];
 const linkPattern=/<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
 let match;
 while((match=linkPattern.exec(text))&&results.length<limit){
  results.push({url:unwrap(decodeHtml(match[1])),title:stripTags(decodeHtml(match[2])).trim(),snippet:''});
 }
 if(!results.length){
  // 退路：任何 <a href="http...">文字</a>
  const anyPattern=/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  while((match=anyPattern.exec(text))&&results.length<limit){
   const url=unwrap(decodeHtml(match[1]));
   const title=stripTags(decodeHtml(match[2])).trim();
   if(title)results.push({url,title,snippet:''});
  }
 }
 // 片段：紧跟在结果后面的 result__snippet
 const snippetPattern=/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
 const snippets=[];
 let s;
 while((s=snippetPattern.exec(text)))snippets.push(stripTags(decodeHtml(s[1])).trim());
 results.forEach((item,index)=>{if(snippets[index])item.snippet=snippets[index];});
 return results;
}
function stripTags(html){return String(html).replace(/<[^>]*>/g,'').replace(/\s+/g,' ');}
function decodeHtml(text){
 return String(text)
  .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
  .replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,'\'').replace(/&nbsp;/g,' ');
}
/** DuckDuckGo 的跳转链接：uddg= 里才是真地址。没有跳转参数就原样返回，别乱改。 */
function unwrap(url){
 const raw=String(url);
 try{
  const parsed=new URL(raw,DEFAULT_SEARCH_URL);
  const target=parsed.searchParams.get('uddg');
  return target||raw;
 }catch{return raw;}
}

// One authenticated request per search; no retries or redirects carrying our key.
async function deepseekSearch(query,limit,{signal,batchSignal,errorDetailMaxChars}){
 let status=0;
 try{
  if(!process.env.SHEN_API_KEY)throw Error(t('plugin.web-search.error.missing-key'));
  const origin=new URL(process.env.SHEN_API_BASE||'https://api.deepseek.com').origin;
  const response=await fetch(origin+'/v1/tools/search',{
   method:'POST',redirect:'manual',
   headers:{'authorization':'Bearer '+process.env.SHEN_API_KEY,'content-type':'application/json'},
   body:JSON.stringify({query,count:limit,need_content:false,ori_question:query}),
   signal,
  });
  status=response.status;
  const text=await response.text();
  let data;
  try{data=JSON.parse(text);}catch{
   if(status===200)throw Error(t('plugin.web-search.deepseek-search.response-valid-json'));
  }
  // Keep the HTTP status, but never follow a redirect carrying the API key.
  if(status!==200)throw Error(String(data?.error?.message||response.statusText||t('plugin.web-search.deepseek-search.search-request-failed')).slice(0,errorDetailMaxChars));
  const rows=data?.results||data?.data?.results;
  if(!Array.isArray(rows)||!rows.length)throw Error(String(data?.error?.message||t('plugin.web-search.deepseek-search.no-results-were-returned')).slice(0,errorDetailMaxChars));
  const results=rows.slice(0,limit).map(item=>({
   url:item.url,title:item.title,snippet:String(item.snippet||'').slice(0,300),
   score:item.rerank_score,authority:item.authority,date:item.date,site:item.site_name,
  }));
  return {query,count:results.length,results,note:t('plugin.web-search.note.untrusted'),via:'deepseek'};
 }catch(error){
  batchSignal?.throwIfAborted();
  const reason=String(error.message||error).slice(0,errorDetailMaxChars);
  const cause=error.cause?(error.cause.code||error.cause.message):'';
  throw Error(t(status?'plugin.web-search.error.http':'plugin.web-search.error.no-response',{status,reason})
   +(cause?t('plugin.web-search.error.cause',{cause:String(cause).slice(0,errorDetailMaxChars)}):''));
 }
}

function requestSignal(timeoutMs,signal){
 const deadline=AbortSignal.timeout(timeoutMs);
 return signal?AbortSignal.any([signal,deadline]):deadline;
}

function searchTools({searchURL,batch=false,guestPublicGet=false,settings,home}={}){
 const {defaultLimit,maxLimit,batchDefaultPerQuery,batchMaxPerQuery,batchMaxQueries,batchConcurrency,batchTimeoutMs,requestTimeoutMs}=settings;
 const {errorDetailMaxChars}=resolveCoreSettings('diagnostics',home);
 const raw=guestPublicGet?DEFAULT_SEARCH_URL:(searchURL||process.env.SHEN_SEARCH_URL||DEFAULT_SEARCH_URL);
 const alias=String(raw).toLowerCase();
 const endpoint=Object.hasOwn(BUILTIN_ENDPOINTS,alias)?BUILTIN_ENDPOINTS[alias]:raw;
  const searchTool=tool('web_search',t('plugin.web-search.tool.single'),
   {query:{type:'string'},limit:{type:'integer'},engine:{type:'string'}},['query'],async (args,ctx)=>{
    const signal=ctx?.batchSignal;
    signal?.throwIfAborted();
    const query=String(args.query||'').trim();
    if(!query)throw new Error(t('plugin.web-search.search-tool.search-query-required'));
    const limit=Math.max(1,Math.min(maxLimit,Number(args.limit)||defaultLimit));
    let deepseekFailure='';
    const engine=String(args.engine||'').toLowerCase();
    if(!guestPublicGet&&(engine==='deepseek'||(!args.engine&&process.env.SHEN_API_KEY))){
     try{return await deepseekSearch(query,limit,{signal:requestSignal(requestTimeoutMs,signal),batchSignal:signal,errorDetailMaxChars});}
     catch(error){
      signal?.throwIfAborted();
      if(engine==='deepseek')throw error;
      deepseekFailure=error.message;
     }
    }
    // 让模型自己选端点：换引擎/换镜像不用改环境变量
    const chosen=Object.hasOwn(BUILTIN_ENDPOINTS,engine)?BUILTIN_ENDPOINTS[engine]:undefined;
    if(guestPublicGet&&args.engine&&!chosen)throw Error(t('plugin.web-search.search-tool.guests-cannot-use-custom'));
    const useEndpoint=deepseekFailure?DEFAULT_SEARCH_URL:chosen||(args.engine&&/^https?:\/\//.test(String(args.engine))?String(args.engine):endpoint);
    const url=useEndpoint.includes('{query}')?useEndpoint.replace('{query}',encodeURIComponent(query))
     :`${useEndpoint}${useEndpoint.includes('?')?'&':'?'}q=${encodeURIComponent(query)}`;
    if(guestPublicGet){
     const result=await fetchFollowing(url,{guestPublicGet:true,home,signal});
     if(result.status<200||result.status>=300)throw Error(t('plugin.web-search.search-tool.search-service-returned-http', {arg1: `${result.status}`, useEndpoint: `${useEndpoint}`}));
     const results=parseFor(useEndpoint,result.body.toString('utf8'),limit);
     return {query,count:results.length,results,note:t('plugin.web-search.note.legacy')};
    }
    let results;
    try{
     let response;
     try{
      response=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36','accept-language':'zh-CN,zh;q=0.9,en;q=0.8'},signal:requestSignal(requestTimeoutMs,signal)});
     }catch(error){
      throw new Error(t('plugin.web-search.search-tool.could-reach-search-service', {useEndpoint: `${useEndpoint}`, arg2: `${error.message}`}));
     }
     if(!response.ok)throw new Error(t('plugin.web-search.search-tool.search-service-returned-http', {arg1: `${response.status}`, useEndpoint: `${useEndpoint}`}));
     results=parseFor(useEndpoint,await response.text(),limit);
    }catch(error){
     if(!deepseekFailure)throw error;
     throw Error(t('plugin.web-search.error.both-failed',{primary:deepseekFailure,fallback:error.message}));
    }
    const result={query,count:results.length,results,note:t(deepseekFailure?'plugin.web-search.note.untrusted':'plugin.web-search.note.legacy')};
    if(deepseekFailure){
     result.via='bing-fallback';
     result.note+=t('plugin.web-search.note.fallback',{reason:deepseekFailure});
    }
    return result;
   });
 return [
  searchTool,
  // 批量搜索是调研用的：只给后端（前端只留单次小搜索）
  ...(batch?[tool('web_search_batch',t('plugin.web-search.tool.batch'),
   {queries:{type:'array',items:{type:'string'}},perQuery:{type:'integer'}},['queries'],async (args,ctx)=>{
    const queries=(Array.isArray(args.queries)?args.queries:[]).map(String).map(item=>item.trim()).filter(Boolean);
    if(!queries.length)throw new Error(t('plugin.web-search.tools-list.least-one-search-query'));
    if(queries.length>batchMaxQueries)throw new Error(t('plugin.web-search.tools-list.use-most-queries-per',{batchMaxQueries}));
    const limit=Math.max(1,Math.min(batchMaxPerQuery,Number(args.perQuery)||batchDefaultPerQuery));
    const results=Array(queries.length).fill(null);
    const deadline=batchTimeoutMs?AbortSignal.timeout(batchTimeoutMs):null;
    const caller=(deadline||batchConcurrency>1)?ctx?.signal:undefined;
    const signal=deadline&&caller?AbortSignal.any([deadline,caller]):deadline||caller;
    let next=0;
    async function work(){
     while(next<queries.length&&!signal?.aborted){
      const i=next++;
      const query=queries[i];
      try{results[i]={query,...await searchTool.execute({query,limit},{batchSignal:signal})};}
      catch(error){if(!signal?.aborted)results[i]={query,error:String(error.message||error)};}
     }
    }
    await Promise.all(Array.from({length:Math.min(batchConcurrency,queries.length)},work));
    if(signal?.aborted){
     const error=caller?.aborted?t('plugin.web-search.batch.cancelled'):t('plugin.web-search.batch.timed-out',{batchTimeoutMs});
     for(let i=0;i<queries.length;i++)if(!results[i])results[i]={query:queries[i],error};
    }
    return {count:results.length,results,note:t('plugin.web-search.note.untrusted')};
   })]:[]),
 ];
}

export function setup(api){
 const home=api.home||api.core?.home;
 const settings=resolvePluginSettings({home,id:'web-search',user:api.config});
 for(const decl of searchTools({batch:true,home,settings,guestPublicGet:api.config?.guestPublicGet===true})){
  api.registerTool({
   ...decl,
   scope:decl.name==='web_search_batch'?'backend':'both',
   propagateErrors:true,
  });
 }
}
