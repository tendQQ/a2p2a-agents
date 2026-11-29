import * as modules from 'node:module';
import {createHostResolve} from './host-peer-loader.mjs';

// Nested plugin package.json files end package self-reference. npm siblings use
// normal resolution; portable and user-directory plugins need an in-process fallback.
let installed=false;
export function installHostPeer(){
 if(installed)return;
 const url=import.meta.resolve('a2p2a-agents/host');
 if(typeof modules.registerHooks==='function')modules.registerHooks({resolve:createHostResolve(url)});
 else modules.register(new URL('./host-peer-loader.mjs',import.meta.url),{data:url});
 installed=true;
}
