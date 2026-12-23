import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, 'src');
const outDir = path.resolve(__dirname, '.test-dist');

function findTests(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findTests(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

const entryPoints = findTests(srcDir);
if (entryPoints.length === 0) {
  console.log('[tracker] No test files found.');
  process.exit(0);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

try {
  const outFiles = [];
  for (const entry of entryPoints) {
    const base = path.basename(entry, '.ts');
    const outfile = path.join(outDir, `${base}.mjs`);
    await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: ['node20'],
      outfile,
    });
    outFiles.push(outfile);
  }

  execFileSync(process.execPath, ['--test', ...outFiles], { stdio: 'inherit' });
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
