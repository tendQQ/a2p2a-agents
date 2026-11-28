/** 人格分层回归：用户文件可改，官方说明独立；所有测试使用临时目录。 */
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {openKnowledge,stablePrompt,backendStablePrompt,workspaceNoteSection} from '../src/knowledge.mjs';
import {childEnv} from './_test-env.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const home=mkdtempSync(join(tmpdir(),'shen2-persona-home-'));
const wsRoot=mkdtempSync(join(tmpdir(),'shen2-persona-ws-'));
const fail=[];
function check(name,ok,detail=''){
 if(ok){process.stdout.write(`  ✔ ${name}\n`);return;}
 fail.push(`${name}${detail?`：${detail}`:''}`);
 process.stdout.write(`  ✘ ${name}${detail?`\n     ${detail}`:''}\n`);
}
const knowledge=openKnowledge(home);
const identityFile=join(home,'persona','identity.md');
const disciplineFile=join(home,'persona','discipline.md');
check('首次打开创建两个默认文件',existsSync(identityFile)&&existsSync(disciplineFile));
check('新建段报告准确',JSON.stringify(knowledge.personaCreated().sort())===JSON.stringify(['discipline','identity']));
const before=stablePrompt(knowledge);
check('出厂身份使用 a2p2a',/You are a2p2a/.test(before)&&/Guide the user/.test(before));
check('保留原有纪律模板',readFileSync(disciplineFile,'utf8')==='# Discipline\nReply in Chinese. No flattery, no padding.');
check('固定说明不写进用户文件',![identityFile,disciplineFile].some(file=>/dispatch to a backend|Never wait, sleep or poll/.test(readFileSync(file,'utf8'))));

