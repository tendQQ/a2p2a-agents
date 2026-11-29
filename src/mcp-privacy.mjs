// DSH records model call arguments twice, including the original streamed deltas.
// Scrub copies at the app event and persistence boundaries, not the live call arguments.
// Historical MCP management calls can still be present in session logs.
const legacyManagementCallName='mcp'+'_add';
const sensitive=name=>name===legacyManagementCallName;
const hidden='[REDACTED]';
function safeArgs(raw){
 try{
  const args=JSON.parse(raw);
  if(!args||typeof args!=='object'||Array.isArray(args))return '{}';
  return JSON.stringify({serverName:typeof args.serverName==='string'?hidden:undefined,transport:['stdio','http'].includes(args.transport)?args.transport:undefined,
   env:args.env&&typeof args.env==='object'&&!Array.isArray(args.env)?Object.fromEntries(Object.keys(args.env).map(key=>[key,hidden])):undefined});
 }catch{return '{}';}
}
const isDelta=chunk=>chunk?.type==='tool-call-delta';
const endBlock=chunk=>chunk?.type==='block-end'&&chunk.block?.type==='tool-call'?chunk.block:null;
const scrubBlock=block=>({...block,arguments:safeArgs(block.arguments)});
export function redactMcpChunk({chunk}){
 if(isDelta(chunk))return {...chunk,argumentsDelta:''};
 const block=endBlock(chunk);
 return sensitive(block?.name)?{...chunk,block:scrubBlock(block)}:chunk;
}
export function redactMcpEvent(event){
 const {type,data}=event;
 if(type==='tool/call'&&sensitive(data.name))return {...event,data:{...data,arguments:safeArgs(data.arguments)}};
 if(type!=='assistant/message'&&type!=='assistant/attempt')return event;
 const blocks=data.message?.content??[];
 const ids=new Set(blocks.filter(block=>block.type==='tool-call'&&sensitive(block.name)).map(block=>block.id));
 for(const record of data.stream??[]){
  if(record.type==='tool-call-chunks'&&sensitive(record.name))ids.add(record.id);
  if(isDelta(record.chunk)&&sensitive(record.chunk.name))ids.add(record.chunk.id);
  const block=endBlock(record.chunk);
  if(sensitive(block?.name))ids.add(block.id);
 }
 const stream=data.stream?.map(record=>{
  const redact=id=>ids.has(id)||type==='assistant/attempt';
  if(record.type==='tool-call-chunks'&&redact(record.id))return {...record,args:record.args.map(()=> '')};
  if(isDelta(record.chunk)&&redact(record.chunk.id))return {...record,chunk:{...record.chunk,argumentsDelta:''}};
  const block=endBlock(record.chunk);
  if(block&&redact(block.id))return {...record,chunk:{...record.chunk,block:scrubBlock(block)}};
  return record;
 });
 if(!ids.size&&type==='assistant/message')return event;
 return {...event,data:{...data,stream,...(data.message?{message:{...data.message,content:blocks.map(block=>
  block.type==='tool-call'&&ids.has(block.id)?scrubBlock(block):block)}}:{})}};
}
export const McpPrivacyPersistence=Base=>class extends Base {
 persistBatch(header,events,...rest){return super.persistBatch(header,events.map(redactMcpEvent),...rest);}
};
