/**
 * 把**真正进模型的两段提示词**原样打出来，并给出分段字数。
 *
 * 用途：压缩人格/看预算时先看实物，不要对着源码猜。种子就是线上那条路：
 * `openKnowledge()` 打开脑库时会播种——人格文件（~/.shen2/persona/*.md）与
 * 内置通用技能（src/builtin-skills/，只进索引），所以看到的就是线上看到的。
 *
 * 用法：node tools/dump-prompts.mjs
 */
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openKnowledge,stablePrompt,backendStablePrompt} from '../src/knowledge.mjs';

const here=dirname(fileURLToPath(import.meta.url));
void here;
const home=mkdtempSync(join(tmpdir(),'shen2-dump-'));
const project=mkdtempSync(join(tmpdir(),'shen2-dump-proj-'));
const knowledge=openKnowledge(home);

const front=stablePrompt(knowledge);
const workspace=knowledge.addWorkspace({id:'dump-ws',name:'（示例工作区）',path:project});
const back=backendStablePrompt({workspace,knowledge});
// 另一份：后端人格（技能只进索引，所以这里跟工作区无关，量的是"人格+记忆+索引"）
const perLine=text=>text.split('\n\n').map(block=>`    ${String(block.length).padStart(4)}  ${block.split('\n')[0].slice(0,72)}`).join('\n');

process.stdout.write(`\n========== 前端人格 stablePrompt：${front.length} 字符 ==========\n`);
process.stdout.write(front+'\n');
process.stdout.write(`\n---- 分段字数 ----\n${perLine(front)}\n`);
process.stdout.write(`\n========== 后端人格 backendStablePrompt：${back.length} 字符 ==========\n`);
process.stdout.write(back+'\n');
process.stdout.write(`\n---- 分段字数 ----\n${perLine(back)}\n`);
process.stdout.write(`\n（内置通用技能 ${knowledge.generalSkills().length} 篇，只进索引；正文按需 skill_get）\n`);
knowledge.close();
