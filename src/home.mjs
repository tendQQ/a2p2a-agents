import {statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

export function resolveHome(env=process.env,userHome=homedir()){
 const override=env.A2P2A_HOME||env.SHEN_HOME;
 if(override)return override;
 const preferred=join(userHome,'.a2p2a');
 const legacy=join(userHome,'.shen2');
 try{
  if(!statSync(preferred).isDirectory())throw new Error(`Data directory is not a directory: ${preferred}`);
  return preferred;
 }catch(error){
  if(error.code!=='ENOENT')throw error;
 }
 return statSync(legacy,{throwIfNoEntry:false})?.isDirectory()?legacy:preferred;
}
