const peer='a2p2a-agents/host';
function fallback(error,url){
 if(error?.code!=='ERR_MODULE_NOT_FOUND')throw error;
 return {url,shortCircuit:true};
}

// Shared by the synchronous hooks and the Node 22.5-compatible async loader.
export function createHostResolve(url){
 return (specifier,context,nextResolve)=>{
  if(specifier!==peer||!context.parentURL?.startsWith('file:'))return nextResolve(specifier,context);
  try{
   const found=nextResolve(specifier,context);
   return typeof found?.then==='function'?found.catch(error=>fallback(error,url)):found;
  }catch(error){return fallback(error,url);}
 };
}

let resolvePeer;
export function initialize(url){resolvePeer=createHostResolve(url);}
export function resolve(specifier,context,nextResolve){return resolvePeer(specifier,context,nextResolve);}
