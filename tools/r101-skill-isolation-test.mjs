import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,existsSync,rmSync,rmdirSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openKnowledge} from '../src/knowledge.mjs';
import {backendTools} from '../src/dispatch.mjs';
import {buildFrontendTools} from '../src/frontend-tools.mjs';
import {builtinSkills} from '../src/builtin-skills.mjs';

const out=(label,result)=>console.log(JSON.stringify({label,result}));
const select=db=>db.prepare('SELECT * FROM items ORDER BY id').all();
const sig=rows=>({count:rows.length,skills:rows.filter(r=>r.kind==='skill').length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')});
const root=mkdtempSync(join(process.env.R101_FIXTURE_ROOT||tmpdir(),'r101-'));
const home=join(root,'home');
const workspacesRoot=join(root,'workspaces');
const call=(tools,actor="frontend")=>async(name,args={})=>{
 const t=tools.find(t=>t.name===name);
 assert(t,`${name} not mounted`);
 try{const value=await t.execute(args,{signal:new AbortController().signal});out(`${actor}.${name}`,value);return value;}
 catch(error){out(`${actor}.${name}`,{error:error.message});throw error;}
};
const cross=/跨工作区访问被拒.*另一个工作区的项目技能/;
const globals=/全局技能对后端只读/;
const ids=rows=>rows.map(x=>x.id).sort((a,b)=>a-b);
const has=(rows,id)=>rows.some(x=>x.id===id);
let k,kb;
try{
 const snapshot=process.argv[2];
 if(snapshot){
  // Copy only the disposable, consistent SQLite backup. Never open a live database here.
  const clone=join(root,'legacy');mkdirSync(join(clone,'brain'),{recursive:true});
  const dest=join(clone,'brain','knowledge.db');copyFileSync(resolve(snapshot),dest);
  const before=new DatabaseSync(dest,{readOnly:true});
  const items=select(before);out('legacy.rows.before',sig(items));
  out('legacy.index.before',before.prepare('PRAGMA index_info(item_title)').all());before.close();
  const migrated=openKnowledge(clone);try{
   const after=select(migrated.db);assert.deepEqual(after,items);out('legacy.rows.after',sig(after));
   const index=migrated.db.prepare('PRAGMA index_info(item_workspace_title)').all();assert.deepEqual(index.map(i=>i.name),['kind','workspace','title']);
   assert.equal(migrated.db.prepare('PRAGMA index_info(item_title)').all().length,0);
   assert.equal(migrated.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
   out('legacy.index.after',index);out('legacy.builtinSeed',migrated.builtinSkillSeed());
  }finally{migrated.close();}
 }
 // Older historical DB without workspace: column addition leaves existing row global.
 const old=join(root,'no-workspace');mkdirSync(join(old,'brain'),{recursive:true});
 const raw=new DatabaseSync(join(old,'brain','knowledge.db'));
 raw.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,summary TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
  CREATE UNIQUE INDEX item_title ON items(kind,title); INSERT INTO items VALUES(37,'skill','old','summary','body',4,'old-time');`);raw.close();
 const early=openKnowledge(old,{guest:true});try{
  const row=early.skillGet(37);assert.deepEqual({...row},{id:37,kind:'skill',title:'old',summary:'summary',body:'body',version:4,updated_at:'old-time',workspace:''});out('pre-workspace migration',row);
 }finally{early.close();}

 k=openKnowledge(home);kb=openKnowledge(home);
 const front=()=>buildFrontendTools({knowledge:k,cwd:root,workspacesRoot,home,hasWebSearch:()=>true});
 let F=call(front());
 const aid='r101-A',bid='r101-B';
 const wsA=await F('workspace_add',{id:aid}), wsB=await F('workspace_add',{id:bid});
 const backend=(knowledge,id)=>backendTools({workspace:knowledge.workspace(id),knowledge,taskId:1,hasWebSearch:true,guestWebTools:()=>[]});
 const aTools=backend(k,aid),bTools=backend(kb,bid);let A=call(aTools,"A"),B=call(bTools,"B");
 assert(!aTools.some(t=>t.name==='skill_move'));assert(!bTools.some(t=>t.name==='skill_move'));
 const schema=ts=>ts.filter(t=>t.name.startsWith('skill_')).map(t=>({name:t.name,...t.parameters}));
 for(const ts of [aTools,bTools])for(const t of schema(ts)){
  assert.equal(t.additionalProperties,false);assert(!Object.hasOwn(t.properties,'workspace'));
 }
 out('schema.A',schema(aTools));out('schema.B',schema(bTools));out('schema.frontend',schema(front()));
 const title='r101-isolation shared-name';
 const init={name:title,summary:'r101-isolation privateA',body:'alpha-only-body'};
 const a=await A('skill_write',init);
 out('1: A default vs B default',null);
 assert(has(await A('skill_list'),a.id));assert(!has(await B('skill_list'),a.id));
 assert(!has(await B('skill_list',{workspace:aid}),a.id));
 out('2: same title exists independently',null);
 const b=await B('skill_write',{name:title,summary:'r101-isolation privateB',body:'beta-only-body',workspace:aid});
 assert.notEqual(a.id,b.id);assert.equal(a.workspace,aid);assert.equal(b.workspace,bid);
 assert.equal((await A('skill_get',{id:a.id})).body,init.body);
 await B('skill_update',{name:title,body:'beta-only-body edited',workspace:aid});
 assert.equal((await A('skill_get',{id:a.id})).version,1);
 out('3: reject foreign id; search/list/mutation aliases audited',null);
 for(const name of ['skill_get','memory_get','skill_update','skill_delete','memory_delete']){
  await assert.rejects(B(name,{id:a.id,body:'no'}),cross);
 }
 assert.deepEqual(await B('skill_search',{query:'alpha-only-body'}),[]);
 assert(!has(await B('skill_search',{query:'r101-isolation',workspace:aid}),a.id));
 assert(!has((await B('memory_list',{kind:'skill'})).条目,a.id));
 assert(!has((await B('memory_search',{query:'r101-isolation nomatch'})).maybe,a.id));
 assert(!has(await B('memory_search',{query:'r101-isolation'}),a.id));
 assert.deepEqual((await B('memory_purge',{kind:'skill',keyword:'privateA'})).deleted,[]);
 out('4: global visible, backend cannot modify/delete',null);
 const g=await F('skill_write',{name:'r101-isolation global',summary:'r101-isolation common',body:'global-only-body'});
 for(const W of [A,B]){
  assert(has(await W('skill_list'),g.id));assert(has(await W('skill_search',{query:'global-only-body'}),g.id));
  assert.equal((await W('skill_get',{id:g.id})).workspace,'');
  for(const name of ['skill_update','skill_delete','memory_delete'])await assert.rejects(W(name,{id:g.id,body:'no'}),globals);
 }
 const ownNamedGlobal=await B('skill_write',{name:g.title,summary:'B owns a separate same-name row'});
 assert.notEqual(ownNamedGlobal.id,g.id);await B('memory_delete',{kind:'skill',title:g.title});
 assert(has(await B('skill_list'),g.id));
 out('5: frontend sees all scopes; ambiguous names require id',null);
 const exact=(await F('skill_list')).filter(r=>r.name.startsWith('r101-isolation'));
 assert.deepEqual(ids(exact),ids([a,b,g]));
 assert.deepEqual(ids(await F('skill_list',{workspace:aid})),[a.id]);
 assert.deepEqual(ids(await F('skill_search',{query:'r101-isolation shared-name'})),ids([a,b]));
 await assert.rejects(F('skill_update',{name:title,body:'no'}),/同名.*id/);
 await assert.rejects(F('skill_move',{id:g.id,workspace:'unregistered'}),/未登记/);
 await assert.rejects(F('skill_move',{id:a.id,workspace:bid}),/已.*同名.*未覆盖/);
 out('6: A promotes to global; B sees both immediately from another DB connection',null);
 const promoted=await F('skill_move',{id:a.id,workspace:''});assert.equal(promoted.workspace,'');assert.equal(promoted.id,a.id);
 assert.deepEqual(ids(await B('skill_search',{query:'r101-isolation shared-name'})),ids([a,b]));
 assert(has(await B('skill_list'),a.id));assert.equal((await B('skill_get',{id:a.id})).body,init.body);
 await assert.rejects(F('skill_move',{id:b.id,workspace:''}),/同名.*未覆盖/);
 out('7: downgrade global and preserve builtin assignment across normal re-open',null);
 assert.equal((await F('skill_move',{id:g.id,workspace:bid})).workspace,bid);
 await assert.rejects(A('skill_get',{id:g.id}),cross);assert(has(await B('skill_list'),g.id));
 const seed=k.generalSkills().find(s=>s.title===builtinSkills()[0].name);assert(seed);
 await F('skill_move',{id:seed.id,workspace:aid});
 kb.close();kb=null;k.close();k=openKnowledge(home);kb=openKnowledge(home);
 F=call(front());A=call(backend(k,aid),"A");B=call(backend(kb,bid),"B");
 assert.equal((await F('skill_get',{id:seed.id})).workspace,aid);
 assert(!has(await B('skill_search',{query:seed.title}),seed.id));
 await F('skill_move',{id:seed.id,workspace:''});
 await F('skill_delete',{id:a.id});
 await B('skill_delete',{name:title,workspace:aid});
 await B('skill_delete',{id:g.id});
 for(const w of [wsA,wsB]){
  assert.equal((await F('workspace_remove',{workspace:w.workspace})).deleted,true);
  assert.equal(k.workspace(w.workspace),null);
  rmdirSync(w.path);assert(!existsSync(w.path));out('cleanup',w.path);
 }
 out('r101 isolation acceptance','PASS');
}finally{
 try{kb?.close();}finally{k?.close();}
 rmSync(root,{recursive:true,force:true});out('fixture removed',!existsSync(root));
}
