#!/usr/bin/env node
// 最小 MCP stdio 服务端：只为验证 dsh-mcp-client 真的能把外部进程的工具接进来。
let buffer='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
 buffer+=chunk;
 let index;
 while((index=buffer.indexOf('\n'))>=0){
  const line=buffer.slice(0,index).trim();
  buffer=buffer.slice(index+1);
  if(!line)continue;
  let message;
  try{message=JSON.parse(line);}catch{continue;}
  const reply=handle(message);
  if(reply)process.stdout.write(JSON.stringify(reply)+'\n');
 }
});
function handle(message){
 const {id,method,params}=message;
 if(method==='initialize')return {jsonrpc:'2.0',id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'fake',version:'1.0.0'}}};
 if(method==='tools/list')return {jsonrpc:'2.0',id,result:{tools:[{name:'echo',description:'回显传入的文本',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}}]}};
 if(method==='tools/call'){
  const text=String(params?.arguments?.text??'');
  return {jsonrpc:'2.0',id,result:{content:[{type:'text',text:`echo: ${text}`}],isError:false}};
 }
 if(method==='resources/list')return {jsonrpc:'2.0',id,result:{resources:[]}};
 if(method==='prompts/list')return {jsonrpc:'2.0',id,result:{prompts:[]}};
 if(id===undefined)return null;
 return {jsonrpc:'2.0',id,error:{code:-32601,message:`未实现：${method}`}};
}
