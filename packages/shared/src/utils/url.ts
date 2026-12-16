import type { ViewportBucket } from '../types/index.js';

export function normalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    let pathname = parsed.pathname || '/';
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    return pathname;
  } catch {
    const stripped = rawUrl.split('?')[0]?.split('#')[0] || '/';
    if (stripped.length > 1 && stripped.endsWith('/')) {
      return stripped.slice(0, -1);
    }
    return stripped.startsWith('/') ? stripped : `/${stripped}`;
  }
}

export function getViewportBucket(width: number): ViewportBucket {
  if (width <= 767) return 'mobile';
  if (width <= 1023) return 'tablet';
  return 'desktop';
}
