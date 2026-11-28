import {CONFIG_DEFAULTS,resolveCoreSettings} from './config.mjs';
import {t} from './i18n.mjs';
import {readFile,writeFile,mkdir,readdir,lstat,copyFile} from 'node:fs/promises';
import {dirname,resolve,relative,isAbsolute,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {tool,pageProperties,pageArgs} from './tool-helper.mjs';
import {withQueuedLock} from './write-lock.mjs';
import {checkBeforeWrite,noteRead,noteWrite,sessionKeyOf,hashOf,shortHash,MAX_LATEST_CHARS} from './version-guard.mjs';

/** file 是否落在 parent 里（含 parent 本身）。 */
function inside(parent,file){
 const rel=relative(resolve(parent),resolve(file));
 return rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel));
}

/**
 * 解析一个路径。
 *
 * 用户口径（原话大意）："后端肯定是可以要改外面，这肯定是要读外面的，他现在连读都读不到
 * 外面就有点离谱了，至少我所有电脑里的所有内容都可以给他设成只读嘛；然后改的话也是哪哪
 * 都能改。" 所以：
 *   · `anywhere=true` → 整台电脑都能读（不再要求落在允许的根里）
 *   · 仍然拒绝**符号链接**跳板，但只在有边界时才有意义（没有边界就没什么可逃的）
 */
