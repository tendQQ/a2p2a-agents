import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createKernel} from '../src/runtime.mjs';

// 1×1 PNG：只验证 WeChat 落盘图片能被装配成 DSH image block，不访问模型接口。
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const home=mkdtempSync(join(tmpdir(),'shen-runtime-image-'));
const file=join(home,'received.png');
writeFileSync(file,png);
const kernel=await createKernel({home,model:'deepseek-flash',baseURL:'http://127.0.0.1:1',apiKeyEnv:'SHEN_TEST_KEY',web:false,mcpServers:[]});
try{
 const message=await kernel.createUserMessage('请看这张图',[{path:file,mediaType:'image/png',name:'received.png'}]);
 assert.equal(message.role,'user');
 assert.equal(message.content[0].type,'text');
 assert.equal(message.content[1].type,'image');
 assert.match(message.content[1].attachment.mediaType,/^image\/(png|jpeg|webp|gif)$/);
 assert.ok(message.content[1].attachment.attachmentId,'图片必须有持久化引用');
 assert.equal(message.content[1].attachment.bytes>0,true);
 assert.ok(kernel.ctx.attachments.imageHostPath(message.content[1].attachment));
 console.log('shen runtime-image tests: OK（微信图片已进入 DSH image block）');
}finally{
 await kernel.close?.();
}
