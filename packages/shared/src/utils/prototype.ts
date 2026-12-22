export interface ParsedFigmaUrl {
  fileKey: string;
  nodeId: string | null;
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
 * Extracts Figma fileKey and optional node-id from standard share URLs
 * (/file/:key, /design/:key, /proto/:key).
 */
export function parseFigmaUrl(rawUrl: string): ParsedFigmaUrl | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!/^(?:www\.|embed\.)?figma\.com$/i.test(parsed.hostname)) {
      return null;
    }
    const match = parsed.pathname.match(/^\/(?:file|design|proto)\/([A-Za-z0-9]+)/);
    if (!match) return null;

    const rawNode = parsed.searchParams.get('node-id');
    const nodeId = rawNode ? rawNode.replace(/-/g, ':') : null;
    return {
      fileKey: match[1],
      nodeId,
    };
  } catch {
    return null;
  }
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

  const xPct = clampPct(rawX);
  const yPct = clampPct(rawY);
  const wPct = clampPct(Math.min(100 - xPct, Math.max(0.5, rawW)));
  const hPct = clampPct(Math.min(100 - yPct, Math.max(0.5, rawH)));

  return { xPct, yPct, wPct, hPct };
}

export interface PrototypeFlowHealth {
  deadEndScreenIds: string[];
  orphanScreenIds: string[];
}

/**
 * Detects dead-end screens (no outgoing hotspot and not a task goal screen)
 * and orphan screens (no incoming hotspot and not a task start screen / first screen).
 */
export function analyzePrototypeFlow(
  screens: { id: string }[],
  hotspots: { screenId: string; actionType: string; targetScreenId: string | null }[],
  missions: { startUrl: string; successType: string; successValue: string }[],
): PrototypeFlowHealth {
  if (screens.length <= 1) {
    return { deadEndScreenIds: [], orphanScreenIds: [] };
  }

  const goalScreenIds = new Set(
    missions
      .filter((m) => m.successType === 'screen_reached' && Boolean(m.successValue))
      .map((m) => m.successValue),
  );
  const startScreenIds = new Set<string>([screens[0].id]);
  for (const m of missions) {
    if (m.startUrl) startScreenIds.add(m.startUrl);
  }

  const incoming = new Set<string>();
  const outgoing = new Set<string>();

  for (const h of hotspots) {
    if (
      h.actionType === 'back' ||
      h.actionType === 'close_overlay' ||
      Boolean(h.targetScreenId)
    ) {
      outgoing.add(h.screenId);
    }
    if (h.targetScreenId && h.targetScreenId !== h.screenId) {
      incoming.add(h.targetScreenId);
    }
  }

  const deadEndScreenIds = screens
    .filter((s) => !outgoing.has(s.id) && !goalScreenIds.has(s.id))
    .map((s) => s.id);

  const orphanScreenIds = screens
    .filter((s) => !incoming.has(s.id) && !startScreenIds.has(s.id))
    .map((s) => s.id);

  return { deadEndScreenIds, orphanScreenIds };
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