async function scoped(root,name,extraRoots=[],{anywhere=false}={}){
 if(typeof name!=='string'||!name.trim())throw new Error(t('basic-tools.scoped.path-required'));
 const candidate=isAbsolute(name)?resolve(name):resolve(root,name);
 if(anywhere)return candidate;
 const roots=[resolve(root),...extraRoots.filter(Boolean).map(item=>resolve(item))];
 const ok=roots.some(base=>inside(base,candidate));
 if(!ok)throw new Error(t('basic-tools.scoped.path-outside-allowed-roots', {candidate: `${candidate}`, arg2: `${roots.map(item=>'  '+item).join('\n')}`}));
 for(let p=candidate;;p=dirname(p)){
  try{if((await lstat(p)).isSymbolicLink())throw new Error(t('basic-tools.scoped.link-may-lead-outside'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(roots.includes(p))break;if(dirname(p)===p)break;
 }
 return candidate;
}

/**
 * 工作区文件与脑库工具。
 * @param extraRoots 额外允许的根（已登记的工作区目录），让前端能直接读后端产物。
 * @param writableRoots 额外允许**写**的根（交付目录，默认桌面）。
 * @param readAnywhere 读全盘：不限制范围（后端默认开；前端也要靠它去核验外面的产物）。
 * @param writeAnywhere 写全盘：不限制范围（后端默认开）。
 * @param denyWriteRoots **始终不许写**的根（别人的工作区，避免 last-writer-wins）。
 * @param writeLockTimeoutMs 排队等写锁的上限（毫秒，默认 30s）。同路径撞车是**排队**不是报错，
 *        只有排太久才失败（口径 2026-11-20：「直接把他的往后拖」）。
 * @param onWriteLockWait 排队较久时的可选进度回调；不改变工具 schema 或任务状态。
 */
export function basicTools({cwd,knowledge,extraRoots=()=>[],writableRoots=()=>[],
 readAnywhere=false,writeAnywhere=false,denyWriteRoots=()=>[],writeLockTimeoutMs=CONFIG_DEFAULTS.writeLockTimeoutMs,onWriteLockWait,workspaceId,home}={}){
 const {readPageChars,maxReadPageChars}=resolveCoreSettings('files',home);
 const root=resolve(cwd);
 const allRoots=()=>extraRoots()||[];
 const scopedHere=name=>scoped(root,name,allRoots(),{anywhere:readAnywhere});
 /**
   * 已登记的工作区是**后端的地盘**：前端只能读，不能写。
   * 否则又变成 last-writer-wins——前端一个 write 就把后端正在写的东西盖掉，
   * 而且两边都以为自己是对的，事后极难查（用户踩过）。
   *
   * 注意：这条**只**保护"别人的工作区"。工作区之外的整个电脑是开放的
   * （用户口径：哪哪都能改；帮我整理 C 盘这种活本来就在外面动手）。
   */
 const scopedWritable=async name=>{
  const file=await scopedHere(name);
  const denied=(denyWriteRoots()||[]).filter(Boolean).filter(item=>!inside(root,item));
  if(denied.some(parent=>inside(parent,file))){
   const hint=(writableRoots()||[]).length?`\n能写的地方：当前工作区、交付目录（${(writableRoots()||[]).filter(Boolean).join('、')}）以及工作区之外的其它路径`:'';
   throw new Error(t('basic-tools.scoped-writable.frontend-cannot-write-into', {file: `${file}`, hint: `${hint}`}));
  }
  if(writeAnywhere)return file;
  if(inside(root,file))return file;
  const writable=(writableRoots()||[]).filter(Boolean);
  if(writable.some(parent=>inside(parent,file)))return file;
  const hint=writable.length?`\n能写的地方：当前工作区、交付目录（${writable.join('、')}）`:'';
  throw new Error(t('basic-tools.scoped-writable.frontend-cannot-write-into', {file: `${file}`, hint: `${hint}`}));
 };
 return [
  tool('read','Read a file as text from offset chars (default 0); returns text and nextOffset for paging.',
   {path:{type:'string'},offset:{type:'integer'},limit:{type:'integer'}},['path'],async (args,exec)=>{
    const file=await scopedHere(args.path);
    // 读**原始字节**再解：hash 必须按盘上的字节算（带 BOM / 换行被转换时，
    // 拿解码后的字符串算 hash 会跟磁盘对不上，下一次写就被自己误判成"被人改过"）
    const buffer=await readFile(file);
    const text=buffer.toString('utf8');
    // ★ r59：read 是**版本登记**的入口 —— 写的时候要拿它比（见 version-guard.mjs）。
    //   没有会话身份（脚本/单测直接调用工具）时 noteRead 原样返回 null，不做校验。
    await noteRead(file,{session:sessionKeyOf(exec),snapshot:{hash:hashOf(buffer),size:buffer.length}});
    // ★ 分页读取（用户口径 2026-10-17："分页读取与完整输出引用，不再只给文件开头"）：
    //   以前只给前 50000 字符，后面的内容模型**永远读不到**。现在给 offset/limit + nextOffset。
    const offset=Math.max(0,Number(args.offset)||0);
    const limit=Math.max(1,Math.min(maxReadPageChars,Number(args.limit)||readPageChars));
    const slice=text.slice(offset,offset+limit);
    const nextOffset=offset+slice.length;
    return {path:args.path,text:slice,offset,nextOffset:nextOffset<text.length?nextOffset:null,total:text.length};
   }),
  tool('write','Write a file; read it first (if it changed, you get the new content back). Backs up old content.',
   {path:{type:'string'},content:{type:'string'}},['path','content'],async (args,exec)=>{
    const file=await scopedWritable(args.path);
    const session=sessionKeyOf(exec);
    /**
     * ★ r59 写前版本校验 + 排队（用户口径 2026-11-20）：
     *   「如果有人在 write 的话就直接把他的往后拖，拖到那个人写好之后再把新的给他读。」
     *   · 先**排队**（同一个路径一次只允许一个人写；不是一撞就报错）；
     *   · 拿到锁**之后**才比对版本（锁外比对等于没锁）；
     *   · 版本一致 → 正常写；版本不一致 → **不写**，把磁盘上现在的最新内容交回去让它重做；
     *   · 从未读过就覆盖已有文件（盲写）→ 仍然**拒绝**，要求先 read。
     */
    return withQueuedLock(file,async context=>{
     const check=await checkBeforeWrite(file,{session});
     if(check.kind==='blind'){
      throw new Error(t('basic-tools.basic-tools.blind-write-rejected-file', {file: `${file}`})
       +t('basic-tools.basic-tools.current-file-hash-arg1', {arg1: `${shortHash(check.current.hash)}`, arg2: `${check.current.size}`})
       +t('basic-tools.basic-tools.use-read-inspect-file'));
     }
     if(check.kind==='stale'){
      // ★ r62（r61 核验为真；实测 9,737,499 字节的文件第二次写被整文件盖成 15 字节）：
      //   只有**完整正文在手里**才允许说"版本对得上、直接写"。没拿到正文时：
      //     · 不给 `latest`（改成 `latestPreview`，字面上就不像正文，模型不会拿它当证据）；
      //     · 明确 `contentAvailable:false`；
      //     · `next` 要求**重新读取**，绝不说"直接写就行"。
      //   配套：version-guard.checkBeforeWrite 在这种情况下**不动会话基线**，
      //   所以模型不重读就再写，仍然会被拦在同一条 stale 上（不会第二次就放行）。
      const complete=check.contentAvailable===true;
      return {
       written:false,refused:'stale-content-returned',path:file,
       why:`文件在你上次读取后被修改（旧 ${shortHash(check.previous)} → 新 ${shortHash(check.current.hash)}），`
        +'你的改动**没有写入**（写下去会把别人的改动整段盖掉）',
       hashes:{你读到时:shortHash(check.previous),现在:shortHash(check.current.hash)},
       contentAvailable:complete,
       ...(complete
        ?{latest:check.latest}
        :{latestPreview:{shownChars:MAX_LATEST_CHARS,total:check.total,size:check.size,
          note:'这只是开头一段，**不是**文件现在的内容；不要据此判断文件其余部分是什么'}}),
       next:complete
        ?'请基于上面这份最新内容重新决定你的修改，然后再次写入（现在版本已经对得上了，直接写就行）。'
        :`**必须重新读取**：这份文件 ${check.size} 字节 / ${check.total} 字符，超出一次能交回的正文上限，`
         +'你手上**没有完整正文**。现在写下去会把没看到的部分整段删掉。'
         +'请先用 read 工具把整份读完（必要时按 offset/limit 分页），看清现在的内容，再决定怎么写。',
       ...(context.queued?{waitedMs:context.waitedMs,queued:true}:{}),
      };
     }
     const doWrite=async()=>{
      await mkdir(dirname(file),{recursive:true});
      let backup=null;
      try{await lstat(file);backup=file+'.'+randomUUID()+'.backup';await copyFile(file,backup);}catch(e){if(e.code!=='ENOENT')throw e;}
      await writeFile(file,args.content,'utf8');
      // 写完立刻按磁盘重算登记：下一次写要跟它对
      await noteWrite(file,{session});
      return {written:file,backup,...(context.queued?{waitedMs:context.waitedMs,queued:true}:{}),
       version:{checked:Boolean(check.checked),previous:shortHash(check.previous||'')}};
     };
     return doWrite();
    },{timeoutMs:writeLockTimeoutMs,signal:exec?.signal,onWait:onWriteLockWait});
   }),
  tool('memory_search','Search memory, knowledge and skills; multiple words are matched as AND.',
   {query:{type:'string'},...pageProperties(knowledge.searchPaging)},['query'],async args=>{
   const page=pageArgs(knowledge.searchPaging,args,knowledge.searchPageSize);
   const result=knowledge.search(args.query,{workspaceId,...page});
   if(!Array.isArray(result)||result.length||page.offset)return result;
   const words=String(args.query||'').trim().split(/\s+/).filter(Boolean);
   if(words.length>1){
    const loose=knowledge.search(words[0],{workspaceId});
    return {results:[],match:'and',tryOne:words[0],maybe:loose.slice(0,5)};
   }
   return {results:[],match:'none'};
  }),
  tool('memory_list','Returns 总数, 全部类型计数, 条目[] (id, 类型, 标题, 摘要, 版本, 来源工作区, 更新时间). Filter kind: user, knowledge, skill.',
   {kind:{type:'string'},...pageProperties(knowledge.listPageSize)},[],async args=>{
   const kind=String(args.kind||'').trim();
   const page=pageArgs(knowledge.listPageSize,args,knowledge.listPageSize);
   const items=knowledge.listItems(kind,workspaceId,page);
   const counts={};
   const all=knowledge.listItems('',workspaceId);
   for(const item of all)counts[item.类型]=(counts[item.类型]||0)+1;
   return {总数:kind?(counts[kind]||0):all.length,全部类型计数:counts,条目:items};
  }),
  tool('memory_get','Read a brain entry body by id',{id:{type:'integer'}},['id'],async args=>knowledge.get(args.id,workspaceId)),
  tool('memory_write','Save a long-term user preference the user asked to remember; returns its id.',
   {title:{type:'string'},summary:{type:'string'},body:{type:'string'}},['title','summary'],
   async args=>knowledge.remember(args)),
  tool('memory_delete','Delete one memory, knowledge or skill entry by id, or by kind and title.',
   {id:{type:'integer'},kind:{type:'string'},title:{type:'string'}},[],async args=>(args.id?knowledge.deleteItem(args.id,workspaceId):knowledge.deleteItemByTitle(args.kind||'user',args.title,workspaceId))),
  tool('memory_purge','Delete every entry of one kind whose title or summary contains keyword.',
   {kind:{type:'string'},keyword:{type:'string'}},['kind','keyword'],
   async args=>({deleted:knowledge.deleteItemsMatching(args.kind,args.keyword,workspaceId)})),
  tool('list_files','List a directory; defaults to the current workspace, absolute paths are accepted.',
   {path:{type:'string'}},[],async args=>{
   const dir=await scopedHere(args.path||'.');
   return {dir,entries:(await readdir(dir,{withFileTypes:true})).map(x=>({name:x.name,directory:x.isDirectory()}))};
  }),
  tool('allowed_roots','Show which roots this session can read and write.',
   {},[],async()=>{
   const deny=(denyWriteRoots()||[]).filter(Boolean);
   const writable=(writableRoots()||[]).filter(Boolean);
   return {
    读:readAnywhere?'整台电脑（给绝对路径就能读）':[root,...allRoots()],
    写:writeAnywhere
     ?['整台电脑',...(deny.length?[`但不能写别人的工作区：${deny.join('、')}`]:[])]
     :[root,...writable],
    说明:writeAnywhere?'工作区之外的路径也能改；唯一只读的是别人的工作区（避免两边同时写同一个目录互相覆盖）':'',
    roots:[root,...allRoots(),...(readAnywhere?['整台电脑']:[])],
   };
  }),
 ];
}
