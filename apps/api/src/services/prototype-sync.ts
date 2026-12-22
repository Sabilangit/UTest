import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import {
  FigmaDiagnosticAccumulator,
  prototypeSyncHotspotItemSchema,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type FigmaPlanHotspot,
  type PrototypeActionType,
  type PrototypeOverlayPosition,
  type PrototypeScrollDirection,
  type PrototypeTransitionType,
} from '@utest/shared';
import { env } from '../config/env.js';
import { db, pool } from '../db/index.js';
import { prototypeHotspots, prototypeScreens } from '../db/schema.js';

const SYNC_SECRET = new TextEncoder().encode(env.JWT_SECRET);

export interface SyncTokenClaims {
  purpose: 'prototype_sync';
  studyId: string;
  userId: string;
}

export async function signPrototypeSyncToken(studyId: string, userId: string): Promise<string> {
  return new SignJWT({ purpose: 'prototype_sync', studyId, userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(SYNC_SECRET);
}

export async function verifyPrototypeSyncToken(token: string): Promise<SyncTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, SYNC_SECRET);
    if (
      payload.purpose !== 'prototype_sync' ||
      typeof payload.studyId !== 'string' ||
      typeof payload.userId !== 'string'
    ) {
      return null;
    }
    return {
      purpose: 'prototype_sync',
      studyId: payload.studyId,
      userId: payload.userId,
    };
  } catch {
    return null;
  }
}

export const PROTOTYPE_SCREEN_META_COLUMNS = {
  id: prototypeScreens.id,
  studyId: prototypeScreens.studyId,
  figmaNodeId: prototypeScreens.figmaNodeId,
  name: prototypeScreens.name,
  orderIndex: prototypeScreens.orderIndex,
  width: prototypeScreens.width,
  height: prototypeScreens.height,
  scrollDirection: prototypeScreens.scrollDirection,
  fixedTopPx: prototypeScreens.fixedTopPx,
  fixedBottomPx: prototypeScreens.fixedBottomPx,
  mimeType: prototypeScreens.mimeType,
  createdAt: prototypeScreens.createdAt,
  updatedAt: prototypeScreens.updatedAt,
};

export function serializeScreenRow(
  row: Omit<typeof prototypeScreens.$inferSelect, 'imageBytes'>,
) {
  return {
    id: row.id,
    studyId: row.studyId,
    figmaNodeId: row.figmaNodeId,
    name: row.name,
    orderIndex: row.orderIndex,
    width: row.width,
    height: row.height,
    scrollDirection: (row.scrollDirection as PrototypeScrollDirection) || 'none',
    fixedTopPx: row.fixedTopPx,
    fixedBottomPx: row.fixedBottomPx,
    mimeType: row.mimeType,
    imageUrl: `/api/public/prototype/screens/${row.id}/image?v=${row.updatedAt.getTime()}`,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeHotspotRow(row: typeof prototypeHotspots.$inferSelect) {
  return {
    id: row.id,
    studyId: row.studyId,
    screenId: row.screenId,
    figmaNodeId: row.figmaNodeId,
    label: row.label,
    xPct: row.xPct,
    yPct: row.yPct,
    wPct: row.wPct,
    hPct: row.hPct,
    actionType: (row.actionType as PrototypeActionType) || 'navigate',
    targetScreenId: row.targetScreenId,
    targetFigmaNodeId: row.targetFigmaNodeId || '',
    transitionType: (row.transitionType as PrototypeTransitionType) || 'instant',
    overlayPosition: (row.overlayPosition as PrototypeOverlayPosition) || 'center',
  };
}

export function parseHotspotsPerItem(rawItems: unknown[]): {
  valid: FigmaPlanHotspot[];
  diagnostics: FigmaImportDiagnostic[];
} {
  const valid: FigmaPlanHotspot[] = [];
  const diag = new FigmaDiagnosticAccumulator();

  for (const raw of rawItems) {
    let candidate: unknown = raw;
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      candidate = {
        ...obj,
        screenFigmaNodeId:
          typeof obj.screenFigmaNodeId === 'string'
            ? sanitizeFigmaNodeId(obj.screenFigmaNodeId)
            : obj.screenFigmaNodeId,
        figmaNodeId:
          typeof obj.figmaNodeId === 'string'
            ? sanitizeFigmaNodeId(obj.figmaNodeId)
            : '',
        targetFigmaNodeId:
          typeof obj.targetFigmaNodeId === 'string' && obj.targetFigmaNodeId.length > 0
            ? sanitizeFigmaNodeId(obj.targetFigmaNodeId)
            : null,
        label: typeof obj.label === 'string' ? obj.label.slice(0, 160) : '',
      };
    }

    const parsed = prototypeSyncHotspotItemSchema.safeParse(candidate);
    if (!parsed.success) {
      const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 60)
          : 'Hotspot';
      diag.add(
        'hotspot_rejected',
        'warning',
        'Beberapa hotspot dilewati karena koordinat atau data tidak valid (item lain tetap disimpan).',
        label,
      );
      continue;
    }

    valid.push({
      screenFigmaNodeId: parsed.data.screenFigmaNodeId,
      figmaNodeId: parsed.data.figmaNodeId,
      label: parsed.data.label,
      xPct: parsed.data.xPct,
      yPct: parsed.data.yPct,
      wPct: parsed.data.wPct,
      hPct: parsed.data.hPct,
      actionType: parsed.data.actionType,
      targetFigmaNodeId: parsed.data.targetFigmaNodeId,
      transitionType: parsed.data.transitionType,
      overlayPosition: parsed.data.overlayPosition,
    });
  }

  return { valid, diagnostics: diag.list() };
}

