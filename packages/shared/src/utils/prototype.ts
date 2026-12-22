import type {
  FigmaDiagnosticCode,
  FigmaDiagnosticSeverity,
  FigmaImportDiagnostic,
  PrototypeOverlayPosition,
} from '../types/index.js';

export interface ParsedFigmaUrl {
  fileKey: string;
  nodeId: string | null;
  isBranch?: boolean;
}

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedHotspotBounds {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

/**
 * Extracts Figma fileKey (or branchKey for branch URLs) and optional node-id
 * from standard share URLs (/file/:key, /design/:key, /proto/:key, including /branch/:branchKey).
 */
export function parseFigmaUrl(rawUrl: string): ParsedFigmaUrl | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!/^(?:www\.|embed\.)?figma\.com$/i.test(parsed.hostname)) {
      return null;
    }
    const branchMatch = parsed.pathname.match(
      /^\/(?:file|design|proto)\/[A-Za-z0-9]+(?:\/[^/]+)?\/branch\/([A-Za-z0-9]+)/,
    );
    const match = parsed.pathname.match(/^\/(?:file|design|proto)\/([A-Za-z0-9]+)/);
    const fileKey = branchMatch?.[1] ?? match?.[1];
    if (!fileKey) return null;

    const rawNode = parsed.searchParams.get('node-id');
    const nodeId = rawNode ? rawNode.replace(/-/g, ':') : null;
    return {
      fileKey,
      nodeId,
      ...(branchMatch ? { isBranch: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Deterministic pure-JS FNV-1a double-32-bit hash so long nested Figma INSTANCE node IDs
 * (> 120 chars) fit DB/schema limits identically in Node, browser, and Figma Plugin sandbox.
 */
export function sanitizeFigmaNodeId(rawId: string, maxLen = 120): string {
  const id = String(rawId || '');
  if (id.length <= maxLen) return id;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < id.length; i++) {
    const ch = id.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const suffix = `#${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  return `${id.slice(0, Math.max(0, maxLen - suffix.length))}${suffix}`;
}

export function mapFigmaOverlayPosition(positionType?: string | null): PrototypeOverlayPosition {
  const upper = (positionType || '').toUpperCase();
  if (upper === 'BOTTOM_LEFT' || upper === 'BOTTOM_CENTER' || upper === 'BOTTOM_RIGHT') {
    return 'bottom';
  }
  if (upper === 'TOP_LEFT' || upper === 'TOP_CENTER' || upper === 'TOP_RIGHT') {
    return 'top_left';
  }
  return 'center';
}

/**
 * Validates that a rendered Figma image URL uses HTTPS on an official Figma or Figma-S3 host
 * to prevent SSRF when the server fetches rendered frame images from client-supplied URLs.
 */
export function isAllowedFigmaImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username !== '' || parsed.password !== '') return false;
    if (parsed.port !== '') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      /^(?:[a-z0-9-]+\.)?figma\.com$/.test(host) ||
      /^figma-[a-z0-9-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(host)
    );
  } catch {
    return false;
  }
}

export function screenPageUrl(screenId: string): string {
  return `screen:${screenId}`;
}

export function extractScreenId(pageUrl: string): string | null {
  if (!pageUrl.startsWith('screen:')) return null;
  const id = pageUrl.slice('screen:'.length).trim();
  return id || null;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 1000) / 1000));
}

function finalizeMinBox(rawX: number, rawY: number, rawW: number, rawH: number): NormalizedHotspotBounds {
  const minDim = 0.5;
  const xPct = clampPct(Math.max(0, Math.min(100 - minDim, rawX)));
  const yPct = clampPct(Math.max(0, Math.min(100 - minDim, rawY)));
  const wPct = clampPct(Math.min(100 - xPct, Math.max(minDim, rawW)));
  const hPct = clampPct(Math.min(100 - yPct, Math.max(minDim, rawH)));
  return { xPct, yPct, wPct, hPct };
}

/**
 * Clips a hotspot box against frameBox and returns null if it lies completely outside
 * the visible frame (e.g. horizontal carousel slides or clipped below-fold layers).
 * Guarantees xPct/yPct in [0, 99.5], wPct/hPct in [0.5, 100], and xPct+wPct <= 100.
 */
export function clipHotspotBounds(
  box: RectBounds,
  frameBox: RectBounds,
): NormalizedHotspotBounds | null {
  const fw = Math.max(1, frameBox.width);
  const fh = Math.max(1, frameBox.height);

  const left = Math.max(frameBox.x, box.x);
  const top = Math.max(frameBox.y, box.y);
  const right = Math.min(frameBox.x + fw, box.x + box.width);
  const bottom = Math.min(frameBox.y + fh, box.y + box.height);

  if (right <= left || bottom <= top) {
    return null;
  }

  return finalizeMinBox(
    ((left - frameBox.x) / fw) * 100,
    ((top - frameBox.y) / fh) * 100,
    ((right - left) / fw) * 100,
    ((bottom - top) / fh) * 100,
  );
}

export function normalizeHotspotBounds(
  box: RectBounds,
  frameBox: RectBounds,
): NormalizedHotspotBounds {
  const fw = Math.max(1, frameBox.width);
  const fh = Math.max(1, frameBox.height);

  const rawX = ((box.x - frameBox.x) / fw) * 100;
  const rawY = ((box.y - frameBox.y) / fh) * 100;
  const rawW = (box.width / fw) * 100;
  const rawH = (box.height / fh) * 100;

  return finalizeMinBox(rawX, rawY, rawW, rawH);
}

export class FigmaDiagnosticAccumulator {
  private readonly map = new Map<
    FigmaDiagnosticCode,
    { severity: FigmaDiagnosticSeverity; count: number; message: string; frames: Set<string> }
  >();

  add(
    code: FigmaDiagnosticCode,
    severity: FigmaDiagnosticSeverity,
    message: string,
    frameLabel?: string,
    increment = 1,
  ) {
    const existing = this.map.get(code);
    if (existing) {
      existing.count += increment;
      if (frameLabel && existing.frames.size < 25) existing.frames.add(frameLabel.slice(0, 240));
      return;
    }
    const frames = new Set<string>();
    if (frameLabel) frames.add(frameLabel.slice(0, 240));
    this.map.set(code, { severity, count: increment, message, frames });
  }

  list(): FigmaImportDiagnostic[] {
    const order: Record<FigmaDiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
    return Array.from(this.map.entries())
      .map(([code, v]) => ({
        code,
        severity: v.severity,
        count: v.count,
        message: v.message,
        ...(v.frames.size > 0 ? { frames: Array.from(v.frames) } : {}),
      }))
      .sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  }
}

export function mergeFigmaDiagnostics(
  ...groups: (FigmaImportDiagnostic[] | undefined | null)[]
): FigmaImportDiagnostic[] {
  const acc = new Map<
    FigmaDiagnosticCode,
    { severity: FigmaDiagnosticSeverity; count: number; message: string; frames: Set<string> }
  >();
  for (const list of groups) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const existing = acc.get(item.code);
      if (existing) {
        existing.count += item.count;
        if (item.frames) {
          for (const f of item.frames) {
            if (existing.frames.size >= 25) break;
            existing.frames.add(f.slice(0, 240));
          }
        }
      } else {
        acc.set(item.code, {
          severity: item.severity,
          count: item.count,
          message: item.message,
          frames: new Set((item.frames ?? []).slice(0, 25).map((f) => f.slice(0, 240))),
        });
      }
    }
  }
  const order: Record<FigmaDiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
  return Array.from(acc.entries())
    .map(([code, v]) => ({
      code,
      severity: v.severity,
      count: v.count,
      message: v.message,
      ...(v.frames.size > 0 ? { frames: Array.from(v.frames) } : {}),
    }))
    .sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
}

export interface PrototypeFlowHealth {
  deadEndScreenIds: string[];
  orphanScreenIds: string[];
  overlayScreenIds?: string[];
  overlayWithoutCloseScreenIds?: string[];
  selfLoopHotspotIds?: string[];
}

export interface PrototypeFlowOptions {
  flowStartScreenIds?: string[];
}

/**
 * Detects dead-end screens (no valid outgoing hotspot, not an overlay screen that closes on
 * outside click, and not a task goal screen), orphan screens (no incoming hotspot, not first
 * screen / task start / Figma flow starting point), and self-loop hotspots.
 */
export function analyzePrototypeFlow(
  screens: { id: string }[],
  hotspots: { id?: string; screenId: string; actionType: string; targetScreenId: string | null }[],
  missions: { startUrl: string; successType: string; successValue: string }[],
  options?: PrototypeFlowOptions,
): PrototypeFlowHealth {
  if (screens.length <= 1) {
    return {
      deadEndScreenIds: [],
      orphanScreenIds: [],
      overlayScreenIds: [],
      overlayWithoutCloseScreenIds: [],
      selfLoopHotspotIds: [],
    };
  }

  const validScreenIds = new Set(screens.map((s) => s.id));
  const hotspotTargetById = new Map<string, string | null>();
  for (const h of hotspots) {
    if (h.id) hotspotTargetById.set(h.id, h.targetScreenId);
  }

  const goalScreenIds = new Set<string>();
  for (const m of missions) {
    if (m.successType === 'screen_reached' && m.successValue && validScreenIds.has(m.successValue)) {
      goalScreenIds.add(m.successValue);
    } else if (m.successType === 'hotspot_click' && m.successValue) {
      const targetId = hotspotTargetById.get(m.successValue);
      if (targetId && validScreenIds.has(targetId)) {
        goalScreenIds.add(targetId);
      }
    }
  }

  const startScreenIds = new Set<string>([screens[0].id]);
  for (const m of missions) {
    if (m.startUrl && validScreenIds.has(m.startUrl)) startScreenIds.add(m.startUrl);
  }
  for (const id of options?.flowStartScreenIds ?? []) {
    if (validScreenIds.has(id)) startScreenIds.add(id);
  }

  const incoming = new Set<string>();
  const outgoing = new Set<string>();
  const overlayScreenIds = new Set<string>();
  const selfLoopHotspotIds: string[] = [];

  for (const h of hotspots) {
    if (!validScreenIds.has(h.screenId)) continue;
    const isSelfLoop =
      (h.actionType === 'navigate' || h.actionType === 'overlay') &&
      Boolean(h.targetScreenId) &&
      h.targetScreenId === h.screenId;
    if (isSelfLoop) {
      if (h.id) selfLoopHotspotIds.push(h.id);
      continue;
    }

    const hasValidTarget = Boolean(h.targetScreenId && validScreenIds.has(h.targetScreenId));
    if (h.actionType === 'back' || h.actionType === 'close_overlay' || hasValidTarget) {
      outgoing.add(h.screenId);
    }
    if (hasValidTarget && h.targetScreenId && h.targetScreenId !== h.screenId) {
      incoming.add(h.targetScreenId);
      if (h.actionType === 'overlay') {
        overlayScreenIds.add(h.targetScreenId);
      }
    }
  }

  const overlayWithoutCloseScreenIds = screens
    .filter((s) => overlayScreenIds.has(s.id) && !outgoing.has(s.id) && !goalScreenIds.has(s.id))
    .map((s) => s.id);

  const deadEndScreenIds = screens
    .filter((s) => !outgoing.has(s.id) && !goalScreenIds.has(s.id) && !overlayScreenIds.has(s.id))
    .map((s) => s.id);

  const orphanScreenIds = screens
    .filter((s) => !incoming.has(s.id) && !startScreenIds.has(s.id))
    .map((s) => s.id);

  return {
    deadEndScreenIds,
    orphanScreenIds,
    overlayScreenIds: Array.from(overlayScreenIds),
    overlayWithoutCloseScreenIds,
    selfLoopHotspotIds,
  };
}

/**
 * Finds the shortest directed screen path from startScreenId to targetScreenId
 * via navigate/overlay hotspots. Returns null if unreachable or either screen is missing.
 */
export function findShortestScreenPath(
  screens: { id: string }[],
  hotspots: { screenId: string; actionType: string; targetScreenId: string | null }[],
  startScreenId: string,
  targetScreenId: string,
): string[] | null {
  const validScreenIds = new Set(screens.map((s) => s.id));
  if (!validScreenIds.has(startScreenId) || !validScreenIds.has(targetScreenId)) {
    return null;
  }
  if (startScreenId === targetScreenId) {
    return [startScreenId];
  }

  const adj = new Map<string, string[]>();
  for (const h of hotspots) {
    if (
      (h.actionType === 'navigate' || h.actionType === 'overlay') &&
      h.targetScreenId &&
      validScreenIds.has(h.screenId) &&
      validScreenIds.has(h.targetScreenId) &&
      h.targetScreenId !== h.screenId
    ) {
      const list = adj.get(h.screenId);
      if (list) list.push(h.targetScreenId);
      else adj.set(h.screenId, [h.targetScreenId]);
    }
  }

  const queue: string[] = [startScreenId];
  const parent = new Map<string, string | null>([[startScreenId, null]]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur) ?? [];
    for (const next of neighbors) {
      if (parent.has(next)) continue;
      parent.set(next, cur);
      if (next === targetScreenId) {
        const path: string[] = [];
        let node: string | null = next;
        while (node !== null) {
          path.push(node);
          node = parent.get(node) ?? null;
        }
        return path.reverse();
      }
      queue.push(next);
    }
  }

  return null;
}
