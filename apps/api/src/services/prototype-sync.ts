import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import {
  FigmaDiagnosticAccumulator,
  prototypeSyncHotspotItemSchema,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type FigmaPlanHotspot,
  type PrototypeActionPayload,
  type PrototypeActionStep,
  type PrototypeActionType,
  type PrototypeOverlayPosition,
  type PrototypeScreenKind,
  type PrototypeScreenMeta,
  type PrototypeScrollDirection,
  type PrototypeTransitionType,
  type PrototypeTriggerConfig,
  type PrototypeTriggerType,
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

export const PROTOTYPE_SYNC_TOKEN_TTL_SEC = 24 * 60 * 60;

export async function signPrototypeSyncToken(studyId: string, userId: string): Promise<string> {
  return new SignJWT({ purpose: 'prototype_sync', studyId, userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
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
  screenKind: prototypeScreens.screenKind,
  screenMeta: prototypeScreens.screenMeta,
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
    screenKind: (row.screenKind as PrototypeScreenKind) || 'screen',
    screenMeta: (row.screenMeta as PrototypeScreenMeta) || {},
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
    zIndex: row.zIndex ?? 0,
    triggerType: (row.triggerType as PrototypeTriggerType) || 'on_click',
    triggerConfig: (row.triggerConfig as PrototypeTriggerConfig) || {},
    actionType: (row.actionType as PrototypeActionType) || 'navigate',
    actionPayload: (row.actionPayload as PrototypeActionPayload) || {},
    targetScreenId: row.targetScreenId,
    targetFigmaNodeId: row.targetFigmaNodeId || '',
    transitionType: (row.transitionType as PrototypeTransitionType) || 'instant',
    overlayPosition: (row.overlayPosition as PrototypeOverlayPosition) || 'center',
  };
}

function resolveActionSteps(
  steps: PrototypeActionStep[] | undefined,
  nodeToScreenId: Map<string, string>,
  sectionToScreenId: Map<string, string>,
): { steps: PrototypeActionStep[] | undefined; changed: boolean } {
  if (!Array.isArray(steps) || steps.length === 0) return { steps, changed: false };
  let changed = false;
  const next = steps.map((step) => {
    const out: PrototypeActionStep = { ...step };
    if (out.targetFigmaNodeId) {
      const safe = sanitizeFigmaNodeId(out.targetFigmaNodeId);
      const resolved = nodeToScreenId.get(safe) ?? sectionToScreenId.get(safe) ?? null;
      if (resolved && out.targetScreenId !== resolved) {
        out.targetScreenId = resolved;
        changed = true;
      }
    }
    if (out.targetSectionFigmaNodeId) {
      const safeSec = sanitizeFigmaNodeId(out.targetSectionFigmaNodeId);
      const resolvedSec = sectionToScreenId.get(safeSec) ?? null;
      if (resolvedSec && !out.targetScreenId) {
        out.targetScreenId = resolvedSec;
        changed = true;
      }
    }
    if (out.targetVariantFigmaNodeId) {
      const safeVar = sanitizeFigmaNodeId(out.targetVariantFigmaNodeId);
      const resolvedVar = nodeToScreenId.get(safeVar) ?? null;
      if (resolvedVar && out.targetVariantScreenId !== resolvedVar) {
        out.targetVariantScreenId = resolvedVar;
        changed = true;
      }
    }
    if (Array.isArray(out.conditionalBlocks) && out.conditionalBlocks.length > 0) {
      out.conditionalBlocks = out.conditionalBlocks.map((blk) => {
        const sub = resolveActionSteps(blk.actions, nodeToScreenId, sectionToScreenId);
        if (sub.changed) changed = true;
        return { ...blk, actions: sub.steps ?? [] };
      });
    }
    return out;
  });
  return { steps: next, changed };
}

export function resolveActionPayloadScreenIds(
  payload: PrototypeActionPayload | null | undefined,
  nodeToScreenId: Map<string, string>,
  sectionToScreenId: Map<string, string>,
): { payload: PrototypeActionPayload; changed: boolean } {
  if (!payload || typeof payload !== 'object') return { payload: {}, changed: false };
  let changed = false;
  const out: PrototypeActionPayload = { ...payload };

  if (out.targetVariantFigmaNodeId) {
    const safeVar = sanitizeFigmaNodeId(out.targetVariantFigmaNodeId);
    const resolvedVar = nodeToScreenId.get(safeVar) ?? null;
    if (resolvedVar && out.targetVariantScreenId !== resolvedVar) {
      out.targetVariantScreenId = resolvedVar;
      changed = true;
    }
  }
  if (Array.isArray(out.actions)) {
    const sub = resolveActionSteps(out.actions, nodeToScreenId, sectionToScreenId);
    if (sub.changed) {
      out.actions = sub.steps;
      changed = true;
    }
  }
  if (Array.isArray(out.conditionalBlocks)) {
    out.conditionalBlocks = out.conditionalBlocks.map((blk) => {
      const sub = resolveActionSteps(blk.actions, nodeToScreenId, sectionToScreenId);
      if (sub.changed) changed = true;
      return { ...blk, actions: sub.steps ?? [] };
    });
  }

  return { payload: out, changed };
}

export function resolveScreenMetaScreenIds(
  meta: PrototypeScreenMeta | null | undefined,
  nodeToScreenId: Map<string, string>,
): { meta: PrototypeScreenMeta; changed: boolean } {
  if (!meta || typeof meta !== 'object') return { meta: {}, changed: false };
  let changed = false;
  const out: PrototypeScreenMeta = { ...meta };

  if (Array.isArray(out.interactiveInstances)) {
    out.interactiveInstances = out.interactiveInstances.map((inst) => {
      const safeVar = sanitizeFigmaNodeId(inst.initialVariantFigmaNodeId);
      const resolved = nodeToScreenId.get(safeVar) ?? null;
      if (resolved && inst.initialVariantScreenId !== resolved) {
        changed = true;
        return { ...inst, initialVariantScreenId: resolved };
      }
      return inst;
    });
  }

  if (Array.isArray(out.nestedScrollLayers)) {
    out.nestedScrollLayers = out.nestedScrollLayers.map((layer) => {
      const safe = sanitizeFigmaNodeId(layer.layerFigmaNodeId);
      const resolved = nodeToScreenId.get(safe) ?? null;
      if (resolved && layer.layerScreenId !== resolved) {
        changed = true;
        return { ...layer, layerScreenId: resolved };
      }
      return layer;
    });
  }

  if (Array.isArray(out.fixedLayers)) {
    out.fixedLayers = out.fixedLayers.map((layer) => {
      const safe = sanitizeFigmaNodeId(layer.layerFigmaNodeId);
      const resolved = nodeToScreenId.get(safe) ?? null;
      if (resolved && layer.layerScreenId !== resolved) {
        changed = true;
        return { ...layer, layerScreenId: resolved };
      }
      return layer;
    });
  }

  if (Array.isArray(out.variableBindings)) {
    out.variableBindings = out.variableBindings.map((b) => {
      if (!b.layerFigmaNodeId) return b;
      const safe = sanitizeFigmaNodeId(b.layerFigmaNodeId);
      const resolved = nodeToScreenId.get(safe) ?? null;
      if (resolved && b.layerScreenId !== resolved) {
        changed = true;
        return { ...b, layerScreenId: resolved };
      }
      return b;
    });
  }

  return { meta: out, changed };
}

function remapActionStepsIds(
  steps: PrototypeActionStep[] | undefined,
  screenIdMap: Map<string, string>,
): PrototypeActionStep[] | undefined {
  if (!Array.isArray(steps)) return steps;
  return steps.map((step) => ({
    ...step,
    ...(step.targetScreenId
      ? { targetScreenId: screenIdMap.get(step.targetScreenId) ?? null }
      : {}),
    ...(step.targetVariantScreenId
      ? { targetVariantScreenId: screenIdMap.get(step.targetVariantScreenId) ?? null }
      : {}),
    ...(Array.isArray(step.conditionalBlocks)
      ? {
          conditionalBlocks: step.conditionalBlocks.map((blk) => ({
            ...blk,
            actions: remapActionStepsIds(blk.actions, screenIdMap) ?? [],
          })),
        }
      : {}),
  }));
}

function remapActionPayloadIds(
  payload: PrototypeActionPayload | null | undefined,
  screenIdMap: Map<string, string>,
): PrototypeActionPayload {
  if (!payload || typeof payload !== 'object') return {};
  return {
    ...payload,
    ...(payload.targetVariantScreenId
      ? { targetVariantScreenId: screenIdMap.get(payload.targetVariantScreenId) ?? null }
      : {}),
    ...(Array.isArray(payload.actions)
      ? { actions: remapActionStepsIds(payload.actions, screenIdMap) }
      : {}),
    ...(Array.isArray(payload.conditionalBlocks)
      ? {
          conditionalBlocks: payload.conditionalBlocks.map((blk) => ({
            ...blk,
            actions: remapActionStepsIds(blk.actions, screenIdMap) ?? [],
          })),
        }
      : {}),
  };
}

function remapScreenMetaIds(
  meta: PrototypeScreenMeta | null | undefined,
  screenIdMap: Map<string, string>,
): PrototypeScreenMeta {
  if (!meta || typeof meta !== 'object') return {};
  return {
    ...meta,
    ...(Array.isArray(meta.interactiveInstances)
      ? {
          interactiveInstances: meta.interactiveInstances.map((inst) => ({
            ...inst,
            initialVariantScreenId: inst.initialVariantScreenId
              ? (screenIdMap.get(inst.initialVariantScreenId) ?? null)
              : null,
          })),
        }
      : {}),
    ...(Array.isArray(meta.nestedScrollLayers)
      ? {
          nestedScrollLayers: meta.nestedScrollLayers.map((l) => ({
            ...l,
            layerScreenId: l.layerScreenId ? (screenIdMap.get(l.layerScreenId) ?? null) : null,
          })),
        }
      : {}),
    ...(Array.isArray(meta.fixedLayers)
      ? {
          fixedLayers: meta.fixedLayers.map((l) => ({
            ...l,
            layerScreenId: l.layerScreenId ? (screenIdMap.get(l.layerScreenId) ?? null) : null,
          })),
        }
      : {}),
    ...(Array.isArray(meta.variableBindings)
      ? {
          variableBindings: meta.variableBindings.map((b) => ({
            ...b,
            ...(b.layerScreenId !== undefined
              ? { layerScreenId: b.layerScreenId ? (screenIdMap.get(b.layerScreenId) ?? null) : null }
              : {}),
          })),
        }
      : {}),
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
      zIndex: parsed.data.zIndex,
      triggerType: parsed.data.triggerType,
      triggerConfig: parsed.data.triggerConfig as PrototypeTriggerConfig,
      actionType: parsed.data.actionType,
      actionPayload: parsed.data.actionPayload as PrototypeActionPayload,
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
  preloadedScreens?: {
    id: string;
    figmaNodeId: string;
    screenKind?: string;
    screenMeta?: PrototypeScreenMeta | null;
  }[];
}): Promise<{ screenCount: number; hotspotCount: number }> {
  const screens =
    params.preloadedScreens ??
    (await db
      .select({
        id: prototypeScreens.id,
        figmaNodeId: prototypeScreens.figmaNodeId,
        screenKind: prototypeScreens.screenKind,
        screenMeta: prototypeScreens.screenMeta,
      })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, params.studyId))
      .orderBy(asc(prototypeScreens.orderIndex)));

  const nodeToScreenId = new Map<string, string>();
  const sectionToScreenId = new Map<string, string>();
  let primaryScreenCount = 0;

  for (const s of screens) {
    if (!s.screenKind || s.screenKind === 'screen') primaryScreenCount += 1;
    if (s.figmaNodeId) nodeToScreenId.set(s.figmaNodeId, s.id);
    const secId = s.screenMeta?.sectionFigmaNodeId;
    if (secId && !sectionToScreenId.has(secId) && (!s.screenKind || s.screenKind === 'screen')) {
      sectionToScreenId.set(secId, s.id);
    }
  }

  const incomingMapped = params.hotspots
    .map((h, idx) => {
      const screenId = nodeToScreenId.get(h.screenFigmaNodeId);
      if (!screenId) return null;
      const targetFigma = h.targetFigmaNodeId ? sanitizeFigmaNodeId(h.targetFigmaNodeId) : '';
      const rawPayload = (h.actionPayload ?? {}) as PrototypeActionPayload;
      const { payload: resolvedPayload } = resolveActionPayloadScreenIds(
        rawPayload,
        nodeToScreenId,
        sectionToScreenId,
      );
      const targetScreenId = targetFigma
        ? (nodeToScreenId.get(targetFigma) ?? sectionToScreenId.get(targetFigma) ?? null)
        : resolvedPayload.targetSectionFigmaNodeId
          ? (sectionToScreenId.get(sanitizeFigmaNodeId(resolvedPayload.targetSectionFigmaNodeId)) ??
            null)
          : null;

      return {
        screenId,
        figmaNodeId: sanitizeFigmaNodeId(h.figmaNodeId || ''),
        label: h.label.slice(0, 160),
        xPct: h.xPct,
        yPct: h.yPct,
        wPct: h.wPct,
        hPct: h.hPct,
        zIndex: typeof h.zIndex === 'number' && Number.isFinite(h.zIndex) ? h.zIndex : idx,
        triggerType: (h.triggerType ?? 'on_click') as PrototypeTriggerType,
        triggerConfig: (h.triggerConfig ?? {}) as PrototypeTriggerConfig,
        actionType: h.actionType,
        actionPayload: resolvedPayload,
        targetScreenId,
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
              triggerType: prototypeHotspots.triggerType,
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
      const key = `${row.screenId}::${row.figmaNodeId}::${row.triggerType || 'on_click'}`;
      const list = existingPool.get(key);
      if (list) list.push(row.id);
      else existingPool.set(key, [row.id]);
    }

    const toInsert: (typeof prototypeHotspots.$inferInsert)[] = [];
    const toUpdate: { id: string; item: (typeof incomingMapped)[number] }[] = [];
    const keptIds = new Set<string>();

    for (const item of incomingMapped) {
      if (item.figmaNodeId) {
        const key = `${item.screenId}::${item.figmaNodeId}::${item.triggerType}`;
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
              zIndex: item.zIndex,
              triggerType: item.triggerType,
              triggerConfig: item.triggerConfig,
              actionType: item.actionType,
              actionPayload: item.actionPayload,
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

    return { screenCount: primaryScreenCount || screens.length, hotspotCount: incomingMapped.length };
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

  return { screenCount: primaryScreenCount || screens.length, hotspotCount: incomingMapped.length };
}

export async function relinkPrototypeHotspots(studyId: string): Promise<number> {
  let relinked = 0;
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
    relinked += Number(res.rowCount ?? 0);

    // Resolve screenMeta (interactiveInstances, nestedScrollLayers, fixedLayers, variableBindings)
    // and nested actionPayload targets (SECTION, CHANGE_TO variants, multi-action chains, conditionals)
    const screens = await db
      .select({
        id: prototypeScreens.id,
        figmaNodeId: prototypeScreens.figmaNodeId,
        screenKind: prototypeScreens.screenKind,
        screenMeta: prototypeScreens.screenMeta,
      })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, studyId))
      .orderBy(asc(prototypeScreens.orderIndex));

    const nodeToScreenId = new Map<string, string>();
    const sectionToScreenId = new Map<string, string>();
    for (const s of screens) {
      if (s.figmaNodeId) nodeToScreenId.set(s.figmaNodeId, s.id);
      const secId = s.screenMeta?.sectionFigmaNodeId;
      if (secId && !sectionToScreenId.has(secId) && s.screenKind === 'screen') {
        sectionToScreenId.set(secId, s.id);
      }
    }

    const screenMetaUpdates: { id: string; meta: PrototypeScreenMeta }[] = [];
    for (const s of screens) {
      const resolved = resolveScreenMetaScreenIds(s.screenMeta, nodeToScreenId);
      if (resolved.changed) {
        screenMetaUpdates.push({ id: s.id, meta: resolved.meta });
      }
    }
    if (screenMetaUpdates.length > 0) {
      await Promise.all(
        screenMetaUpdates.map((u) =>
          db
            .update(prototypeScreens)
            .set({ screenMeta: u.meta })
            .where(eq(prototypeScreens.id, u.id)),
        ),
      );
    }

    const allHotspots = await db
      .select({
        id: prototypeHotspots.id,
        targetScreenId: prototypeHotspots.targetScreenId,
        targetFigmaNodeId: prototypeHotspots.targetFigmaNodeId,
        actionPayload: prototypeHotspots.actionPayload,
      })
      .from(prototypeHotspots)
      .where(eq(prototypeHotspots.studyId, studyId));

    const hotspotUpdates: {
      id: string;
      targetScreenId: string | null;
      actionPayload: PrototypeActionPayload;
    }[] = [];

    for (const h of allHotspots) {
      let nextTarget = h.targetScreenId;
      let changed = false;
      if (!nextTarget && h.targetFigmaNodeId) {
        const secResolved = sectionToScreenId.get(h.targetFigmaNodeId) ?? null;
        if (secResolved) {
          nextTarget = secResolved;
          changed = true;
          relinked += 1;
        }
      }
      const resPayload = resolveActionPayloadScreenIds(
        h.actionPayload,
        nodeToScreenId,
        sectionToScreenId,
      );
      if (resPayload.changed) {
        changed = true;
      }
      if (!nextTarget && resPayload.payload.targetSectionFigmaNodeId) {
        const secId = sanitizeFigmaNodeId(resPayload.payload.targetSectionFigmaNodeId);
        const secResolved = sectionToScreenId.get(secId) ?? null;
        if (secResolved) {
          nextTarget = secResolved;
          changed = true;
          relinked += 1;
        }
      }
      if (changed) {
        hotspotUpdates.push({
          id: h.id,
          targetScreenId: nextTarget,
          actionPayload: resPayload.payload,
        });
      }
    }

    const UPDATE_CONCURRENCY = 10;
    for (let i = 0; i < hotspotUpdates.length; i += UPDATE_CONCURRENCY) {
      await Promise.all(
        hotspotUpdates.slice(i, i + UPDATE_CONCURRENCY).map((u) =>
          db
            .update(prototypeHotspots)
            .set({
              targetScreenId: u.targetScreenId,
              actionPayload: u.actionPayload,
            })
            .where(eq(prototypeHotspots.id, u.id)),
        ),
      );
    }

    return relinked;
  } catch {
    return relinked;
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
         AND s."screen_kind" = 'screen'
         AND h."action_type" IN ('navigate', 'overlay', 'swap_overlay')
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
          ? 'Ada hotspot mengarah ke frame yang belum terimpor (mungkin gagal render atau tidak ikut diseleksi). Impor frame tersebut dengan mode Perbarui agar tersambung otomatis, atau atur lewat Perbaiki Semua.'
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

  for (const s of screens) {
    screenIdMap.set(s.id, crypto.randomUUID());
  }

  const SCREEN_INSERT_CHUNK = 5;
  const screenValues = screens.map((s) => ({
    id: screenIdMap.get(s.id)!,
    studyId: targetStudyId,
    figmaNodeId: s.figmaNodeId,
    name: s.name,
    orderIndex: s.orderIndex,
    width: s.width,
    height: s.height,
    scrollDirection: s.scrollDirection,
    fixedTopPx: s.fixedTopPx,
    fixedBottomPx: s.fixedBottomPx,
    screenKind: s.screenKind,
    screenMeta: remapScreenMetaIds(s.screenMeta, screenIdMap),
    imageBytes: s.imageBytes,
    mimeType: s.mimeType,
  }));

  for (let i = 0; i < screenValues.length; i += SCREEN_INSERT_CHUNK) {
    await connection.insert(prototypeScreens).values(screenValues.slice(i, i + SCREEN_INSERT_CHUNK));
  }

  const hotspots = await connection
    .select()
    .from(prototypeHotspots)
    .where(eq(prototypeHotspots.studyId, sourceStudyId))
    .orderBy(asc(prototypeHotspots.zIndex), asc(prototypeHotspots.createdAt));

  const HOTSPOT_INSERT_CHUNK = 250;
  const hotspotValues = hotspots.flatMap((h) => {
    const newScreenId = screenIdMap.get(h.screenId);
    if (!newScreenId) return [];
    const newId = crypto.randomUUID();
    hotspotIdMap.set(h.id, newId);
    const newTargetId = h.targetScreenId ? (screenIdMap.get(h.targetScreenId) ?? null) : null;
    return [
      {
        id: newId,
        studyId: targetStudyId,
        screenId: newScreenId,
        figmaNodeId: h.figmaNodeId,
        label: h.label,
        xPct: h.xPct,
        yPct: h.yPct,
        wPct: h.wPct,
        hPct: h.hPct,
        zIndex: h.zIndex,
        triggerType: h.triggerType,
        triggerConfig: h.triggerConfig,
        actionType: h.actionType,
        actionPayload: remapActionPayloadIds(h.actionPayload, screenIdMap),
        targetScreenId: newTargetId,
        targetFigmaNodeId: h.targetFigmaNodeId || '',
        transitionType: h.transitionType,
        overlayPosition: h.overlayPosition,
      },
    ];
  });

  for (let i = 0; i < hotspotValues.length; i += HOTSPOT_INSERT_CHUNK) {
    await connection
      .insert(prototypeHotspots)
      .values(hotspotValues.slice(i, i + HOTSPOT_INSERT_CHUNK));
  }

  return { screenIdMap, hotspotIdMap };
}
