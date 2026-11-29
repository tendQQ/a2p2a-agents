import {copyFileSync, statSync, mkdirSync, readdirSync, symlinkSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, dirname, join} from 'node:path';
import {requireFfmpeg} from './ffmpeg-runtime.mjs';

const require = createRequire(import.meta.url);

// Remotion 4.0.539 accepts one directory for all three executables. Keep its
// compositor, ffprobe and native libraries, but point ffmpeg at the PATH binary.
export function remotionBinaries(directory) {
  const ffmpeg = requireFfmpeg();
  const rendererDir = dirname(require.resolve('@remotion/renderer'));
  const {getExecutableDir} = require(join(rendererDir, 'compositor', 'get-executable-path.js'));
  const native = getExecutableDir(0, 'error');
  const name = basename(ffmpeg);
  mkdirSync(directory);
  for (const file of readdirSync(native)) {
    if (file.toLowerCase() === name.toLowerCase()) continue;
    const source = join(native, file);
    if (!statSync(source).isFile()) continue;
    place(source, join(directory, file));
  }
  place(ffmpeg, join(directory, name));
  return directory;
}

function place(source, dest) {
  if (process.platform === 'win32') copyFileSync(source, dest);
  else symlinkSync(source, dest);
}
