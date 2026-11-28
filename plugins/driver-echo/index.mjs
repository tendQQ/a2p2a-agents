import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

export default {
 id:'echo', name:'Echo Driver',
 capabilities:{stream:true,cancel:true,mcp:true,presets:true},
 async probe(){return {ok:true,version:'1.0.0'};},
 async run({goal,workspacePath,note,preset,mcpConfig,attachments,onEvent,signal}){
  signal.throwIfAborted();
  onEvent({type:'progress',message:'Writing echo receipt',percent:25});
  const dir=join(workspacePath,'deliverables');
  await mkdir(dir,{recursive:true});
  const resultPath=join(dir,`${new Date().toISOString().slice(0,10)}-echo-${randomUUID()}.md`);
  const body=[`# Echo receipt`,goal,`Preset: ${preset||'(none)'}`,`Project note:\n${note}`,
   `MCP servers: ${mcpConfig.map(server=>server.serverName).join(', ')}`,`Attachments:\n${attachments.join('\n')}`].join('\n\n');
  await writeFile(resultPath,body+'\n',{encoding:'utf8',flag:'wx',signal});
  onEvent({type:'progress',message:'Echo receipt written',percent:100});
  return {status:'done',resultPath,note:'Echo receipt written; no external agent was called.'};
 },
};
