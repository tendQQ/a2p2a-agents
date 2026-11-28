/**
 * Channel contract. The host owns registration; connectors own transport and storage.
 *
 * status() -> {state, detail?, label?, configured?, ...} (local snapshot, no I/O to remote)
 * start({core, write, onIncoming}) / stop() -> lifecycle
 * onMessage(fn) -> bind inbound delivery; setIncoming(fn) remains supported
 * login(options) / sendFile({to, path, kind?}) -> optional connector capabilities
 * send({to?, text, id?}) -> {ok?, queued?, id?, to?, error?, ...}
 * deliveryStatus(id) -> 'queued' | 'sent' | 'failed' | '' (optional synchronous receipt)
 *
 * Inbound messages carry {channel, sender, text, attachments, source?}. Only the
 * registry assigns the channel id. The caller supplies the frontend handler.
 */
export function channelMessage(id,message){
 const row=message||{};
 return {...row,channel:id,sender:String(row.sender??row.from??'').trim(),
  text:String(row.text??''),attachments:Array.isArray(row.attachments)?row.attachments:[]};
}

export function channelStatus(spec){
 try{return spec?.status?.()||null;}catch{return null;}
}

function subscribe(target,incoming){
 if(typeof target?.onMessage==='function'){target.onMessage(incoming);return true;}
 if(typeof target?.setIncoming==='function'){target.setIncoming(incoming);return true;}
 return false;
}

export function bindChannelIncoming(spec,onIncoming){
 return subscribe(spec,message=>onIncoming(channelMessage(spec.id,message)));
}

export async function connectChannel(spec,{onIncoming=()=>{},...context}={}){
 const incoming=message=>onIncoming(channelMessage(spec.id,message));
 let wired=subscribe(spec,incoming);
 const handle=await spec.start?.({...context,onIncoming:incoming});
 if(!wired)wired=subscribe(handle,incoming);
 return {handle,wired:wired||typeof spec.onIncoming==='function'};
}
