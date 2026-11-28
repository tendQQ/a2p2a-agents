import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decodeKey,applyKey,renderMenu,chooseFromList} from '../src/menu.mjs';
import {runSettings} from '../src/settings.mjs';
import {addModel,useModel,saveKey,loadRegistry,resolveModel,listModels,loadKeys} from '../src/models.mjs';

/**
 * 设置界面：只要四件事——接口与密钥 / 前端模型 / 思考预设 / 微信。
 * 非交互环境走编号，所以能自动测。
 */

// ---------- 键解析（纯函数） ----------
assert.equal(decodeKey('\u001b[A'),'up');
assert.equal(decodeKey('\u001b[B'),'down');
assert.equal(decodeKey('\r'),'enter');
assert.equal(decodeKey(' '),'space');
assert.equal(decodeKey('q'),'back');
assert.equal(decodeKey('\u0003'),'quit');
assert.equal(decodeKey('j'),'down');
assert.equal(decodeKey('5'),'char:5');
assert.equal(applyKey({index:0,count:3,key:'down'}).index,1);
assert.equal(applyKey({index:2,count:3,key:'down'}).index,0,'到底回绕');
assert.equal(applyKey({index:0,count:3,key:'up'}).index,2,'到顶回绕');
const rendered=renderMenu({title:'标题',items:[{label:'甲',hint:'h1'},{label:'乙'}],index:1});
assert.match(rendered,/› 乙/,'选中的要有标记');

// ---------- 非交互：编号选择 ----------
const printed=[];
const lines=['2',''];
const io={isTTY:false,print:t=>printed.push(String(t)),ask:async()=>lines.shift()??'',readLine:async()=>lines.shift()??'',beat:async()=>{}};
const picked=await chooseFromList({title:'选一个',items:[{label:'甲',value:'a'},{label:'乙',value:'b'}],io});
assert.equal(picked.value,'b','输 2 要选到第二个');
const back=await chooseFromList({title:'选一个',items:[{label:'甲',value:'a'}],io});
assert.equal(back,null,'直接回车 = 返回');

// ---------- 真流程 ----------
const home=mkdtempSync(join(tmpdir(),'shen-set-'));
const reg=addModel(home,{id:'main',baseURL:'https://api.example.com/v1',model:'m1',note:'日常'});
addModel(home,{id:'think',baseURL:'https://api.example.com/v1',model:'m2',note:'难问题'});
saveKey(home,reg.items[0].apiKeyEnv,'sk-main-12345678');
useModel(home,'main','frontend');useModel(home,'main','backend');

function scriptedIo(script){
 const queue=[...script];
 const out=[];
 return {isTTY:false,print:t=>out.push(String(t)),ask:async()=>queue.shift()??'',readLine:async()=>queue.shift()??'',beat:async()=>{},get output(){return out.join('\n');}};
}
const knowledge={listWorkspaces:()=>[],workspaceModels:()=>[],listTasks:()=>[]};
let presetsInMemory=[{name:'快',note:'',model:'',effort:'off'}];
const deps=extra=>({
 home,io:extra,knowledge,
 wechat:{status:()=>({accountId:'',channel:false}),mcpServers:()=>[]},
 probe:async()=>({ok:true,status:200,ms:1,body:''}),
 onModelChange:async()=>{},
 presetsApi:{list:()=>presetsInMemory,add:item=>{presetsInMemory=[...presetsInMemory,item];return presetsInMemory;},remove:name=>{presetsInMemory=presetsInMemory.filter(x=>x.name!==name);return presetsInMemory;}},
});

// ① 主菜单必须简单到只有这四件事
const io0=scriptedIo(['5']);
const out0=[];
await runSettings({...deps(io0)});
assert.match(io0.output,/a2p2a · (设置|Settings)/);
assert.match(io0.output,/接口与密钥/);
assert.match(io0.output,/前端模型/);
assert.match(io0.output,/思考预设/);
assert.match(io0.output,/微信/);
assert.ok(!/工作区/.test(io0.output),'设置里不该再出现工作区（那是对话里做的事）');
assert.ok(!/MCP/.test(io0.output),'MCP 也不该出现在简单设置里');
void out0;

// ② 前端模型 →（1 当前 / 2 换模型 / 3 改强度）→ 改思考强度 → high
const io1=scriptedIo(['2','3','4','','q']);
await runSettings({...deps(io1)});
assert.equal(resolveModel(home,'main').reasoningEffort,'high',`强度要改成功：\n${io1.output}`);

// ③ 前端模型 → 换一个模型（列表：1 main / 2 think / 3 返回）
const io2=scriptedIo(['2','2','2','','q']);
await runSettings({...deps(io2)});
assert.equal(loadRegistry(home).frontend,'think',`要能换前端模型：\n${io2.output}`);

// ④ 接口与密钥（1 当前 / 2 改地址 / 3 改密钥 / 4 测试 / 5 返回）：所有模型一起改
const io3=scriptedIo(['1','2','https://api.new.example.com/v1','','q']);
await runSettings({...deps(io3)});
for(const item of loadRegistry(home).items){
 assert.equal(item.baseURL,'https://api.new.example.com/v1',`${item.id} 的接口要一起改`);
}
// 改密钥
const io4=scriptedIo(['1','3','sk-new-99998888','','q']);
await runSettings({...deps(io4)});
assert.ok(Object.values(loadKeys(home)).includes('sk-new-99998888'),'密钥要更新');
assert.ok(!io4.output.includes('sk-new-99998888'),'密钥不能回显');

// ⑤ 思考预设：新增（选模型 → 选强度 → 起名）
const io5=scriptedIo(['3','2','2','4','深思2','','q']);
await runSettings({...deps(io5)});
const added=presetsInMemory.find(item=>item.name==='深思2');
assert.ok(added,`要能新增预设：\n${io5.output}`);
assert.equal(added.model,'main','预设要记住模型');
assert.equal(added.effort,'high','预设要记住强度');

// ⑥ 删模型（前端模型里：1 当前 / 2 换 / 3 强度 / 4 加 / 5 删 / 6 返回）
const io6=scriptedIo(['2','5','2','','q']);
await runSettings({...deps(io6)});
assert.equal(listModels(home).items.length,1,`删一个后应剩 1 个：\n${io6.output}`);
const io7=scriptedIo(['2','5','','q']);
await runSettings({...deps(io7)});
assert.match(io7.output,/至少要留一个模型/,'不能删到空');
assert.equal(listModels(home).items.length,1);

console.log('shen settings tests: OK');
