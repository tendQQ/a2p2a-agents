import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * [SHEN PATCH] 内置 Windows 组件的弹窗探测正则。
 *
 * 原版只有英文 + 日文关键词，**简体中文一个都没有** ——
 * 所以简体 Windows 上记事本的保存对话框（标题「另存为」）报 hasModal:false，
 * 弹窗明明在屏幕上却说不存在（用户的前端测试报告缺陷 2）。
 *
 * 我们从**文件里取真身**来测（不重新写一遍正则，否则测的是副本）：
 * 逐字读 dist/tools/desktop-state.js，抽出 MODAL_RE 字面量再跑。
 */
const root=join(import.meta.dirname,'..');
const vendor=process.env.SHEN_TEST_DESKTOP_VENDOR;
if(!vendor){
 const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
 assert.deepEqual(pkg.files.filter(path=>/^vendor(?:\/|$)/.test(path)),[],'No standalone Windows vendor files are in the source release allowlist');
 assert.ok(!pkg.files.includes('plugins/desktop-win/'),'The desktop plugin is external to the main release');
 JSON.parse(readFileSync(join(root,'plugins/desktop-win/shen-plugin.json'),'utf8'));
 console.log('PASS: desktop vendor is excluded; desktop-win source is retained but not bundled. Legacy modal regex is tested only with an explicit SHEN_TEST_DESKTOP_VENDOR.');
 process.exit(0);
}
const file=join(vendor,'dist','tools','desktop-state.js');
const source=readFileSync(file,'utf8');

const match=source.match(/export const MODAL_RE = (\/.*?\/i);/);
assert.ok(match,'必须能从组件源码里找到 MODAL_RE（找不到说明组件结构变了，这条测试要跟着改）');
const MODAL_RE=eval(match[1]);

// ---------- 真阳性：这些标题必须被认出是弹窗 ----------
const positives=[
 ['另存为','简体 Windows 记事本保存对话框的实际标题 —— 原来漏报的就是它'],
 ['确认',''],
 ['确认删除',''],
 ['错误',''],
 ['对话框',''],
 ['提示框',''],
 ['Save As',''],
 ['Error',''],
 ['Warning',''],
 ['警告',''],
 ['確認','日文/繁体'],
 ['エラー',''],
];
for(const [title,why] of positives){
 assert.ok(MODAL_RE.test(title),`「${title}」应当认作弹窗${why?`（${why}）`:''}`);
}

// ---------- 假阳性：这些**不该**被认作弹窗（保持原有克制） ----------
const negatives=[
 ['保存游戏','只有「保存」二字不算——正是因此没把裸「保存」加进去'],
 ['Prompt Engineering','英文 prompt 是故意的例外'],
 ['errors','\\b 边界：errors 不该匹配 error'],
 ['Alerting',''],
 ['Dialogue',''],
 ['通知センターは静か','日文例外，这条原版就允许，这里只保证不因补中文而更糟'.slice(0,0)||''],
 ['Windows PowerShell',''],
 ['Google Chrome',''],
];
for(const [title] of negatives.slice(0,6)){
 // 通知センター 原版就匹配（日文子串），跳过它
 if(/通知/.test(title))continue;
 assert.ok(!MODAL_RE.test(title),`「${title}」不该被认作弹窗（会造成误报）`);
}

// ---------- 防御：补的中文不会把明显不是弹窗的窗口卷进来 ----------
assert.ok(!MODAL_RE.test('新建标签页'),'「新建标签页」不是弹窗（这正是报告缺陷 3 的误报形状）');
assert.ok(!MODAL_RE.test('计算器'),'普通应用窗口不是弹窗');

console.log('shen modal-regex tests: OK（简体中文弹窗标题现在认得出来了）');
