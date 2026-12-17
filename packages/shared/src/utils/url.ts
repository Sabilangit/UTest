import { normalizeGuardrailConfig } from '../constants/index.js';
import type {
  MissionGuardrailConfig,
  MissionSuccessType,
  ViewportBucket,
} from '../types/index.js';

export function splitTargetAlternatives(raw: string): string[] {
  return raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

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

export function normalizeRouteUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    let pathname = parsed.pathname || '/';
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    const hash = parsed.hash && parsed.hash.length > 1 ? parsed.hash : '';
    return `${pathname}${hash}`;
  } catch {
    const hashIdx = rawUrl.indexOf('#');
    const beforeHash = hashIdx >= 0 ? rawUrl.slice(0, hashIdx) : rawUrl;
    const rawHash = hashIdx >= 0 ? rawUrl.slice(hashIdx) : '';
    const hash = rawHash.length > 1 ? rawHash : '';
    const stripped = beforeHash.split('?')[0] || '/';
    let pathname = stripped.startsWith('/') ? stripped : `/${stripped}`;
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    return `${pathname}${hash}`;
  }
}

export function detectStartSuccessConflict(
  startUrl: string,
  successType: MissionSuccessType,
  successValue: string,
): string | null {
  const val = successValue.trim();
  if (!val) return null;

  const normStart = normalizeRouteUrl(startUrl);
  if (successType === 'screen_reached') {
    if (startUrl.trim() === val) {
      return 'Screen Mulai sama dengan Screen Tujuan — task bisa selesai dalam 0 detik.';
    }
    return null;
  }
  if (successType === 'url_exact') {
    const alts = splitTargetAlternatives(val);
    if (alts.some((alt) => normStart === normalizeRouteUrl(alt))) {
      return 'URL Mulai persis sama dengan Target Sukses — task bisa selesai dalam 0 detik.';
    }
  } else if (successType === 'url_contains') {
    const alts = splitTargetAlternatives(val);
    if (alts.some((alt) => normStart.includes(alt) || startUrl.trim().includes(alt))) {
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

export interface MissionValidationIssue {
  severity: 'error' | 'warning';
  message: string;
}

export function validateMissionConfig(mission: {
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  guardrailConfig?: Partial<MissionGuardrailConfig> | null;
}): MissionValidationIssue[] {
  const issues: MissionValidationIssue[] = [];
  const val = mission.successValue.trim();

  if (mission.successType === 'url_regex' && val) {
    try {
      new RegExp(val);
    } catch {
      issues.push({
        severity: 'error',
        message: 'Pola Regex Target Sukses tidak valid.',
      });
    }
  }

  const cfg = normalizeGuardrailConfig(mission.guardrailConfig);
  if (cfg.checkpointEnforce) {
    const emptyReq = cfg.checkpoints.filter(
      (cp) => cp.required !== false && !cp.value.trim(),
    );
    if (emptyReq.length > 0) {
      issues.push({
        severity: 'error',
        message: `${emptyReq.length} checkpoint wajib belum memiliki target.`,
      });
    }
  }

  const conflict = detectStartSuccessConflict(
    mission.startUrl,
    mission.successType,
    mission.successValue,
  );
  if (conflict && mission.successType !== 'url_regex') {
    issues.push({ severity: 'warning', message: conflict });
  }

  if (cfg.strictGuardEnabled) {
    if (cfg.strictGuardMode === 'block_list' && cfg.blockedSelectors.length === 0) {
      issues.push({
        severity: 'warning',
        message: 'Strict Guard (Blokir) aktif tetapi daftar selector diblokir masih kosong.',
      });
    }
    if (cfg.strictGuardMode === 'allow_list' && cfg.allowedSelectors.length === 0) {
      issues.push({
        severity: 'warning',
        message: 'Strict Guard (Izinkan) aktif tetapi daftar selector diizinkan masih kosong.',
      });
    }
  }

  if (cfg.offPathGuardEnabled && cfg.allowedUrlPatterns.length === 0) {
    issues.push({
      severity: 'warning',
      message: 'Off-Path Guard aktif tetapi pola URL diizinkan masih kosong.',
    });
  }

  return issues;
}

export function getViewportBucket(width: number): ViewportBucket {
  if (width <= 767) return 'mobile';
  if (width <= 1023) return 'tablet';
  return 'desktop';
}
