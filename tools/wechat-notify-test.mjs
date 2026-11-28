import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {configDefaults} from '../src/config.mjs';

/**
 * 防回归：**微信上只发人话，禁止把系统状态串推给用户。**
 *
 * 用户实测踩到的恶性 bug：后端任务做完，前端明明说"验完了这次是真的"，
 * 微信上却收到「卡住了」+ 一大段内部字段。根因是我为了修"微信收不到"，
 * 在任务完成分支里直接往 outbox 塞了一条 `【后端 #N】卡住了/已完成 + 目标 + 还差`。
 *
 * 规则（这次钉死）：
 *   · 任务完成分支**不许**直接往通道/outbox 推系统状态串；
 *   · 出口必须是**前端这一轮的转述**（核心只挂标记 + 一个常驻转发器）；
 *   · 转发器要过期作废、要在通道自己发起的那轮让开；
 *   · 任务通知要去重（同一任务只播报一次）；
 *   · 任务收尾**不许**做压缩（会把稳定前缀打掉、吃不到缓存）。
 *
 * ★ 断言的都是 bin/shen.mjs 里**现在真实存在**的标识符（这次逐条对着源码核过）。
 *   老版本里那几条指向"核心自己拥有微信"的断言（`queueOutbox(HOME,{to,text})`、
 *   src/wechat-reply.mjs 的 `current()` 回调）在新架构下**已经不成立**，
 *   已删除并在下面写清原因 —— 不用假断言换绿灯。
 */
const source=readFileSync(join(process.cwd(),'bin','shen.mjs'),'utf8');

// ── 定位任务完成分支 ───────────────────────────────────────────────────────
const taskStart=source.indexOf("if(event.type==='task')");
const taskEnd=source.indexOf("if(event.type==='reminder')");
assert.ok(taskStart>0&&taskEnd>taskStart,'要能定位到任务完成分支');
const taskBlock=source.slice(taskStart,taskEnd);
assert.ok(taskBlock.length>200,`任务完成分支太短，定位错了：${taskBlock.length}`);

/** 从 `from` 开始，取「下一个 { 到配对的 }」之间的源码（花括号配平）。 */
function braceBody(text,from=0){
 const open=text.indexOf('{',from);
 assert.ok(open>=0,`定位不到块起点（from=${from}）`);
 let depth=0;
 for(let index=open;index<text.length;index++){
  if(text[index]==='{')depth++;
  else if(text[index]==='}'){depth--;if(!depth)return text.slice(open+1,index);}
 }
 throw new Error('花括号不配平，源码被截断了');
}
// 任务收尾/挂起的分支（waiting = 后端在等用户拍板，也要通知前端去问）
const statusAt=taskBlock.search(/if\(event\.status==='done'\|\|event\.status==='failed'\|\|event\.status==='blocked'\|\|event\.status==='waiting'\)/);
assert.ok(statusAt>=0,'任务完成分支里找不到"做完了"的判定（状态判定被改名了？对着源码改断言）');
const finishBody=braceBody(taskBlock,statusAt);

