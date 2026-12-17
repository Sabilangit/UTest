import { eq } from 'drizzle-orm';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  normalizeHotspotBounds,
  parseFigmaUrl,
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
  transitionDuration?: number;
  transitionEasing?: string;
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

interface FigmaFileResponse {
  name?: string;
  document?: {
    children?: (FigmaNode & {
      flowStartingPoints?: { nodeId: string; name?: string }[];
      prototypeStartNodeID?: string | null;
    })[];
  };
}

interface PendingHotspot {
  screenFigmaNodeId: string;
  figmaNodeId: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  actionType: PrototypeActionType;
  targetFigmaNodeId: string | null;
  transitionType: PrototypeTransitionType;
  overlayPosition: PrototypeOverlayPosition;
}

const FRAME_LIMIT = 40; // shortcut: cap 40 frames per REST import, paginate or raise if larger files needed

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

function collectHotspotsFromNode(
  node: FigmaNode,
  screenFigmaNodeId: string,
  frameBox: FigmaBox,
  out: PendingHotspot[],
) {
  if (node.visible === false) return;

  const box = node.absoluteBoundingBox;
  if (box && node.id !== screenFigmaNodeId && box.width > 0 && box.height > 0) {
    let addedFromInteractions = false;
    if (Array.isArray(node.interactions)) {
      for (const inter of node.interactions) {
        const triggerType = inter.trigger?.type;
        if (triggerType && triggerType !== 'ON_CLICK' && triggerType !== 'ON_PRESS') continue;
        const action = inter.actions?.[0];
        if (!action) continue;

        let actionType: PrototypeActionType | null = null;
        let targetFigmaNodeId: string | null = action.destinationId ?? null;
        if (action.navigation === 'NAVIGATE' || action.navigation === 'SWAP') {
          actionType = 'navigate';
        } else if (action.navigation === 'OVERLAY') {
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
        } else if (action.type === 'NODE' && targetFigmaNodeId) {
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
    }

    if (!addedFromInteractions && node.transitionNodeID) {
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

async function fetchFigmaJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'X-Figma-Token': token },
  });
  if (res.status === 429) {
    const tier = res.headers.get('X-Figma-Plan-Tier') || '';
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

export async function importFromFigmaRestApi(params: {
  studyId: string;
  figmaUrl: string;
  accessToken: string;
}) {
  const parsedUrl = parseFigmaUrl(params.figmaUrl);
  if (!parsedUrl) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'URL Figma tidak valid. Gunakan link file/design/proto dari figma.com.',
    );
  }

  const fileData = await fetchFigmaJson<FigmaFileResponse>(
    `https://api.figma.com/v1/files/${parsedUrl.fileKey}`,
    params.accessToken,
  );

  const pages = fileData.document?.children ?? [];
  if (pages.length === 0) {
    throw new FigmaImportError(400, 'VALIDATION_ERROR', 'File Figma tidak memiliki halaman.');
  }

  let targetPage = pages[0];
  if (parsedUrl.nodeId) {
    const matchedPage = pages.find(
      (p) =>
        p.id === parsedUrl.nodeId ||
        (p.children ?? []).some((child) => child.id === parsedUrl.nodeId),
    );
    if (matchedPage) targetPage = matchedPage;
  }

  const topFrames = (targetPage.children ?? []).filter(
    (n) =>
      n.visible !== false &&
      (n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'SECTION') &&
      n.absoluteBoundingBox &&
      n.absoluteBoundingBox.width > 0 &&
      n.absoluteBoundingBox.height > 0,
  );

  if (topFrames.length === 0) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'Tidak ada frame top-level pada halaman Figma yang dipilih.',
    );
  }

  const startNodeId =
    parsedUrl.nodeId ||
    targetPage.flowStartingPoints?.[0]?.nodeId ||
    targetPage.prototypeStartNodeID ||
    topFrames[0].id;

  const sortedFrames = topFrames
    .slice()
    .sort((a, b) => {
      if (a.id === startNodeId) return -1;
      if (b.id === startNodeId) return 1;
      const ax = a.absoluteBoundingBox?.x ?? 0;
      const bx = b.absoluteBoundingBox?.x ?? 0;
      const ay = a.absoluteBoundingBox?.y ?? 0;
      const by = b.absoluteBoundingBox?.y ?? 0;
      return Math.abs(ay - by) < 120 ? ax - bx : ay - by;
    })
    .slice(0, FRAME_LIMIT);

  // Fetch rendered image URLs in chunks of 20; wide desktop frames use scale=1 to keep payload compact
  const imageUrls = new Map<string, string>();
  const scaleGroups = [
    {
      scale: '1',
      frames: sortedFrames.filter((f) => (f.absoluteBoundingBox?.width ?? 0) >= 900),
    },
    {
      scale: '1.5',
      frames: sortedFrames.filter((f) => (f.absoluteBoundingBox?.width ?? 0) < 900),
    },
  ];
  for (const group of scaleGroups) {
    for (let i = 0; i < group.frames.length; i += 20) {
      const chunk = group.frames.slice(i, i + 20);
      const idsParam = chunk.map((f) => encodeURIComponent(f.id)).join(',');
      const imgRes = await fetchFigmaJson<{ images?: Record<string, string | null> }>(
        `https://api.figma.com/v1/images/${parsedUrl.fileKey}?ids=${idsParam}&format=png&scale=${group.scale}`,
        params.accessToken,
      );
      for (const [nodeId, url] of Object.entries(imgRes.images ?? {})) {
        if (url) imageUrls.set(nodeId, url);
      }
    }
  }

  const downloadedBuffers = new Map<string, { buf: Buffer; mimeType: string }>();
  for (let i = 0; i < sortedFrames.length; i += 8) {
    const batch = sortedFrames.slice(i, i + 8);
    await Promise.all(
      batch.map(async (frame) => {
        const url = imageUrls.get(frame.id);
        if (!url) return;
        const imgRes = await fetch(url);
        if (!imgRes.ok) return;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        const mimeType = imgRes.headers.get('content-type') || 'image/png';
        downloadedBuffers.set(frame.id, { buf, mimeType });
      }),
    );
  }

  if (downloadedBuffers.size === 0) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      'Gagal mengunduh gambar frame dari Figma.',
    );
  }

  const pendingHotspots: PendingHotspot[] = [];
  for (const frame of sortedFrames) {
    if (!downloadedBuffers.has(frame.id) || !frame.absoluteBoundingBox) continue;
    collectHotspotsFromNode(frame, frame.id, frame.absoluteBoundingBox, pendingHotspots);
  }

  const nodeToScreenId = new Map<string, string>();

  await db.transaction(async (tx) => {
    await tx.delete(prototypeScreens).where(eq(prototypeScreens.studyId, params.studyId));

    let orderIdx = 1;
    for (const frame of sortedFrames) {
      const asset = downloadedBuffers.get(frame.id);
      if (!asset || !frame.absoluteBoundingBox) continue;
      const scrollDirection: PrototypeScrollDirection =
        frame.overflowDirection === 'VERTICAL_SCROLLING' ||
        frame.overflowDirection === 'HORIZONTAL_AND_VERTICAL_SCROLLING'
          ? 'vertical'
          : 'none';

      const [inserted] = await tx
        .insert(prototypeScreens)
        .values({
          studyId: params.studyId,
          figmaNodeId: frame.id,
          name: (frame.name || `Screen ${orderIdx}`).slice(0, 200),
          orderIndex: orderIdx++,
          width: Math.max(100, Math.round(frame.absoluteBoundingBox.width)),
          height: Math.max(100, Math.round(frame.absoluteBoundingBox.height)),
          scrollDirection,
          imageBytes: asset.buf,
          mimeType: asset.mimeType,
        })
        .returning({ id: prototypeScreens.id });
      nodeToScreenId.set(frame.id, inserted.id);
    }

    const hotspotValues = pendingHotspots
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

    if (hotspotValues.length > 0) {
      await tx.insert(prototypeHotspots).values(hotspotValues);
    }

    const now = new Date();
    const [currentStudy] = await tx
      .select({ prototypeConfig: studies.prototypeConfig })
      .from(studies)
      .where(eq(studies.id, params.studyId));

    await tx
      .update(studies)
      .set({
        verifiedAt: now,
        updatedAt: now,
        prototypeConfig: {
          viewportPreset: currentStudy?.prototypeConfig?.viewportPreset ?? 'auto',
          figmaFileKey: parsedUrl.fileKey,
          figmaFileName: fileData.name ?? null,
          lastSyncedAt: now.toISOString(),
        },
      })
      .where(eq(studies.id, params.studyId));
  });

  return {
    screenCount: nodeToScreenId.size,
    hotspotCount: pendingHotspots.length,
    fileName: fileData.name ?? null,
  };
}
