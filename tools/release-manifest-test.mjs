import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {validateIndex} from '../src/plugins/market-index.mjs';

const root=join(import.meta.dirname,'..');
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
for(const name of ['bin/','src/','a2p2a.cmd','NOTICE.md','THIRD-PARTY-LICENSES.md','LICENSES/','PUBLISH.md','docs/API.md','docs/DRIVER.md','docs/WHY.md'])assert(pkg.files.includes(name),name);
const readJson=path=>JSON.parse(readFileSync(join(root,path),'utf8'));
const pluginDirectories=path=>readdirSync(join(root,path),{withFileTypes:true})
 .filter(entry=>entry.isDirectory()&&/^[a-z][a-z0-9-]{1,40}$/.test(entry.name))
 .map(entry=>entry.name).sort();
const sourcePlugins=pluginDirectories('plugins');
const catalogPlugins=pluginDirectories('plugins/_catalog');
const rawIndex=readJson('plugins/index.json');
const {plugins:indexed}=validateIndex(rawIndex);
// The local shelf can contain plugins that are not in the public index.
for(const row of indexed)assert.ok(sourcePlugins.includes(row.id)||catalogPlugins.includes(row.id),row.id);
for(const row of rawIndex.plugins)assert.equal(typeof row.bundled,'boolean',row.id);
export const bundledPlugins=rawIndex.plugins.filter(row=>row.bundled).map(row=>row.id).sort();
export const externalPlugins=rawIndex.plugins.filter(row=>!row.bundled).map(row=>row.id).sort();
assert.ok(bundledPlugins.includes('ui-web'),'the default UI must ship');
assert.deepEqual(bundledPlugins,bundledPlugins.filter(id=>sourcePlugins.includes(id)));
assert.deepEqual(pkg.files.filter(name=>name.startsWith('plugins/')).sort(),['plugins/index.json',...bundledPlugins.map(id=>`plugins/${id}/`)].sort());
assert.equal(pkg.version,lock.version);
assert.equal(pkg.version,lock.packages[''].version);
assert.equal(pkg.engines.node,'>=22.5');
assert.equal(pkg.engines.node,lock.packages[''].engines.node);
assert(!Object.hasOwn(pkg,'os')&&!Object.hasOwn(pkg,'cpu'));
assert(pkg.files.includes('docs/CHANGELOG.md'));
for(const [base,ids] of [['plugins',sourcePlugins],['plugins/_catalog',catalogPlugins]]){
 for(const id of ids){
  const manifest=readJson(`${base}/${id}/shen-plugin.json`);
  assert.equal(manifest.id,id);
  if(base==='plugins')assert.equal(manifest.defaultEnabled,id==='ui-web',id);
 }
}
assert.equal(pkg.private,true,'source snapshot must not be published in place');
for(const field of ['dependencies','optionalDependencies','bundledDependencies','peerDependencies']){
 assert.deepEqual(Object.keys(pkg[field]??{}),[],field);
 assert.deepEqual(Object.keys(lock.packages[''][field]??{}),[],field);
}
assert.deepEqual(Object.keys(lock.packages),['']);
assert.equal(pkg.bin?.a2p2a,'bin/shen.mjs');
assert(!pkg.bin?.shen&&!pkg.bin?.shen2&&!pkg.files.includes('shen2.cmd'));
for(const name of ['a2p2a.cmd','bin/shen.mjs'])assert(existsSync(join(root,name)),name);
console.log(`PASS: ${bundledPlugins.length} built-ins, ${catalogPlugins.length} source catalog plugins, version ${pkg.version}; UI is on by default.`);
