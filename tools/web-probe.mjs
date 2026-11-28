import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKernel} from '../src/runtime.mjs';

// 探针：确认 DSH 的联网栈能不能挂、web_fetch 能不能真的取回页面
const home=mkdtempSync(join(tmpdir(),'shen-web-'));
const page=createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<html><body><h1>标题</h1><p>正文内容在这里</p></body></html>');});
await new Promise(r=>page.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${page.address().port}/`;

const kernel=await createKernel({
 models:[{id:'m',baseURL:'http://127.0.0.1:1/v1',model:'x',apiKeyEnv:'K',contextWindow:8192,maxTokens:1024}],
 home,persona:'x',onEvent:e=>{if(e.type==='warning')console.log('警告：'+e.message);},
 web:{fetch:true,search:false},
});
const handle=await kernel.createAgent({sessionId:'web',cwd:home,route:'m',modelName:'x',tools:[]});
const schemas=handle.agent.ctx.get('tools').schemas().map(s=>s.name);
console.log('联网相关工具：',schemas.filter(n=>/web|fetch|search/i.test(n)).join(', ')||'（没有）');
const web=kernel.ctx.get('web');
console.log('ctx.web：',Boolean(web),web?Object.getOwnPropertyNames(Object.getPrototypeOf(web)).slice(0,12).join(','):'');
try{
 const result=await web.fetch({url});
 console.log('web.fetch 结果：',JSON.stringify(result).slice(0,300));
}catch(error){
 console.log('web.fetch 失败：'+error.message);
}
await kernel.close();
await new Promise(r=>page.close(r));
