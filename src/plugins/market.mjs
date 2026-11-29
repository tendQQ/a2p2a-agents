import {t} from '../i18n.mjs';
import {discoverPlugins} from './host.mjs';
import {describeRequirements,installPreview,runPluginInstallCommand} from './install-command.mjs';
import {isNewer} from './market-index.mjs';

export function createPluginMarket({root,home,index,signal}){
 function snapshot(){
  const {listed,found,source}=index.snapshot();
  const {plugins}=discoverPlugins({root,home});
  return {source,found,rows:listed.map(row=>{
   const installed=plugins.get(row.id);
   return {...row,installed,current:installed?.manifest.version,update:isNewer(row.version,installed?.manifest.version),
    supported:!row.platforms.length||row.platforms.includes(process.platform)};
  })};
 }
 async function install(id,{write,warn,preview,reviewed}={}){
  let row=snapshot().rows.find(item=>item.id===id);
  if(!row&&!reviewed){
   await index.refresh();
   row=snapshot().rows.find(item=>item.id===id);
  }
  if(!row)throw new Error(t('market.not-listed',{id}));
  if(reviewed&&(row.repo!==reviewed.repo||row.version!==reviewed.version||JSON.stringify(row.requires)!==JSON.stringify(reviewed.requires)))throw new Error(t('market.changed'));
  if(!row.supported)throw new Error(t('market.unsupported',{id}));
  if(row.installed)throw new Error(t('cli.plugin.already-installed',{id}));
  return runPluginInstallCommand(root,['install',`github:${row.repo}`],{home,signal,expectedId:id,metadata:row,preview,write,warn});
 }
 return {snapshot,install,preview:installPreview,refresh:index.refresh};
}

export function marketDetails(row){
 const status=row.current?t(row.update?'market.update':'market.installed',{version:row.current}):t('market.uninstalled');
 const platform=(row.platforms.join(', ')||t('market.all-platforms'))+(row.supported?'':` (${t('market.other-platform')})`);
 return `v${row.version} · ${platform} · ${status} · ${t('market.requires',{dependencies:describeRequirements(row.requires)})}`;
}

export function marketDescription(row){
 const key=`cli.setup.capability.${row.id}`;
 const text=t(key);
 return text===key?row.description:text;
}

export function formatMarket({rows,found,source}){
 const lines=[t('market.heading',{count:rows.length,source:t(`market.source.${source}`)})];
 for(const row of rows)lines.push(`  ${row.id} — ${marketDescription(row)} ${marketDetails(row)}`);
 if(found.length){
  lines.push(t('market.discovery'));
  for(const row of found)lines.push(`  ${row.repo}${row.description?` — ${row.description}`:''}`);
 }
 lines.push(t('market.help'));
 return lines.join('\n')+'\n';
}
