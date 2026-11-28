/**
 * 示例插件：进程内（runtime: "node"）。
 * 演示三件事：注册工具、注册命令、注册提示词段（有预算）。
 * 这是"官方内置插件"的标准写法——真插件（office / web / wechat…）长得一样，只是内容多。
 * （registerLocale 语言包已从产品删除：它只有登记、没有读取，属于空壳能力。）
 */
export default {
 async setup(api){
  api.registerTool({
   name: 'hello_greet',
   description: 'Greet someone by name.',
   parameters: { who: { type: 'string' } },
   required: ['who'],
   scope: 'both',
   async execute(args){
    return {greeting: `${api.config.greeting}，${args.who}`, plugin: api.id};
   },
  });

  api.registerCommand({
   name: 'hello',
   description: '示例命令',
   usage: '/hello <名字>',
   async run({args,write}){
    write(`${api.config.greeting}，${args.join(' ')||'世界'}（来自插件 ${api.id}）`);
   },
  });

  // 提示词段：一律英文、尽量短（超 1200 字符宿主会拒绝注册）
  api.registerPromptSection({
   scope: 'both',
   order: 90,
   text: 'Demo plugin loaded: hello_greet is available.',
  });

  api.log('info', '示例插件已挂上');
 },
 async dispose(){
  // 摘插件时在这里收尾（关连接、清定时器…）。这里没东西可收。
 },
};
