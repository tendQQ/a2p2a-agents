import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root=join(import.meta.dirname,'..');
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
for(const name of ['bin/','src/','a2p2a.cmd','NOTICE.md','THIRD-PARTY-LICENSES.md','PUBLISH.md','docs/API.md','docs/DRIVER.md','docs/WHY.md'])assert(pkg.files.includes(name),name);
export const bundledPlugins=['connector-wechat','desktop-win','driver-echo','ui-web','web-search'];
assert.deepEqual(pkg.files.filter(name=>name.startsWith('plugins')).sort(),bundledPlugins.map(id=>`plugins/${id}/`));
// _catalog is a source-only installation catalog and never an active or packed plugin.
const pluginDirs=readdirSync(join(root,'plugins'));
assert.deepEqual(pluginDirs.filter(name=>name!=='_catalog').sort(),bundledPlugins);
assert.equal(pkg.private,true,'source snapshot must not be published in place');
for(const field of ['dependencies','optionalDependencies','bundledDependencies','peerDependencies']){
 assert.deepEqual(Object.keys(pkg[field]??{}),[],field);
 assert.deepEqual(Object.keys(lock.packages[''][field]??{}),[],field);
}
assert.deepEqual(Object.keys(lock.packages),['']);
assert.equal(pkg.bin?.a2p2a,'bin/shen.mjs');
assert(!pkg.bin?.shen&&!pkg.bin?.shen2&&!pkg.files.includes('shen2.cmd'));
for(const name of ['a2p2a.cmd','bin/shen.mjs'])assert(existsSync(join(root,name)),name);
console.log(`PASS: exactly ${bundledPlugins.length} plugins in the official release allowlist; only the staged WeChat manifest is default-enabled.`);
