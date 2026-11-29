import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [install, output, evidence] = process.argv.slice(2);
if (!install || !output) throw Error('Usage: node tools/generate-third-party-licenses.mjs <installed a2p2a-agents directory> <output.md> [evidence.json]');
const root = resolve(install);
const readJSON = file => JSON.parse(readFileSync(file, 'utf8'));
const rootPkg = readJSON(join(root, 'package.json'));
if (rootPkg.name !== 'a2p2a-agents') throw Error('Expected an installed copy of a2p2a-agents');
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const cell = v => text(v).replace(/[&<>|\\]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','|':'&#124;','\\':'&#92;'})[c]);
const code = v => `\`${cell(v).replace(/`/g, '&#96;')}\``;
const groups = new Map([['MIT', []], ['Apache-2.0', []], ['BSD', []], ['ISC', []], ['Other', []]]);
const groupOf = license => groups.has(license) ? license : /^(?:0BSD|BSD(?:-|$))/.test(license) ? 'BSD' : 'Other';
const strong = /\b(?:AGPL|GPL)(?:\b|v(?=\d))/i;
const lesser = /\bLGPL(?:\b|v(?=\d))/i;
const isDSH = name => /^@deepseek-ai\/dsh(?:-|$)/.test(name);
const legalName = /^(?:licen[sc]es?|unlicense|copying(?:[._-]lesser)?|copyright|notice|third[-_ ]?party[-_ ]?(?:licen[sc]es?|notices?))(?:$|[._ -])/i;
const skip = /\.(?:m?js|cjs|ts|map|json|png|jpg|exe|dll|node|so|html)$/i;
const legalDirs = /^(?:licen[sc]es?|notices?)$/i;
const entries = [];
const bodies = new Map();
const auditErrors = [];
function dir(p) {
  try { return readdirSync(p, { withFileTypes: true }).sort((a,b) => cmp(a.name,b.name)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function filesFor(where, prefix = '') {
  const files = [];
  for (const e of dir(where)) {
    if (e.isFile() && (legalName.test(e.name) || prefix.split('/').some(x=>legalDirs.test(x))) && !skip.test(e.name)) files.push(prefix + e.name);
    if (e.isDirectory() && !['node_modules','.git'].includes(e.name)) files.push(...filesFor(join(where,e.name), `${prefix}${e.name}/`));
  }
  return files;
}
function walk(modules, relative) {
  for (const e of dir(modules)) {
    if (e.name.startsWith('.')) continue;
    if (e.isSymbolicLink()) { auditErrors.push(`Package link not audited: ${relative}/${e.name}`); continue; }
    if (!e.isDirectory()) continue;
    const where = join(modules,e.name);
    if (e.name.startsWith('@')) {
      for (const child of dir(where)) {
        if (child.isSymbolicLink()) { auditErrors.push(`Package link not audited: ${relative}/${e.name}/${child.name}`); continue; }
        if (child.isDirectory()) add(join(where,child.name), `${relative}/${e.name}/${child.name}`);
      }
    } else add(where, `${relative}/${e.name}`);
  }
}
function add(where, relative) {
  const p = readJSON(join(where, 'package.json'));
  const declared = p.license ?? p.licenses;
  const pick = x => typeof x === 'string' ? x : x?.type || x?.url;
  const license = text(Array.isArray(declared) ? declared.map(pick).filter(Boolean).join(' OR ') : pick(declared)) || 'UNSPECIFIED';
  const repository = text(typeof p.repository === 'string' ? p.repository : p.repository?.url);
  const explicit = /^SEE LICENSE IN (.+)$/i.exec(license)?.[1];
  const files = new Set(filesFor(where));
  if (explicit && !explicit.split(/[\\/]/).includes('..') && !/^(?:[\\/]|[a-z]:)/i.test(explicit)) {
    if (statSync(join(where,explicit), {throwIfNoEntry:false})?.isFile()) files.add(explicit);
  }
  // pako 1.0.11 puts the Zlib grant in a shipped source header, not in root LICENSE.
  const zlib = p.name==='pako' && p.version==='1.0.11' ? 'lib/zlib/inflate.js' : null;
  if(zlib) files.add(zlib);
  const refs = [];
  for (const file of [...files].sort(cmp)) {
    const bytes = readFileSync(join(where,file));
    let body;
    try { body = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).replace(/\r\n/g,'\n'); }
    catch { auditErrors.push(`Non-UTF-8 legal file: ${relative}/${file}`); continue; }
    if (file === zlib) {
      body = /^((?:\/\/[^\n]*\n)+)/m.exec(body)?.[1];
      if(!body?.includes('This notice may not be removed or altered from any source distribution.')) throw Error('Missing Zlib grant in '+relative+'/'+file);
    }
    if (!body.trim() || body.includes('\0')) { auditErrors.push(`Unreadable legal file: ${relative}/${file}`); continue; }
    const id = createHash('sha256').update(body).digest('hex');
    if (!bodies.has(id)) bodies.set(id, { body, uses: [], bands: new Set() });
    bodies.get(id).uses.push(`${relative}/${file}`);
    bodies.get(id).bands.add(groupOf(license));
    refs.push({id, file, path:`${relative}/${file}`});
  }
  const rootEntry = Object.hasOwn(rootPkg.dependencies ?? {}, p.name) || Object.hasOwn(rootPkg.optionalDependencies ?? {},p.name);
  entries.push({name:p.name, version:p.version, license, repository, relative, relation:rootEntry && relative.split('/node_modules/').length===1 ? (Object.hasOwn(rootPkg.optionalDependencies ?? {},p.name)?'Direct optional':'Direct') : 'Transitive', refs, missingText:!refs.some(r => /^(?:licen[sc]es?|unlicense|copying|copyright)(?:$|[./_ -])/i.test(r.file) || r.file === explicit)});
  walk(join(where,'node_modules'), `${relative}/node_modules`);
}
const vendored = statSync(join(root,'vendor/kernel/package.json'), {throwIfNoEntry:false})?.isFile();
const location = vendored ? 'vendor/kernel/node_modules' : 'node_modules';
for (const dir of new Set([location, 'node_modules', 'plugins/media-studio/node_modules', 'plugins/media-studio/m1/node_modules'])) walk(join(root,dir),dir);
for (const e of dir(join(root,'src/kernel'))) if (e.isDirectory()) add(join(root,'src/kernel',e.name),'src/kernel/'+e.name);
// Link the platform split package to the copyright grant already carried by its
// exact same-version parent (same author/repository, parent pins this binary).
const koffi=entries.find(e=>e.relative===location+'/koffi');
const koffiNative=entries.find(e=>e.relative===location+'/@koromix/koffi-win32-x64');
if(koffi && koffiNative && koffi.version===koffiNative.version && koffi.license==='MIT' && koffiNative.license==='MIT') {
  const k=readJSON(join(root,koffi.relative,'package.json'));
  const n=readJSON(join(root,koffiNative.relative,'package.json'));
  const grant=koffi.refs.find(r=>r.file==='LICENSE.txt');
  if(grant && koffi.repository===koffiNative.repository && k.author?.name===n.author?.name && k.optionalDependencies?.[n.name]===n.version) {
    koffiNative.refs.push({...grant, file:'koffi/LICENSE.txt (same-version parent)', shared:true});
    koffiNative.missingText=false;
  }
}
if (!entries.some(x => x.name === '@deepseek-ai/dsh-agent-loop')) throw Error('No DSH agent loop found for license inventory');
if (auditErrors.length) throw Error(auditErrors.join('\n'));
entries.sort((a,b)=>cmp(a.name,b.name)||cmp(a.version,b.version)||cmp(a.relative,b.relative));
const counts = Object.create(null);
for (const row of entries) {
  counts[row.license] = (counts[row.license] ?? 0) + 1;
  groups.get(groupOf(row.license)).push(row);
}
const variants = new Set(entries.filter(x=>isDSH(x.name) && x.name!=='@deepseek-ai/dsh').map(x=>x.name));
const dsh = entries.filter(x=>isDSH(x.name));
const gpl = entries.filter(x=>strong.test(x.license));
const lgpl = entries.filter(x=>lesser.test(x.license));
const missing = entries.filter(x=>x.missingText || x.license==='UNSPECIFIED');
const refsById = new Map([...bodies.keys()].map((id,i)=>[id,`text-${i+1}`]));
const link = ({id,file}) => `[${cell(file).replace(/[\[\]]/g, '\\$&')}](#${refsById.get(id)})`;
const lines = [
  '# Third-party licenses', '',
  '<!-- Generated by tools/generate-third-party-licenses.mjs. Do not edit by hand. -->', '',
  `Scope: ${vendored ? 'vendored release tree of' : 'npm installation of'} ${code(rootPkg.name+'@'+rootPkg.version)} (built on ${process.platform}/${process.arch}, Node ${process.version}), ${entries.length} third-party package instances. Repeated packages at distinct paths are listed separately.`, '',
  'License expressions and repositories come from installed package.json files. A blank repository means the package did not declare one. License and notice documents are copied from installed packages, with identical text deduplicated after CRLF normalization. Missing files are flagged; their text is not inferred from the SPDX identifier.', '',
  `**DeepSeek Harness:** **${variants.size} distinct ${code('@deepseek-ai/dsh-*')} package names** (${dsh.length} DSH instances${entries.some(row=>row.name==='@deepseek-ai/dsh') ? '' : '; no meta package'}); each row is marked **DSH** and shows the license as actually declared.`, '',
  '## GPL / AGPL / LGPL review', '',
  gpl.length ? '**RELEASE BLOCKER: GPL/AGPL declared by the following packages. Review before distribution.**' : 'No GPL or AGPL expression was declared by the scanned packages. This does not rule out obligations from separately bundled components.', '',
  ...gpl.map(row=>`- ${code(row.name+'@'+row.version)}: ${code(row.license)} (${code(row.relative)})`),
  lgpl.length ? '**LGPL components present. Review their distribution and notice obligations separately from GPL/AGPL.**' : 'No LGPL expression was declared by the scanned packages.', '',
  ...lgpl.map(row=>`- ${code(row.name+'@'+row.version)}: ${code(row.license)} (${code(row.relative)})`), '',
  '## Counts by declared license', '', '| License | Installed instances |', '| --- | ---: |',
  ...Object.entries(counts).sort(([a],[b])=>cmp(a,b)).map(([license,n])=>`| ${code(license)} | ${n} |`), '',
  '## Missing license texts (action required)', '',
  'Package-level declarations with no attributable full text after the offline audit. A same-repository license or a README label alone is not treated as a package-specific notice. See the prebuild and license reconciliation sections for partial coverage and binary-specific gaps.', '',
  '| Package | Version | Declared license | What is missing / action |', '| --- | --- | --- | --- |',
  ...missing.filter(row=>row.license!=='UNSPECIFIED').map(row=>`| ${code(row.name)} | ${code(row.version)} | ${code(row.license)} | 本机没有可归属该包的完整正文，需人工补 / No attributable full text found locally; obtain the applicable upstream text and any required notices for this release. ${code(row.relative)} |`), '',
  '## Undeclared licenses', '',
  ...(missing.some(row=>row.license==='UNSPECIFIED') ? missing.filter(row=>row.license==='UNSPECIFIED').map(row=>`- ${code(row.name+'@'+row.version)} (${code(row.relative)}): check its README and upstream rights; contact the maintainer or remove if unresolved.`) : ['None in the scanned npm packages. If encountered later, check the README, contact the upstream maintainer, or exclude the package until rights are documented.']), '',
];
for (const [band,rows] of groups) {
  lines.push(`## ${band} (${rows.length})`,'','| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |','| --- | --- | --- | --- | --- | --- |');
  for (const row of rows) lines.push(`| ${code(row.name)}${isDSH(row.name)?' **DSH**':''} | ${code(row.version)} | ${code(row.license)} | ${row.repository?code(row.repository):''} | ${row.relation}: ${code(row.relative)} | ${row.refs.map(link).join(', ')}${row.missingText?(row.refs.length?' · ':'')+'**Missing license text**':''} |`);
  lines.push('');
}
lines.push('## Original license and notice texts','','See the links in each row for the original text(s) that apply. Shared text is reproduced once.','');
const seen = new Set();
for (const band of groups.keys()) {
  lines.push(`### ${band} texts`,'');
  for (const [id,{body,uses,bands}] of bodies) if (bands.has(band)) {
    const anchor = refsById.get(id);
    if (seen.has(id)) { lines.push(`- Shared text: [${anchor}](#${anchor})`); continue; }
    seen.add(id);
    const fence = '~'.repeat(Math.max(3, ...[...body.matchAll(/~+/g)].map(m=>m[0].length+1)));
    lines.push(`<a id="${anchor}"></a>`, '', `#### ${anchor}`, '', `First source: ${code(uses[0])}${uses.length>1?` (${uses.length} copies; see inventory links)`:''}.`, '', fence, body, fence, '');
  }
  lines.push('');
}
writeFileSync(output, lines.join('\n'));
const stats = {platform:process.platform,arch:process.arch,node:process.version,installedDependencyInstances:entries.length,uniquePackageVersions:new Set(entries.map(r=>`${r.name}@${r.version}`)).size,uniqueTexts:bodies.size,licenses:counts,dshVariantNames:variants.size,dshInstances:dsh.length,dshLicenses:Object.fromEntries([...new Set(dsh.map(r=>r.license))].map(l=>[l,dsh.filter(r=>r.license===l).length])),gpl:gpl.map(({name,version,license})=>({name,version,license})),lgpl:lgpl.map(({name,version,license})=>({name,version,license})),missing:missing.map(({name,version,license,relative,missingText})=>({name,version,license,relative,missingText}))};
if (evidence) writeFileSync(evidence, JSON.stringify({stats, entries},null,2)+'\n');
console.log(JSON.stringify(stats,null,2));
