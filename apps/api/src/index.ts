import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { env } from './config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkDir = path.resolve(__dirname, '../public/sdk');
const webDir = path.resolve(__dirname, '../public/web');

interface CachedStaticAsset {
  raw: Buffer;
  gzip: Buffer | null;
  brotli: Buffer | null;
  etag: string;
  mtimeMs: number;
  mimeType: string;
  totalBytes: number;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.css', '.json', '.svg']);
const MAX_STATIC_CACHE_ENTRIES = 160;
const MAX_STATIC_CACHE_BYTES = 28 * 1024 * 1024;
const MAX_SINGLE_CACHED_FILE_BYTES = 4 * 1024 * 1024;

const staticAssetCache = new Map<string, CachedStaticAsset>();
let staticAssetCacheBytes = 0;

function evictStaticCacheIfNeeded(incomingBytes: number) {
  while (
    staticAssetCache.size > 0 &&
    (staticAssetCache.size >= MAX_STATIC_CACHE_ENTRIES ||
      staticAssetCacheBytes + incomingBytes > MAX_STATIC_CACHE_BYTES)
  ) {
    const oldestKey = staticAssetCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = staticAssetCache.get(oldestKey);
    staticAssetCache.delete(oldestKey);
    if (evicted) staticAssetCacheBytes -= evicted.totalBytes;
  }
}

function readCachedAsset(filePath: string): CachedStaticAsset | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
  } catch {
    const prev = staticAssetCache.get(filePath);
    if (prev) {
      staticAssetCache.delete(filePath);
      staticAssetCacheBytes -= prev.totalBytes;
    }
    return null;
  }

  const existing = staticAssetCache.get(filePath);
  if (existing && existing.mtimeMs === stat.mtimeMs) {
    // Refresh LRU order
    staticAssetCache.delete(filePath);
    staticAssetCache.set(filePath, existing);
    return existing;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeType = MIME_TYPES[ext] || 'application/octet-stream';
  const raw = fs.readFileSync(filePath);
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const compressible = COMPRESSIBLE_EXTS.has(ext) && raw.length >= 1024;
  const gzip = compressible ? zlib.gzipSync(raw, { level: 6 }) : null;
  const brotli = compressible
    ? zlib.brotliCompressSync(raw, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
        },
      })
    : null;
  const totalBytes = raw.length + (gzip?.length ?? 0) + (brotli?.length ?? 0);

  const entry: CachedStaticAsset = {
    raw,
    gzip,
    brotli,
    etag: `"${hash}"`,
    mtimeMs: stat.mtimeMs,
    mimeType,
    totalBytes,
  };

  if (existing) {
    staticAssetCache.delete(filePath);
    staticAssetCacheBytes -= existing.totalBytes;
  }

  if (raw.length <= MAX_SINGLE_CACHED_FILE_BYTES) {
    evictStaticCacheIfNeeded(totalBytes);
    staticAssetCache.set(filePath, entry);
    staticAssetCacheBytes += totalBytes;
  }

  return entry;
}

function pickEncodedPayload(
  entry: CachedStaticAsset,
  acceptEncoding: string | undefined,
): { body: Uint8Array<ArrayBuffer>; encoding: 'br' | 'gzip' | null } {
  const enc = (acceptEncoding || '').toLowerCase();
  if (entry.brotli && enc.includes('br')) {
    return { body: new Uint8Array(entry.brotli), encoding: 'br' };
  }
  if (entry.gzip && enc.includes('gzip')) {
    return { body: new Uint8Array(entry.gzip), encoding: 'gzip' };
  }
  return { body: new Uint8Array(entry.raw), encoding: null };
}

app.get('/sdk/:file', (c) => {
  const file = c.req.param('file');
  if (!['tracker.js', 'runner.js', 'picker.js'].includes(file)) {
    return c.notFound();
  }
  const sdkPath = path.join(sdkDir, file);
  const entry = readCachedAsset(sdkPath);
  if (!entry) {
    return c.notFound();
  }
  if (c.req.header('If-None-Match') === entry.etag) {
    return c.body(null, 304, {
      ETag: entry.etag,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
      Vary: 'Accept-Encoding',
    });
  }
  const { body, encoding } = pickEncodedPayload(entry, c.req.header('Accept-Encoding'));
  const headers: Record<string, string> = {
    'Content-Type': entry.mimeType,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
    ETag: entry.etag,
    Vary: 'Accept-Encoding',
  };
  if (encoding) headers['Content-Encoding'] = encoding;
  return c.body(body, 200, headers);
});

// Static serving React SPA (production single-container)
app.get('*', (c) => {
  const reqPath = c.req.path;
  if (reqPath.startsWith('/api/') || reqPath.startsWith('/sdk/')) {
    return c.notFound();
  }

  const safeRel = reqPath.replace(/^\/+/, '');
  const candidate = path.resolve(webDir, safeRel);
  if (safeRel !== '' && candidate.startsWith(webDir)) {
    const asset = readCachedAsset(candidate);
    if (asset) {
      const isAsset = reqPath.startsWith('/assets/');
      const cacheControl = isAsset ? 'public, max-age=31536000, immutable' : 'no-cache';
      if (c.req.header('If-None-Match') === asset.etag) {
        return c.body(null, 304, {
          ETag: asset.etag,
          'Cache-Control': cacheControl,
          Vary: 'Accept-Encoding',
        });
      }
      const { body, encoding } = pickEncodedPayload(asset, c.req.header('Accept-Encoding'));
      const headers: Record<string, string> = {
        'Content-Type': asset.mimeType,
        'Cache-Control': cacheControl,
        ETag: asset.etag,
        Vary: 'Accept-Encoding',
      };
      if (encoding) headers['Content-Encoding'] = encoding;
      return c.body(body, 200, headers);
    }
  }

  const indexPath = path.join(webDir, 'index.html');
  const indexEntry = readCachedAsset(indexPath);
  if (!indexEntry) {
    return c.text('UTest Web SPA belum di-build. Jalankan pnpm -r build.', 404);
  }
  if (c.req.header('If-None-Match') === indexEntry.etag) {
    return c.body(null, 304, {
      ETag: indexEntry.etag,
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
    });
  }

  const { body, encoding } = pickEncodedPayload(indexEntry, c.req.header('Accept-Encoding'));
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    ETag: indexEntry.etag,
    'Cache-Control': 'no-cache',
    Vary: 'Accept-Encoding',
  };
  if (encoding) headers['Content-Encoding'] = encoding;
  return c.body(body, 200, headers);
});

console.log(`UTest API server starting on port ${env.PORT}...`);

serve({
  fetch: app.fetch,
  port: env.PORT,
  hostname: '0.0.0.0',
});
