import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const anchor=process.env.SHEN_DSH_ANCHOR||import.meta.url;
const require=createRequire(anchor);
const names=['cordis','cordis-plugin-timer','dsh-agent','dsh-agent-loop','dsh-session','dsh-session-log-deepseek','dsh-session-projection','dsh-tools','dsh-system-prompt','dsh-llm','dsh-llm-pi-ai','dsh-credentials-local','dsh-session-persistence-jsonl','dsh-compaction-basic'];
for(const name of names){const mod=await import(pathToFileURL(require.resolve('@deepseek-ai/'+name)).href);console.log(name,JSON.stringify({exports:Object.keys(mod),inject:mod.inject||mod.default?.inject,config:mod.Config?.toJSON?.()}));}
