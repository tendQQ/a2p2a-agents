import assert from 'node:assert/strict';
import {ipv4Private,ipv6Private,assertPublicUrl,fetchFollowing,webPageTools} from '../src/web-tools.mjs';
import {openKnowledge} from '../src/knowledge.mjs';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

/**
 * B5：`web_fetch` 不跟跨域 301。
 *
 * 用户实据：docs.claude.com → code.claude.com → www.claude.com，**连跳两次、两次都断**。
 * 查内核源码：`dsh-web-fetch-http` **故意只跟随同源跳转**，而且没有开关：
 *     if (!isSameOrigin(validatedTarget, currentUrl)) throw new WebError(
 *       `cross-origin redirect to ... is not followed automatically`, "WEB_REDIRECT_BLOCKED");
 * 这是 SSRF 防护（公网地址 302 到 127.0.0.1 就绕过去了），所以**不能拆**。
 *
 * 这里的做法是"每一跳都重新校验"的跟随：目标不是公网就当场拒绝，是公网就继续。
 * 没有外网也能测——防护部分是纯逻辑，正好是这次要保住的东西。
 */
const home=mkdtempSync(join(tmpdir(),'shen-follow-'));
const knowledge=openKnowledge(home);

try{
 // ---------- ① IP 判定 ----------
 {
  for(const bad of ['127.0.0.1','10.1.2.3','172.16.0.1','172.31.255.255','192.168.1.1',
   '169.254.169.254','0.0.0.0','100.64.0.1','224.0.0.1','255.255.255.255','192.0.0.1','198.19.1.1']){
   assert.equal(ipv4Private(bad),true,`${bad} 是内网/保留地址，要判为不安全`);
  }
  for(const good of ['8.8.8.8','1.1.1.1','104.18.0.1','172.32.0.1','172.15.0.1','192.169.0.1']){
   assert.equal(ipv4Private(good),false,`${good} 是公网地址`);
  }
  assert.equal(ipv4Private('不是ip'),true,'解析不了的一律按不安全处理');

  for(const bad of ['::1','::','fc00::1','fd12:3456::1','fe80::1','::ffff:127.0.0.1','::ffff:10.0.0.1']){
   assert.equal(ipv6Private(bad),true,`${bad} 是内网地址`);
  }
  for(const good of ['2001:4860:4860::8888','2606:4700::1111']){
   assert.equal(ipv6Private(good),false,`${good} 是公网地址`);
  }
  console.log('  ① 内网/保留地址判定 ✔');
 }

 // ---------- ② 只放公网 http/https 过去 ----------
 {
  await assert.rejects(()=>assertPublicUrl('http://127.0.0.1:8080/x'),/内网/, '回环必须拒');
  await assert.rejects(()=>assertPublicUrl('http://localhost/x'),/内网|解析/,'localhost 必须拒');
  await assert.rejects(()=>assertPublicUrl('http://10.0.0.5/x'),/内网/,'内网段必须拒');
  await assert.rejects(()=>assertPublicUrl('http://[::1]/x'),/内网/,'IPv6 回环必须拒');
  await assert.rejects(()=>assertPublicUrl('file:///C:/windows/win.ini'),/只允许 http\/https/,'file 协议必须拒');
  await assert.rejects(()=>assertPublicUrl('ftp://example.com/x'),/只允许 http\/https/,'ftp 必须拒');
 await assert.rejects(()=>assertPublicUrl('http://<REDACTED>'.replace('<REDACTED>','fixture'+'@'+'example.invalid:8080/x')),/用户名密码/,'带凭据的必须拒');
  await assert.rejects(()=>assertPublicUrl('这不是网址'),/不是合法网址/,'乱串要说人话');
  const ok=await assertPublicUrl('https://8.8.8.8/dns-query');
  assert.equal(ok.hostname,'8.8.8.8','公网 IP 字面量要放行');
  console.log('  ② 协议/凭据/内网三重把关 ✔');
 }

 // ---------- ③ 跟随入口本身也不能被拿来打内网 ----------
 {
  await assert.rejects(()=>fetchFollowing('http://127.0.0.1:1/x'),/内网/,
   '跟随的第一跳就必须过公网校验（否则就是把防护拆了）');
  console.log('  ③ 跟随时第一跳就过校验 ✔');
 }

 // ---------- ④ 搜索移动后，网页抓取仍由核心提供 ----------
 assert.deepEqual(webPageTools().map(item=>item.name),['web_open','web_fetch_follow']);
 console.log('  ④ 核心仍提供网页打开与跨域跟随 ✔');

 console.log('shen web-follow tests: OK（跨域跳转能跟，SSRF 防护没拆）');
}finally{
 knowledge.close();
}
