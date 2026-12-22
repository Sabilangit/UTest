import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function run(command, extraEnv = {}) {
  console.log(`[vercel-build] Running: ${command}`);
  execSync(command, {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

if (!fs.existsSync(path.join(rootDir, 'packages/shared/dist/index.js'))) {
  run('pnpm --filter @utest/shared build');
}

if (fs.existsSync(path.join(rootDir, 'packages/figma-plugin/build.mjs'))) {
  run('pnpm --filter @utest/figma-plugin build');
}
run('pnpm --filter @utest/tracker build');
run('pnpm --filter @utest/web build');

if (!fs.existsSync(path.join(rootDir, 'apps/api/dist/vercel.js'))) {
  run('pnpm --filter @utest/api build');
}

const sdkSrcDir = path.join(rootDir, 'apps/api/public/sdk');
const sdkDestDir = path.join(rootDir, 'apps/api/public/web/sdk');
fs.mkdirSync(sdkDestDir, { recursive: true });

for (const file of ['tracker.js', 'runner.js', 'picker.js']) {
  const src = path.join(sdkSrcDir, file);
  const dest = path.join(sdkDestDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`[vercel-build] Missing built SDK bundle: ${src}`);
  }
  fs.copyFileSync(src, dest);
  console.log(`[vercel-build] Copied ${file} -> apps/api/public/web/sdk/${file}`);
}

if (process.env.DATABASE_URL && process.env.SKIP_DB_MIGRATE !== '1') {
  run('node apps/api/dist/db/migrate.js', {
    JWT_SECRET: process.env.JWT_SECRET || 'migration-only-placeholder-secret',
  });
} else {
  console.log('[vercel-build] Skipping DB migrations (DATABASE_URL not set or SKIP_DB_MIGRATE=1).');
}
