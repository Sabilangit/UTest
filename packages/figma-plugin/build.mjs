import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/code.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2017',
  outfile: path.join(distDir, 'code.js'),
  minify: true,
});

fs.copyFileSync(path.join(__dirname, 'src/ui.html'), path.join(distDir, 'ui.html'));
console.log('[figma-plugin] Built dist/code.js and dist/ui.html');
