export type DockCorner = 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right';
export type MobileDockEdge = 'bottom' | 'top';
export type SideTabEdge = 'left' | 'right';
export type FloatingDisplayMode = 'card' | 'pill' | 'edge-tab';

export interface FloatingRect {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface FloatingPoint {
  x: number;
  y: number;
}

export interface PersistedFloatingPosition {
  rx: number;
  ry: number;
}

export interface PersistedEdgeTabState {
  edge: SideTabEdge;
  ry: number;
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export const FLOATING_MARGIN = 12;
export const FLOATING_CORNER_MARGIN = 20;
export const FLOATING_EDGE_SNAP_THRESHOLD = 20;
export const FLOATING_DRAG_THRESHOLD_PX = 5;
export const FLOATING_EDGE_PEEK_THRESHOLD = 18;
export const FLOATING_EDGE_FLING_VELOCITY = 420;

export const DOCK_CORNER_ORDER: readonly DockCorner[] = [
  'bottom-right',
  'bottom-left',
  'top-left',
  'top-right',
];

export function parseDockCorner(raw: string | null | undefined): DockCorner {
  if (
    raw === 'bottom-right' ||
    raw === 'bottom-left' ||
    raw === 'top-left' ||
    raw === 'top-right'
  ) {
    return raw;
  }
  return 'bottom-right';
}

export function getNextDockCorner(current: DockCorner): DockCorner {
  const idx = DOCK_CORNER_ORDER.indexOf(current);
  return DOCK_CORNER_ORDER[(idx + 1) % DOCK_CORNER_ORDER.length];
}

export function parseMobileDockEdge(raw: string | null | undefined): MobileDockEdge {
  return raw === 'bottom' ? 'bottom' : 'top';
}

function effectiveMargins(
  panel: FloatingRect,
  viewport: ViewportSize,
  margin: number,
): { mx: number; my: number; maxX: number; maxY: number } {
  const safeW = Math.max(0, viewport.width);
  const safeH = Math.max(0, viewport.height);
  const pw = Math.max(0, panel.width);
  const ph = Math.max(0, panel.height);

  const mx = pw + margin * 2 <= safeW ? margin : Math.max(0, (safeW - pw) / 2);
  const my = ph + margin * 2 <= safeH ? margin : Math.max(0, (safeH - ph) / 2);
  const maxX = Math.max(mx, safeW - pw - mx);
  const maxY = Math.max(my, safeH - ph - my);

  return { mx, my, maxX, maxY };
}

export function clampFloatingPoint(
  point: FloatingPoint,
  panel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
): FloatingPoint {
  const { mx, my, maxX, maxY } = effectiveMargins(panel, viewport, margin);
  const x = Math.round(Math.min(maxX, Math.max(mx, point.x)));
  const y = Math.round(Math.min(maxY, Math.max(my, point.y)));
  return { x, y };
}

export function snapFloatingPointToEdges(
  point: FloatingPoint,
  panel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
  snapThreshold = FLOATING_EDGE_SNAP_THRESHOLD,
): FloatingPoint {
  const clamped = clampFloatingPoint(point, panel, viewport, margin);
  const { mx, my, maxX, maxY } = effectiveMargins(panel, viewport, margin);

  let x = clamped.x;
  if (Math.abs(x - mx) <= snapThreshold) {
    x = Math.round(mx);
  } else if (Math.abs(maxX - x) <= snapThreshold) {
    x = Math.round(maxX);
  }

  let y = clamped.y;
  if (Math.abs(y - my) <= snapThreshold) {
    y = Math.round(my);
  } else if (Math.abs(maxY - y) <= snapThreshold) {
    y = Math.round(maxY);
  }

  return { x, y };
}

export function toNormalizedPosition(
  point: FloatingPoint,
  panel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
): PersistedFloatingPosition {
  const clamped = clampFloatingPoint(point, panel, viewport, margin);
  const { mx, my, maxX, maxY } = effectiveMargins(panel, viewport, margin);
  const rangeX = maxX - mx;
  const rangeY = maxY - my;
  const rx = rangeX > 0 ? Math.min(1, Math.max(0, (clamped.x - mx) / rangeX)) : 0;
  const ry = rangeY > 0 ? Math.min(1, Math.max(0, (clamped.y - my) / rangeY)) : 0;
  return {
    rx: Math.round(rx * 10000) / 10000,
    ry: Math.round(ry * 10000) / 10000,
  };
}

export function fromNormalizedPosition(
  norm: PersistedFloatingPosition,
  panel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
): FloatingPoint {
  const { mx, my, maxX, maxY } = effectiveMargins(panel, viewport, margin);
  const rx = Math.min(1, Math.max(0, norm.rx));
  const ry = Math.min(1, Math.max(0, norm.ry));
  return clampFloatingPoint(
    {
      x: mx + rx * (maxX - mx),
      y: my + ry * (maxY - my),
    },
    panel,
    viewport,
    margin,
  );
}

export function reanchorOnResize(
  prevPos: FloatingPoint,
  prevPanel: FloatingRect,
  nextPanel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
): FloatingPoint {
  const prevCenterX = prevPos.x + prevPanel.width / 2;
  const prevCenterY = prevPos.y + prevPanel.height / 2;

  const anchorRight = prevCenterX > viewport.width / 2;
  const anchorBottom = prevCenterY > viewport.height / 2;

  const x = anchorRight ? prevPos.x + prevPanel.width - nextPanel.width : prevPos.x;
  const y = anchorBottom ? prevPos.y + prevPanel.height - nextPanel.height : prevPos.y;

  return clampFloatingPoint({ x, y }, nextPanel, viewport, margin);
}

export function parsePersistedPosition(
  raw: string | null | undefined,
): PersistedFloatingPosition | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedFloatingPosition> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      typeof parsed.rx !== 'number' ||
      !Number.isFinite(parsed.rx) ||
      typeof parsed.ry !== 'number' ||
      !Number.isFinite(parsed.ry)
    ) {
      return null;
    }
    return {
      rx: Math.min(1, Math.max(0, parsed.rx)),
      ry: Math.min(1, Math.max(0, parsed.ry)),
    };
  } catch {
    return null;
  }
}

