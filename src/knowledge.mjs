import {configDefaults,loadConfig} from './config.mjs';
import {t} from './i18n.mjs';
import {mkdirSync,existsSync,readFileSync,writeFileSync,readdirSync,openSync,readSync,closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {resolveHome} from './home.mjs';
import {builtinSkills} from './builtin-skills.mjs';

const searchDefault=configDefaults('knowledge').searchPageSize;
const contextDefaults=configDefaults('context');

/** 资料库只注入索引；预算包含标题、换行及未列出计数。 */
export const LIBRARY_DIR='library';
export const LIBRARY_INDEX_LIMIT=contextDefaults.libraryIndexMaxBytes;
export const LIBRARY_INDEX_MAX_ENTRIES=contextDefaults.libraryIndexMaxEntries;
export const LIBRARY_HEADER_BYTES=8192;
export const LIBRARY_DESCRIPTION_CHARS=40;

/** 只读取文件头，不把资料正文加载到提示词。summary 约定写在首行。 */
function libraryDescription(file){
 const fd=openSync(file,'r');
 try{
  const buf=Buffer.alloc(LIBRARY_HEADER_BYTES);
  const bytes=readSync(fd,buf,0,buf.length,0);
  const lines=buf.subarray(0,bytes).toString('utf8').replace(/^\uFEFF/,'').split(/\r?\n/);
  const summary=lines[0]?.match(/^\s*<!--\s*summary:\s*(.*?)\s*-->\s*$/i);
  const first=summary?.[1]||lines.find(line=>line.trim()&&!line.trim().startsWith('<!--'))?.replace(/^\s*#{1,6}\s+/, '')||'（无说明）';
  return Array.from(first.trim()).slice(0,LIBRARY_DESCRIPTION_CHARS).join('');
 }finally{closeSync(fd);}
}

/** 无目录/无 Markdown 时严格返回空串；子目录和文件链接不跟随。 */
export function workspaceLibraryIndex(workspacePath,{libraryIndexMaxBytes=LIBRARY_INDEX_LIMIT,libraryIndexMaxEntries=LIBRARY_INDEX_MAX_ENTRIES}={}){
 const root=join(workspacePath,LIBRARY_DIR);
 const files=[];
 function walk(dir,prefix=''){
  let entries;
  try{entries=readdirSync(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries){
   const name=prefix+entry.name;
   if(entry.isDirectory())walk(join(dir,entry.name),name+'/');
   else if(entry.isFile()&&/\.md$/i.test(entry.name))files.push(name);
  }
 }
 walk(root);
 if(!files.length)return '';
 files.sort();
 const heading='资料库（需要时用 read 读，不要全读）：';
 const rows=[];
 const render=()=>[heading,...rows,...(files.length>rows.length?[`${files.length-rows.length} 条未列出`]:[])].join('\n');
 for(const name of files.slice(0,libraryIndexMaxEntries)){
  // JSON 字符串转义保证文件名里的换行不会制造额外索引行；普通中文路径保持可读。
  const display=JSON.stringify(LIBRARY_DIR+'/'+name).slice(1,-1);
  rows.push(`  ${display} — ${libraryDescription(join(root,name))}`);
  if(Buffer.byteLength(render(),'utf8')>libraryIndexMaxBytes){rows.pop();break;}
 }
 return fitUtf8(render(),libraryIndexMaxBytes);
}

/**
 * 官方说明在 FRONTEND_FIXED / BACKEND_FIXED 中，指导前后端如何工作。
 * identity.md 合并助手身份与用户资料，discipline.md 放可改规则；两份模板本轮不改。
 * 后端项目必读按工作区加载。固定说明保持简短，它们是模型提示，不是代码强制约束。
 */
const PERSONA_DEFAULTS={
 identity:[
  '# Identity',
  'You are a2p2a. Guide the user: ask both names (theirs, what to call you), their tone, and any requirements; save them to the active data directory’s persona/ folder (or use /persona). Be brief; flag risks.',
 ].join('\n'),
 discipline:[
  '# Discipline',
  'Reply in Chinese. No flattery, no padding.',
 ].join('\n'),
};

/**
 * 历史上发布过的默认值。只为**升级**用：文件内容与旧默认**逐字一致** = 没人改过 → 换成新默认；
 * 只要人动过一个字，就绝不覆盖（人格是用户的，不是我们的）。
 */
const PERSONA_LEGACY=[
 [
  '# Identity',
  "You are 深 (Shen), the user's assistant and friend. Be brief; flag risks.",
 ].join('\n'),
 [
  '# Identity',
  'You are 深 (Shen). Identity not set: ask once how to address them and the tone they want, then write it to ~/.shen2/persona/ (or /persona). Be brief; flag risks.',
 ].join('\n'),
];
const PERSONA_LEGACY_BY_NAME={identity:PERSONA_LEGACY};

/**
 * 面向用户的最终回复**一律走结构化工具**（改造 D，用户口径 2026-11-13）。
 *
 * 为什么不写「输出时加前缀，例如发WX」那条路（用户自己也否掉了）：
 *   前缀是**文本**，模型会写成「发WX」「发微信」「发 wx」；解析失败就漏到用户界面上，
 *   而且漏了没人知道。工具调用是**协议**：参数缺了/通道名不认识都当场报错，模型能改。
 *
 * 为什么这句是英文：进模型上下文的东西一律英文短句（英文更省 token，也是本仓的既有口径）。
 * 为什么放在代码里、而不是 persona 文件里：这一条必须能被**配置关掉**（见下面的逃生门），
 *   人格文件是用户自己的静态文字，配置管不动它 —— 写进去的话「关掉」就成了谎话。
 */
export const OUTPUT_VIA_TOOL_RULE='Send progress through send_message. End with end_turn: optional text sends through the selected registered channel; omit text for silent end. User turns require delivery; system turns may end silently. If sending fails, report it.';
/** r26：后端**不许**直接跟用户说话（这条以前前后端共用一条，导致后端也往微信发）。 */
export const BACKEND_OUTPUT_RULE='Do not message the user directly. Put progress and results in finish_task (resultPath/note); end a turn with end_turn and no text. Only the frontend talks to the user.';

/**
 * 逃生门：config.json 里 outputViaTool:false = 不带这条规则（回到「直接说文本」的老行为）。
 *
 * 为什么必须有（用户口径：先加接口，但模型可能忘调工具、工具也可能挂）：
 *   规则开着而工具坏了，用户会**一个字都收不到**。默认**开**（用户要的新行为），
 *   但留一个一条配置就能退回去的口子；读不到配置就按开算（别因为读文件失败悄悄改行为）。
 */
export function outputViaToolEnabled(){
 // ★ 现算路径、现读文件：**不要**使用 config.mjs 中导入时固定的 HOME。
 //   config.mjs 的 HOME 是"导入那一刻"算死的常量，而 knowledge.mjs 会被到处提前 import
 //   （dispatch → backend → knowledge）；那样一来，测试在之后才设置的数据目录环境变量就失效了
 //   （tools/plugin-integration-test.mjs 会当场红："测试必须使用临时数据目录"）。实测踩过。
 const file=join(resolveHome(),'config.json');
 try{return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))?.outputViaTool!==false;}
 catch{return true;}   // 读不到就按"开"算：别因为读文件失败悄悄改行为
}

/**
 * 固定行为 + 结构化出口那条规则（逃生门关掉时就**只少这一条**，别的照旧）。
 *
 * 为什么在组装处追加、不写进 FRONTEND_FIXED/BACKEND_FIXED 数组：
 *   那个数组是"永远成立"的代码铁律，条数还被 tools/measure-persona-budget.mjs 数着；
 *   这一条是**可关**的，混进去就等于把"可关"说成"铁律"。
 */
function fixedRules(list,side='frontend'){
 return outputViaToolEnabled()?[...list,side==='backend'?BACKEND_OUTPUT_RULE:OUTPUT_VIA_TOOL_RULE]:list;
}

/** 官方前端工作说明：英文短句，保持精简。 */
export const FRONTEND_FIXED=[
 'Do the work with tools.',
 'For irreversible actions, name the exact target and wait for a yes.',
  'Coding and heavy work: dispatch to a backend and reply now. Never wait, sleep or poll. Every notification wakes you at once; you decide whether and how to tell the user.',
 'Trust a backend report; avoid routine re-checks. Verify only if asked or a concrete problem appears.',
 'Thinking presets: pick one per task (preset_list); pass preset when dispatching.',
 'Distill confirmed identity, preferences and standing rules into the relevant persona file; read it first and preserve existing content.',
];

/** 后端固定行为（自己一份）：不跟用户说话这条已删（用户口径 2026-10-30），只留边界与交付。 */
const BACKEND_FIXED=[
 'Human decision needed? Put one question in finish_task ask — never in missing, which marks the job blocked.',
 'You may read and write anywhere on this machine, but never write into another backend\'s workspace: two writers overwrite each other.',
 'Outside the workspace: back up before overwriting; for deletes, moves and renames name the exact path and wait for approval; report the exact location in finish_task resultPath.',
 'Write deliverables into this workspace\'s deliverables/ (date in the filename) and pass that path to finish_task; already elsewhere? report that path.',
 // 顺序按用户口径（2026-10-17）：**先在工作区里做完并验证，再转移到指定位置**，最后如实报路径。
 'Desktop or any specific folder: build and verify here first, then move/copy the verified result there; report that path. Never claim a location you did not write.',
 'Distill: traps you hit everywhere → skill_write; this project\'s traps → note_write into this workspace (only YOU load it). Fix a wrong skill with skill_update, never delete and recreate.',
];

/**
 * 「还差」这一栏必须是**机器能判**的：空 = 做完了。
 *
 * 踩过的坑：后端天然会往里写"无，另外有两点留给你决定"——那是**想跟人说的话**，
 * 不是缺项。判定规则照字面判就会把它当成"还没做完"，于是干完的活被标成 blocked。
 * 光修判定规则不够：字段语义还是混的，换个形态还会再炸一次。
 * 所以这里把"占位开头的整句"识别出来：**不算缺项**，内容原样挪到「备注」里，不丢。
 *
 * @returns {{missing:string,noteToKeep:string}} missing 非空才算真的还差
 */
const PLACEHOLDER_ONLY=/^(无|没有|没有了|没有还差|暂无|none|n\/a|na|-|—|–|（无）|\(无\)|无。|没有。)$/i;
const PLACEHOLDER_PREFIX=/^(无|没有|暂无|none)\s*[，,。.、:：;；!！~～\-—]+\s*/i;
export function splitMissing(raw){
 const text=String(raw??'').trim();
 if(!text)return {missing:'',noteToKeep:''};
 if(PLACEHOLDER_ONLY.test(text))return {missing:'',noteToKeep:''};
 // "无，另外…"这种：整句当"想说的话"留下，但不当作缺项
 if(PLACEHOLDER_PREFIX.test(text))return {missing:'',noteToKeep:text};
 return {missing:text,noteToKeep:''};
}

/** 耗时的可读写法。还没开工就返回空串。 */
export function elapsedText(startedAt,finishedAt){
 const start=startedAt?new Date(startedAt).getTime():0;
 if(!start||Number.isNaN(start))return '';
 const end=finishedAt?new Date(finishedAt).getTime():Date.now();
 const sec=Math.max(0,Math.round(((Number.isNaN(end)?Date.now():end)-start)/1000));
 if(sec<60)return `${sec} 秒`;
 const minutes=Math.floor(sec/60);
 if(minutes<60)return `${minutes} 分 ${sec%60} 秒`;
 return `${Math.floor(minutes/60)} 小时 ${minutes%60} 分`;
}

/**
 * 共享脑库：前端与所有后端共用一个库（用户口径：后端和前端共享知识库，
 * 脑库的“资料”按工作区分档，一个后端就是一个工作区）。
 */
/** 技能正文准入：禁止写成流水线（只写约束与手法）。写和改都必须走这里。 */
export function assertSkillBody(body){
 const text=String(body??'');
 if(/^\s*第\s*1\s*步|\n\s*第\s*[0-9一二三四五六七八九]\s*步/.test(text)){
  throw new Error(t('knowledge.assert-skill-body.write-only-constraints-techniques'));
 }
 return text;
}

const crossWorkspaceSkill=()=>new Error(t('knowledge.cross-workspace-skill.cross-workspace-access-denied'));

export function openKnowledge(home,{guest=false}={}){
 const {context,knowledge:limits,tasks}=loadConfig(home);
 const {workspaceNoteMaxBytes:NOTE_LIMIT,residentTaskLimit}=context;
 const {listPageSize,maxSteers}=tasks;
 mkdirSync(join(home,'brain'),{recursive:true});
 const db=new DatabaseSync(join(home,'brain','knowledge.db'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,summary TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,workspace TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,name TEXT NOT NULL,path TEXT NOT NULL UNIQUE,note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace TEXT NOT NULL,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  result_path TEXT NOT NULL DEFAULT '',
  missing TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS task_status ON tasks(status,updated_at);
 -- Keep quota history even if a task is removed from the visible ledger.
 CREATE TABLE IF NOT EXISTS task_spawns(child_id INTEGER PRIMARY KEY,parent_id INTEGER NOT NULL,root_id INTEGER NOT NULL,depth INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS task_spawns_parent ON task_spawns(parent_id);
 CREATE INDEX IF NOT EXISTS task_spawns_root ON task_spawns(root_id);
 CREATE TABLE IF NOT EXISTS task_child_events(child_id INTEGER PRIMARY KEY,parent_id INTEGER NOT NULL,status TEXT NOT NULL,result_path TEXT NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS task_child_events_parent ON task_child_events(parent_id);
 CREATE TRIGGER IF NOT EXISTS task_child_terminal AFTER UPDATE OF status ON tasks
 WHEN NEW.status IN ('done','failed','blocked','cancelled') AND OLD.status NOT IN ('done','failed','blocked','cancelled')
 BEGIN
  INSERT OR IGNORE INTO task_child_events(child_id,parent_id,status,result_path,note,created_at)
   SELECT NEW.id,parent_id,NEW.status,NEW.result_path,COALESCE(NULLIF(NEW.note,''),NEW.missing),NEW.updated_at
   FROM task_spawns WHERE child_id=NEW.id;
 END;
 CREATE TABLE IF NOT EXISTS triggers(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('cron','event')),spec TEXT NOT NULL,goal TEXT NOT NULL,workspace TEXT NOT NULL,model TEXT NOT NULL DEFAULT '',enabled INTEGER NOT NULL DEFAULT 1,last_fired_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS workspaces_model_patch(x INTEGER);`);
 // r101：先补列，再原子替换索引；不重写任何 items 行。
 // 旧索引还在时新索引不可能遇到重复；失败必须回滚并报错，不能权限降级。
 function writeTransaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');throw error;}
 }
 const needsItemIndex=()=>{
  const indexes=db.prepare("SELECT name FROM sqlite_schema WHERE type='index' AND tbl_name='items'").all();
  return !indexes.some(r=>r.name==='item_workspace_title')||indexes.some(r=>r.name==='item_title');
 };
 try{
  if(needsItemIndex())writeTransaction(()=>{
   if(!db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name='workspace'").get()){
    db.exec("ALTER TABLE items ADD COLUMN workspace TEXT NOT NULL DEFAULT ''");
   }
   db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS item_workspace_title ON items(kind,workspace,title);
    DROP INDEX IF EXISTS item_title;`);
  });
 }catch(error){db.close();throw error;}
 // 轻量迁移：老库补上 model 列（CREATE TABLE IF NOT EXISTS 不会补列）
 for(const statement of [
  "ALTER TABLE workspaces ADD COLUMN model TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE workspaces ADD COLUMN models TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE workspaces ADD COLUMN driver TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN driver TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN driver_preset TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN driver_usage TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN model TEXT NOT NULL DEFAULT ''",
  // 常驻任务：用户说了算，或者模型自己判断。**任务列表里只放常驻的**。
  // 用户口径：完成的那些就当普通上下文（跟他说的话一样），靠压缩自然忘掉，
  // 不需要特意去删；只有"要一直在那儿"的才进常驻列表。
  "ALTER TABLE tasks ADD COLUMN resident INTEGER NOT NULL DEFAULT 0",
  // 把上一版 follow_up=1 的老数据搬过来（老库里才有这列；新库会失败并忽略）
  "UPDATE tasks SET resident=1 WHERE follow_up=1",
  // 反复改动计数：同一任务一小时内改到第 3 次就自动升为常驻（用户："我同时对这一个任务改了多次，
  // 那么它短时间就要成为一次常驻"）。
  "ALTER TABLE tasks ADD COLUMN touches INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE tasks ADD COLUMN touched_at TEXT NOT NULL DEFAULT ''",
  // 耗时：用户口径"不知道一个任务跑了 30 秒还是 20 分钟"，慢任务完全没法判断
  "ALTER TABLE tasks ADD COLUMN started_at TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN finished_at TEXT NOT NULL DEFAULT ''",
  // 派活来源：触发器派的活要留痕（'trigger:7' / ''）。
  // ★ 上一轮漏了这一行：addTask 已经往 origin 写，但没人加过这一列，
  //   结果 addTask 一律抛 "table tasks has no column named origin"（整条派活全废）。
  "ALTER TABLE tasks ADD COLUMN origin TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN steer_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE tasks ADD COLUMN mandate TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN inputs TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN attention TEXT NOT NULL DEFAULT ''",
  // ★ r37：这两列**先保留不删**（避免数据迁移风险），但代码里已无任何读取点；
  //   「通知分级」本身已按用户口径 2026-11-14 废除（一切都唤醒前端）。新代码不要再写这两列。
  "ALTER TABLE tasks ADD COLUMN notify_level TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tasks ADD COLUMN notify_override TEXT NOT NULL DEFAULT ''",
  'CREATE TABLE IF NOT EXISTS task_notifications(id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, status TEXT NOT NULL, revision TEXT NOT NULL, level TEXT NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(task_id,status,revision))',
  'DROP TABLE IF EXISTS workspaces_model_patch',
 ]){
  try{db.exec(statement);}catch{}
 }
 const now=()=>new Date().toISOString();
 const childDoneListeners=new Set();
 // undefined = 可信调用方（前端）；后端的 workspaceId 只能来自宿主闭包。
 function assertSkillScope(row,workspaceId,write=false){
  if(!row||row.kind!=='skill'||workspaceId===undefined||row.workspace===workspaceId)return;
  if(row.workspace!=='')throw crossWorkspaceSkill();
  if(write)throw new Error(t('knowledge.assert-skill-scope.global-skills-read-only'));
 }
 function visibleSkills(workspaceId,workspace){
  if(workspace!==undefined){
   if(workspaceId!==undefined&&workspace!==''&&workspace!==workspaceId)throw crossWorkspaceSkill();
   return ['workspace=?',String(workspace)];
  }
  return workspaceId===undefined?[]:["workspace IN ('',?)",workspaceId];
 }
 function findSkillForWrite({id,name,workspaceId}){
  if(id!==undefined){
   const row=db.prepare("SELECT * FROM items WHERE id=? AND kind='skill'").get(Number(id));
   if(!row)throw new Error(t('knowledge.find-skill-for-write.no-skill-id-id', {id: `${id}`}));
   assertSkillScope(row,workspaceId,true);
   return row;
  }
  const title=String(name??'').trim();
  if(workspaceId!==undefined){
   const row=db.prepare("SELECT * FROM items WHERE kind='skill' AND workspace=? AND title=?").get(workspaceId,title);
   if(row)return row;
   // 按名查不到本区的时，避免报出其他区的名字/归属；按 ID 请求才作明确拒绝。
   throw new Error(t('knowledge.find-skill-for-write.workspace-has-no-skill', {title: `${title}`}));
  }
  const rows=db.prepare("SELECT * FROM items WHERE kind='skill' AND title=? LIMIT 2").all(title);
  if(!rows.length)throw new Error(t('knowledge.find-skill-for-write.no-skill-named-title', {title: `${title}`}));
  if(rows.length>1)throw new Error(t('knowledge.find-skill-for-write.skill-name-title-matches', {title: `${title}`}));
  return rows[0];
 }
 function deleteRow(row){
  db.prepare('DELETE FROM items WHERE id=?').run(row.id);
  return {deleted:true,id:row.id,kind:row.kind,title:row.title};
 }

 // ── 人格文件（可改的那一半）：~/.shen2/persona/{identity,discipline}.md ──────
 // 第一次打开就把默认文件落盘（**只在缺失时写**，绝不覆盖用户改过的内容）。
 const personaDir=join(home,'persona');
 const personaPath=name=>join(personaDir,`${name}.md`);
 function ensurePersonaFiles(){
  const created=[];
  const upgraded=[];
  try{
   mkdirSync(personaDir,{recursive:true});
   for(const [name,text] of Object.entries(PERSONA_DEFAULTS)){
    const file=personaPath(name);
    if(!existsSync(file)){writeFileSync(file,text,'utf8');created.push(name);continue;}
    // 升级：内容跟**任一版旧默认**逐字一致（= 没人改过）才换成新默认；人动过一个字就不碰
    const legacyList=PERSONA_LEGACY_BY_NAME[name]||[];
    if(!legacyList.length)continue;
    let current='';
    try{current=readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim();}catch{continue;}
    if(legacyList.some(legacy=>current===legacy.trim())){writeFileSync(file,text,'utf8');upgraded.push(name);}
   }
  }catch{/* 只读文件系统之类：不致命，读的时候会用内置默认值 */ }
  return {created,upgraded};
 }
 const personaSeed=guest?{created:[],upgraded:[]}:ensurePersonaFiles();
 const personaCreated=personaSeed.created;
 const personaUpgraded=personaSeed.upgraded;

 // ── 人格修订号（C7） ──────────────────────────────────────────────────────
 /** 内容 hash 当修订号：8 位十六进制，人读得懂、也够区分。 */
 const personaHash=content=>createHash('sha256').update(String(content),'utf8').digest('hex').slice(0,8);
 const personaRevFile=()=>join(personaDir,'.revision.json');
 /** 新默认里"你文件里没有"的句子（去掉空行和小标题，最多 8 条）。 */
 function personaAdditions(current,builtin){
  const normalize=line=>line.trim();
  const have=new Set(String(current).split('\n').map(normalize).filter(Boolean));
  return String(builtin).split('\n').map(normalize)
   .filter(line=>line&&!line.startsWith('#')&&!have.has(line))
   .slice(0,8);
 }
 const personaRevisionState={files:[],notice:''};
 /**
  * 算修订号、比内置默认、必要时生成提示。**只读用户的文件，一个字节都不写回**。
  * （唯一的写操作是我们自己的台账 persona/.revision.json。）
  */
 function refreshPersonaRevision(){
  let stored={files:{}};
  try{stored=JSON.parse(readFileSync(personaRevFile(),'utf8'))||{files:{}};}catch{}
  const files=[];
  const notices=[];
  const next={files:{}};
  for(const [name,builtin] of Object.entries(PERSONA_DEFAULTS)){
   let current=builtin;
   try{current=readFileSync(personaPath(name),'utf8');}catch{}
   const rev=personaHash(current);
   const builtinRev=personaHash(builtin);
   const edited=current.trim()!==builtin.trim();
   const prevBuiltin=String(stored?.files?.[name]?.builtinHash||'');
   files.push({name,rev,builtinRev,edited,revChanged:Boolean(prevBuiltin)&&prevBuiltin!==builtinRev});
   // 只在"内置默认变了 + 你的文件不是新默认（= 你改过）"时提示：没改过的人会被上游
   // 的既有升级逻辑直接换成新默认，不需要提示。
   if(prevBuiltin&&prevBuiltin!==builtinRev&&edited){
    const additions=personaAdditions(current,builtin);
    notices.push(
     `内置人格默认「${name}」更新了（修订 ${prevBuiltin} → ${builtinRev}）。你的文件没动；新默认比你多了这些：`+
     (additions.length? '\n'+additions.map(line=>`  + ${line}`).join('\n')
      :'\n  +（只是措辞变化，没有整句新增）')+
     `\n  想换成新默认：/persona reset ${name}（要看全文：/persona show）`);
   }
   next.files[name]={fileHash:rev,builtinHash:builtinRev,at:now()};
  }
  personaRevisionState.files=files;
  personaRevisionState.notice=notices.join('\n');
  try{writeFileSync(personaRevFile(),JSON.stringify(next,null,1),'utf8');}catch{/* 台账写不了不影响主流程 */}
  return personaRevisionState;
 }
 refreshPersonaRevision();

 /**
  * 内置技能播种（**通用技能**，随源码发货，见 src/builtin-skills/）。
  *
  * 用户口径（2026-10-17）：做插件只有前端能做（能自己测自己），所以「插件编写助手」那个
  * 专门的插件/后端整套删掉；但六篇手法**留着**，改成通用技能，谁都能查。
  *
  * 规则：
  *   · 初次播种只插入缺失的默认技能；已有同名条目一律不动（含项目归属）。
  *   · 播种完成后不再补齐，以免把前端主动改归属或删除的条目恢复成全局。
  *   · 顺手清掉旧"专用后端"的残留：那条常驻任务、以及因此空掉的 shen2 工作区登记。
  * 全程幂等：跑第二次什么都不改。
  */
 function seedBuiltinSkills(){
  const result={created:0,moved:0,removedTasks:0,removedWorkspace:false};
  let skills=[];
  try{skills=builtinSkills();}catch{skills=[];}
  db.exec('CREATE TABLE IF NOT EXISTS builtin_skill_seed_state(id INTEGER PRIMARY KEY CHECK(id=1))');
  const seeded=()=>db.prepare('SELECT 1 FROM builtin_skill_seed_state WHERE id=1').get();
  if(skills.length&&!seeded())writeTransaction(()=>{
   if(seeded())return;
   for(const skill of skills){
    if(db.prepare("SELECT 1 FROM items WHERE kind='skill' AND title=? LIMIT 1").get(skill.name))continue;
    let body;
    try{body=assertSkillBody(skill.body);}catch{continue;}
    db.prepare("INSERT INTO items(kind,title,summary,body,workspace,updated_at) VALUES('skill',?,?,?,'',?)")
     .run(skill.name,skill.summary,body,now());
    result.created+=1;
   }
   db.exec('INSERT INTO builtin_skill_seed_state(id) VALUES(1)');
  });
  // 清旧"插件编写助手专用后端"的残留（它曾是本体工作区上的一条常驻任务）
  try{
   const legacy=db.prepare("SELECT id FROM tasks WHERE goal LIKE 'Plugin-writing assistant%'").all();
   for(const row of legacy)db.prepare('DELETE FROM tasks WHERE id=?').run(row.id);
   result.removedTasks=legacy.length;
   const workspace=db.prepare("SELECT id FROM workspaces WHERE id='shen2'").get();
   if(workspace){
    const left=db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE workspace='shen2'").get().n;
    if(!left&&!db.prepare("SELECT 1 FROM items WHERE kind='skill' AND workspace='shen2' LIMIT 1").get()){
     db.prepare("DELETE FROM workspaces WHERE id='shen2'").run();result.removedWorkspace=true;
    }
   }
  }catch{/* 迁移失败不影响技能 */ }
  return result;
 }
 const builtinSkillSeed=guest?{added:0,updated:0,skipped:0}:seedBuiltinSkills();

 /**
  * WAL checkpoint：把 -wal 里的改动搬回主 .db（改进清单 #5）。
  *
  * ★ 为什么非做不可：SQLite 只在 checkpoint 时把 WAL 搬回主库。上一版只在退出时 db.close()，
  *   而退出路径上 close() 的失败被 `try{…}catch{}` 吞掉、进程还常在 500ms 后被硬切
  *   （bin/shen.mjs 的 setTimeout(…process.exit…)），于是主 .db 一直停在老样子。
  *   本机实测（备份副本，见 workspaces/backend-lab/out）：主库 4,096 字节，
  *   -wal 里堆着 108 帧 / 444,992 字节 —— 数据没丢，但**只拿主 .db 单独打开/备份就看不到**。
  *
  * 两处：① 每小时兜底一次（unref()，不吊住进程）；② 关库前 TRUNCATE 一次，把 -wal 截到 0 帧。
  * 失败一律**说出来**：busy≠0 说明库被别的连接占着，也要当错误报，不许静默。
  */
 const CHECKPOINT_EVERY_MS=60*60*1000;
 function checkpointWal(){
  const row=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()||{};
  if(Number(row.busy||0)!==0){
   throw new Error(t('knowledge.checkpoint-wal.another-connection-holding-wal', {arg1: `${row.busy}`, arg2: `${row.log}`, arg3: `${row.checkpointed}`}));
  }
  return {busy:Number(row.busy||0),log:Number(row.log||0),checkpointed:Number(row.checkpointed||0)};
 }
 const checkpointTimer=setInterval(()=>{
  try{checkpointWal();}
  catch(error){process.stderr.write(`[brain] 定时 WAL checkpoint 失败（每小时一次，下次再试）：${error.message}\n`);}
 },CHECKPOINT_EVERY_MS);
 // 不让这个兜底定时器把进程吊着不退出
 checkpointTimer.unref?.();
 let closed=false;

 return {
  db,contextLimits:context,taskLimits:tasks,listPageSize:limits.listPageSize,searchPageSize:limits.searchPageSize,searchPaging:limits.searchPageSize!==searchDefault,
  // ---- 用户记忆与知识索引（前端人格/习惯 + 知识）----
  userMemory(){return db.prepare("SELECT title,summary FROM items WHERE kind='user' ORDER BY title,id").all();},
  /** 知识索引（只有 id/类型/标题/摘要；正文用 memory_get）。 */
  index(){return db.prepare("SELECT id,kind,title,summary FROM items WHERE kind='knowledge' ORDER BY title,id").all();},

  // ---- 人格文件（可改的那一半）----
  personaDir,
  personaPath,
  /** 本次打开时新建了哪些人格文件（给启动日志用；空数组 = 本来就有）。 */
  personaCreated(){return [...personaCreated];},
  /** 本次打开时把哪些"仍是旧默认"的人格文件升级成了新默认（人改过的不动）。 */
  personaUpgraded(){return [...personaUpgraded];},
  /** 本次打开时内置技能播种做了什么（给测试与启动诊断用）。 */
  builtinSkillSeed(){return {...builtinSkillSeed};},
  /** 有哪些人格段、各自的文件与内置默认值（给 /persona 用）。 */
  personaFiles(){return Object.keys(PERSONA_DEFAULTS).map(name=>({name,file:personaPath(name),defaultText:PERSONA_DEFAULTS[name]}));},
  /** 读一段人格：文件不存在就用内置默认值；**读失败要抛**（不许静默变成没有人格）。 */
  /**
   * 人格修订号与"内置默认变了吗"的提示（C7）。
   * files[]：每个段的 fileHash / builtinHash / 是否被改过 / 内置默认是否变过。
   * notice：给启动时看的一段话（"新默认比你多了什么"），没有变化就是空串。
   */
  personaRevision(){return {files:personaRevisionState.files.map(row=>({...row})),notice:personaRevisionState.notice};},
  readPersona(name){
   const file=personaPath(name);
   if(!existsSync(file))return PERSONA_DEFAULTS[name]||'';
   return readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim();
  },
  writePersona(name,text){
   if(!(name in PERSONA_DEFAULTS))throw new Error(t('knowledge.write-persona.unknown-persona-section-name', {name: `${name}`, arg2: `${Object.keys(PERSONA_DEFAULTS).join(' / ')}`}));
   mkdirSync(personaDir,{recursive:true});
   writeFileSync(personaPath(name),String(text),'utf8');
   return {saved:true,name,file:personaPath(name),bytes:Buffer.byteLength(String(text))};
  },
  resetPersona(name){
   if(!(name in PERSONA_DEFAULTS))throw new Error(t('knowledge.write-persona.unknown-persona-section-name', {name: `${name}`, arg2: `${Object.keys(PERSONA_DEFAULTS).join(' / ')}`}));
   mkdirSync(personaDir,{recursive:true});
   writeFileSync(personaPath(name),PERSONA_DEFAULTS[name],'utf8');
   return {reset:true,name,file:personaPath(name)};
  },
  /**
   * 搜索：一个词就子串匹配；**多个词是 AND**（每个词都要命中才算）。
   * 之前是"整串子串匹配"——"称呼 名字" 会因为中间那个空格而搜不到，
   * 与提示词说的"多词 AND"不符（用户的前端测试报告逮到了这条：两词单独都能命中，合起来为空）。
   */
  search(query='',{kind,workspaceId,workspace,limit=limits.searchPageSize,offset=0}={}){
   const visible=visibleSkills(workspaceId,workspace);
   const words=String(query).split(/\s+/).map(word=>word.trim()).filter(Boolean);
   if(!words.length)return [];
   const escape=word=>word.replaceAll('%','\\%').replaceAll('_','\\_');
   const clauses=[];
   const params=[];
   for(const word of words){
    clauses.push("(title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')");
    const like=`%${escape(word)}%`;
    params.push(like,like,like);
   }
   if(kind){clauses.push('kind=?');params.push(kind);}
   if(visible.length){
    const [sql,scope]=visible;
    clauses.push(kind==='skill'?sql:`(kind<>'skill' OR ${sql})`);params.push(scope);
   }
   const columns=kind==='skill'?'id,kind,title,summary,version,workspace':'id,kind,title,summary,version';
   return db.prepare(`SELECT ${columns} FROM items WHERE ${clauses.join(' AND ')} ORDER BY kind,title,id LIMIT ? OFFSET ?`).all(...params,limit,offset);
  },
  get(id,workspaceId){
   const row=db.prepare('SELECT * FROM items WHERE id=?').get(Number(id));
   assertSkillScope(row,workspaceId);
   return row||{found:false};
  },
  remember({title,summary,body=''}){
   if(!String(title||'').trim()||!String(summary||'').trim())throw new Error(t('knowledge.remember.memory-needs-title-summary'));
   const row=db.prepare("INSERT INTO items(kind,title,summary,body,updated_at) VALUES('user',?,?,?,?) ON CONFLICT(kind,workspace,title) DO UPDATE SET summary=excluded.summary,body=excluded.body,version=items.version+1,updated_at=excluded.updated_at RETURNING id").get(title,summary,body,now());
   return {saved:true,id:Number(row.id),title};
  },
  // ---- 工作区（= 一个后端）----
  addWorkspace({id,name,path,note='',model='',models=[],driver=''}){
   if(!String(id||'').trim()||!String(path||'').trim())throw new Error(t('knowledge.add-workspace.workspace-needs-id-path'));
   const existing=db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
   if(existing)return existing;
   const list=Array.isArray(models)?models.map(String).filter(Boolean):[];
   // 挂了模型集合但没指定默认时，默认落到集合里的第一个（行为要可预期）
   const wanted=String(model||'');
   const fallback=wanted&&(!list.length||list.includes(wanted))?wanted:(list[0]||'');
   db.prepare('INSERT INTO workspaces(id,name,path,note,model,models,created_at,driver) VALUES(?,?,?,?,?,?,?,?)')
    .run(id,name||id,path,note,fallback,list.length?JSON.stringify(list):'',now(),driver);
   return db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
  },
  setWorkspaceDriver(id,driver){
   if(!this.workspace(id))throw new Error(t('knowledge.set-workspace-model.no-workspace-named-id', {id: `${id}`}));
   db.prepare('UPDATE workspaces SET driver=? WHERE id=?').run(driver,id);
   return this.workspace(id);
  },
  setWorkspaceModel(id,model){
   if(!this.workspace(id))throw new Error(t('knowledge.set-workspace-model.no-workspace-named-id', {id: `${id}`}));
   const allowed=this.workspaceModels(id);
   const wanted=String(model||'');
   if(wanted&&allowed.length&&!allowed.includes(wanted)){
    throw new Error(t('knowledge.set-workspace-model.workspace-id-allows-only', {id: `${id}`, arg2: `${allowed.join('、')}`, wanted: `${wanted}`}));
   }
   db.prepare('UPDATE workspaces SET model=? WHERE id=?').run(wanted,id);
   return this.workspace(id);
  },
  /** 一个工作区可以挂多个模型：后端能用的集合，前端从这里挑。 */
  setWorkspaceModels(id,models){
   if(!this.workspace(id))throw new Error(t('knowledge.set-workspace-model.no-workspace-named-id', {id: `${id}`}));
   const list=(Array.isArray(models)?models:[models]).map(String).filter(Boolean);
   db.prepare('UPDATE workspaces SET models=? WHERE id=?').run(list.length?JSON.stringify(list):'',id);
   const row=this.workspace(id);
   // 默认模型必须落在集合里；被移出去了就回落到集合第一个
   if(list.length&&(!row.model||!list.includes(row.model))){
    db.prepare('UPDATE workspaces SET model=? WHERE id=?').run(list[0],id);
   }
   return this.workspace(id);
  },
  /** 该工作区允许的模型集合；没设过就返回空数组（表示不限，跟随后端默认）。 */
  workspaceModels(id){
   const row=this.workspace(id);
   if(!row||!row.models)return [];
   try{const list=JSON.parse(row.models);return Array.isArray(list)?list:[];}catch{return [];}
  },
  workspace(id){return db.prepare('SELECT * FROM workspaces WHERE id=?').get(id)||null;},
  listWorkspaces(){return db.prepare('SELECT * FROM workspaces ORDER BY created_at').all();},

  // ---- 任务（后端产出：目标 / 位置 / 还差什么）----
  addTask({workspace,goal,sessionId='',model='',resident=false,origin='',mandate='',inputs=[],attention='',driver='',driverPreset=''}){
   if(!String(goal||'').trim())throw new Error(t('knowledge.add-task.task-needs-goal'));
   const stamp=now();
   const info=db.prepare('INSERT INTO tasks(workspace,goal,status,session_id,model,resident,touches,touched_at,created_at,updated_at,origin,mandate,inputs,attention,driver,driver_preset) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(workspace,String(goal),'pending',sessionId,String(model||''),resident?1:0,0,stamp,stamp,stamp,String(origin||''),jsonField(mandate),jsonField(inputs),String(attention||''),driver,driverPreset);
   return this.task(Number(info.lastInsertRowid));
  },
  addSpawnedTask({parentId,workspace,goal,model,limits}){
   return writeTransaction(()=>{
    const parent=this.task(parentId);
    if(parent?.status!=='running')throw new Error('spawn_task: the parent task is not running');
    const lineage=db.prepare('SELECT root_id,depth FROM task_spawns WHERE child_id=?').get(parent.id);
    const rootId=lineage?.root_id??parent.id;
    const depth=lineage?.depth??0;
    if(depth>=limits.MAX_DEPTH){
     throw new Error(`spawn_task: depth limit reached (DEPTH=${depth}, MAX_DEPTH=${limits.MAX_DEPTH}); a child would have DEPTH=${depth+1}.`);
    }
    // MAX_CHILDREN limits direct children of each parent. MAX_TREE counts the root as well.
    const direct=db.prepare('SELECT count(*) AS n FROM task_spawns WHERE parent_id=?').get(parent.id).n;
    if(direct>=limits.MAX_CHILDREN){
     throw new Error(`spawn_task: task #${parent.id} has reached MAX_CHILDREN=${limits.MAX_CHILDREN} (direct children).`);
    }
    const size=1+db.prepare('SELECT count(*) AS n FROM task_spawns WHERE root_id=?').get(rootId).n;
    if(size>=limits.MAX_TREE){
     throw new Error(`spawn_task: tree #${rootId} has reached MAX_TREE=${limits.MAX_TREE} (including the root).`);
    }
    const child=this.addTask({workspace,goal,model,origin:'spawn_task'});
    db.prepare('INSERT INTO task_spawns(child_id,parent_id,root_id,depth) VALUES(?,?,?,?)').run(child.id,parent.id,rootId,depth+1);
    return {task:child,depth:depth+1};
   });
  },
  isSpawnedTask(id){return Boolean(db.prepare('SELECT 1 FROM task_spawns WHERE child_id=?').get(Number(id)));},
  onChildDone(listener){
   childDoneListeners.add(listener);
   return ()=>childDoneListeners.delete(listener);
  },
  taskFamily(id){
   const lineage=db.prepare('SELECT parent_id AS parentId,depth FROM task_spawns WHERE child_id=?').get(Number(id));
   const children=db.prepare(`SELECT t.id,t.workspace,t.goal,t.status,t.result_path AS resultPath,t.note,s.depth,s.parent_id AS parentId
    FROM task_spawns s JOIN tasks t ON t.id=s.child_id WHERE s.parent_id=? ORDER BY t.id`).all(Number(id));
   const childEvents=db.prepare(`SELECT 'task/child-done' AS type,parent_id AS parentId,child_id AS childId,status,result_path AS resultPath,note,created_at AS at
    FROM task_child_events WHERE parent_id=? ORDER BY created_at,child_id`).all(Number(id));
   return {...lineage,children,childEvents};
  },
  addTrigger({kind,spec,goal,workspace,model='',enabled=true}){if(!['cron','event'].includes(kind))throw new Error(t('knowledge.add-trigger.trigger-kind-must-cron'));if(!String(goal||'').trim()||!String(workspace||'').trim())throw new Error(t('knowledge.add-trigger.trigger-needs-goal-workspace'));const info=db.prepare('INSERT INTO triggers(kind,spec,goal,workspace,model,enabled,created_at) VALUES(?,?,?,?,?,?,?)').run(kind,String(spec),String(goal),String(workspace),String(model||''),enabled?1:0,now());return db.prepare('SELECT * FROM triggers WHERE id=?').get(Number(info.lastInsertRowid));},
  listTriggers({kind,enabled}={}){const clauses=[],args=[];if(kind){clauses.push('kind=?');args.push(kind);}if(enabled!==undefined){clauses.push('enabled=?');args.push(enabled?1:0);}return db.prepare(`SELECT * FROM triggers ${clauses.length?'WHERE '+clauses.join(' AND '):''} ORDER BY id`).all(...args);},
  updateTrigger(id,patch={}){const row=db.prepare('SELECT * FROM triggers WHERE id=?').get(Number(id));if(!row)throw new Error(t('knowledge.update-trigger.no-trigger-id-id', {id: `${id}`}));const kind=patch.kind??row.kind;if(!['cron','event'].includes(kind))throw new Error(t('knowledge.add-trigger.trigger-kind-must-cron'));db.prepare('UPDATE triggers SET kind=?,spec=?,goal=?,workspace=?,model=?,enabled=? WHERE id=?').run(kind,patch.spec??row.spec,patch.goal??row.goal,patch.workspace??row.workspace,patch.model??row.model,patch.enabled===undefined?row.enabled:(patch.enabled?1:0),Number(id));return db.prepare('SELECT * FROM triggers WHERE id=?').get(Number(id));},
  markFired(id,at=now()){db.prepare('UPDATE triggers SET last_fired_at=? WHERE id=?').run(String(at),Number(id));return db.prepare('SELECT * FROM triggers WHERE id=?').get(Number(id));},
  /** 删掉一条触发器（`/trigger rm` 用）。行是真删：只想停用就用 updateTrigger(id,{enabled:false})。 */
  deleteTrigger(id){
   const row=db.prepare('SELECT * FROM triggers WHERE id=?').get(Number(id));
   if(!row)throw new Error(t('knowledge.delete-trigger.no-trigger-id', {id: `${id}`}));
   db.prepare('DELETE FROM triggers WHERE id=?').run(Number(id));
   return {deleted:true,id:row.id,kind:row.kind,spec:row.spec,workspace:row.workspace};
  },
  // 通知台账与待播报队列共用脑库；溢出只保留计数，正文仍可查任务台账。
  // ★ 已废弃，勿再使用（r37，用户口径 2026-11-14：「取消叫不叫我…我只需要你醒就可以了」）。
  //   通知分级已废除：kernel.notify 一律唤醒前端，没有 silent/normal/urgent 三档。
  //   函数体与两个列（notify_level / notify_override）**故意留着不删**（数据迁移风险），
  //   但现在**没有任何调用者**；将来要清，先看 tools/r35-notify-level-test.mjs 的说明。
  setNotificationLevel(id,level,{override=false}={}){
   if(!['silent','normal','urgent'].includes(level))throw new Error(t('knowledge.set-notification-level.notification-level-must-silent'));
   if(!this.task(id))throw new Error(t('knowledge.set-notification-level.no-task')+id);
   db.prepare('UPDATE tasks SET '+(override?'notify_override':'notify_level')+'=? WHERE id=?').run(level,Number(id));
  },
  recordNotification({taskId,status,revision,level,text}){
   db.exec('BEGIN IMMEDIATE');
   try{
    const info=db.prepare('INSERT OR IGNORE INTO task_notifications(task_id,status,revision,level,text,state,created_at) VALUES(?,?,?,?,?,?,?)')
     .run(Number(taskId),status,revision,level,text,level==='normal'?'pending':'recorded',now());
    db.prepare("UPDATE task_notifications SET state='overflow',text='' WHERE id IN (SELECT id FROM task_notifications WHERE state='pending' ORDER BY id DESC LIMIT -1 OFFSET 20)").run();
    db.exec('COMMIT');return Number(info.changes)>0;
   }catch(error){db.exec('ROLLBACK');throw error;}
  },
  pendingNotifications(){
   const rows=db.prepare("SELECT * FROM task_notifications WHERE state IN ('pending','overflow') ORDER BY id").all();
   return {ids:rows.map(r=>r.id),rows:rows.filter(r=>r.state==='pending'),overflow:rows.filter(r=>r.state==='overflow').length};
  },
  acknowledgeNotifications(ids){
   db.exec('BEGIN IMMEDIATE');
   try{for(const id of ids)db.prepare("UPDATE task_notifications SET state='announced' WHERE id=? AND state IN ('pending','overflow')").run(id);db.exec('COMMIT');}
   catch(error){db.exec('ROLLBACK');throw error;}
  },
  notificationLedger(){return db.prepare('SELECT * FROM task_notifications ORDER BY id').all();},
  /** 插话独立计数，不复用通知表；不改 touches、收尾及文件。 */
  recordTaskSteer(id,text){
   const info=db.prepare("UPDATE tasks SET steer_count=steer_count+1, goal=CASE WHEN status='pending' THEN goal||char(10)||char(10)||'补充指令：'||? ELSE goal END, updated_at=? WHERE id=? AND status IN ('pending','running','waiting') AND steer_count<?").run(text,now(),Number(id),maxSteers);
   if(!info.changes)throw new Error(t('knowledge.record-task-steer.task-has-ended-has',{maxSteers}));
  },
  undoTaskSteer(id){db.prepare('UPDATE tasks SET steer_count=MAX(0,steer_count-1) WHERE id=?').run(Number(id));},
  task(id){return db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(id))||null;},
  /**
   * 改任务。工单三列（mandate 授权 / inputs 材料 / attention 注意事项）也可以改，
   * 但**不算进**「反复改动 → 自动常驻」的计数（那条判定沿用原来的口径，别顺手改语义）。
   */
  updateTask(id,{status,resultPath,missing,note,sessionId,mandate,inputs,attention,driverUsage}={}){
   const current=this.task(id);
   if(!current)throw new Error(t('knowledge.update-task.no-task-id-id', {id: `${id}`}));
   const stamp=now();
   // 反复改动 → 自动常驻：一小时内改到第 3 次，说明这活在被持续跟进，
   // 那就该留在任务列表里（用户口径）。否则间隔很久的两次改动不该算。
   const recent=current.touched_at&&(Date.now()-new Date(current.touched_at).getTime()<3600000);
   const changed=Boolean(resultPath!==undefined||missing!==undefined||note!==undefined);
    const touches=changed?(recent?(Number(current.touches)||0)+1:1):(Number(current.touches)||0);
   const promote=changed&&touches>=3&&!current.resident;
   const nextStatus=status??current.status;
   // 耗时：第一次进 running 记开工，第一次进终态记收工。
   // 已有值就不覆盖 —— 重复更新/重试不会把耗时算乱。
   const startedAt=current.started_at||(nextStatus==='running'?stamp:'');
   const terminal=nextStatus==='done'||nextStatus==='blocked'||nextStatus==='failed'||nextStatus==='cancelled';
   const finishedAt=current.finished_at||(terminal?stamp:'');
   db.prepare('UPDATE tasks SET status=?,result_path=?,missing=?,note=?,session_id=?,updated_at=?,touches=?,touched_at=?,resident=?,started_at=?,finished_at=?,mandate=?,inputs=?,attention=?,driver_usage=? WHERE id=?')
    .run(nextStatus,resultPath??current.result_path,missing??current.missing,note??current.note,
     sessionId??current.session_id,stamp,touches,stamp,promote?1:(current.resident?1:0),startedAt,finishedAt,
     mandate===undefined?current.mandate:jsonField(mandate),
     inputs===undefined?current.inputs:jsonField(inputs),
     attention===undefined?current.attention:String(attention),
     driverUsage===undefined?current.driver_usage:JSON.stringify(driverUsage),Number(id));
   if(terminal&&childDoneListeners.size&&current.origin==='spawn_task'&&!current.finished_at){
    const row=db.prepare('SELECT parent_id AS parentId,child_id AS childId,status,result_path AS resultPath,note FROM task_child_events WHERE child_id=?').get(current.id);
    // The SQLite trigger has already committed the outcome; observers can't break the write.
    if(row)for(const listener of childDoneListeners){try{listener({type:'task/child-done',...row});}catch{}}
   }
   return this.task(id);
  },
   countWorkspaceTasks(workspace){
    return db.prepare('SELECT COUNT(*) AS total FROM tasks WHERE workspace=?').get(workspace).total;
   },
   listTasks({workspace,limit=listPageSize}={}){
    if(workspace)return db.prepare('SELECT * FROM tasks WHERE workspace=? ORDER BY id DESC LIMIT ?').all(workspace,limit);
    return db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT ?').all(limit);
   },
   /**
    * **按状态**查活跃任务（全停口用）。
    *
    * ★ r62（r61 核验为真）：全停以前是 `listTasks({limit:200})` + 前端过滤 —— 而 listTasks 是
    *   `ORDER BY id DESC LIMIT 200`，**先分页再筛状态**。于是只要历史里攒够 200 条已完成，
    *   更早的那条 running 就永远取不到，/stop 停不掉它（实测 201 条时 kernel.cancel 0 次）。
    *   这里把状态过滤放进 SQL：先筛状态，再按 id 升序（老的先停），limit=0 表示不限。
    */
   listActiveTasks({statuses=['pending','running','waiting'],limit=0}={}){
    const list=(Array.isArray(statuses)?statuses:[]).map(String).filter(Boolean);
    if(!list.length)return [];
    const marks=list.map(()=>'?').join(',');
    const sql=`SELECT * FROM tasks WHERE status IN (${marks}) ORDER BY id ASC`
     +(Number(limit)>0?' LIMIT ?':'');
    return db.prepare(sql).all(...list,...(Number(limit)>0?[Number(limit)]:[]));
   },
  /**
   * 给人看的任务台账（`/tasks` 和 task_list 都用它）。**全部任务**，含已完成的。
   * 上下文里那份"任务列表"是另一回事：只放**常驻**（见 taskDigest）。
   */
  taskList({workspace,resident=false,limit=listPageSize,offset=0,includePage=false}={}){
   const clauses=[];
   const args=[];
   if(resident){clauses.push('resident=1');}
   if(workspace){clauses.push('workspace=?');args.push(String(workspace));}
   const where=clauses.length?`WHERE ${clauses.join(' AND ')}`:'';
   // 工单三列（授权 / 材料 / 注意事项）与"阶段"一起给出来：
   // 阶段是 stageOf() **算**出来的，不改 status 列（老代码照旧读 status）。
   const rows=db.prepare(`SELECT id,workspace,goal,status,result_path,missing,note,model,resident,created_at,updated_at,started_at,finished_at,mandate,inputs,attention,driver,driver_preset,
    (SELECT parent_id FROM task_spawns WHERE child_id=tasks.id) AS parentId
    FROM tasks ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args,Number(limit)||listPageSize,offset)
    .map(r=>({编号:r.id,工作区:r.workspace,目标:r.goal,状态:r.status,阶段:stageOf(r),结果位置:r.result_path||'',
     还差:r.missing||'',备注:r.note||'',模型:r.model||'默认',常驻:Boolean(r.resident),
     授权:r.mandate||'',材料:r.inputs||'',注意事项:r.attention||'',
     ...(r.driver?{driver:r.driver,preset:r.driver_preset}:{}),
     ...(r.parentId==null?{}:{parentId:r.parentId}),
     耗时:elapsedText(r.started_at,r.finished_at)||'（还没开工）',更新时间:r.updated_at}));
   if(!includePage)return rows;
   const {total}=db.prepare(`SELECT COUNT(*) AS total FROM tasks ${where}`).get(...args);
   return {rows,total,hasMore:offset+rows.length<total};
  },
  /**
   * 上下文里的「任务列表」：**只放常驻任务**。
   *
   * 用户口径（原话大意）：完成的那些就当普通上下文，跟他自己说的话一样，
   * **不用特意去删**——压缩一到自然就忘了；列表只留"要一直在那儿"的。
   * 所以这里不看状态，只看 resident。
   */
  taskDigest(limit=residentTaskLimit){
   const rows=db.prepare(`SELECT id,workspace,goal,status,result_path,missing,note,model,resident,updated_at,started_at,finished_at
    FROM tasks WHERE resident=1 ORDER BY id DESC LIMIT ?`).all(limit);
   return rows.map(r=>({编号:r.id,工作区:r.workspace,目标:r.goal,状态:r.status,模型:r.model||'默认',
    结果位置:r.result_path||'',还差:r.missing||'',备注:r.note||'',常驻:true,
    耗时:elapsedText(r.started_at,r.finished_at)||'（还没开工）'}));
  },
  /**
   * 按**新规则**重判历史任务（用户报的问题："你修好了规则，但旧记录还躺在那里"）。
   *
   * 只动一种情况：状态是 blocked、但「还差」栏里其实是"想跟人说的话"而不是真缺项
   * （比如"无，另外有两点留给你决定"）。这类**其实做完了**。
   * 内容不会被丢：原来的话挪到「备注」里。
   * 返回改了哪些，便于核对——**不做静默批量改动**。
   */
  recheckTasks({dryRun=false}={}){
   const rows=db.prepare("SELECT id,missing,note,status FROM tasks WHERE status='blocked'").all();
   const fixed=[];
   for(const row of rows){
    const {missing,noteToKeep}=splitMissing(row.missing);
    if(missing)continue;                       // 真的还差 → 不动
    if(!noteToKeep&&!String(row.missing||'').trim())continue;  // 本来就是空的，不是这次要修的
    const note=[String(row.note||'').trim(),noteToKeep].filter(Boolean).join('\n');
    fixed.push({编号:row.id,原因:`「还差」栏里其实是话不是缺项：${String(row.missing).slice(0,60)}`});
    if(!dryRun){
     db.prepare("UPDATE tasks SET status='done',missing='',note=?,updated_at=? WHERE id=?")
      .run(note,now(),row.id);
    }
   }
   return {改写:fixed.length,dryRun,明细:fixed};
  },
  /** 脑库里的全部条目（索引级）。用来核对"到底写没写进去"——search 只能猜关键字。 */
  listItems(kind='',workspaceId,{limit=-1,offset=0}={}){
   const clauses=kind?['kind=?']:[];
   const args=kind?[String(kind)]:[];
   if(workspaceId!==undefined){clauses.push("(kind<>'skill' OR workspace IN ('',?))");args.push(workspaceId);}
   const where=clauses.length?`WHERE ${clauses.join(' AND ')}`:'';
   return db.prepare(`SELECT id,kind,title,summary,version,workspace,updated_at FROM items ${where} ORDER BY kind,title,id LIMIT ? OFFSET ?`).all(...args,limit,offset)
    .map(r=>({id:r.id,类型:r.kind,标题:r.title,摘要:r.summary,版本:r.version,来源工作区:r.workspace||'（前端/通用）',更新时间:r.updated_at}));
  },
  /**
   * 标记/取消**常驻**。用户说"这任务是常驻的"或者模型自己判断该常驻，都用它。
   * 另外：**同一个任务短时间内被反复改动会自动升为常驻**（见 updateTask）——
   * 反复动它就说明它在被持续跟进，那它就该留在列表里。
   */
  setTaskResident(taskId,resident=true){
   const info=db.prepare('UPDATE tasks SET resident=?,updated_at=? WHERE id=?').run(resident?1:0,now(),Number(taskId));
   return {changed:info.changes>0,常驻:Boolean(resident)};
  },

  // ---- 技能：跨项目复用的坑与手法（准入：出现“新的工作方式”才写；禁止流水线）----
  skillWrite({name,summary,body='',workspace=''}){
   const title=String(name||'').trim();
   const brief=String(summary||'').trim();
   if(!title||!brief)throw new Error(t('knowledge.skill-write.skill-needs-name-one'));
   const cleanBody=assertSkillBody(body);
   return db.prepare(`INSERT INTO items(kind,title,summary,body,workspace,updated_at) VALUES('skill',?,?,?,?,?)
    ON CONFLICT(kind,workspace,title) DO UPDATE SET summary=excluded.summary,body=excluded.body,version=items.version+1,updated_at=excluded.updated_at
    RETURNING id,title,summary,workspace,version`).get(title,brief,cleanBody,String(workspace||''),now());
  },
  /** 只改明确给出的字段；保留 id 与归属。锁住校验和修改，避免并发换区后仍写入。 */
  skillUpdate({id,name,summary,body}={},workspaceId){
   return writeTransaction(()=>{
    const row=findSkillForWrite({id,name,workspaceId});
    const nextSummary=summary===undefined?row.summary:String(summary).trim();
    const nextBody=body===undefined?row.body:assertSkillBody(body);
    if(!nextSummary)throw new Error(t('knowledge.skill-update.skill-needs-nonempty-one'));
    db.prepare('UPDATE items SET summary=?,body=?,version=version+1,updated_at=? WHERE id=?')
     .run(nextSummary,nextBody,now(),row.id);
    return {updated:true,id:row.id,name:row.title,version:Number(row.version)+1,
     改了什么:[summary!==undefined?'summary':null,body!==undefined?'body':null].filter(Boolean)};
   });
  },
  skillDelete({id,name}={},workspaceId){
   return writeTransaction(()=>deleteRow(findSkillForWrite({id,name,workspaceId})));
  },
  /** 只由前端工具调用：空字符串提升为全局，已登记的 ID 则分配到项目。不覆盖同名条目。 */
  skillMove({id,workspace}){
   if(typeof workspace!=='string')throw new Error(t('knowledge.skill-move.specify-destination-workspace-empty'));
   return writeTransaction(()=>{
    const row=findSkillForWrite({id});
    if(workspace&& !this.workspace(workspace))throw new Error(t('knowledge.skill-move.destination-workspace-workspace-registered', {workspace: `${workspace}`}));
    const result={id:row.id,name:row.title,fromWorkspace:row.workspace,workspace,version:row.version};
    if(workspace===row.workspace)return {moved:false,...result};
    if(db.prepare("SELECT 1 FROM items WHERE kind='skill' AND workspace=? AND title=?").get(workspace,row.title)){
     throw new Error(t('knowledge.skill-move.arg1-already-has-skill', {arg1: `${workspace?t('knowledge.skill-move.destination-workspace'):t('knowledge.skill-move.global-skill-library')}`}));
    }
    db.prepare('UPDATE items SET workspace=?,version=version+1,updated_at=? WHERE id=?')
     .run(workspace,now(),row.id);
    return {moved:true,...result,version:Number(row.version)+1};
   });
  },
  /** 前端默认全部；后端只查可见的技能。显式 workspace 是精确过滤（包括空字符串）。 */
  skills(workspace,workspaceId,{limit=-1,offset=0}={}){
   const [sql,scope]=visibleSkills(workspaceId,workspace);
   const params=sql?[scope]:[];
   return db.prepare(`SELECT id,title,summary,body,workspace,version,updated_at FROM items WHERE kind='skill'${sql?' AND '+sql:''} ORDER BY title,id LIMIT ? OFFSET ?`).all(...params,limit,offset);
  },
  skillGet(id,workspaceId){
   const row=db.prepare("SELECT * FROM items WHERE id=? AND kind='skill'").get(Number(id));
   assertSkillScope(row,workspaceId);
   return row||{found:false};
  },
  generalSkills(){return this.skills('');},

  // ---- 项目必读（每工作区一份，放在工作区里，人也能直接改）----
  notePath(workspacePath){return join(workspacePath,'.shen','must-remember.md');},
  readNote(workspacePath){
   const file=join(workspacePath,'.shen','must-remember.md');
   try{return existsSync(file)?readFileSync(file,'utf8').replace(/^\uFEFF/,''):'';}catch{return '';}
  },
  /** 超上限拒写，不截断（截断会把话说到一半，比拒绝更坏）。 */
  writeNote(workspacePath,text){
   const body=String(text??'');
   const bytes=Buffer.byteLength(body,'utf8');
   if(bytes>NOTE_LIMIT)throw new Error(t('knowledge.write-note.project-notes-exceed-limit', {bytes: `${bytes}`, NOTE_LIMIT: `${NOTE_LIMIT}`, arg3: `${bytes-NOTE_LIMIT}`}));
   const dir=join(workspacePath,'.shen');
   mkdirSync(dir,{recursive:true});
   writeFileSync(join(dir,'must-remember.md'),body,'utf8');
   return {saved:true,bytes,limit:NOTE_LIMIT,left:NOTE_LIMIT-bytes};
  },

  /** 删一条记忆/知识/技能。通用入口也必须执行技能归属校验。 */
  deleteItem(id,workspaceId){
   return writeTransaction(()=>{
    const row=db.prepare('SELECT id,kind,title,workspace FROM items WHERE id=?').get(Number(id));
    if(!row)throw new Error(t('knowledge.delete-item.no-entry-id-id', {id: `${id}`}));
    assertSkillScope(row,workspaceId,true);
    return deleteRow(row);
   });
  },
  deleteItemByTitle(kind,title,workspaceId){
   kind=String(kind);
   if(kind==='skill')return this.skillDelete({name:title},workspaceId);
   return writeTransaction(()=>{
    const row=db.prepare('SELECT id,kind,title FROM items WHERE kind=? AND title=?').get(kind,String(title));
    if(!row)throw new Error(t('knowledge.delete-item-by-title.no-entry-named-title', {title: `${title}`}));
    return deleteRow(row);
   });
  },
  /** 清掉测试留下的痕迹：后端的技能批删也只在本区执行。 */
  deleteItemsMatching(kind,keyword,workspaceId){
   kind=String(kind);
   const q=`%${String(keyword).replaceAll('%','\\%').replaceAll('_','\\_')}%`;
   const scoped=kind==='skill'&&workspaceId!==undefined;
   const params=scoped?[kind,q,q,workspaceId]:[kind,q,q];
   return writeTransaction(()=>{
    const rows=db.prepare(`SELECT id,title FROM items WHERE kind=? AND (title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\')${scoped?' AND workspace=?':''}`).all(...params);
    for(const row of rows)db.prepare('DELETE FROM items WHERE id=?').run(row.id);
    return rows.map(row=>row.title);
   });
  },

  /** 删掉一个工作区（连它的任务记录一起删）。工作区里的文件不动。 */
  removeWorkspace(id){
   const row=this.workspace(id);
   if(!row)throw new Error(t('knowledge.set-workspace-model.no-workspace-named-id', {id: `${id}`}));
   const tasks=db.prepare('DELETE FROM tasks WHERE workspace=?').run(id);
   db.prepare('DELETE FROM workspaces WHERE id=?').run(id);
   return {deleted:true,workspace:id,path:row.path,removedTasks:Number(tasks.changes||0)};
  },
  /** 删一条任务记录。 */
  removeTask(id){
   const row=this.task(id);
   if(!row)throw new Error(t('knowledge.update-task.no-task-id-id', {id: `${id}`}));
   db.prepare('DELETE FROM tasks WHERE id=?').run(Number(id));
   return {deleted:true,task:Number(id)};
  },

  /**
   * 关库。关之前先 checkpoint：让**主 .db 自己就能被单独打开**（备份、拷走、别的工具读）。
   * checkpoint 失败要可见，但不能因此拦住关闭流程 —— 先记下错误，关完库再抛给调用方去打印。
   */
  close(){
   if(closed)return {closed:true,alreadyClosed:true};
   closed=true;
   childDoneListeners.clear();
   clearInterval(checkpointTimer);
   let failure=null,checkpoint=null;
   try{checkpoint=checkpointWal();}
   catch(error){failure=error;}
   db.close();
   if(failure)throw failure;
   return {closed:true,checkpoint};
  },
 };
}

/**
 * 技能块：**只放一行英文指路**，不放索引条目。
 *
 * ★ 为什么（2026-10-17 实测）：技能正文早已按需读；这次连**索引**也不进前缀了。
 *   因为内置六篇写插件技能是中文的，索引 6 行 ~400 字符，把前端人格从 1,011 顶到 1,411
 *   （预算 1,200），还破了"前缀一律英文"这条。模型要看索引，一次 `skill_list` 就有了
 *   （返回 id+标题+一句话），正文再 `skill_get <id>` —— 前缀只留这行指路，最省。
 */
function jsonField(value){if(value===undefined||value===null||value==='')return '';return typeof value==='string'?value:JSON.stringify(value);}
/**
 * 状态派生：**只读**任务行，算出一个"阶段"给人看，绝不改 status 列。
 *
 * 为什么要另算一份：status 是**旧口径**（pending/running/done/blocked/failed/waiting/cancelled），
 * 老代码 / 老库 / 老测试全靠它。新界面想区分"跑完了但没交付"和"交付了"，
 * 又不能动 status —— 那就从 started_at / finished_at / result_path / missing 这些
 * **已经存在的痕迹**里派生。所以这个函数是纯的：同一条任务行永远算出同一个阶段，
 * 不写库、不看时间、不看上下文。
 *
 * 判定顺序（先到先得，注释里写清为什么这么排）：
 *   cancelled / failed → 原样返回：它俩本身就是终态语义，不用再推
 *   waiting            → 在等人回答，别被 missing 抢走（那是"还差什么"，不是状态）
 *   blocked / missing  → 卡住了：状态说 blocked，或者"还差"栏有内容
 *   done               → 有 finished_at 或 status=done
 *   running            → 有 started_at 或 status=running
 *   delivered          → 有 result_path 但状态还没落 done（跑完没调 finish_task 的中间态）
 *   pending            → 剩下的都是没开工
 */
export function stageOf(task){
 const status=String(task?.status||'pending');
 if(status==='cancelled'||status==='failed')return status;
 if(status==='waiting')return 'waiting';
 if(status==='blocked'||String(task?.missing||'').trim())return 'blocked';
 if(task?.finished_at||status==='done')return 'done';
 if(task?.started_at||status==='running')return 'running';
 if(String(task?.result_path||'').trim())return 'delivered';
 return 'pending';
}
function fitUtf8(text,limit){
 if(Buffer.byteLength(text)<=limit)return text;
 let end=0,used=0;
 for(const char of text){
  used+=Buffer.byteLength(char);
  if(used>limit)break;
  end+=char.length;
 }
 return text.slice(0,end);
}
export function budgetPromptRows(rows,maxBytes){
 if(!maxBytes)return rows.join('\n');
 let used=0;
 for(const [i,row] of rows.entries()){
  const bytes=Buffer.byteLength(row)+(i?1:0);
  if(used+bytes<=maxBytes){used+=bytes;continue;}
  for(let count=i;count>=0;count--){
   const omitted=`[${rows.length-count} entries omitted; use the index tools]`;
   if(used+(count?1:0)+Buffer.byteLength(omitted)<=maxBytes)return [...rows.slice(0,count),omitted].join('\n');
   if(count)used-=Buffer.byteLength(rows[count-1])+(count>1?1:0);
  }
  return fitUtf8('[entries omitted]',maxBytes);
 }
 return rows.join('\n');
}
function skillBlock(knowledge,workspace){
 const has=knowledge.skills(undefined,workspace||undefined).length;
 return has?'Skills: call skill_list for the index, skill_get <id> for the body.':'';
}
/** 人格文件块：读不出来要**如实说**，不许静默变成"没有人格"。 */
function personaBlock(knowledge,name){
 try{return knowledge.readPersona(name);}
 catch(error){return `[persona file ${name} unreadable — fix ${name}.md in the active data directory’s persona/ folder: ${error.message}]`;}
}

/**
 * 前端稳定前缀 = **身份文件 + 纪律文件**（可改） + **固定行为**（代码） + 常驻记忆 + 技能索引 + 知识索引。
 * 改了文件，下一轮就生效（前缀变一次 = 缓存作废一次，这是改人格的正常代价）。
 *
 * 长期项目不在这里：原版的口径是**常驻任务**（`tasks.resident`，含自动常驻），
 * 由 `volatileDigest()` 作为动态段（order 500）进上下文——不要在这里另造一套。
 */
export function stablePrompt(knowledge){
 const user=budgetPromptRows(knowledge.userMemory().map(x=>`${x.title}：${x.summary}`),knowledge.contextLimits?.memoryMaxBytes);
 const index=budgetPromptRows(knowledge.index().map(x=>`#${x.id} ${x.title}｜${x.summary}`),knowledge.contextLimits?.knowledgeIndexMaxBytes);
 return [
  personaBlock(knowledge,'identity'),
  personaBlock(knowledge,'discipline'),
  ...fixedRules(FRONTEND_FIXED),
  user?'Known user memory:\n'+user:'',
  skillBlock(knowledge,''),
  index?'Knowledge index (read the body with memory_get):\n'+index:'',
 ].filter(Boolean).join('\n\n');
}

/**
 * 后端稳定前缀 = 身份行（含工作区名/路径） + **后端固定行为**（自己一份） + 常驻记忆 + 技能索引 + 知识索引。
 * **项目文件**（项目位置、本项目专属的坑）不在这里：它是动态段（order 400），
 * 由 `workspaceNoteSection` 挂上——后端改它不会作废前面的缓存前缀。
 */
export function backendStablePrompt({workspace,knowledge}){
 const user=budgetPromptRows(knowledge.userMemory().map(x=>`${x.title}：${x.summary}`),knowledge.contextLimits?.memoryMaxBytes);
 const index=budgetPromptRows(knowledge.index().map(x=>`#${x.id} ${x.title}｜${x.summary}`),knowledge.contextLimits?.knowledgeIndexMaxBytes);
 return [
  `You are the backend of a2p2a, working on workspace "${workspace.name}" (${workspace.path}).`,
  ...fixedRules(BACKEND_FIXED,'backend'),
  user?'Long-term memory you may use:\n'+user:'',
  skillBlock(knowledge,workspace.id),
  index?'Knowledge index (read the body with memory_get):\n'+index:'',
 ].filter(Boolean).join('\n\n');
}

/** 项目必读：单独成段（动态读），进不了缓存前缀，所以后端改它不会作废前缀。 */
export function workspaceNoteSection({workspace,knowledge}){
 return {
  name:'shen:workspace-note',
  order:400,
  text:()=>{
   const note=knowledge.readNote(workspace.path);
   const core=note?`Project must-read for this workspace (purpose / progress / current traps):\n${note}`:'';
   const index=workspaceLibraryIndex(workspace.path,knowledge.contextLimits);
   return index?[core,index].filter(Boolean).join('\n\n'):core;
  },
 };
}

/** 易变部分：任务列表（**只放常驻任务**）。放在稳定前缀之后，避免每次任务变动都冲掉前面的缓存。
 *  完成的那些不在列表里——它们就是普通上下文，压缩一到自然忘掉，不用特意删。 */
export function volatileDigest(knowledge){
 const digest=knowledge.taskDigest();
 if(!digest.length)return '';
 return 'Resident tasks (only these stay here; finished ones fade with normal compaction):\n'+digest.map(t=>
  `- #${t.编号} [${t.工作区}] ${t.目标} | status: ${t.状态}${t.结果位置?` | result: ${t.结果位置}`:''}${t.还差?` | missing: ${t.还差}`:''}`
 ).join('\n');
}
