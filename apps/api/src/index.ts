import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { env } from './config/env.js';
import { checkDbConnection } from './db/index.js';
import { authRoutes } from './routes/auth.js';
import { studyRoutes } from './routes/studies.js';
import { missionRoutes } from './routes/missions.js';
import { publicRunnerRoutes } from './routes/public-runner.js';
import { ingestRoutes } from './routes/ingest.js';
import { analyticsRoutes } from './routes/analytics.js';
import { exportRoutes } from './routes/export.js';
import { apiError } from './utils/api-error.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkDir = path.resolve(__dirname, '../public/sdk');
const webDir = path.resolve(__dirname, '../public/web');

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

const app = new Hono();

app.onError((err, c) => {
  console.error('Unhandled API error:', err);
  return apiError(c, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server.');
});

app.get('/api/health', async (c) => {
  const dbOk = await checkDbConnection();
  if (!dbOk) {
    return c.json({ ok: false, db: 'disconnected' }, 503);
  }
  return c.json({ ok: true, db: 'connected' });
});

app.get('/sdk/:file', (c) => {
  const file = c.req.param('file');
  if (!['tracker.js', 'runner.js', 'picker.js'].includes(file)) {
    return c.notFound();
  }
  const sdkPath = path.join(sdkDir, file);
  if (!fs.existsSync(sdkPath)) {
    return c.notFound();
  }
  const content = fs.readFileSync(sdkPath, 'utf-8');
  return c.body(content, 200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300',
  });
});

app.route('/api/auth', authRoutes);
app.route('/api/studies', studyRoutes);
app.route('/api/studies', missionRoutes);
app.route('/api/studies', analyticsRoutes);
app.route('/api/studies', exportRoutes);
app.route('/api/public', publicRunnerRoutes);
app.route('/api/public/ingest', ingestRoutes);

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
  if (!fs.existsSync(indexPath)) {
    return c.text('UTest Web SPA belum di-build. Jalankan pnpm -r build.', 404);
  }

  return c.html(fs.readFileSync(indexPath, 'utf-8'));
});

console.log(`UTest API server starting on port ${env.PORT}...`);

serve({
  fetch: app.fetch,
  port: env.PORT,
});
