import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export async function buildViewer() {
  const root = fileURLToPath(new URL('.', import.meta.url));
  await mkdir(root+'dist', {recursive:true});
  await build({absWorkingDir:root,entryPoints:['src/viewer/cad_viewer.ts'],outfile:'dist/cad_viewer.js',bundle:true,format:'esm',platform:'browser',target:'es2022'});
  await copyFile(root+'src/viewer/index.html',root+'dist/index.html');
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) await buildViewer();
