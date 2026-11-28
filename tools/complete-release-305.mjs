// Finish the interrupted #305 release from the already-pruned snapshot.
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
if(fs.existsSync(path.join(root,'plugins/web-search/shen-plugin.json'))){
 throw new Error('Historical #305 step: the current release bundles web-search; do not reapply the old allowlist.');
}
const edit=(rel,fn)=>{const f=path.join(root,rel);const before=fs.readFileSync(f,'utf8');const after=fn(before);if(after!==before)fs.writeFileSync(f,after);};
edit('package.json',raw=>{const p=JSON.parse(raw);p.files=p.files.filter(x=>x!=='plugins/web-search/');p.scripts.test=p.scripts.test.replace(' && node ./tools/web-search-plugin-test.mjs','');return JSON.stringify(p,null,2)+'\n';});
edit('tools/web-test.mjs',s=>s.replace("import {parseSearchHtml,parseBingHtml} from '../plugins/web-search/index.mjs';","import {parseSearchHtml,parseBingHtml} from '../_removed-plugins/web-search/index.mjs';"));
edit('tools/release-manifest-test.mjs',s=>s.replace("assert.deepEqual(readdirSync(join(root,'plugins')),['connector-wechat','web-search']);","assert.deepEqual(readdirSync(join(root,'plugins')),['connector-wechat']);").replace("const search=JSON.parse(readFileSync(join(root,'plugins/web-search/shen-plugin.json'),'utf8'));\nassert.equal(search.id,'web-search');\nassert.equal(search.defaultEnabled,true);\n",''));
edit('tools/narrow-entries-test.mjs',s=>{
 if(s.includes('SKIP: optional ui-web is not installed.'))return s;
 s=s.replace('mkdtempSync,readFileSync,readdirSync,writeFileSync','mkdtempSync,readFileSync,readdirSync,writeFileSync,existsSync');
 return s.replace(' // ③c 运行时：起真 CLI + 真网页界面插件，看 /state 里给的是什么',' // ③c Optional ui-web integration is conditional in the minimal external snapshot.\n if(!existsSync(join(root,\'plugins\',\'ui-web\',\'shen-plugin.json\'))){\n  console.log(\'SKIP: optional ui-web is not installed.\');\n }else{').replace('\n}\n\nif(fail.length)', '\n }\n}\n\nif(fail.length)');
});
edit('docs/ARCHITECTURE.md',s=>s.replace(/\s+web-search\s+随包预装的联网搜索（默认开；批量仅后端）\r?\n/,''));
edit('src/web-tools.mjs',s=>s.replace('Core page tools; search is only registered when the optional web-search plugin is installed and enabled.','Core page tools; search is provided only when the optional web-search plugin is installed and enabled.'));
console.log(fs.readdirSync(path.join(root,'plugins')).join('\n'));
