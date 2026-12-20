import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { env } from './config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkDir = path.resolve(__dirname, '../public/sdk');
const webDir = path.resolve(__dirname, '../public/web');

interface CachedStaticFile {
  content: string;
  etag: string;
  mtimeMs: number;
}

const staticTextCache = new Map<string, CachedStaticFile>();

function readCachedTextFile(filePath: string): CachedStaticFile | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
  } catch {
    staticTextCache.delete(filePath);
    return null;
  }

  const cached = staticTextCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached;
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
  const entry: CachedStaticFile = {
    content,
    etag: `"${hash}"`,
    mtimeMs: stat.mtimeMs,
  };
  staticTextCache.set(filePath, entry);
  return entry;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

app.get('/sdk/:file', (c) => {
  const file = c.req.param('file');
  if (!['tracker.js', 'runner.js', 'picker.js'].includes(file)) {
    return c.notFound();
  }
  const sdkPath = path.join(sdkDir, file);
  const entry = readCachedTextFile(sdkPath);
  if (!entry) {
    return c.notFound();
  }
  if (c.req.header('If-None-Match') === entry.etag) {
    return c.body(null, 304, {
      ETag: entry.etag,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300',
    });
  }
  return c.body(entry.content, 200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300',
    ETag: entry.etag,
  });
});

// Static serving React SPA (production single-container)
app.get('*', (c) => {
  const reqPath = c.req.path;
  if (reqPath.startsWith('/api/') || reqPath.startsWith('/sdk/')) {
    return c.notFound();
  }

  const safeRel = reqPath.replace(/^\/+/, '');
  const candidate = path.resolve(webDir, safeRel);
  if (
    safeRel !== '' &&
    candidate.startsWith(webDir) &&
    fs.existsSync(candidate) &&
    fs.statSync(candidate).isFile()
  ) {
    const ext = path.extname(candidate).toLowerCase();
    const isAsset = reqPath.startsWith('/assets/');
    return c.body(fs.readFileSync(candidate), 200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  }

  const indexPath = path.join(webDir, 'index.html');
  const indexEntry = readCachedTextFile(indexPath);
  if (!indexEntry) {
    return c.text('UTest Web SPA belum di-build. Jalankan pnpm -r build.', 404);
  }
  if (c.req.header('If-None-Match') === indexEntry.etag) {
    return c.body(null, 304, {
      ETag: indexEntry.etag,
      'Cache-Control': 'no-cache',
    });
  }

  return c.html(indexEntry.content, 200, {
    ETag: indexEntry.etag,
    'Cache-Control': 'no-cache',
  });
});

console.log(`UTest API server starting on port ${env.PORT}...`);

serve({
  fetch: app.fetch,
  port: env.PORT,
  hostname: '0.0.0.0',
});