export function formatCompactInstruction(instruction: string): string {
  return instruction
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+\.)\s+/, ''))
    .join(' ')
    .replace(/\*\*([^*\r\n]+)\*\*/g, '$1')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseEdgeTabState(raw: string | null | undefined): PersistedEdgeTabState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedEdgeTabState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.edge !== 'left' && parsed.edge !== 'right') return null;
    const ry = typeof parsed.ry === 'number' && Number.isFinite(parsed.ry) ? parsed.ry : 0.5;
    return {
      edge: parsed.edge,
      ry: Math.min(1, Math.max(0, ry)),
    };
  } catch {
    return null;
  }
}

export function projectMomentum(
  velocityPxPerSec: number,
  decelerationRate = 0.992,
  maxProjectionPx = 220,
): number {
  if (!Number.isFinite(velocityPxPerSec) || Math.abs(velocityPxPerSec) < 120) return 0;
  const raw = ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
  return Math.round(Math.max(-maxProjectionPx, Math.min(maxProjectionPx, raw)));
}

export function rubberbandOffset(
  overshoot: number,
  dimension = 160,
  constant = 0.55,
): number {
  if (!Number.isFinite(overshoot) || overshoot === 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export function detectEdgePeekIntent(
  rawX: number,
  velocityX: number,
  panel: FloatingRect,
  viewport: ViewportSize,
  margin = FLOATING_MARGIN,
): SideTabEdge | null {
  if (rawX < -FLOATING_EDGE_PEEK_THRESHOLD || (rawX <= margin + 4 && velocityX < -FLOATING_EDGE_FLING_VELOCITY)) {
    return 'left';
  }
  if (
    rawX + panel.width > viewport.width + FLOATING_EDGE_PEEK_THRESHOLD ||
    (rawX + panel.width >= viewport.width - margin - 4 && velocityX > FLOATING_EDGE_FLING_VELOCITY)
  ) {
    return 'right';
  }
  return null;
}

export function rectsOverlap(a: RectBox, b: RectBox, padding = 10): boolean {
  return !(
    a.right + padding <= b.left ||
    a.left - padding >= b.right ||
    a.bottom + padding <= b.top ||
    a.top - padding >= b.bottom
  );
}

export function computeDodgePosition(
  panelRect: RectBox,
  obstacleRect: RectBox,
  viewport: ViewportSize,
  margin = FLOATING_CORNER_MARGIN,
): { point: FloatingPoint; corner: DockCorner } | null {
  const size: FloatingRect = { width: panelRect.width, height: panelRect.height };
  const candidates: { corner: DockCorner; raw: FloatingPoint }[] = [
    {
      corner: 'bottom-right',
      raw: { x: viewport.width - size.width - margin, y: viewport.height - size.height - margin },
    },
    {
      corner: 'bottom-left',
      raw: { x: margin, y: viewport.height - size.height - margin },
    },
    {
      corner: 'top-right',
      raw: { x: viewport.width - size.width - margin, y: margin },
    },
    {
      corner: 'top-left',
      raw: { x: margin, y: margin },
    },
  ];

  const curCx = panelRect.left + panelRect.width / 2;
  const curCy = panelRect.top + panelRect.height / 2;

  let best: { point: FloatingPoint; corner: DockCorner; dist: number } | null = null;

  for (const cand of candidates) {
    const pt = clampFloatingPoint(cand.raw, size, viewport, margin);
    const box: RectBox = {
      left: pt.x,
      top: pt.y,
      right: pt.x + size.width,
      bottom: pt.y + size.height,
      width: size.width,
      height: size.height,
    };
    if (rectsOverlap(box, obstacleRect, 12)) continue;
    const cx = pt.x + size.width / 2;
    const cy = pt.y + size.height / 2;
    const dist = Math.hypot(cx - curCx, cy - curCy);
    if (!best || dist < best.dist) {
      best = { point: pt, corner: cand.corner, dist };
    }
  }

  return best ? { point: best.point, corner: best.corner } : null;
}
