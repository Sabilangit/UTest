import { asc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type {
  PrototypeActionType,
  PrototypeOverlayPosition,
  PrototypeScrollDirection,
  PrototypeTransitionType,
} from '@utest/shared';
import { env } from '../config/env.js';
import { db } from '../db/index.js';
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
    transitionType: (row.transitionType as PrototypeTransitionType) || 'instant',
    overlayPosition: (row.overlayPosition as PrototypeOverlayPosition) || 'center',
  };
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
      transitionType: h.transitionType,
      overlayPosition: h.overlayPosition,
    }];
  });

  for (let i = 0; i < hotspotValues.length; i += HOTSPOT_INSERT_CHUNK) {
    await connection.insert(prototypeHotspots).values(hotspotValues.slice(i, i + HOTSPOT_INSERT_CHUNK));
  }

  return { screenIdMap, hotspotIdMap };
}
