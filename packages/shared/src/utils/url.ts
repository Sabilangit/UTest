import type { MissionSuccessType, ViewportBucket } from '../types/index.js';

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

export function detectStartSuccessConflict(
  startUrl: string,
  successType: MissionSuccessType,
  successValue: string,
): string | null {
  const val = successValue.trim();
  if (!val) return null;

  const normStart = normalizeUrl(startUrl);
  if (successType === 'url_exact') {
    if (normStart === normalizeUrl(val)) {
      return 'URL Mulai persis sama dengan Target Sukses — task bisa selesai dalam 0 detik.';
    }
  } else if (successType === 'url_contains') {
    if (normStart.includes(val) || startUrl.trim().includes(val)) {
      return 'URL Mulai langsung cocok dengan Target Sukses — task bisa selesai dalam 0 detik.';
    }
  } else if (successType === 'url_regex') {
    try {
      if (new RegExp(val).test(startUrl.trim()) || new RegExp(val).test(normStart)) {
        return 'URL Mulai langsung cocok dengan pola Regex Target Sukses.';
      }
    } catch {
      return 'Pola Regex Target Sukses tidak valid.';
    }
  }
  return null;
}

export function getViewportBucket(width: number): ViewportBucket {
  if (width <= 767) return 'mobile';
  if (width <= 1023) return 'tablet';
  return 'desktop';
}
