import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  FigmaDiagnosticAccumulator,
  clipHotspotBounds,
  isAllowedFigmaImageUrl,
  mapFigmaOverlayPosition,
  mergeFigmaDiagnostics,
  parseFigmaUrl,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type FigmaImportPlan,
  type FigmaPageFramesResult,
  type FigmaPlanFrame,
  type FigmaPlanHotspot,
  type FigmaPlanPage,
  type PrototypeActionType,
  type PrototypeOverlayPosition,
  type PrototypeScrollDirection,
  type PrototypeTransitionType,
} from '@utest/shared';
import { db } from '../db/index.js';
import { prototypeScreens, studies } from '../db/schema.js';
import type { ApiErrorCode } from '../utils/api-error.js';
import { compressScreenImage } from '../utils/compress-image.js';
import {
  collectUnresolvedTargetDiagnostics,
  relinkPrototypeHotspots,
  savePrototypeHotspots,
} from './prototype-sync.js';

export class FigmaImportError extends Error {
  code: ApiErrorCode;
  status: ContentfulStatusCode;

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface FigmaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FigmaAction {
  type?: string;
  destinationId?: string | null;
  navigation?: string;
  transition?: {
    type?: string;
    direction?: string;
  } | null;
}

export interface FigmaInteraction {
  trigger?: { type?: string } | null;
  actions?: FigmaAction[];
}

export interface FigmaNode {
  id: string;
  name?: string;
  type?: string;
  visible?: boolean;
  componentId?: string;
  overlayPositionType?: string;
  absoluteBoundingBox?: FigmaBox | null;
  overflowDirection?: string;
  transitionNodeID?: string | null;
  children?: FigmaNode[];
  interactions?: FigmaInteraction[];
}

export interface FigmaPageNode extends FigmaNode {
  flowStartingPoints?: { nodeId: string; name?: string }[];
  prototypeStartNodeID?: string | null;
}

interface FigmaFileResponse {
  name?: string;
  document?: {
    children?: FigmaPageNode[];
  };
}

interface FigmaNodesResponse {
  name?: string;
  nodes?: Record<string, { document?: FigmaPageNode } | null>;
}

interface IndexedPageNode {
  name: string;
  type: string;
  visible: boolean;
  isTopLevelScreen: boolean;
  overlayPositionType?: string;
}

const LEGACY_FRAME_LIMIT = 40;
const MAX_SECTION_DEPTH = 5;
const PAGE_TREE_CACHE_TTL_MS = 90_000;
const PAGE_TREE_CACHE_MAX = 8;

const pageTreeCache = new Map<string, { expiresAt: number; doc: FigmaPageNode }>();

function hashTokenForCache(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function getCachedPageTree(key: string): FigmaPageNode | null {
  const entry = pageTreeCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    pageTreeCache.delete(key);
    return null;
  }
  return entry.doc;
}

function setCachedPageTree(key: string, doc: FigmaPageNode) {
  if (pageTreeCache.size >= PAGE_TREE_CACHE_MAX) {
    const oldest = pageTreeCache.keys().next().value;
    if (oldest !== undefined) pageTreeCache.delete(oldest);
  }
  pageTreeCache.set(key, { expiresAt: Date.now() + PAGE_TREE_CACHE_TTL_MS, doc });
}

function mapTransition(type?: string, direction?: string): PrototypeTransitionType {
  if (!type || type === 'INSTANT') return 'instant';
  if (type === 'DISSOLVE' || type === 'SMART_ANIMATE') return 'dissolve';
  if (type === 'MOVE_IN' || type === 'PUSH' || type === 'SLIDE_IN') {
    if (direction === 'RIGHT') return 'slide_right';
    if (direction === 'TOP') return 'slide_down';
    if (direction === 'BOTTOM') return 'slide_up';
    return 'slide_left';
  }
  return 'dissolve';
}

function hasPositiveBounds(n: FigmaNode): n is FigmaNode & { absoluteBoundingBox: FigmaBox } {
  return Boolean(
    n.visible !== false &&
      n.absoluteBoundingBox &&
      n.absoluteBoundingBox.width > 0 &&
      n.absoluteBoundingBox.height > 0,
  );
}

/**
 * Collects screen-level FRAME/COMPONENT nodes directly on a page or inside nested SECTIONs
 * (up to depth 5, matching the Figma plugin). Records skipped GROUP containers holding frames.
 */
export function collectPageFrames(
  page: FigmaNode,
  diag?: FigmaDiagnosticAccumulator,
  depth = 0,
): (FigmaNode & { absoluteBoundingBox: FigmaBox })[] {
  const out: (FigmaNode & { absoluteBoundingBox: FigmaBox })[] = [];
  if (depth > MAX_SECTION_DEPTH) return out;
  for (const child of page.children ?? []) {
    if (child.visible === false) continue;
    if ((child.type === 'FRAME' || child.type === 'COMPONENT') && hasPositiveBounds(child)) {
      out.push(child);
    } else if (child.type === 'SECTION') {
      out.push(...collectPageFrames(child, diag, depth + 1));
    } else if (child.type === 'GROUP' && Array.isArray(child.children)) {
      const hasInnerFrames = child.children.some(
        (c) => c.visible !== false && (c.type === 'FRAME' || c.type === 'COMPONENT'),
      );
      if (hasInnerFrames && diag) {
        diag.add(
          'nested_container_skipped',
          'info',
          'Ada frame di dalam GROUP tingkat halaman yang tidak ikut diimpor. Keluarkan frame dari GROUP (atau pakai SECTION) jika itu adalah screen prototype.',
          child.name || 'GROUP',
        );
      }
    }
  }
  return out;
}

function indexPageTree(
  node: FigmaNode,
  topLevelIds: Set<string>,
  nodeIndex: Map<string, IndexedPageNode>,
  componentInteractions: Map<string, FigmaInteraction[]>,
) {
  nodeIndex.set(node.id, {
    name: node.name || node.type || 'Layer',
    type: node.type || 'NODE',
    visible: node.visible !== false,
    isTopLevelScreen: topLevelIds.has(node.id),
    overlayPositionType: node.overlayPositionType,
  });
  if (node.type === 'COMPONENT' && Array.isArray(node.interactions) && node.interactions.length > 0) {
    componentInteractions.set(node.id, node.interactions);
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      indexPageTree(child, topLevelIds, nodeIndex, componentInteractions);
    }
  }
}

