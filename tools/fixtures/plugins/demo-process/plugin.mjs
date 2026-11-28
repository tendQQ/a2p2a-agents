#!/usr/bin/env node
/**
 * 示例插件：**外接进程**（runtime: "process"），一行一个 JSON。
 * 这是给"用别的语言写插件"的样板：Python / Rust / Go 照抄这个协议即可。
 * 协议：docs/PLUGIN.md §4。
 */
const send = (o) => process.stdout.write(`${JSON.stringify({ v: 1, ...o })}\n`);
let config = {};

const tools = [
  {
    name: 'demo_echo',
    description: 'Echo text back with a prefix (external process plugin).',
    parameters: { text: { type: 'string' }, upper: { type: 'boolean', description: 'Uppercase it' } },
    required: ['text'],
    scope: 'frontend',
  },
];

const commands = [{ name: 'demo', description: 'Echo plugin status' }];

const pending = new Map();

process.stdin.setEncoding('utf8');
let buffer = '';
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ type: 'log', level: 'warn', message: `bad json: ${line.slice(0, 120)}` });
      continue;
    }
    handle(message);
  }
});

function handle(message) {
  if (message.type === 'init') {
    config = message.config || {};
    send({ type: 'ready', tools, commands });
    send({ type: 'log', level: 'info', message: `demo plugin ready (home=${message.home})` });
    return;
  }
  if (message.type === 'tool') {
    if (message.tool !== 'demo_echo') {
      send({ type: 'result', id: message.id, ok: false, error: `unknown tool: ${message.tool}` });
      return;
    }
    const text = String(message.args?.text ?? '');
    const out = message.args?.upper ? text.toUpperCase() : text;
    send({ type: 'result', id: message.id, ok: true, result: `${config.prefix || '[demo]'} ${out}` });
    return;
  }
  if (message.type === 'command') {
    send({ type: 'result', id: message.id, ok: true, result: `demo 插件在跑，prefix=${config.prefix || '[demo]'}` });
    return;
  }
  if (message.type === 'shutdown') {
    send({ type: 'log', level: 'info', message: 'demo plugin shutting down' });
    process.exit(0);
  }
  if (message.type === 'event') return;
}
