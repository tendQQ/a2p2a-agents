import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeFrame,decodeFrames} from '../src/browser.mjs';
import {detectWindowsMcp} from '../src/windows-mcp.mjs';
import {mergeMcpServers} from '../src/mcp.mjs';

/** 浏览器操控：自己写的 WebSocket 客户端要能握手、发 CDP 指令、收结果。 */

// ---------- 帧编解码（纯函数） ----------
const small=encodeFrame('你好');
assert.equal(small[0],0x81,'文本帧 + FIN');
assert.equal(small[1]&0x80,0x80,'客户端发的帧必须带掩码');
const decodedSmall=decodeFrames(small);
assert.equal(decodedSmall.frames.length,1);
assert.equal(decodedSmall.frames[0].payload.toString('utf8'),'你好','小帧要能往返');

const big='x'.repeat(70000);
const encodedBig=encodeFrame(big);
const decodedBig=decodeFrames(encodedBig);
assert.equal(decodedBig.frames[0].payload.toString('utf8'),big.length===70000?big:'','大帧（64 位长度）要能往返');

// 半包要能等（不是一次给全）
const half=decodeFrames(encodedBig.slice(0,10));
assert.equal(half.frames.length,0,'数据不完整时不能瞎解析');
assert.equal(half.rest.length,10,'剩余字节要留着');

// ---------- 假 CDP 服务端：握手 + 回 CDP 结果 ----------
const seenMethods=[];
const openSockets=new Set();
const fake=createServer((req,res)=>res.writeHead(200).end('nope'));
fake.on('upgrade',(req,socket)=>{
 openSockets.add(socket);
 socket.on('close',()=>openSockets.delete(socket));
 const accept=createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
 socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
  +`Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
 let buffer=Buffer.alloc(0);
 socket.on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk]);
  const {frames,rest}=decodeFrames(buffer);buffer=rest;
  for(const frame of frames){
   const message=JSON.parse(frame.payload.toString('utf8'));
   seenMethods.push(message.method);
   const result=message.method==='Target.createTarget'?{targetId:'t1'}
    :message.method==='Target.attachToTarget'?{sessionId:'s1'}
    :message.method==='Runtime.evaluate'?{result:{type:'string',value:'页面文字'}}
    :message.method==='Page.captureScreenshot'?{data:Buffer.from('89504e470d0a1a0a','hex').toString('base64')}
    :{ok:true};
   const reply={id:message.id,result};
   if(message.sessionId)reply.sessionId=message.sessionId;
   socket.write(encodeFrame(JSON.stringify(reply),Buffer.alloc(4)));
  }
 });
});

// 假 CDP 端口探测（/json/version）

try{
 await new Promise(r=>fake.listen(0,'127.0.0.1',r));

 // 真握手 + 真帧往返 + 真 CDP 调用（对假服务端）
 const {MiniWebSocket}=await import('../src/browser.mjs');
 const ws=await MiniWebSocket.connect(`ws://127.0.0.1:${fake.address().port}/devtools/page/x`);
 const created=await ws.send('Target.createTarget',{url:'about:blank'});
 assert.equal(created.targetId,'t1','要能拿到 CDP 结果');
 const attached=await ws.send('Target.attachToTarget',{targetId:'t1',flatten:true});
 assert.equal(attached.sessionId,'s1');
 const evaluated=await ws.send('Runtime.evaluate',{expression:'1+1'},{sessionId:'s1'});
 assert.equal(evaluated.result.value,'页面文字','带 sessionId 的调用也要能回来');
 const shot=await ws.send('Page.captureScreenshot',{format:'png'},{sessionId:'s1'});
 assert.ok(shot.data.length>0,'截图数据要能拿到');
 ws.close();
 assert.ok(seenMethods.includes('Target.createTarget')&&seenMethods.includes('Runtime.evaluate'),
  `指令要真的发出去：${seenMethods.join(',')}`);

 // ---------- Windows MCP：来源优先级与合并 ----------
 // ① 用显式临时路径验证探测；发布包不靠预装 vendor。
 const root=mkdtempSync(join(tmpdir(),'shen-wmcp-'));
 const vendor=join(root,'explicit-vendor');
 mkdirSync(vendor);
 writeFileSync(join(vendor,'index.js'),'// vendor fixture');
 const builtin=detectWindowsMcp({home:root,root:vendor,env:{}});
 assert.ok(builtin,'显式提供的夹具必须探测到');
 assert.equal(builtin.source,'vendored');
 assert.equal(builtin.cwd,vendor);
 assert.deepEqual(builtin.args,[join(vendor,'index.js')]);
 // ② 显式路径不存在时，退回隔离 home 中仿造的用户安装。
 const releases=join(root,'.desktop-touch-mcp','releases','v1.2.3');
 mkdirSync(join(releases,'dist'),{recursive:true});
 writeFileSync(join(releases,'dist','index.js'),'// fake');
 writeFileSync(join(root,'.desktop-touch-mcp','current.json'),JSON.stringify({tagName:'v1.2.3'}));
 const installed=detectWindowsMcp({home:root,root:join(root,'absent-vendor'),env:{}});
 assert.ok(installed,'自带副本不可用时要用用户装的那份');
 assert.equal(installed.source,'installed');
 assert.deepEqual(installed.args,[join(releases,'dist','index.js')]);
 // ③ 开关能整体关掉
 assert.equal(detectWindowsMcp({env:{SHEN_NO_WINDOWS_MCP:'1'}}),null,'开关要能关掉');
 // ④ 合并：同名的以用户配置为准
 const merged=mergeMcpServers([{serverName:'windows',command:'用户自己配的'},{serverName:'mine',command:'x'}],[builtin]);
 assert.equal(merged.length,2,'同名合并成一个');
 assert.equal(merged.find(item=>item.serverName==='windows').command,'用户自己配的','用户配置优先');

 console.log('shen browser/windows-mcp tests: OK');
}finally{
 for(const socket of openSockets){try{socket.destroy();}catch{}}
 await new Promise(r=>fake.close(r));
}

