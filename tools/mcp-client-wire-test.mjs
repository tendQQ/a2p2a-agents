import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {StdioMcpClient} from '../src/mcp-client.mjs';
const mode=process.argv[2];
if(mode){
 const emit=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
 for await(const line of createInterface({input:process.stdin})){
  const {id,method,params}=JSON.parse(line);
  if(mode==='invalid'){process.stdout.write('not JSON\n');continue;}
  if(mode==='timeout')continue;
  if(method==='initialize')emit({id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{listChanged:true}},serverInfo:{name:'fixture',version:'1'}}});
  if(method==='notifications/initialized'){emit({method:'notifications/tools/list_changed'});emit({id:'p',method:'ping'});}
  if(method==='tools/list')emit({id,result:params?.cursor?{tools:[]}:{tools:[{name:'echo',inputSchema:{type:'object'}}],nextCursor:'next'}});
  if(method==='tools/call'&&params.arguments?.text!=='timeout')emit({id,result:{content:[{type:'text',text:`${process.env.FIXTURE_VALUE}:${process.cwd()}:${params.arguments.text}`}],isError:false}});
 }
}else{
 const fixtureCwd=mkdtempSync(join(tmpdir(),'mcp-wire-'));
 const config={command:process.execPath,cwd:fixtureCwd,env:{...process.env,FIXTURE_VALUE:'configured'},args:[import.meta.filename,'ok'],timeout:3000};
 const onWire=(direction,line)=>console.log(direction,line);
 let changed=0;
 const client=new StdioMcpClient({onWire,onChanged:()=>changed++});
 try{
  await client.connect(config);
  assert.deepEqual((await client.listTools()).tools.map(x=>x.name),['echo']);
  assert.equal(changed,1);
  const result=await client.callTool({name:'echo',arguments:{text:'local fixture'}});
  assert.equal(result.content[0].text,`configured:${fixtureCwd}:local fixture`);
  await assert.rejects(client.callTool({name:'echo',arguments:{text:'timeout'}},{timeout:80}),/tools\/call timed out/);
 }finally{await client.close();}
 for(const [failure,patch,expected] of [
  ['spawn',{command:join(fixtureCwd,'missing-executable.exe')},/ENOENT/],
  ['timeout',{args:[import.meta.filename,'timeout'],timeout:350},/initialize timed out/],
  ['invalid JSON',{args:[import.meta.filename,'invalid']},/Invalid JSON/]
 ]){
  const failed=new StdioMcpClient({onWire});
  try{await assert.rejects(failed.connect({...config,...patch}),error=>{console.log(failure,error.message);return expected.test(error.message);});}
  finally{await failed.close();}
 }
 console.log('PASS: stdio wire, pagination, notification, ping, call, timeout, ENOENT and invalid JSON');
}
