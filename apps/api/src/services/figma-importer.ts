import { and, eq, inArray, ne } from 'drizzle-orm';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  isAllowedFigmaImageUrl,
  normalizeHotspotBounds,
  parseFigmaUrl,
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
import { prototypeHotspots, prototypeScreens, studies } from '../db/schema.js';
import type { ApiErrorCode } from '../utils/api-error.js';

export class FigmaImportError extends Error {
  code: ApiErrorCode;
  status: ContentfulStatusCode;

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface FigmaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FigmaNode {
  id: string;
  name?: string;
  type?: string;
  visible?: boolean;
  absoluteBoundingBox?: FigmaBox | null;
  overflowDirection?: string;
  transitionNodeID?: string | null;
  children?: FigmaNode[];
  interactions?: {
    trigger?: { type?: string } | null;
    actions?: {
      type?: string;
      destinationId?: string | null;
      navigation?: string;
      transition?: {
        type?: string;
        direction?: string;
      } | null;
    }[];
  }[];
}

interface FigmaPageNode extends FigmaNode {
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

const LEGACY_FRAME_LIMIT = 40;
const HOTSPOT_INSERT_CHUNK = 250;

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

/** Collects screen-level FRAME/COMPONENT nodes directly on a page or inside top-level SECTIONs. */
function collectPageFrames(page: FigmaNode): (FigmaNode & { absoluteBoundingBox: FigmaBox })[] {
  const out: (FigmaNode & { absoluteBoundingBox: FigmaBox })[] = [];
  for (const child of page.children ?? []) {
    if (child.visible === false) continue;
    if ((child.type === 'FRAME' || child.type === 'COMPONENT') && hasPositiveBounds(child)) {
      out.push(child);
    } else if (child.type === 'SECTION') {
      for (const grandChild of child.children ?? []) {
        if (
          (grandChild.type === 'FRAME' || grandChild.type === 'COMPONENT') &&
          hasPositiveBounds(grandChild)
        ) {
          out.push(grandChild);
        }
      }
    }
  }
  return out;
}

function collectHotspotsFromNode(
  node: FigmaNode,
  screenFigmaNodeId: string,
  frameBox: FigmaBox,
  out: FigmaPlanHotspot[],
) {
  if (node.visible === false) return;

  const box = node.absoluteBoundingBox;
  if (box && node.id !== screenFigmaNodeId && box.width > 0 && box.height > 0) {
    let addedFromInteractions = false;
    const hasModernInteractions = Array.isArray(node.interactions) && node.interactions.length > 0;
    if (Array.isArray(node.interactions)) {
      for (const inter of node.interactions) {
        const triggerType = inter.trigger?.type;
        if (triggerType && triggerType !== 'ON_CLICK' && triggerType !== 'ON_PRESS') continue;
        const actions = Array.isArray(inter.actions) ? inter.actions : [];

        for (const action of actions) {
          if (!action) continue;

          let actionType: PrototypeActionType | null = null;
          let targetFigmaNodeId: string | null = action.destinationId ?? null;
          if ((action.navigation === 'NAVIGATE' || action.navigation === 'SWAP') && targetFigmaNodeId) {
            actionType = 'navigate';
          } else if (action.navigation === 'OVERLAY' && targetFigmaNodeId) {
            actionType = 'overlay';
          } else if (action.navigation === 'BACK') {
            actionType = 'back';
            targetFigmaNodeId = null;
          } else if (action.navigation === 'CLOSE') {
            actionType = 'close_overlay';
            targetFigmaNodeId = null;
          } else if (action.type === 'BACK') {
            actionType = 'back';
            targetFigmaNodeId = null;
          } else if (action.type === 'CLOSE') {
            actionType = 'close_overlay';
            targetFigmaNodeId = null;
          } else if (
            action.type === 'NODE' &&
            targetFigmaNodeId &&
            action.navigation !== 'SCROLL_TO' &&
            action.navigation !== 'CHANGE_TO'
          ) {
            actionType = 'navigate';
          }

          if (actionType) {
            const bounds = normalizeHotspotBounds(box, frameBox);
            out.push({
              screenFigmaNodeId,
              figmaNodeId: node.id,
              label: (node.name || 'Hotspot').slice(0, 160),
              ...bounds,
              actionType,
              targetFigmaNodeId,
              transitionType: mapTransition(action.transition?.type, action.transition?.direction),
              overlayPosition: 'center',
            });
            addedFromInteractions = true;
            break;
          }
        }
        if (addedFromInteractions) break;
      }
    }

    // Only use legacy transitionNodeID when modern interactions[] is absent; otherwise
    // CHANGE_TO / SCROLL_TO / non-click nodes get misread as broken navigate hotspots.
    if (!addedFromInteractions && !hasModernInteractions && node.transitionNodeID) {
      const bounds = normalizeHotspotBounds(box, frameBox);
      out.push({
        screenFigmaNodeId,
        figmaNodeId: node.id,
        label: (node.name || 'Hotspot').slice(0, 160),
        ...bounds,
        actionType: 'navigate',
        targetFigmaNodeId: node.transitionNodeID,
        transitionType: 'instant',
        overlayPosition: 'center',
      });
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectHotspotsFromNode(child, screenFigmaNodeId, frameBox, out);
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

async function fetchAllowedFigmaImage(
  url: string,
): Promise<{ buf: Buffer; mimeType: string } | null> {
  let currentUrl = url;
  for (let hop = 0; hop < 3; hop++) {
    if (!isAllowedFigmaImageUrl(currentUrl)) {
      throw new FigmaImportError(400, 'VALIDATION_ERROR', 'URL gambar Figma tidak diizinkan.');
    }
    const res = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return null;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 4 * 1024 * 1024) return null;
    return {
      buf,
      mimeType: normalizeImageMimeType(res.headers.get('content-type')),
    };
  }
  return null;
}

function sortFrames(
  frames: (FigmaNode & { absoluteBoundingBox: FigmaBox })[],
  startNodeId: string,
) {
  return frames.slice().sort((a, b) => {
    if (a.id === startNodeId) return -1;
    if (b.id === startNodeId) return 1;
    const ax = a.absoluteBoundingBox.x;
    const bx = b.absoluteBoundingBox.x;
    const ay = a.absoluteBoundingBox.y;
    const by = b.absoluteBoundingBox.y;
    return Math.abs(ay - by) < 120 ? ax - bx : ay - by;
  });
}

function mapPageNodeToFrames(
  pageNode: FigmaPageNode,
  preferredNodeId: string | null,
): FigmaPlanFrame[] {
  const rawFrames = collectPageFrames(pageNode);
  if (rawFrames.length === 0) return [];

  const startNodeId =
    (preferredNodeId && rawFrames.some((f) => f.id === preferredNodeId) ? preferredNodeId : null) ||
    pageNode.flowStartingPoints?.[0]?.nodeId ||
    pageNode.prototypeStartNodeID ||
    rawFrames[0].id;

  const sortedFrames = sortFrames(rawFrames, startNodeId);
  return sortedFrames.map((f, idx) => {
    const scrollDirection: PrototypeScrollDirection =
      f.overflowDirection === 'VERTICAL_SCROLLING' ||
      f.overflowDirection === 'HORIZONTAL_AND_VERTICAL_SCROLLING'
        ? 'vertical'
        : 'none';
    return {
      figmaNodeId: f.id,
      name: (f.name || `Screen ${idx + 1}`).slice(0, 200),
      width: Math.max(100, Math.min(4096, Math.round(f.absoluteBoundingBox.width))),
      height: Math.max(100, Math.min(16000, Math.round(f.absoluteBoundingBox.height))),
      scrollDirection,
    };
  });
}

export async function fetchFigmaPageFrames(params: {
  fileKey: string;
  accessToken: string;
  pageId: string;
  preferredNodeId?: string | null;
}): Promise<FigmaPageFramesResult> {
  const res = await fetchFigmaJson<FigmaNodesResponse>(
    `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${encodeURIComponent(params.pageId)}&depth=2`,
    params.accessToken,
  );
  const pageNode =
    res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document;
  if (!pageNode) {
    throw new FigmaImportError(404, 'NOT_FOUND', 'Halaman Figma tidak ditemukan.');
  }

  return {
    pageId: params.pageId,
    frames: mapPageNodeToFrames(pageNode, params.preferredNodeId ?? null),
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
        const scoped = await fetchFigmaJson<FigmaFileResponse>(
          `https://api.figma.com/v1/files/${parsedUrl.fileKey}?ids=${encodeURIComponent(parsedUrl.nodeId)}&depth=1`,
          params.accessToken,
        );
        const ancestorPageId = scoped.document?.children?.[0]?.id;
        if (ancestorPageId && pages.some((p) => p.id === ancestorPageId)) {
          defaultPageId = ancestorPageId;
        }
      } catch {
        // Fallback to first page if scoped node lookup fails
      }
    }
  }

  // Phase 2: fetch depth=2 frame list only for the active page
  const initialRes = await fetchFigmaPageFrames({
    fileKey: parsedUrl.fileKey,
    accessToken: params.accessToken,
    pageId: defaultPageId,
    preferredNodeId: parsedUrl.nodeId,
  });

  let initialPageFrames = initialRes.frames;
  if (initialPageFrames.length === 0 && !parsedUrl.nodeId && pages.length > 1) {
    const secondRes = await fetchFigmaPageFrames({
      fileKey: parsedUrl.fileKey,
      accessToken: params.accessToken,
      pageId: pages[1].id,
      preferredNodeId: null,
    });
    if (secondRes.frames.length > 0) {
      defaultPageId = pages[1].id;
      initialPageFrames = secondRes.frames;
    }
  }

  return {
    fileKey: parsedUrl.fileKey,
    fileName: fileData.name ?? null,
    defaultPageId,
    pages,
    initialPageFrames,
  };
}

function collectSelectedFramesFromTree(
  node: FigmaNode,
  wantedIds: Set<string>,
  out: (FigmaNode & { absoluteBoundingBox: FigmaBox })[],
  depth = 0,
) {
  if (depth > 6 || node.visible === false) return;
  if (wantedIds.has(node.id) && hasPositiveBounds(node)) {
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
}): Promise<{ hotspots: FigmaPlanHotspot[]; overlayTargetIds: string[] }> {
  // Figma REST API nulls out action.destinationId for targets outside the requested
  // /nodes?ids= subtree. Requesting the full page node preserves all cross-screen links.
  const requestIds = params.pageId ? [params.pageId] : params.nodeIds;
  const idsParam = requestIds.map((id) => encodeURIComponent(id)).join(',');
  const res = await fetchFigmaJson<FigmaNodesResponse>(
    `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${idsParam}`,
    params.accessToken,
  );

  const wantedSet = new Set(params.nodeIds);
  const hotspots: FigmaPlanHotspot[] = [];
  if (params.pageId) {
    const pageDoc =
      res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document;
    if (pageDoc) {
      const targetFrames: (FigmaNode & { absoluteBoundingBox: FigmaBox })[] = [];
      collectSelectedFramesFromTree(pageDoc, wantedSet, targetFrames);
      for (const frame of targetFrames) {
        collectHotspotsFromNode(frame, frame.id, frame.absoluteBoundingBox, hotspots);
      }
    }
  } else {
    for (const entry of Object.values(res.nodes ?? {})) {
      const doc = entry?.document;
      if (!doc || !hasPositiveBounds(doc)) continue;
      collectHotspotsFromNode(doc, doc.id, doc.absoluteBoundingBox, hotspots);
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
  };
}

export async function fetchFigmaRenderUrls(params: {
  fileKey: string;
  accessToken: string;
  nodeIds: string[];
  format: 'jpg' | 'png';
  scale: number;
}): Promise<{ images: Record<string, string> }> {
  const idsParam = params.nodeIds.map((id) => encodeURIComponent(id)).join(',');
  const imgRes = await fetchFigmaJson<{ images?: Record<string, string | null> }>(
    `https://api.figma.com/v1/images/${params.fileKey}?ids=${idsParam}&format=${params.format}&scale=${params.scale}`,
    params.accessToken,
  );

  const images: Record<string, string> = {};
  for (const [nodeId, rawUrl] of Object.entries(imgRes.images ?? {})) {
    if (typeof rawUrl === 'string' && isAllowedFigmaImageUrl(rawUrl)) {
      images[nodeId] = rawUrl;
    }
  }
  return { images };
}

export async function initFigmaImport(params: {
  studyId: string;
  replaceExisting: boolean;
  syncMode?: 'replace' | 'merge';
  figmaFileKey: string;
  figmaFileName: string | null;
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
}): Promise<{ importedCount: number; failedNodeIds: string[]; failedFrameNames: string[] }> {
  const downloaded = await Promise.all(
    params.frames.map(async (frame) => {
      try {
        const asset = await fetchAllowedFigmaImage(frame.imageUrl);
        return { frame, asset };
      } catch (err) {
        if (err instanceof FigmaImportError) throw err;
        return { frame, asset: null };
      }
    }),
  );

  const existingByNodeId = new Map<string, string>();
  if (params.syncMode === 'merge') {
    const nodeIds = downloaded
      .filter((d) => Boolean(d.asset))
      .map((d) => d.frame.figmaNodeId);
    if (nodeIds.length > 0) {
      const existing = await db
        .select({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId })
        .from(prototypeScreens)
        .where(
          and(
            eq(prototypeScreens.studyId, params.studyId),
            inArray(prototypeScreens.figmaNodeId, nodeIds),
          ),
        );
      for (const row of existing) {
        if (row.figmaNodeId && !existingByNodeId.has(row.figmaNodeId)) {
          existingByNodeId.set(row.figmaNodeId, row.id);
        }
      }
    }
  }

  const rows: (typeof prototypeScreens.$inferInsert)[] = [];
  const failedNodeIds: string[] = [];
  const failedFrameNames: string[] = [];
  let updatedCount = 0;

  for (const item of downloaded) {
    if (!item.asset) {
      failedNodeIds.push(item.frame.figmaNodeId);
      failedFrameNames.push(item.frame.name);
      continue;
    }
    const existingId = existingByNodeId.get(item.frame.figmaNodeId);
    if (existingId) {
      await db
        .update(prototypeScreens)
        .set({
          name: item.frame.name.slice(0, 200),
          orderIndex: item.frame.orderIndex,
          width: item.frame.width,
          height: item.frame.height,
          scrollDirection: item.frame.scrollDirection,
          imageBytes: item.asset.buf,
          mimeType: item.asset.mimeType,
          updatedAt: new Date(),
        })
        .where(eq(prototypeScreens.id, existingId));
      updatedCount++;
      continue;
    }
    rows.push({
      studyId: params.studyId,
      figmaNodeId: item.frame.figmaNodeId,
      name: item.frame.name.slice(0, 200),
      orderIndex: item.frame.orderIndex,
      width: item.frame.width,
      height: item.frame.height,
      scrollDirection: item.frame.scrollDirection,
      imageBytes: item.asset.buf,
      mimeType: item.asset.mimeType,
    });
  }

  if (rows.length > 0) {
    await db
      .insert(prototypeScreens)
      .values(rows)
      .returning({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId });
  }

  return { importedCount: rows.length + updatedCount, failedNodeIds, failedFrameNames };
}

export async function finalizeFigmaImport(params: {
  studyId: string;
  figmaFileKey: string;
  figmaFileName: string | null;
  syncMode?: 'replace' | 'merge';
  replaceHotspotScreenNodeIds?: string[];
  hotspots: FigmaPlanHotspot[];
  finish?: boolean;
  preloadedScreens?: { id: string; figmaNodeId: string }[];
}): Promise<{ screenCount: number; hotspotCount: number }> {
  const screens = params.preloadedScreens ?? await db
    .select({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, params.studyId));

  const nodeToScreenId = new Map<string, string>();
  for (const s of screens) {
    if (s.figmaNodeId) nodeToScreenId.set(s.figmaNodeId, s.id);
  }

  if (params.syncMode === 'merge' && params.replaceHotspotScreenNodeIds?.length) {
    const targetScreenIds = params.replaceHotspotScreenNodeIds
      .map((nodeId) => nodeToScreenId.get(nodeId))
      .filter((id): id is string => Boolean(id));
    if (targetScreenIds.length > 0) {
      await db
        .delete(prototypeHotspots)
        .where(
          and(
            eq(prototypeHotspots.studyId, params.studyId),
            inArray(prototypeHotspots.screenId, targetScreenIds),
            ne(prototypeHotspots.figmaNodeId, ''),
          ),
        );
    }
  }

  const hotspotValues = params.hotspots
    .map((h) => {
      const screenId = nodeToScreenId.get(h.screenFigmaNodeId);
      if (!screenId) return null;
      return {
        studyId: params.studyId,
        screenId,
        figmaNodeId: h.figmaNodeId,
        label: h.label,
        xPct: h.xPct,
        yPct: h.yPct,
        wPct: h.wPct,
        hPct: h.hPct,
        actionType: h.actionType,
        targetScreenId: h.targetFigmaNodeId
          ? (nodeToScreenId.get(h.targetFigmaNodeId) ?? null)
          : null,
        transitionType: h.transitionType,
        overlayPosition: h.overlayPosition,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  for (let i = 0; i < hotspotValues.length; i += HOTSPOT_INSERT_CHUNK) {
    await db
      .insert(prototypeHotspots)
      .values(hotspotValues.slice(i, i + HOTSPOT_INSERT_CHUNK));
  }

  if (params.finish !== false) {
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
        },
      })
      .where(eq(studies.id, params.studyId));
  }

  return {
    screenCount: screens.length,
    hotspotCount: hotspotValues.length,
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
      const { images } = await fetchFigmaRenderUrls({
        fileKey: plan.fileKey,
        accessToken: params.accessToken,
        nodeIds,
        format: bucket.format,
        scale: bucket.scale,
      });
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
  for (let i = 0; i < allHotspots.length || (i === 0 && allHotspots.length === 0); i += 500) {
    const slice = allHotspots.slice(i, i + 500);
    const isLast = i + 500 >= allHotspots.length;
    const finalized = await finalizeFigmaImport({
      studyId: params.studyId,
      figmaFileKey: plan.fileKey,
      figmaFileName: plan.fileName,
      hotspots: slice,
      finish: isLast,
      preloadedScreens,
    });
    hotspotCount += finalized.hotspotCount;
    if (allHotspots.length === 0) break;
  }

  return {
    screenCount: importedTotal,
    hotspotCount,
    fileName: plan.fileName,
  };
}
