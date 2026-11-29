import assert from 'node:assert/strict';
import {catalogs, resolveLanguage, setLanguage, t, translate} from '../src/i18n.mjs';

const zh = new Set();
const en = new Set();
let difference = 0;
const holes = text => [...new Set([...text.matchAll(/\{\{([\w$]+)\}\}/g)].map(match => match[1]))].sort();
for (const [index, catalog] of catalogs.entries()) {
 const chinese = catalog['zh-CN'];
 const english = catalog.en;
 for (const key of Object.keys(chinese)) {
  zh.add(key);
  assert.match(key, /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/);
  assert.equal(typeof chinese[key], 'string', key);
  if (!Object.hasOwn(english, key)) {
   console.error(`Catalog ${index + 1}: en is missing ${key}`);
   difference++;
  } else {
   assert.deepEqual(holes(chinese[key]), holes(english[key]), key);
  }
 }
 for (const key of Object.keys(english)) {
  en.add(key);
  assert.equal(typeof english[key], 'string', key);
  if (!Object.hasOwn(chinese, key)) {
   console.error(`Catalog ${index + 1}: zh-CN is missing ${key}`);
   difference++;
  }
 }
}
console.log(`zh-CN: ${zh.size} keys; en: ${en.size} keys; differences: ${difference}; catalogs: ${catalogs.length}`);
assert.equal(difference, 0, 'Language catalog key sets must match exactly');
assert.ok(zh.size > 0);

for (const override of ['zh', 'ZH-cn', 'zh_Hant', 'Zh-TW']) assert.equal(resolveLanguage({SHEN_LANG: override, LANG: 'en_US.UTF-8'}, 'en-US'), 'zh-CN');
for (const override of ['en', 'EN-us']) assert.equal(resolveLanguage({SHEN_LANG: override, LANG: 'zh_CN.UTF-8'}, 'zh-CN'), 'en');
assert.equal(resolveLanguage({LC_ALL: 'zh_CN.UTF-8', LANG: 'en_US.UTF-8'}, 'en-US', 'linux'), 'zh-CN');
assert.equal(resolveLanguage({LANG: 'en_US.UTF-8', LC_ALL: 'zh_CN.UTF-8'}, 'zh-CN', 'win32'), 'en');
assert.equal(resolveLanguage({}, 'zh-CN', 'win32'), 'zh-CN');
assert.equal(resolveLanguage({SHEN_LANG: 'fr'}, 'zh-TW'), 'zh-CN');
assert.equal(resolveLanguage({LANG: 'C.UTF-8'}, 'en-GB'), 'en');
assert.equal(resolveLanguage({}, ''), 'en');
assert.equal(translate('en', 'triggers.parse-trigger-spec.unsupported-trigger-spec', {s: '$& {{x}}'}), 'Unsupported trigger spec: $& {{x}}');
assert.equal(translate('zh-CN', 'cli.help.stop'), '停止：打断当前回合，并取消所有在跑的后端任务');
const steerKey='dispatch.steer-task.additional-instructions-may-contain';
const steerArgs={maxSteerCodePoints:'4,000'};
const steerZh=translate('zh-CN',steerKey,steerArgs);
const steerEn=translate('en',steerKey,steerArgs);
assert.equal(steerZh,'补充指令最多 4,000 字');
assert.equal(steerEn,'Additional instructions may contain at most 4,000 characters.');
console.log(JSON.stringify({key:steerKey,zh:steerZh,en:steerEn}));
console.log('PASS: key/placeholder parity, override/locale/default precedence, interpolation');

assert.equal(resolveLanguage({SHEN_LANG:'en'},'zh-CN','win32','zh'),'en');
assert.equal(resolveLanguage({},'en','win32','zh'),'zh-CN');
for(const value of ['en','zh-CN','en']){
 assert.equal(setLanguage(value),value);
 assert.equal(translate('cli.help.help'),translate(value,'cli.help.help'));
 assert.equal(t('cli.help.help'),translate(value,'cli.help.help'));
}
assert.throws(()=>setLanguage('zhuang'),/Unsupported language/);