interface CandidateAction {
  priority: number;
  actionType: PrototypeActionType;
  targetFigmaNodeId: string | null;
  transitionType: PrototypeTransitionType;
  wasSwap: boolean;
}

export function pickBestActionFromInteractions(
  interactions: FigmaInteraction[],
  frameLabel: string,
  nodeLabel: string,
  diag?: FigmaDiagnosticAccumulator,
): CandidateAction | null {
  const candidates: CandidateAction[] = [];
  let sawUnsupportedTrigger = false;
  let unsupportedTriggerName = '';

  for (const inter of interactions) {
    const triggerType = inter.trigger?.type;
    if (triggerType && triggerType !== 'ON_CLICK' && triggerType !== 'ON_PRESS') {
      sawUnsupportedTrigger = true;
      unsupportedTriggerName = triggerType;
      continue;
    }

    const actions = Array.isArray(inter.actions) ? inter.actions : [];
    for (const action of actions) {
      if (!action) continue;

      if (action.type === 'CONDITIONAL') {
        diag?.add(
          'conditional_action',
          'warning',
          'Beberapa tombol memakai Conditional (Figma Variables) yang tidak dapat dijalankan di UTest. Buat aksi langsung Navigate to / Open overlay atau atur target di Kanvas.',
          `${frameLabel}: ${nodeLabel}`,
        );
        continue;
      }

      if (action.navigation === 'NAVIGATE') {
        if (!action.destinationId) {
          diag?.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 5,
          actionType: 'navigate',
          targetFigmaNodeId: action.destinationId,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: false,
        });
      } else if (action.navigation === 'OVERLAY') {
        if (!action.destinationId) {
          diag?.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 4,
          actionType: 'overlay',
          targetFigmaNodeId: action.destinationId,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: false,
        });
      } else if (action.navigation === 'SWAP') {
        if (!action.destinationId) {
          diag?.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 3,
          actionType: 'overlay',
          targetFigmaNodeId: action.destinationId,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: true,
        });
      } else if (action.navigation === 'BACK' || action.type === 'BACK') {
        candidates.push({
          priority: 2,
          actionType: 'back',
          targetFigmaNodeId: null,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: false,
        });
      } else if (action.navigation === 'CLOSE' || action.type === 'CLOSE') {
        candidates.push({
          priority: 1,
          actionType: 'close_overlay',
          targetFigmaNodeId: null,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: false,
        });
      } else if (
        action.type === 'NODE' &&
        action.destinationId &&
        action.navigation !== 'SCROLL_TO' &&
        action.navigation !== 'CHANGE_TO'
      ) {
        candidates.push({
          priority: 5,
          actionType: 'navigate',
          targetFigmaNodeId: action.destinationId,
          transitionType: mapTransition(action.transition?.type, action.transition?.direction),
          wasSwap: false,
        });
      } else if (
        action.type === 'URL' ||
        action.navigation === 'SCROLL_TO' ||
        action.navigation === 'CHANGE_TO'
      ) {
        // Recorded below only if node has no valid navigation action
      }
    }
  }

  if (candidates.length === 0) {
    if (sawUnsupportedTrigger) {
      diag?.add(
        'trigger_unsupported',
        'warning',
        `Interaksi non-klik (mis. ${unsupportedTriggerName}) dilewati karena UTest berbasis klik. Ubah trigger ke On click di Figma atau gambar hotspot manual di Kanvas.`,
        `${frameLabel}: ${nodeLabel}`,
      );
    } else {
      const hasLocalOnly = interactions.some(
        (inter) =>
          (!inter.trigger?.type ||
            inter.trigger.type === 'ON_CLICK' ||
            inter.trigger.type === 'ON_PRESS') &&
          (inter.actions ?? []).some(
            (a) =>
              a?.type === 'URL' ||
              a?.navigation === 'SCROLL_TO' ||
              a?.navigation === 'CHANGE_TO',
          ),
      );
      if (hasLocalOnly) {
        diag?.add(
          'action_unsupported',
          'info',
          'Aksi lokal (Change to / Scroll to / Open link) tidak dikonversi jadi perpindahan screen.',
          `${frameLabel}: ${nodeLabel}`,
        );
      }
    }
    return null;
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const best = candidates[0];
  if (candidates.length > 1) {
    diag?.add(
      'multi_action_prioritized',
      'info',
      'Beberapa tombol memiliki lebih dari 1 aksi navigasi (mis. Close + Navigate); UTest memprioritaskan Navigate/Overlay.',
      `${frameLabel}: ${nodeLabel}`,
    );
  }
  if (best.wasSwap) {
    diag?.add(
      'swap_overlay_mapped',
      'info',
      'Aksi Swap overlay dipetakan sebagai Overlay agar menimpa layar dasar dengan benar. Verifikasi di tab Uji Live.',
      `${frameLabel}: ${nodeLabel}`,
    );
  }
  return best;
}

