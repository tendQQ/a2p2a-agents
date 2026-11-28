import {accessSync, constants, statSync} from 'node:fs';
import {delimiter, resolve} from 'node:path';

export const FFMPEG_NOT_FOUND = 'ffmpeg not found; install it to enable video features';

function isExecutable(file) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findFfmpeg(env = process.env) {
  const pathList = process.platform === 'win32'
    ? Object.entries(env).find(([key]) => key.toUpperCase() === 'PATH')?.[1]
    : env.PATH;
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const entry of (pathList || '').split(delimiter)) {
    const dir = entry.replace(/^"(.*)"$/, '$1');
    if (!dir) continue;
    const file = resolve(dir, name);
    if (isExecutable(file)) return file;
  }
  return null;
}

export function requireFfmpeg() {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) {
    const error = new Error(FFMPEG_NOT_FOUND);
    error.code = 'FFMPEG_NOT_FOUND';
    throw error;
  }
  return ffmpeg;
}

export async function withFfmpeg(action) {
  try {
    return await action(requireFfmpeg());
  } catch (error) {
    if (error?.code !== 'FFMPEG_NOT_FOUND') throw error;
    return {ok: false, error: FFMPEG_NOT_FOUND};
  }
}
