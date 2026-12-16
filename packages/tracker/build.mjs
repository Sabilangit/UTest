import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../../apps/api/public/sdk');
fs.mkdirSync(outDir, { recursive: true });

const bundles = [
  { entry: 'src/loader.ts', out: 'tracker.js', maxGzipBytes: 5120 },
  { entry: 'src/runner.ts', out: 'runner.js', maxGzipBytes: null },
  { entry: 'src/picker.ts', out: 'picker.js', maxGzipBytes: null },
];

for (const b of bundles) {
  const outfile = path.join(outDir, b.out);
  await esbuild.build({
    entryPoints: [path.resolve(__dirname, b.entry)],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2020'],
    outfile,
    legalComments: 'none',
  });

  const raw = fs.readFileSync(outfile);
  const gz = zlib.gzipSync(raw, { level: 9 });
  console.log(
    `[sdk] ${b.out}: ${(raw.length / 1024).toFixed(2)} KB raw | ${(gz.length / 1024).toFixed(2)} KB gzip (${gz.length} B)`,
  );

  if (b.maxGzipBytes !== null && gz.length >= b.maxGzipBytes) {
    throw new Error(
      `${b.out} gzip size (${gz.length} B) exceeds limit (${b.maxGzipBytes} B)!`,
    );
  }
}