const HOTSPOT_INSERT_CHUNK = 250;

export async function savePrototypeHotspots(params: {
  studyId: string;
  syncMode?: 'replace' | 'merge';
  replaceHotspotScreenNodeIds?: string[];
  hotspots: FigmaPlanHotspot[];
  preloadedScreens?: { id: string; figmaNodeId: string }[];
}): Promise<{ screenCount: number; hotspotCount: number }> {
  const screens =
    params.preloadedScreens ??
    (await db
      .select({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, params.studyId)));

  const nodeToScreenId = new Map<string, string>();
  for (const s of screens) {
    if (s.figmaNodeId) nodeToScreenId.set(s.figmaNodeId, s.id);
  }

  const incomingMapped = params.hotspots
    .map((h) => {
      const screenId = nodeToScreenId.get(h.screenFigmaNodeId);
      if (!screenId) return null;
      const targetFigma = h.targetFigmaNodeId ? sanitizeFigmaNodeId(h.targetFigmaNodeId) : '';
      return {
        screenId,
        figmaNodeId: sanitizeFigmaNodeId(h.figmaNodeId || ''),
        label: h.label.slice(0, 160),
        xPct: h.xPct,
        yPct: h.yPct,
        wPct: h.wPct,
        hPct: h.hPct,
        actionType: h.actionType,
        targetScreenId: targetFigma ? (nodeToScreenId.get(targetFigma) ?? null) : null,
        targetFigmaNodeId: targetFigma,
        transitionType: h.transitionType,
        overlayPosition: h.overlayPosition,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (params.syncMode === 'merge') {
    const clearScreenIds = new Set<string>();
    for (const nodeId of params.replaceHotspotScreenNodeIds ?? []) {
      const sid = nodeToScreenId.get(nodeId);
      if (sid) clearScreenIds.add(sid);
    }
    const relevantScreenIds = new Set<string>(clearScreenIds);
    for (const h of incomingMapped) {
      relevantScreenIds.add(h.screenId);
    }

    const existingRows =
      relevantScreenIds.size > 0
        ? await db
            .select({
              id: prototypeHotspots.id,
              screenId: prototypeHotspots.screenId,
              figmaNodeId: prototypeHotspots.figmaNodeId,
            })
            .from(prototypeHotspots)
            .where(
              and(
                eq(prototypeHotspots.studyId, params.studyId),
                inArray(prototypeHotspots.screenId, Array.from(relevantScreenIds)),
                ne(prototypeHotspots.figmaNodeId, ''),
              ),
            )
        : [];

    const existingPool = new Map<string, string[]>();
    for (const row of existingRows) {
      const key = `${row.screenId}::${row.figmaNodeId}`;
      const list = existingPool.get(key);
      if (list) list.push(row.id);
      else existingPool.set(key, [row.id]);
    }

    const toInsert: (typeof prototypeHotspots.$inferInsert)[] = [];
    const toUpdate: { id: string; item: (typeof incomingMapped)[number] }[] = [];
    const keptIds = new Set<string>();

    for (const item of incomingMapped) {
      if (item.figmaNodeId) {
        const key = `${item.screenId}::${item.figmaNodeId}`;
        const list = existingPool.get(key);
        const reuseId = list?.shift();
        if (reuseId) {
          keptIds.add(reuseId);
          toUpdate.push({ id: reuseId, item });
          continue;
        }
      }
      toInsert.push({ studyId: params.studyId, ...item });
    }

    // Only delete stale Figma hotspots on screens explicitly marked for full refresh in this chunk
    if (clearScreenIds.size > 0) {
      const staleIds = existingRows
        .filter((r) => clearScreenIds.has(r.screenId) && !keptIds.has(r.id))
        .map((r) => r.id);
      for (let i = 0; i < staleIds.length; i += HOTSPOT_INSERT_CHUNK) {
        await db
          .delete(prototypeHotspots)
          .where(
            and(
              eq(prototypeHotspots.studyId, params.studyId),
              inArray(prototypeHotspots.id, staleIds.slice(i, i + HOTSPOT_INSERT_CHUNK)),
            ),
          );
      }
    }

    // Preserve hotspot UUIDs so hotspot_click tasks, Strict Guard, and Visual Hint keep working
    const UPDATE_CONCURRENCY = 10;
    for (let i = 0; i < toUpdate.length; i += UPDATE_CONCURRENCY) {
      await Promise.all(
        toUpdate.slice(i, i + UPDATE_CONCURRENCY).map(({ id, item }) =>
          db
            .update(prototypeHotspots)
            .set({
              label: item.label,
              xPct: item.xPct,
              yPct: item.yPct,
              wPct: item.wPct,
              hPct: item.hPct,
              actionType: item.actionType,
              targetScreenId: item.targetScreenId,
              targetFigmaNodeId: item.targetFigmaNodeId,
              transitionType: item.transitionType,
              overlayPosition: item.overlayPosition,
            })
            .where(eq(prototypeHotspots.id, id)),
        ),
      );
    }

    for (let i = 0; i < toInsert.length; i += HOTSPOT_INSERT_CHUNK) {
      await db
        .insert(prototypeHotspots)
        .values(toInsert.slice(i, i + HOTSPOT_INSERT_CHUNK));
    }

    return { screenCount: screens.length, hotspotCount: incomingMapped.length };
  }

  for (let i = 0; i < incomingMapped.length; i += HOTSPOT_INSERT_CHUNK) {
    await db
      .insert(prototypeHotspots)
      .values(
        incomingMapped
          .slice(i, i + HOTSPOT_INSERT_CHUNK)
          .map((item) => ({ studyId: params.studyId, ...item })),
      );
  }

  return { screenCount: screens.length, hotspotCount: incomingMapped.length };
}

export async function relinkPrototypeHotspots(studyId: string): Promise<number> {
  try {
    const res = await pool.query(
      `UPDATE "prototype_hotspots" h
       SET "target_screen_id" = s."id"
       FROM "prototype_screens" s
       WHERE h."study_id" = $1
         AND s."study_id" = $1
         AND h."target_screen_id" IS NULL
         AND h."target_figma_node_id" <> ''
         AND s."figma_node_id" = h."target_figma_node_id"`,
      [studyId],
    );
    return Number(res.rowCount ?? 0);
  } catch {
    return 0;
  }
}

export async function collectUnresolvedTargetDiagnostics(
  studyId: string,
): Promise<FigmaImportDiagnostic[]> {
  try {
    const rows = await pool.query<{ name: string; cnt: number; has_figma_target: boolean }>(
      `SELECT s."name", COUNT(*)::int AS cnt, BOOL_OR(h."target_figma_node_id" <> '') AS has_figma_target
       FROM "prototype_hotspots" h
       JOIN "prototype_screens" s ON s."id" = h."screen_id"
       WHERE h."study_id" = $1
         AND h."action_type" IN ('navigate', 'overlay')
         AND h."target_screen_id" IS NULL
       GROUP BY s."name"
       ORDER BY cnt DESC`,
      [studyId],
    );
    if (rows.rows.length === 0) return [];
    const total = rows.rows.reduce((sum, r) => sum + Number(r.cnt), 0);
    const hasCrossPage = rows.rows.some((r) => r.has_figma_target);
    return [
      {
        code: 'target_missing_after_sync',
        severity: 'warning',
        count: total,
        message: hasCrossPage
          ? 'Ada hotspot mengarah ke frame yang belum terimpor (mungkin di Page lain, gagal render, atau tidak ikut diseleksi). Impor frame tersebut dengan mode Perbarui agar tersambung otomatis, atau atur lewat Perbaiki Semua.'
          : 'Ada hotspot navigasi/overlay tanpa screen tujuan. Periksa koneksi di Figma atau atur lewat Perbaiki Semua.',
        frames: rows.rows.slice(0, 25).map((r) => `${r.name} (${r.cnt})`),
      },
    ];
  } catch {
    return [];
  }
}

export async function clonePrototypeForStudy(
  sourceStudyId: string,
  targetStudyId: string,
  connection: Pick<typeof db, 'select' | 'insert'> = db,
): Promise<{ screenIdMap: Map<string, string>; hotspotIdMap: Map<string, string> }> {
  const screenIdMap = new Map<string, string>();
  const hotspotIdMap = new Map<string, string>();

  const screens = await connection
    .select()
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, sourceStudyId))
    .orderBy(asc(prototypeScreens.orderIndex));

  const SCREEN_INSERT_CHUNK = 5;
  const screenValues = screens.map((s) => {
    const newId = crypto.randomUUID();
    screenIdMap.set(s.id, newId);
    return {
      id: newId,
      studyId: targetStudyId,
      figmaNodeId: s.figmaNodeId,
      name: s.name,
      orderIndex: s.orderIndex,
      width: s.width,
      height: s.height,
      scrollDirection: s.scrollDirection,
      fixedTopPx: s.fixedTopPx,
      fixedBottomPx: s.fixedBottomPx,
      imageBytes: s.imageBytes,
      mimeType: s.mimeType,
    };
  });

  for (let i = 0; i < screenValues.length; i += SCREEN_INSERT_CHUNK) {
    await connection.insert(prototypeScreens).values(screenValues.slice(i, i + SCREEN_INSERT_CHUNK));
  }

  const hotspots = await connection
    .select()
    .from(prototypeHotspots)
    .where(eq(prototypeHotspots.studyId, sourceStudyId));

  const HOTSPOT_INSERT_CHUNK = 250;
  const hotspotValues = hotspots.flatMap((h) => {
    const newScreenId = screenIdMap.get(h.screenId);
    if (!newScreenId) return [];
    const newId = crypto.randomUUID();
    hotspotIdMap.set(h.id, newId);
    const newTargetId = h.targetScreenId ? (screenIdMap.get(h.targetScreenId) ?? null) : null;
    return [{
      id: newId,
      studyId: targetStudyId,
      screenId: newScreenId,
      figmaNodeId: h.figmaNodeId,
      label: h.label,
      xPct: h.xPct,
      yPct: h.yPct,
      wPct: h.wPct,
      hPct: h.hPct,
      actionType: h.actionType,
      targetScreenId: newTargetId,
      targetFigmaNodeId: h.targetFigmaNodeId || '',
      transitionType: h.transitionType,
      overlayPosition: h.overlayPosition,
    }];
  });

  for (let i = 0; i < hotspotValues.length; i += HOTSPOT_INSERT_CHUNK) {
    await connection.insert(prototypeHotspots).values(hotspotValues.slice(i, i + HOTSPOT_INSERT_CHUNK));
  }

  return { screenIdMap, hotspotIdMap };
}
