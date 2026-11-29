import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import { resolvePluginSettings } from 'a2p2a-agents/host';
import { ExternalPlugin } from '../../src/plugins/external.mjs';

const mimeType = 'image/png';
const noVision = '当前模型不支持看图；要按图定位请切换到支持视觉的模型，或使用 desktop_click_text（OCR 文字点击）';
const previewEdge = 1600;
// Match the default DSH attachment-normalization ceilings for originals.
const maxImageBytes = 4 * 1024 * 1024;
const maxFullPixels = 2048 * 2048;
const maxSourcePixels = 64e6;
const maxSourceBytes = 64 * 1024 * 1024;

// Same active route as the DSH MCP image bridge; never borrow the frontend's
// configured model for a delegated task or infer capability from its name.
async function hasImageInput(ctx, {agent, signal}) {
 const routed = agent?.session.requestHeader()?.config;
 const provider = routed?.provider ?? agent?.options.provider;
 const model = routed?.model ?? agent?.options.model;
 if (!provider || !model || !ctx?.llm) return false;
 try {
  const info = await ctx.llm.resolveModelInfo(provider, model, signal);
  return Array.isArray(info.inputModalities) && info.inputModalities.includes('image');
 } catch {
  return false;
 }
}

async function captureBytes(path) {
 const file = await open(path, 'r');
 try {
  const {size} = await file.stat();
  if (size < 1 || size > maxSourceBytes) throw new Error('落盘 PNG 超出可读取的 64 MiB 上限；请缩小截图区域');
  const data = Buffer.allocUnsafe(size + 1);
  const {bytesRead} = await file.read({buffer:data, length:data.length, position:0});
  if (bytesRead !== size) throw new Error('读取时 PNG 已被修改');
  return data.subarray(0, size);
 } finally {
  await file.close();
 }
}

async function modelPng(saved, full) {
 if (full && (saved.bytes > maxImageBytes || saved.width * saved.height > maxFullPixels || Math.max(saved.width, saved.height) > 8192)) {
  throw new Error('原图超过回传上限（4 MiB / 4,194,304 像素 / 长边 8192）；请去掉 full 或缩小截图区域');
 }
 const original = await captureBytes(saved.path);
 if (full || (Math.max(saved.width, saved.height) <= previewEdge && original.length <= maxImageBytes)) {
  if (original.length > maxImageBytes) throw new Error('原图超过 4 MiB 回传上限；请去掉 full 或缩小截图区域');
  return original;
 }
 // sharp is already bundled for the host's dsh-attachment-local store.
 const {default: sharp} = await import('sharp');
 for (let edge = Math.min(previewEdge, Math.max(saved.width, saved.height)); edge >= 1; edge = Math.floor(edge * 0.8)) {
  const png = await sharp(original, {limitInputPixels:maxSourcePixels})
   .resize(edge, edge, {fit:'inside', withoutEnlargement:true})
   .png({compressionLevel:9, adaptiveFiltering:true}).toBuffer();
  if (png.length <= maxImageBytes) return png;
 }
 throw new Error('无法将 PNG 缩到 4 MiB 回传上限');
}

async function screenshotResult(saved, args, exec, ctx) {
 if (!saved.ok) return saved;
 const supportsImage = await hasImageInput(ctx, exec);
 exec.signal?.throwIfAborted();
 if (!supportsImage) return {...saved, ok:false, imageStatus:'unsupported', message:noVision};
 try {
  if (!ctx.attachments) throw new Error('宿主未挂载图片附件服务');
  const data = await modelPng(saved, args.full === true);
  exec.signal?.throwIfAborted();
  const attachment = await ctx.attachments.saveImage({data, mediaType:mimeType, name:basename(saved.path)});
  exec.signal?.throwIfAborted();
  const hash = 'sha256:' + createHash('sha256').update(data).digest('hex');
  if (args.full === true && attachment.attachmentId !== hash) {
   throw new Error('宿主附件限制不允许按原样回传；请去掉 full 或缩小截图区域');
  }
  return {
   // Keep base64 in the typed result, never in model-visible text. The DSH
   // image content points at its verified, durable normalised attachment.
   content:[{type:'image', mimeType, data:data.toString('base64')}],
   ...saved,
   imageStatus:'attached',
   imageWidth:attachment.width,
   imageHeight:attachment.height,
   imageBytes:attachment.bytes,
   attachment,
  };
 } catch (error) {
  exec.signal?.throwIfAborted();
  return {...saved, ok:false, imageStatus:'error', error:`PNG 已落盘，但未能回传图片：${error.message}`};
 }
}

function renderScreenshot(_args, {attachment, content, ...info}) {
 const text = [{type:'text', text:JSON.stringify(info)}];
 return attachment ? [...text, {type:'image', attachment}] : text;
}

export async function setup(api) {
 // Reuse the existing bounded JSONL process runner, including its secret
 // filtering. The PowerShell protocol carries only metadata, not PNG bytes.
 const config = resolvePluginSettings(api.id, {home:api.home, runtime:'process', declared:api.manifest.config});
 const worker = new ExternalPlugin({
  manifest:{...api.manifest, runtime:'process', command:'powershell.exe', args:[
   '-NoLogo', '-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'worker.ps1',
  ]},
  config, home:api.home, log:api.log,
  readyTimeoutMs:config.readyTimeoutMs, callTimeoutMs:config.callTimeoutMs,
 });
 try {
  await worker.start();
  for (const decl of worker.tools) {
   const screenshot = decl.name === 'desktop_screenshot';
   const spec = api.registerTool({
    ...decl,
    async execute(args, exec) {
     exec.signal?.throwIfAborted();
     if (screenshot && args.full !== undefined && typeof args.full !== 'boolean') throw new Error('full 必须是布尔值');
     const saved = await worker.callTool(decl.handler, args);
     return screenshot ? screenshotResult(saved, args, exec, api.core.kernel?.ctx) : saved;
    },
   });
   // registerTool returns the registered runtime spec. The host-default
   // renderer stringifies everything and cannot carry DSH content blocks.
   if (screenshot) spec.output.render = renderScreenshot;
  }
 } catch (error) {
  await worker.stop();
  throw error;
 }
 return () => worker.stop();
}
