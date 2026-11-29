import {t} from './i18n.mjs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {existsSync,realpathSync} from 'node:fs';
import {isAbsolute,relative,resolve,sep} from 'node:path';

const bundledAnchor=fileURLToPath(new URL('../vendor/kernel/package.json',import.meta.url));
const bundledModules=fileURLToPath(new URL('../vendor/kernel/node_modules/',import.meta.url));
export function resolveBundled(spec){
 if(!existsSync(bundledAnchor))return createRequire(import.meta.url).resolve(spec); // source checkout
 const result=createRequire(bundledAnchor).resolve(spec);
 const rel=relative(realpathSync(bundledModules),realpathSync(result));
 if(isAbsolute(rel)||rel.split(sep)[0]==='..')throw Error(`Resolved outside the packaged kernel: ${result}`);
 return result;
}
export function resolveDsh(name){
 const spec='@deepseek-ai/'+name;
 const override=process.env.SHEN_DSH_ANCHOR;
 try{
  // An explicit developer override must not silently fall back to another kernel.
  if(override)return createRequire(resolve(override)).resolve(spec);
  return resolveBundled(spec);
 }catch(cause){
  throw new Error(t('dsh-loader.resolve-dsh.kernel-unavailable',{spec})+' '+cause.message,{cause});
 }
}
export const loadDsh=async name=>import(pathToFileURL(resolveDsh(name)).href);
