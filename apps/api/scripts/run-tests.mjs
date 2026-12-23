import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const testDir = path.join(pkgRoot, 'src', '__tests__');

const files = fs
  .readdirSync(testDir)
  .filter((f) => f.endsWith('.test.ts'))
  .sort()
  .map((f) => path.join(testDir, f));

const env = {
  ...process.env,
  NODE_ENV: 'test',
  APP_URL: process.env.APP_URL || 'http://localhost:4000',
  DATABASE_URL:
    process.env.DATABASE_URL || 'postgresql://utest:utest@127.0.0.1:5432/utest_test',
  JWT_SECRET:
    process.env.JWT_SECRET || 'utest-automated-test-secret-key-min-32-chars',
};

const tsxCli = path.join(pkgRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const result = spawnSync(process.execPath, [tsxCli, '--test', ...files], {
  cwd: pkgRoot,
  env,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