// 已有用户文件不得覆盖；历史默认身份仍按原有规则升级。
{
 const mk=(content)=>{
  const dir=mkdtempSync(join(tmpdir(),'shen-persona-upgrade-'));
  mkdirSync(join(dir,'persona'),{recursive:true});
  writeFileSync(join(dir,'persona','identity.md'),content,'utf8');
  writeFileSync(join(dir,'persona','discipline.md'),'# Discipline\nReply in Chinese. No flattery, no padding.','utf8');
  const instance=openKnowledge(dir);
  const result={upgraded:instance.personaUpgraded(),text:readFileSync(join(dir,'persona','identity.md'),'utf8'),discipline:readFileSync(join(dir,'persona','discipline.md'),'utf8')};
  instance.close();
  return result;
 };
 const legacy=['# Identity','You are 深 (Shen). Identity not set: ask once how to address them and the tone they want, then write it to ~/.shen2/persona/ (or /persona). Be brief; flag risks.'].join('\n');
 const upgradedCase=mk(legacy);
 check('保留历史默认身份升级',upgradedCase.upgraded.includes('identity')&&/Guide the user/.test(upgradedCase.text));
 check('不新增纪律模板升级',!upgradedCase.upgraded.includes('discipline')&&upgradedCase.discipline===readFileSync(disciplineFile,'utf8'));
 const mine='# Identity\nYou are 深. Boss is <OWNER>. Be blunt.\n';
 const keptCase=mk(mine);
 check('用户改过的身份不覆盖',keptCase.upgraded.length===0&&keptCase.text===mine);
}
writeFileSync(identityFile,'# Identity\nYou are 深. The boss is <OWNER>. Be blunt.\n','utf8');
const afterEdit=stablePrompt(knowledge);
check('编辑后下一轮生效',/The boss is <OWNER>/.test(afterEdit)&&!/Guide the user/.test(afterEdit));
check('编辑身份不影响纪律',/Reply in Chinese/.test(afterEdit));
const fixedLine='Do the work with tools.';
check('固定说明仍在提示词中',afterEdit.includes(fixedLine));
check('固定说明不在身份文件中',!readFileSync(identityFile,'utf8').includes(fixedLine));
knowledge.resetPersona('identity');
check('reset 恢复原模板',/Guide the user/.test(stablePrompt(knowledge)));
let threw='';
try{knowledge.writePersona('不存在','x');}catch(error){threw=error.message;}
check('非法段名报错并列出可用段',/没有人格段 不存在/.test(threw)&&/identity/.test(threw),threw);
// 只移除本测试刚创建的临时 identity 文件，以同名目录模拟读取失败。
rmSync(identityFile,{force:true});
mkdirSync(identityFile,{recursive:true});
const broken=stablePrompt(knowledge);
check('文件不可读时明确告警',/persona file identity unreadable/.test(broken));
rmSync(identityFile,{recursive:true,force:true});
check('文件恢复后回落原模板',/Guide the user/.test(stablePrompt(knowledge)));
const skill=knowledge.skillWrite({name:'测试技能',summary:'一句话说明',body:'这是正文，按需读。'});
const withSkill=stablePrompt(knowledge);
check('技能索引按需获取',!withSkill.includes(`#${skill.id} 测试技能`)&&/Skills: call skill_list/.test(withSkill));
check('技能正文不进入提示词',!withSkill.includes('这是正文，按需读'));
check('技能正文可按需读取',knowledge.skillGet(skill.id).body.includes('这是正文'));
const workspace=knowledge.addWorkspace({id:'proj',name:'项目',path:wsRoot});
knowledge.writeNote(wsRoot,'这个项目的地基是 X，别动 Y。');
const back=backendStablePrompt({workspace,knowledge});
check('后端保留决策问题入口',/finish_task ask/.test(back));
check('后端稳定段不包含项目必读',!/别动 Y/.test(back));
check('前端派单说明不进后端',!/dispatch to a backend/.test(back));
check('前端沉淀进人格，后端沉淀进技能与必读',/Distill confirmed identity.*persona file/.test(before)&&/Distill:.*skill_write.*note_write/.test(back));
check('前端不轮询，不例行复查',/Never wait, sleep or poll/.test(before)&&/avoid routine re-checks/.test(before));
check('删除密钥教学、报读报跑及后端禁言说明',!/Never put keys|model_add\/model_update|Report only what you actually read or ran/.test(before)&&!/You never talk to the user|No greetings, no questions/.test(back));
const noteSection=workspaceNoteSection({workspace,knowledge});
check('项目必读在动态段',/别动 Y/.test(String(noteSection.text())));
check('项目必读动态段顺序保持400',noteSection.order===400);
knowledge.close();
function shen(...args){
 const result=spawnSync(process.execPath,[join(here,'..','bin','shen.mjs'),...args],{
  cwd:wsRoot,env:childEnv({SHEN_HOME:home,NO_COLOR:'1'}),encoding:'utf8',timeout:60000});
 return {code:result.status,out:`${result.stdout||''}${result.stderr||''}`};
}
let r=shen('persona','path');
check('CLI 展示两份文档路径',r.code===0&&/identity\t/.test(r.out)&&/discipline\t/.test(r.out),r.out.slice(0,200));
r=shen('persona','set','discipline','Reply in Chinese, max 3 sentences.');
check('CLI 写入成功',r.code===0&&/✔/.test(r.out),r.out.slice(0,160));
check('CLI 实际修改文件',/max 3 sentences/.test(readFileSync(disciplineFile,'utf8')));
r=shen('persona');
check('CLI 显示当前内容',r.code===0&&/max 3 sentences/.test(r.out),r.out.slice(0,200));
r=shen('persona','set','没这段','x');
check('CLI 拒绝非法段名',r.code!==0&&/没有人格段/.test(r.out),r.out.slice(0,160));
if(fail.length){
 process.stdout.write(`\na2p2a persona tests: FAILED（${fail.length}）\n`);
 for(const row of fail)process.stdout.write(`  · ${row}\n`);
 process.exit(1);
}
process.stdout.write('\na2p2a persona tests: OK\n');