export function collectHotspotsFromNode(
  node: FigmaNode,
  screenFigmaNodeId: string,
  frameBox: FigmaBox,
  out: FigmaPlanHotspot[],
  ctx?: {
    frameLabel?: string;
    diag?: FigmaDiagnosticAccumulator;
    nodeIndex?: Map<string, IndexedPageNode>;
    componentInteractions?: Map<string, FigmaInteraction[]>;
  },
) {
  if (node.visible === false) return;

  const frameLabel = ctx?.frameLabel || node.name || 'Screen';
  const nodeLabel = (node.name || 'Hotspot').slice(0, 160);
  const diag = ctx?.diag;
  const nodeIndex = ctx?.nodeIndex;
  const isRoot = node.id === screenFigmaNodeId;

  const ownInteractions = Array.isArray(node.interactions) ? node.interactions : [];
  const inheritedInteractions =
    ownInteractions.length === 0 && node.type === 'INSTANCE' && node.componentId
      ? (ctx?.componentInteractions?.get(node.componentId) ?? [])
      : [];
  const effectiveInteractions =
    ownInteractions.length > 0 ? ownInteractions : inheritedInteractions;
  const hasModernInteractions = effectiveInteractions.length > 0;

  const box = node.absoluteBoundingBox;
  if (box && box.width > 0 && box.height > 0) {
    let addedFromInteractions = false;
    if (hasModernInteractions) {
      const best = pickBestActionFromInteractions(
        effectiveInteractions,
        frameLabel,
        nodeLabel,
        diag,
      );
      if (best) {
        const bounds = isRoot
          ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
          : clipHotspotBounds(box, frameBox);
        if (!bounds) {
          diag?.add(
            'off_frame_hotspot',
            'warning',
            'Ada hotspot yang berada di luar batas frame (mis. carousel horizontal atau layer ter-clip) sehingga dilewati agar impor tidak gagal.',
            `${frameLabel}: ${nodeLabel}`,
          );
        } else {
          const targetInfo = best.targetFigmaNodeId ? nodeIndex?.get(best.targetFigmaNodeId) : undefined;
          if (best.targetFigmaNodeId && nodeIndex && targetInfo && !targetInfo.isTopLevelScreen) {
            diag?.add(
              'target_not_imported',
              'warning',
              targetInfo.visible
                ? 'Target hotspot bukan frame screen top-level (mis. sub-frame, GROUP, atau varian COMPONENT_SET). Jadikan frame top-level di Figma agar dapat dituju.'
                : 'Target hotspot mengarah ke frame yang disembunyikan (hidden) di Figma sehingga tidak ikut diimpor.',
              `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
            );
          }

          const overlayPosition: PrototypeOverlayPosition =
            best.actionType === 'overlay'
              ? mapFigmaOverlayPosition(targetInfo?.overlayPositionType)
              : 'center';

          out.push({
            screenFigmaNodeId: sanitizeFigmaNodeId(screenFigmaNodeId),
            figmaNodeId: sanitizeFigmaNodeId(node.id),
            label: nodeLabel,
            ...bounds,
            actionType: best.actionType,
            targetFigmaNodeId: best.targetFigmaNodeId
              ? sanitizeFigmaNodeId(best.targetFigmaNodeId)
              : null,
            transitionType: best.transitionType,
            overlayPosition,
          });
          addedFromInteractions = true;

          if (isRoot) {
            diag?.add(
              'root_frame_hotspot',
              'info',
              'Interaksi klik pada root frame (mis. splash/intro tap-anywhere) diimpor sebagai hotspot layar penuh di belakang tombol anak.',
              frameLabel,
            );
          }
        }
      }
    }

    // Only use legacy transitionNodeID when modern interactions[] is absent; otherwise
    // CHANGE_TO / SCROLL_TO / non-click nodes get misread as broken navigate hotspots.
    if (!addedFromInteractions && !hasModernInteractions && node.transitionNodeID) {
      const bounds = isRoot
        ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
        : clipHotspotBounds(box, frameBox);
      if (!bounds) {
        diag?.add(
          'off_frame_hotspot',
          'warning',
          'Ada hotspot yang berada di luar batas frame (mis. carousel horizontal atau layer ter-clip) sehingga dilewati agar impor tidak gagal.',
          `${frameLabel}: ${nodeLabel}`,
        );
      } else {
        out.push({
          screenFigmaNodeId: sanitizeFigmaNodeId(screenFigmaNodeId),
          figmaNodeId: sanitizeFigmaNodeId(node.id),
          label: nodeLabel,
          ...bounds,
          actionType: 'navigate',
          targetFigmaNodeId: sanitizeFigmaNodeId(node.transitionNodeID),
          transitionType: 'instant',
          overlayPosition: 'center',
        });
        if (isRoot) {
          diag?.add(
            'root_frame_hotspot',
            'info',
            'Interaksi klik pada root frame (mis. splash/intro tap-anywhere) diimpor sebagai hotspot layar penuh di belakang tombol anak.',
            frameLabel,
          );
        }
      }
    }
  }

  // Always recurse AFTER pushing parent/root hotspot so child buttons render on top
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectHotspotsFromNode(child, screenFigmaNodeId, frameBox, out, {
        frameLabel,
        diag,
        nodeIndex,
        componentInteractions: ctx?.componentInteractions,
      });
    }
  }
}

async function fetchFigmaJson<T>(url: string, token: string, attempt = 0): Promise<T> {
  const res = await fetch(url, {
    headers: { 'X-Figma-Token': token },
  });
  if (res.status === 429) {
    const tier = res.headers.get('X-Figma-Plan-Tier') || '';
    const retryAfterSec = Number(res.headers.get('Retry-After'));
    if (
      attempt === 0 &&
      tier.toLowerCase() !== 'starter' &&
      Number.isFinite(retryAfterSec) &&
      retryAfterSec >= 1 &&
      retryAfterSec <= 10
    ) {
      await new Promise((resolve) => setTimeout(resolve, retryAfterSec * 1000));
      return fetchFigmaJson<T>(url, token, 1);
    }
    throw new FigmaImportError(
      429,
      'FIGMA_RATE_LIMIT',
      `Figma API membatasi permintaan (429${tier ? `, plan ${tier}` : ''}). Akun Starter dibatasi ~6 request/bulan; gunakan tab Plugin Figma yang gratis dan tanpa batas.`,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new FigmaImportError(
      401,
      'UNAUTHORIZED',
      'Token Figma tidak valid atau tidak memiliki akses baca ke file ini.',
    );
  }
  if (res.status === 404) {
    throw new FigmaImportError(404, 'NOT_FOUND', 'File Figma tidak ditemukan.');
  }
  if (!res.ok) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      `Figma API gagal merespons (${res.status}).`,
    );
  }
  return (await res.json()) as T;
}

function normalizeImageMimeType(contentType: string | null): string {
  const lower = (contentType || '').toLowerCase();
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'image/jpeg';
  if (lower.includes('image/webp')) return 'image/webp';
  return 'image/png';
}

type ImageFetchResult =
  | { ok: true; buf: Buffer; mimeType: string }
  | { ok: false; reason: string };

async function fetchAllowedFigmaImage(url: string): Promise<ImageFetchResult> {
  let currentUrl = url;
  for (let hop = 0; hop < 3; hop++) {
    if (!isAllowedFigmaImageUrl(currentUrl)) {
      throw new FigmaImportError(400, 'VALIDATION_ERROR', 'URL gambar Figma tidak diizinkan.');
    }
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      const msg = err instanceof Error && err.name === 'TimeoutError' ? 'timeout (>20 dtk)' : 'gagal jaringan';
      return { ok: false, reason: msg };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { ok: false, reason: 'redirect kosong' };
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return { ok: false, reason: 'file kosong' };
    if (buf.length > 4 * 1024 * 1024) {
      return { ok: false, reason: `ukuran ${(buf.length / (1024 * 1024)).toFixed(1)} MB (> 4 MB)` };
    }
    return {
      ok: true,
      buf,
      mimeType: normalizeImageMimeType(res.headers.get('content-type')),
    };
  }
  return { ok: false, reason: 'terlalu banyak redirect' };
}

function sortFrames(
  frames: (FigmaNode & { absoluteBoundingBox: FigmaBox })[],
  startIds: Set<string>,
  primaryStartId: string | null,
) {
  return frames.slice().sort((a, b) => {
    if (primaryStartId) {
      if (a.id === primaryStartId && b.id !== primaryStartId) return -1;
      if (b.id === primaryStartId && a.id !== primaryStartId) return 1;
    }
    const aStart = startIds.has(a.id) ? 0 : 1;
    const bStart = startIds.has(b.id) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    const ax = a.absoluteBoundingBox.x;
    const bx = b.absoluteBoundingBox.x;
    const ay = a.absoluteBoundingBox.y;
    const by = b.absoluteBoundingBox.y;
    return Math.abs(ay - by) < 120 ? ax - bx : ay - by;
  });
}

export function mapPageNodeToFrames(
  pageNode: FigmaPageNode,
  preferredNodeId: string | null,
): {
  frames: FigmaPlanFrame[];
  flowStartFigmaNodeIds: string[];
  diagnostics: FigmaImportDiagnostic[];
} {
  const diag = new FigmaDiagnosticAccumulator();
  const rawFrames = collectPageFrames(pageNode, diag);
  if (rawFrames.length === 0) {
    return { frames: [], flowStartFigmaNodeIds: [], diagnostics: diag.list() };
  }

  const flowStartIds = new Set<string>(
    (pageNode.flowStartingPoints ?? []).map((f) => f.nodeId).filter(Boolean),
  );
  if (pageNode.prototypeStartNodeID) flowStartIds.add(pageNode.prototypeStartNodeID);

  const primaryStartId =
    (preferredNodeId && rawFrames.some((f) => f.id === preferredNodeId) ? preferredNodeId : null) ||
    pageNode.flowStartingPoints?.[0]?.nodeId ||
    pageNode.prototypeStartNodeID ||
    rawFrames[0].id;

  const sortedFrames = sortFrames(rawFrames, flowStartIds, primaryStartId);
  const frames = sortedFrames.map((f, idx) => {
    const scrollDirection: PrototypeScrollDirection =
      f.overflowDirection === 'VERTICAL_SCROLLING' ||
      f.overflowDirection === 'HORIZONTAL_AND_VERTICAL_SCROLLING'
        ? 'vertical'
        : 'none';
    const rawW = Math.round(f.absoluteBoundingBox.width);
    const rawH = Math.round(f.absoluteBoundingBox.height);
    const width = Math.max(1, Math.min(4096, rawW));
    const height = Math.max(1, Math.min(16000, rawH));
    if (width !== rawW || height !== rawH) {
      diag.add(
        'dimension_clamped',
        'info',
        'Dimensi frame melebihi batas (lebar 4096px / tinggi 16000px) dan disesuaikan otomatis.',
        `${f.name || `Screen ${idx + 1}`} (${rawW}×${rawH})`,
      );
    }
    return {
      figmaNodeId: sanitizeFigmaNodeId(f.id),
      name: (f.name || `Screen ${idx + 1}`).slice(0, 200),
      width,
      height,
      scrollDirection,
    };
  });

  return {
    frames,
    flowStartFigmaNodeIds: Array.from(flowStartIds).map((id) => sanitizeFigmaNodeId(id)),
    diagnostics: diag.list(),
  };
}

/**
 * Figma GET /v1/files/:key?ids=X always returns all top-level canvas pages;
 * only the page containing nodeId (and its ancestor chain) has non-empty children.
 */
export function resolvePageIdFromScopedDoc(
  pages: { id: string }[],
  scopedDoc: { children?: FigmaPageNode[] } | undefined,
  nodeId: string,
): string | null {
  const validIds = new Set(pages.map((p) => p.id));
  const canvases = scopedDoc?.children ?? [];
  const containsNode = (n: FigmaNode): boolean => {
    if (n.id === nodeId) return true;
    return Array.isArray(n.children) && n.children.some(containsNode);
  };
  for (const canvas of canvases) {
    if (validIds.has(canvas.id) && containsNode(canvas)) {
      return canvas.id;
    }
  }
  const nonEmpty = canvases.find(
    (c) => validIds.has(c.id) && Array.isArray(c.children) && c.children.length > 0,
  );
  return nonEmpty?.id ?? null;
}

export async function fetchFigmaPageFrames(params: {
  fileKey: string;
  accessToken: string;
  pageId: string;
  preferredNodeId?: string | null;
}): Promise<FigmaPageFramesResult> {
  // depth=6 handles frames inside nested SECTIONs (depth 1 page -> up to depth 5 sections)
  const res = await fetchFigmaJson<FigmaNodesResponse>(
    `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${encodeURIComponent(params.pageId)}&depth=6`,
    params.accessToken,
  );
  const pageNode =
    res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document;
  if (!pageNode) {
    throw new FigmaImportError(404, 'NOT_FOUND', 'Halaman Figma tidak ditemukan.');
  }

  const mapped = mapPageNodeToFrames(pageNode, params.preferredNodeId ?? null);
  return {
    pageId: params.pageId,
    frames: mapped.frames,
    flowStartFigmaNodeIds: mapped.flowStartFigmaNodeIds,
    diagnostics: mapped.diagnostics,
  };
}

export async function buildFigmaImportPlan(params: {
  figmaUrl: string;
  accessToken: string;
}): Promise<FigmaImportPlan> {
  const parsedUrl = parseFigmaUrl(params.figmaUrl);
  if (!parsedUrl) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'URL Figma tidak valid. Gunakan link file/design/proto dari figma.com.',
    );
  }

  // Phase 1: shallow depth=1 file fetch to index pages without downloading the full layer tree
  const fileData = await fetchFigmaJson<FigmaFileResponse>(
    `https://api.figma.com/v1/files/${parsedUrl.fileKey}?depth=1`,
    params.accessToken,
  );

  const rawPages = fileData.document?.children ?? [];
  if (rawPages.length === 0) {
    throw new FigmaImportError(400, 'VALIDATION_ERROR', 'File Figma tidak memiliki halaman.');
  }

  const pages: FigmaPlanPage[] = rawPages.map((p) => ({
    id: p.id,
    name: (p.name || 'Page').slice(0, 160),
  }));

  let defaultPageId = pages[0].id;
  if (parsedUrl.nodeId) {
    const directPage = pages.find((p) => p.id === parsedUrl.nodeId);
    if (directPage) {
      defaultPageId = directPage.id;
    } else {
      try {
        // Omit depth so the ancestor chain back to the owning canvas stays populated
        const scoped = await fetchFigmaJson<FigmaFileResponse>(
          `https://api.figma.com/v1/files/${parsedUrl.fileKey}?ids=${encodeURIComponent(parsedUrl.nodeId)}`,
          params.accessToken,
        );
        const ownerPageId = resolvePageIdFromScopedDoc(pages, scoped.document, parsedUrl.nodeId);
        if (ownerPageId) defaultPageId = ownerPageId;
      } catch {
        // Fallback to first page if scoped node lookup fails
      }
    }
  }

  // Phase 2: fetch frames for the active page
  const initialRes = await fetchFigmaPageFrames({
    fileKey: parsedUrl.fileKey,
    accessToken: params.accessToken,
    pageId: defaultPageId,
    preferredNodeId: parsedUrl.nodeId,
  });

  let initialPageFrames = initialRes.frames;
  let flowStartFigmaNodeIds = initialRes.flowStartFigmaNodeIds ?? [];
  let diagnostics = initialRes.diagnostics ?? [];

  if (initialPageFrames.length === 0 && !parsedUrl.nodeId && pages.length > 1) {
    const maxScan = Math.min(pages.length, 5);
    for (let i = 1; i < maxScan; i++) {
      const candidateRes = await fetchFigmaPageFrames({
        fileKey: parsedUrl.fileKey,
        accessToken: params.accessToken,
        pageId: pages[i].id,
        preferredNodeId: null,
      });
      if (candidateRes.frames.length > 0) {
        defaultPageId = pages[i].id;
        initialPageFrames = candidateRes.frames;
        flowStartFigmaNodeIds = candidateRes.flowStartFigmaNodeIds ?? [];
        diagnostics = candidateRes.diagnostics ?? [];
        break;
      }
    }
  }

  return {
    fileKey: parsedUrl.fileKey,
    fileName: fileData.name ?? null,
    defaultPageId,
    pages,
    initialPageFrames,
    flowStartFigmaNodeIds,
    diagnostics,
  };
}

function collectSelectedFramesFromTree(
  node: FigmaNode,
  wantedIds: Set<string>,
  out: (FigmaNode & { absoluteBoundingBox: FigmaBox })[],
  depth = 0,
) {
  if (depth > 6 || node.visible === false) return;
  if (wantedIds.has(sanitizeFigmaNodeId(node.id)) && hasPositiveBounds(node)) {
    out.push(node);
    return;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectSelectedFramesFromTree(child, wantedIds, out, depth + 1);
    }
  }
}

export async function extractFigmaHotspotsChunk(params: {
  fileKey: string;
  accessToken: string;
  pageId?: string;
  nodeIds: string[];
}): Promise<{
  hotspots: FigmaPlanHotspot[];
  overlayTargetIds: string[];
  flowStartFigmaNodeIds: string[];
  diagnostics: FigmaImportDiagnostic[];
}> {
  const diag = new FigmaDiagnosticAccumulator();
  const wantedSet = new Set(params.nodeIds.map((id) => sanitizeFigmaNodeId(id)));
  const hotspots: FigmaPlanHotspot[] = [];
  let flowStartFigmaNodeIds: string[] = [];

  if (params.pageId) {
    const cacheKey = `${params.fileKey}:${params.pageId}:${hashTokenForCache(params.accessToken)}`;
    let pageDoc = getCachedPageTree(cacheKey);
    if (!pageDoc) {
      // Figma REST API nulls out action.destinationId for targets outside the requested
      // /nodes?ids= subtree. Fetching & caching the full page preserves cross-screen links
      // without re-downloading the page JSON on every 200-frame chunk.
      const res = await fetchFigmaJson<FigmaNodesResponse>(
        `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${encodeURIComponent(params.pageId)}`,
        params.accessToken,
      );
      pageDoc =
        res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document ?? null;
      if (pageDoc) setCachedPageTree(cacheKey, pageDoc);
    }

    if (pageDoc) {
      const flowIds = new Set<string>(
        (pageDoc.flowStartingPoints ?? []).map((f) => f.nodeId).filter(Boolean),
      );
      if (pageDoc.prototypeStartNodeID) flowIds.add(pageDoc.prototypeStartNodeID);
      flowStartFigmaNodeIds = Array.from(flowIds).map((id) => sanitizeFigmaNodeId(id));

      const topLevelIds = new Set(collectPageFrames(pageDoc).map((f) => f.id));
      const nodeIndex = new Map<string, IndexedPageNode>();
      const componentInteractions = new Map<string, FigmaInteraction[]>();
      indexPageTree(pageDoc, topLevelIds, nodeIndex, componentInteractions);

      const targetFrames: (FigmaNode & { absoluteBoundingBox: FigmaBox })[] = [];
      collectSelectedFramesFromTree(pageDoc, wantedSet, targetFrames);
      for (const frame of targetFrames) {
        collectHotspotsFromNode(frame, frame.id, frame.absoluteBoundingBox, hotspots, {
          frameLabel: frame.name || 'Screen',
          diag,
          nodeIndex,
          componentInteractions,
        });
      }
    }
  } else {
    const idsParam = params.nodeIds.map((id) => encodeURIComponent(id)).join(',');
    const res = await fetchFigmaJson<FigmaNodesResponse>(
      `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${idsParam}`,
      params.accessToken,
    );
    for (const entry of Object.values(res.nodes ?? {})) {
      const doc = entry?.document;
      if (!doc || !hasPositiveBounds(doc)) continue;
      collectHotspotsFromNode(doc, doc.id, doc.absoluteBoundingBox, hotspots, {
        frameLabel: doc.name || 'Screen',
        diag,
      });
    }
  }

  const overlaySet = new Set<string>();
  for (const h of hotspots) {
    if (h.actionType === 'overlay' && h.targetFigmaNodeId) {
      overlaySet.add(h.targetFigmaNodeId);
    }
  }

  return {
    hotspots,
    overlayTargetIds: Array.from(overlaySet),
    flowStartFigmaNodeIds,
    diagnostics: diag.list(),
  };
}

export async function fetchFigmaRenderUrls(params: {
  fileKey: string;
  accessToken: string;
  nodeIds: string[];
  format: 'jpg' | 'png';
  scale: number;
}): Promise<{
  images: Record<string, string>;
  failedRenderIds: string[];
  diagnostics: FigmaImportDiagnostic[];
}> {
  const idsParam = params.nodeIds.map((id) => encodeURIComponent(id)).join(',');
  const imgRes = await fetchFigmaJson<{ images?: Record<string, string | null> }>(
    `https://api.figma.com/v1/images/${params.fileKey}?ids=${idsParam}&format=${params.format}&scale=${params.scale}`,
    params.accessToken,
  );

  const images: Record<string, string> = {};
  const failedRenderIds: string[] = [];
  const rawMap = imgRes.images ?? {};

  for (const nodeId of params.nodeIds) {
    const rawUrl = rawMap[nodeId];
    if (typeof rawUrl === 'string' && isAllowedFigmaImageUrl(rawUrl)) {
      images[nodeId] = rawUrl;
    } else {
      failedRenderIds.push(nodeId);
    }
  }

  const diagnostics: FigmaImportDiagnostic[] =
    failedRenderIds.length > 0
      ? [
          {
            code: 'render_null',
            severity: 'error',
            count: failedRenderIds.length,
            message:
              'Figma gagal merender sebagian frame (kemungkinan > 32 MP, vektor/font bermasalah, atau timeout di sisi Figma). Perkecil frame atau gunakan Plugin Figma.',
            frames: failedRenderIds.slice(0, 25),
          },
        ]
      : [];

  return { images, failedRenderIds, diagnostics };
}

export async function initFigmaImport(params: {
  studyId: string;
  replaceExisting: boolean;
  syncMode?: 'replace' | 'merge';
  figmaFileKey: string;
  figmaFileName: string | null;
  flowStartFigmaNodeIds?: string[];
}) {
  if (params.syncMode !== 'merge' && params.replaceExisting) {
    await db.delete(prototypeScreens).where(eq(prototypeScreens.studyId, params.studyId));
  }

  const [currentStudy] = await db
    .select({ prototypeConfig: studies.prototypeConfig })
    .from(studies)
    .where(eq(studies.id, params.studyId));

  await db
    .update(studies)
    .set({
      prototypeConfig: {
        viewportPreset: currentStudy?.prototypeConfig?.viewportPreset ?? 'auto',
        figmaFileKey: params.figmaFileKey,
        figmaFileName: params.figmaFileName ?? currentStudy?.prototypeConfig?.figmaFileName ?? null,
        lastSyncedAt: currentStudy?.prototypeConfig?.lastSyncedAt ?? null,
        flowStartFigmaNodeIds:
          params.flowStartFigmaNodeIds ??
          currentStudy?.prototypeConfig?.flowStartFigmaNodeIds ??
          [],
        lastImportDiagnostics: currentStudy?.prototypeConfig?.lastImportDiagnostics ?? [],
      },
      updatedAt: new Date(),
    })
    .where(eq(studies.id, params.studyId));
}

export async function importFigmaScreenBatch(params: {
  studyId: string;
  syncMode?: 'replace' | 'merge';
  frames: {
    figmaNodeId: string;
    name: string;
    orderIndex: number;
    width: number;
    height: number;
    scrollDirection: PrototypeScrollDirection;
    imageUrl: string;
  }[];
}): Promise<{
  importedCount: number;
  failedNodeIds: string[];
  failedFrameNames: string[];
  diagnostics: FigmaImportDiagnostic[];
}> {
  const downloaded = await Promise.all(
    params.frames.map(async (frame) => {
      try {
        const result = await fetchAllowedFigmaImage(frame.imageUrl);
        return { frame, result };
      } catch (err) {
        if (err instanceof FigmaImportError) throw err;
        return { frame, result: { ok: false as const, reason: 'gagal unduh' } };
      }
    }),
  );

  // Always deduplicate by figmaNodeId so batch retries never create duplicate screens
  const okNodeIds = downloaded
    .filter((d) => d.result.ok)
    .map((d) => sanitizeFigmaNodeId(d.frame.figmaNodeId));

  const existingByNodeId = new Map<string, { id: string; orderIndex: number }>();
  if (okNodeIds.length > 0) {
    const existing = await db
      .select({
        id: prototypeScreens.id,
        figmaNodeId: prototypeScreens.figmaNodeId,
        orderIndex: prototypeScreens.orderIndex,
      })
      .from(prototypeScreens)
      .where(
        and(
          eq(prototypeScreens.studyId, params.studyId),
          inArray(prototypeScreens.figmaNodeId, okNodeIds),
        ),
      );
    for (const row of existing) {
      if (row.figmaNodeId && !existingByNodeId.has(row.figmaNodeId)) {
        existingByNodeId.set(row.figmaNodeId, { id: row.id, orderIndex: row.orderIndex });
      }
    }
  }

  let nextMergeOrder = 0;
  if (params.syncMode === 'merge') {
    const [maxRow] = await db
      .select({ maxOrder: sql<number>`COALESCE(MAX(${prototypeScreens.orderIndex}), 0)::int` })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, params.studyId));
    nextMergeOrder = Number(maxRow?.maxOrder ?? 0);
  }

  const rows: (typeof prototypeScreens.$inferInsert)[] = [];
  const updates: { id: string; frame: (typeof params.frames)[number]; buf: Buffer; mimeType: string; orderIndex: number }[] = [];
  const failedNodeIds: string[] = [];
  const failedFrameNames: string[] = [];
  const diag = new FigmaDiagnosticAccumulator();

  for (const item of downloaded) {
    const safeNodeId = sanitizeFigmaNodeId(item.frame.figmaNodeId);
    if (!item.result.ok) {
      failedNodeIds.push(safeNodeId);
      failedFrameNames.push(item.frame.name);
      diag.add(
        'download_failed',
        'error',
        'Sebagian gambar frame gagal diunduh dari Figma (timeout, ukuran > 4 MB, atau error jaringan). Coba impor ulang atau gunakan Plugin Figma.',
        `${item.frame.name} (${item.result.reason})`,
      );
      continue;
    }

    const compressed = await compressScreenImage(item.result.buf, item.result.mimeType);
    const existing = existingByNodeId.get(safeNodeId);
    if (existing) {
      updates.push({
        id: existing.id,
        frame: { ...item.frame, figmaNodeId: safeNodeId },
        buf: compressed.buf,
        mimeType: compressed.mimeType,
        orderIndex: params.syncMode === 'merge' ? existing.orderIndex : item.frame.orderIndex,
      });
      continue;
    }

    const assignedOrder =
      params.syncMode === 'merge' ? ++nextMergeOrder : item.frame.orderIndex;
    rows.push({
      studyId: params.studyId,
      figmaNodeId: safeNodeId,
      name: item.frame.name.slice(0, 200),
      orderIndex: assignedOrder,
      width: Math.max(1, Math.min(4096, item.frame.width)),
      height: Math.max(1, Math.min(16000, item.frame.height)),
      scrollDirection: item.frame.scrollDirection,
      imageBytes: compressed.buf,
      mimeType: compressed.mimeType,
    });
  }

  if (updates.length > 0) {
    await Promise.all(
      updates.map((u) =>
        db
          .update(prototypeScreens)
          .set({
            name: u.frame.name.slice(0, 200),
            orderIndex: u.orderIndex,
            width: Math.max(1, Math.min(4096, u.frame.width)),
            height: Math.max(1, Math.min(16000, u.frame.height)),
            scrollDirection: u.frame.scrollDirection,
            imageBytes: u.buf,
            mimeType: u.mimeType,
            updatedAt: new Date(),
          })
          .where(eq(prototypeScreens.id, u.id)),
      ),
    );
  }

  if (rows.length > 0) {
    await db
      .insert(prototypeScreens)
      .values(rows)
      .returning({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId });
  }

  return {
    importedCount: rows.length + updates.length,
    failedNodeIds,
    failedFrameNames,
    diagnostics: diag.list(),
  };
}

export async function finalizeFigmaImport(params: {
  studyId: string;
  figmaFileKey: string;
  figmaFileName: string | null;
  syncMode?: 'replace' | 'merge';
  replaceHotspotScreenNodeIds?: string[];
  hotspots: FigmaPlanHotspot[];
  finish?: boolean;
  flowStartFigmaNodeIds?: string[];
  diagnostics?: FigmaImportDiagnostic[];
  preloadedScreens?: { id: string; figmaNodeId: string }[];
}): Promise<{
  screenCount: number;
  hotspotCount: number;
  relinkedCount: number;
  diagnostics: FigmaImportDiagnostic[];
}> {
  const saved = await savePrototypeHotspots({
    studyId: params.studyId,
    syncMode: params.syncMode,
    replaceHotspotScreenNodeIds: params.replaceHotspotScreenNodeIds,
    hotspots: params.hotspots,
    preloadedScreens: params.preloadedScreens,
  });

  let relinkedCount = 0;
  let finalDiagnostics = params.diagnostics ?? [];

  if (params.finish !== false) {
    relinkedCount = await relinkPrototypeHotspots(params.studyId);
    const unresolvedDiagnostics = await collectUnresolvedTargetDiagnostics(params.studyId);
    const extra: FigmaImportDiagnostic[] = [];
    if (relinkedCount > 0) {
      extra.push({
        code: 'relinked_hotspots',
        severity: 'info',
        count: relinkedCount,
        message: `${relinkedCount} hotspot lama otomatis tersambung ulang ke frame yang baru diimpor.`,
      });
    }
    finalDiagnostics = mergeFigmaDiagnostics(params.diagnostics, unresolvedDiagnostics, extra);

    const now = new Date();
    const [currentStudy] = await db
      .select({ prototypeConfig: studies.prototypeConfig })
      .from(studies)
      .where(eq(studies.id, params.studyId));

    await db
      .update(studies)
      .set({
        verifiedAt: now,
        updatedAt: now,
        prototypeConfig: {
          viewportPreset: currentStudy?.prototypeConfig?.viewportPreset ?? 'auto',
          figmaFileKey: params.figmaFileKey,
          figmaFileName: params.figmaFileName ?? currentStudy?.prototypeConfig?.figmaFileName ?? null,
          lastSyncedAt: now.toISOString(),
          flowStartFigmaNodeIds:
            params.flowStartFigmaNodeIds ??
            currentStudy?.prototypeConfig?.flowStartFigmaNodeIds ??
            [],
          lastImportDiagnostics: finalDiagnostics.slice(0, 30),
        },
      })
      .where(eq(studies.id, params.studyId));
  }

  return {
    screenCount: saved.screenCount,
    hotspotCount: saved.hotspotCount,
    relinkedCount,
    diagnostics: finalDiagnostics,
  };
}

/** Legacy single-request REST importer kept for backwards compatibility (capped at 40 frames). */
export async function importFromFigmaRestApi(params: {
  studyId: string;
  figmaUrl: string;
  accessToken: string;
}) {
  const plan = await buildFigmaImportPlan(params);
  const frames = plan.initialPageFrames.slice(0, LEGACY_FRAME_LIMIT);
  if (frames.length === 0) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'Tidak ada frame screen yang ditemukan pada halaman Figma yang dipilih.',
    );
  }

  const allHotspots: FigmaPlanHotspot[] = [];
  const overlaySet = new Set<string>();
  const extracted = await extractFigmaHotspotsChunk({
    fileKey: plan.fileKey,
    accessToken: params.accessToken,
    pageId: plan.defaultPageId,
    nodeIds: frames.map((f) => f.figmaNodeId),
  });
  allHotspots.push(...extracted.hotspots);
  for (const id of extracted.overlayTargetIds) overlaySet.add(id);

  let combinedDiagnostics = mergeFigmaDiagnostics(plan.diagnostics, extracted.diagnostics);

  const imageUrls = new Map<string, string>();
  const buckets = [
    {
      format: 'png' as const,
      scale: 1,
      frames: frames.filter((f) => overlaySet.has(f.figmaNodeId) && f.width >= 900),
    },
    {
      format: 'png' as const,
      scale: 1.5,
      frames: frames.filter((f) => overlaySet.has(f.figmaNodeId) && f.width < 900),
    },
    {
      format: 'jpg' as const,
      scale: 1,
      frames: frames.filter((f) => !overlaySet.has(f.figmaNodeId) && f.width >= 900),
    },
    {
      format: 'jpg' as const,
      scale: 1.5,
      frames: frames.filter((f) => !overlaySet.has(f.figmaNodeId) && f.width < 900),
    },
  ];

  for (const bucket of buckets) {
    for (let i = 0; i < bucket.frames.length; i += 20) {
      const nodeIds = bucket.frames.slice(i, i + 20).map((f) => f.figmaNodeId);
      const { images, diagnostics: renderDiag } = await fetchFigmaRenderUrls({
        fileKey: plan.fileKey,
        accessToken: params.accessToken,
        nodeIds,
        format: bucket.format,
        scale: bucket.scale,
      });
      combinedDiagnostics = mergeFigmaDiagnostics(combinedDiagnostics, renderDiag);
      for (const [nodeId, url] of Object.entries(images)) {
        imageUrls.set(nodeId, url);
      }
    }
  }

  const renderable = frames
    .map((f, idx) => ({ f, orderIndex: idx + 1, imageUrl: imageUrls.get(f.figmaNodeId) }))
    .filter((item): item is { f: FigmaPlanFrame; orderIndex: number; imageUrl: string } =>
      Boolean(item.imageUrl),
    );

  if (renderable.length === 0) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      'Gagal mengunduh gambar frame dari Figma.',
    );
  }

  await initFigmaImport({
    studyId: params.studyId,
    replaceExisting: true,
    figmaFileKey: plan.fileKey,
    figmaFileName: plan.fileName,
    flowStartFigmaNodeIds: extracted.flowStartFigmaNodeIds,
  });

  let importedTotal = 0;
  for (let i = 0; i < renderable.length; i += 8) {
    const res = await importFigmaScreenBatch({
      studyId: params.studyId,
      frames: renderable.slice(i, i + 8).map(({ f, orderIndex, imageUrl }) => ({
        figmaNodeId: f.figmaNodeId,
        name: f.name,
        orderIndex,
        width: f.width,
        height: f.height,
        scrollDirection: f.scrollDirection,
        imageUrl,
      })),
    });
    importedTotal += res.importedCount;
    combinedDiagnostics = mergeFigmaDiagnostics(combinedDiagnostics, res.diagnostics);
  }

  if (importedTotal === 0) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      'Gagal mengunduh gambar frame dari Figma.',
    );
  }

  const preloadedScreens = await db
    .select({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, params.studyId));

  let hotspotCount = 0;
  let lastDiagnostics = combinedDiagnostics;
  for (let i = 0; i < allHotspots.length || (i === 0 && allHotspots.length === 0); i += 500) {
    const slice = allHotspots.slice(i, i + 500);
    const isLast = i + 500 >= allHotspots.length;
    const finalized = await finalizeFigmaImport({
      studyId: params.studyId,
      figmaFileKey: plan.fileKey,
      figmaFileName: plan.fileName,
      hotspots: slice,
      finish: isLast,
      flowStartFigmaNodeIds: extracted.flowStartFigmaNodeIds,
      diagnostics: isLast ? combinedDiagnostics : undefined,
      preloadedScreens,
    });
    hotspotCount += finalized.hotspotCount;
    if (isLast) lastDiagnostics = finalized.diagnostics;
    if (allHotspots.length === 0) break;
  }

  return {
    screenCount: importedTotal,
    hotspotCount,
    fileName: plan.fileName,
    diagnostics: lastDiagnostics,
  };
}
