import {readFile} from 'node:fs/promises';
export async function load(url,context,nextLoad){
 if(url.endsWith('/src/knowledge.mjs'))return {format:'module',source:await readFile(new URL(url+'.orig-r13'),'utf8'),shortCircuit:true};
 return nextLoad(url,context);
}
