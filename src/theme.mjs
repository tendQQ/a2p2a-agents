import {t} from './i18n.mjs';

const CODES={brand:94,accent:96,dim:90,tool:33,ok:92,bad:91,user:96,agent:97,warn:93};
export function colors(on=process.stdout.isTTY&&!process.env.NO_COLOR){
 const wrap=code=>text=>on?`\x1b[${code}m${text}\x1b[0m`:String(text);
 const paint={};for(const [name,code] of Object.entries(CODES))paint[name]=wrap(code);
 return paint;
}

export function width(){
 const env=Number(process.env.COLUMNS);
 const columns=Number.isInteger(env)&&env>0?env:process.stdout.columns||100;
 return Math.max(40,columns);
}

const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function cellWidth(grapheme){
 if(/^\p{Mark}/u.test(grapheme))return 0;
 if(/\p{Emoji_Presentation}|\uFE0F|\u20E3/u.test(grapheme))return 2;
 const cp=grapheme.codePointAt(0);
 return cp>=0x1100&&(cp<=0x115f||(cp>=0x2e80&&cp<=0xa4cf)||(cp>=0xac00&&cp<=0xd7a3)
  ||(cp>=0xf900&&cp<=0xfaff)||(cp>=0xfe10&&cp<=0xfe6f)||(cp>=0xff01&&cp<=0xff60)
  ||(cp>=0xffe0&&cp<=0xffe6)||(cp>=0x20000&&cp<=0x3fffd))?2:1;
}
export function cells(text){
 let size=0;for(const {segment} of graphemes.segment(text))size+=cellWidth(segment);
 return size;
}
function plain(value){
 return String(value??'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\r\n\t]/g,' ').replace(/[\x00-\x1f\x7f-\x9f]/g,'');
}
function shorten(text,max){
 if(cells(text)<=max)return text;
 let out='',size=0;
 for(const {segment} of graphemes.segment(text)){
  const next=size+cellWidth(segment);
  if(next>=max)break;
  out+=segment;size=next;
 }
 return out+'…';
}

export function banner(paint,{name,version,model,sessionId,cwd,tools,memory,channels,mode}){
 const w=width();
 const icon='◉◌', left=`  ${icon}`;
 const app=shorten(plain(`${name} v${version}`),w-cells(left)-2);
 const header=left+' '.repeat(w-cells(left)-cells(app))+app;
 const lines=[header.replace(icon,()=>paint.accent(icon)),`      ${paint.dim('─'.repeat(w-6))}`];
 const rows=[
  ['model',model],['session',sessionId],['workspace',cwd],['tools',tools],['memories',memory],
  ['channels',channels?.length?channels.join(' | '):t('theme.banner.none')],['mode',mode],
 ].map(([key,value])=>[t(`theme.banner.${key}`),value]);
 const labelWidth=Math.max(...rows.map(([label])=>cells(label)));
 const indent='      ', space=w-indent.length-labelWidth-2;
 const row=(label,value)=>lines.push(indent+label+' '.repeat(labelWidth-cells(label)+2)+shorten(plain(value),space));
 for(const [label,value] of rows){
  if(label===t('theme.banner.channels')&&channels?.length>1&&cells(plain(value))>space){
   channels.forEach((channel,i)=>row(i?'':label,channel));
  }else row(label,value);
 }
 return lines.join('\n');
}
export const ICON={user:t('theme.icon.you'),agent:t('theme.icon.shen'),tool:'⚙',ok:'✔',bad:'✖'};