// ① 任务完成分支里不能再出现"把状态串塞进通道/outbox"的写法
assert.ok(!/sendToChannel\(/.test(taskBlock),
 '任务完成分支里**不许**直接往通道发东西：出口必须是前端那一轮的转述（转发器负责）');
assert.ok(!/sendToChannel\(/.test(finishBody),'「做完了」的判定块里更不许直接发通道');
assert.ok(!/queueOutbox\(/.test(source),
 '核心不许再直接往 outbox 塞东西（发货口只有一个：通道自己的 send）');
assert.ok(!/outboxStats\(/.test(source),'核心不许再自己去数 outbox（那是插件的事）');

// ② 状态串只许留在注释里：完成分支里没有一行**可执行代码**写着状态词
{
 const prose=/已完成|卡住了|失败了|中断了|超时了/;
 const executable=finishBody.split('\n')
  .map(line=>line.trim())
  .filter(line=>line&&!line.startsWith('//'));
 const offenders=executable.filter(line=>prose.test(line));
 assert.deepEqual(offenders,[],`完成分支里还有拼状态串的可执行代码：${offenders.join(' | ')}`);
}
console.log('  ① 任务完成分支不再直接发通道 / 不再拼系统状态串 ✔');

// ③ 出口是**前端那一轮的转述**：标记 + 常驻转发器
assert.ok(/if\(activeChannel\('wechat'\)\)relayTurnToWechat=\{taskId:event\.taskId,at:Date\.now\(\)\};/.test(taskBlock),
 '任务完成时只该挂"把这轮转述发出去"的标记（不许在这里发消息）');
assert.equal((source.match(/relayTurnToWechat=\{taskId/g)||[]).length,1,
 '挂标记的地方只能有一处（多一处就是多一个发货口）');
assert.ok(/offWechatRelay=bus\.on\(event=>\{/.test(source),'要有一个常驻转发器接前端的 assistant/message');
assert.ok(/event\.event\?\.type!=='assistant\/message'/.test(source),'转发器只认 assistant/message（前端开口的那一轮）');
assert.ok(/event\.event\.data\?\.message\?\.content/.test(source),'转发器发的是**前端那轮的正文**');
assert.ok(/if\(!text\)return;/.test(source),'前端这轮没说话就不该发（免得发空消息）');
assert.ok(/sendToChannel\(spec,'',text\)/.test(source),'转发器要经**通道自己的 send** 发出去（同一个出口）');
// 发货口只有一个：核心往通道发消息**只有** sendToChannel 这一个函数
// （定义 1 + 入站命令回路 1 + 进展叙述队列 1 + 转发器 1 = 5 处引用；别处只能经它转发）。
// ★ 进展叙述（channelTurnNarration）是 2026-10-17 加的："干活时'代码写完了'这类话也要发到微信"——
//   它同样只经 sendToChannel，没有开第二个出口。
assert.equal((source.match(/sendToChannel\(/g)||[]).length,5,
 '往通道发消息的路径只能有 sendToChannel 这一条（定义 1 + 入站命令 1 + 退出回声 1 + 进展叙述 1 + 转发器 1）');
// 叙述转发要能拿到**本轮序号**（打断后旧轮次闭嘴的判据就在它手里）
assert.ok(/async function channelTurnNarration\(spec,sender,text,turnSeq(?:,attachments=\[\])?\)\{/.test(source),
 '要有"边跑边发"的叙述转发（channelTurnNarration），并且带本轮序号');
assert.ok(/void queue\(parts,/.test(source)&&/sendToChannel\(spec,sender,body/.test(source),
 '叙述转发也必须经 sendToChannel 发（同一个出口）');

// ③c **被打断的旧轮次不许替新轮次发言**（用户实测：微信里连收多条重复内容）
//     根因：同一个 sessionId 上会同时挂着两个叙述器 —— 打断后旧轮的 submit 还没 settle，
//     新一轮的每条 assistant/message 被两个监听器各发一次。
//     不变量：每轮拿序号、监听器进门先问"我还算数吗"、排进队列的片发送前再问一次。
assert.ok(/const current=\(\)=>(?:!stopping&&)?turnSeq===wechatTurnSeq;/.test(source),
 '叙述器要能判断"我这一轮还算不算数"');
{
 const lines=source.split('\n').map(line=>line.replace(/\s+/g,''));
 const listener=lines.findIndex(line=>/^constoff=bus\.on\(event=>\{$/.test(line));
 assert.ok(listener>0,'要能找到叙述器的监听器');
 assert.ok(lines[listener+1].startsWith('if(!current())return;'),
  '监听器第一句必须是"被顶掉的旧轮次立刻闭嘴"（否则同一段会发两遍）');
 const sendAt=lines.findIndex(line=>/^returnsendToChannel\(spec,sender,body/.test(line));
 const guardAt=lines.findIndex(line=>/^if\(!current\(\)\)returnnull;/.test(line));
 assert.ok(guardAt>0&&sendAt>guardAt,'发送前要再判一次：打断后**还没发出去的片**不再补发');
}
// 内核打断时会把"已流出的半句"补成一条 interrupted:true 的 assistant/message（被截断的话），
// 按"未发出的片不再发送"处理 —— 不许把这半句推给用户。
assert.ok(/if\(event\.event\.data\?\.interrupted\)return;/.test(source),
 '被中断的那半句不许当成正常回复发到微信');
// 片级幂等键：同一条 assistant 消息带一个稳定 id 出去（通道层再挡一道）
assert.ok(/queue\(parts,`/.test(source),
 '叙述转发要带片级幂等键（spec.id + 消息 id）');
// 真正的 `.send({to:…})` 只该出现在 sendToChannel 体内（唯一出口），别处不许自己发。
assert.equal((source.match(/\.send\(\{to:/g)||[]).length,1,
 '`{to,text}` 形状的通道发送只该有 sendToChannel 那一处');

// ③b 转发器这一段：只许经 sendToChannel 发，不许自己开第二个出口
{
 const relayAt=source.indexOf('offWechatRelay=bus.on(');
 const relayBlock=source.slice(relayAt,source.length);
 const relayEnd=relayBlock.indexOf('\n });');
 const relayBody=relayEnd>0?relayBlock.slice(0,relayEnd):relayBlock.slice(0,4000);
 assert.ok(!/\.send\(\{to:/.test(relayBody),'转发器不许绕开 sendToChannel 自己发通道');
}
console.log('  ③ 出口 = 前端那一轮的转述（标记 + 转发器 + 通道 send）✔');

// ④ 转发器必须让开通道自己发起的那轮，否则同一段会发两遍（用户踩过）
//    用**计数**而不是布尔：被打断的旧轮次还在收尾时会清掉布尔标志，
//    转发器就会在新轮次进行中插一嘴 —— 那也是一处重复发送。
assert.ok(/wechatTurnsInFlight\+\+/.test(source),'通道轮次要打"在飞"计数');
assert.ok(/wechatTurnsInFlight--/.test(source),'在飞计数要复位');
{
 // 守卫是**两条**独立判断（不是合成一句）：没有标记就让开；通道自己的轮次在飞也让开。
 const lines=source.split('\n').map(line=>line.replace(/\s+/g,''));
 const marker=lines.findIndex(line=>/^if\(!relayTurnToWechat\)return;/.test(line));
 const inFlight=lines.findIndex(line=>/^if\(wechatTurnsInFlight>0\)return;/.test(line));
 const sendAt=lines.findIndex(line=>line.includes("sendToChannel(spec,'',text)"));
 assert.ok(marker>0,`转发器要认"有没有转述标记"（找不到 if(!relayTurnToWechat)return;）`);
 assert.ok(inFlight>0,`转发器要在通道自己的轮次在飞时让开（找不到 if(wechatTurnsInFlight>0)return;）`);
 assert.ok(sendAt>marker&&sendAt>inFlight,'两条守卫都要在真正发送的那一步**之前**');
}
console.log('  ④ 通道自己发起的那轮不会被重复转发 ✔');

// ④b **被新消息顶掉的旧轮次必须立刻闭嘴**（原 wechat-interrupt-test 守的不变量）
//     那一份测的是 `src/wechat-reply.mjs`（已删：核心不再 import 它，属死代码）。
//     不变量本身还在，只是搬到了核心的通道路径里，所以断言跟着搬过来：
//     每一轮拿一个序号，发现"自己已经不是当前轮"就直接 return，不许替新轮次发言。
assert.ok(/wechatTurnSeq/.test(source),'通道轮次要拿序号');
assert.ok(/const turnSeq=\+\+wechatTurnSeq/.test(source),'每轮要递增序号并抓住自己那一份');
assert.ok(/if\(turnSeq!==wechatTurnSeq\)return;/.test(source),'被顶掉的旧轮次必须立刻闭嘴（否则同一段会发两遍）');
console.log('  ④b 被新消息顶掉的旧轮次立刻闭嘴（原 wechat-interrupt-test 的不变量）✔');

// ⑤ 转述过期作废，不能几轮之后忽然补发一条
const {relayExpiresMs}=configDefaults('delivery');
assert.ok(Number.isSafeInteger(relayExpiresMs)&&relayExpiresMs>0,'转述必须有正整数过期默认值');
console.log('config.delivery.relayExpiresMs default:',relayExpiresMs);
assert.ok(/Date\.now\(\)-relayTurnToWechat\.at>config\.delivery\.relayExpiresMs/.test(source),`转述过期保护须读取配置（当前默认 ${relayExpiresMs}ms）`);
console.log('  ⑤ 过期转述不会事后补发 ✔');

// ⑥ 任务收尾**不许**做压缩（用户口径：那会把稳定前缀打掉、彻底吃不到缓存）
assert.ok(!/compactIfNeeded\(sessionId,0\.35\)/.test(source),'任务收尾压缩必须删掉（会破缓存）');
assert.ok(!/compactIfNeeded\(/.test(source),'任务收尾那段压缩调用整体不该留在核心里');
console.log('  ⑥ 任务收尾不压缩（保缓存）✔');

// ⑦ 通知必须去重：同一个任务只播报一次，而且**去重要在 notify 之前**
//    通知现在只有两种（干活时 inject / 闲着 followup）；去重键仍要带状态，
//    否则 waiting 被报过之后，答完继续跑完的 done 会被当成"报过了"吞掉。
assert.ok(/const announcedTasks=new Set\(\)/.test(source),'要有"已播报过的任务"集合');
// 去重键改成「任务+状态」：挂起(waiting)被报过之后，答完继续跑完的 done 也必须再报一次。
assert.ok(/if\(announcedTasks\.has\(announceKey\)\)/.test(source),'播报前要先查有没有报过');
assert.ok(/announcedTasks\.add\(announceKey\);/.test(source),'播报后要记下来');
assert.ok(/announcedTasks\.clear\(\)/.test(source),'`/new` 换会话要把"报过了"清掉');
{
 const dedupAt=source.indexOf('announcedTasks.has(announceKey)');
 const notifyAt=source.indexOf('kernel.notify(sessionId,text)');
 assert.ok(dedupAt>0&&notifyAt>0&&dedupAt<notifyAt,'去重判断要在 kernel.notify 之前');
}
console.log('  ⑦ 同一任务只播报一次（在 notify 之前挡住）✔');

console.log('shen wechat-notify tests: OK（微信只发人话；通知去重；不推系统状态串）');

/**
 * 删掉的断言（以及为什么）—— 这些前提在新架构下真的没有了：
 *
 *  · `/queueOutbox\(HOME,\{to,text\}\)/`（"转发器发的是前端那轮的正文"）：
 *    核心里**已经没有** queueOutbox/HOME 这条 outbox 写法了（`grep queueOutbox bin/shen.mjs` 为空，
 *    连注释里都只剩"上一版这么干过"的说明）。新的事实是 `sendToChannel(spec,'',text)` ——
 *    上面③已经按新事实断言了。留旧断言只能靠改名骗过去。
 *  · `turnSeq`/`isCurrent`（"被顶掉的旧轮次立刻闭嘴"）：这两个口子现在只在
 *    `src/wechat-reply.mjs` 里（`if(!current())return;`），而那个模块**核心已经不再 import**
 *    （核心里搜不到 wechat-reply / runWechatTurn），核心里对应的是 `wechatTurnSeq` +
 *    `if(turnSeq!==wechatTurnSeq)return;`。原来那条断言等于是"拿一份没人用的文件当真相"，
 *    所以删掉；新架构里"旧轮次闭嘴"由通道轮次的序号保证（见 tools/verify-channel-inbound.mjs
 *    与 wechat-command-test 的入站回路）。
 *  · `/compactIfNeeded\(sessionId,0\.35\)/` 之外那段"收尾清上下文"的断言：那段代码已经不在，
 *    再断言只是重复上面⑥，留着容易被误读成"还有这段代码要盯"。
 */
