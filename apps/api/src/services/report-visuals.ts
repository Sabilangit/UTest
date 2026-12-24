import { and, asc, eq } from 'drizzle-orm';
import { extractScreenId, normalizeUrl, screenPageUrl } from '@utest/shared';
import { db } from '../db/index.js';
import {
  clickEvents,
  missions,
  pageSnapshots,
  prototypeScreens,
  sessions,
  studies,
} from '../db/schema.js';

export interface ReportHeatmapPoint {
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
}

export interface ReportTaskVisual {
  missionId: string;
  orderIndex: number;
  title: string;
  surfaceLabel: string;
  imageUrl: string;
  width: number;
  height: number;
  totalClicks: number;
  issueClicks: number;
  points: ReportHeatmapPoint[];
}

const MAX_POINTS_PER_TASK = 250;

export async function getStudyReportVisuals(
  study: Pick<typeof studies.$inferSelect, 'id' | 'targetType'>,
  opts?: { shareToken?: string },
): Promise<ReportTaskVisual[]> {
  const [studyMissions, rawClicks, screens, snapshots] = await Promise.all([
    db
      .select({
        id: missions.id,
        orderIndex: missions.orderIndex,
        title: missions.title,
        startUrl: missions.startUrl,
      })
      .from(missions)
      .where(eq(missions.studyId, study.id))
      .orderBy(asc(missions.orderIndex)),
    db
      .select({
        missionId: clickEvents.missionId,
        pageUrl: clickEvents.pageUrl,
        xPct: clickEvents.xPct,
        yPct: clickEvents.yPct,
        isWrongClick: clickEvents.isWrongClick,
        isRageClick: clickEvents.isRageClick,
        isDeadClick: clickEvents.isDeadClick,
      })
      .from(clickEvents)
      .innerJoin(sessions, eq(sessions.id, clickEvents.sessionId))
      .where(
        and(
          eq(clickEvents.studyId, study.id),
          eq(sessions.isPreview, false),
          eq(sessions.excludedFromStats, false),
        ),
      ),
    study.targetType === 'prototype'
      ? db
          .select({
            id: prototypeScreens.id,
            name: prototypeScreens.name,
            width: prototypeScreens.width,
            height: prototypeScreens.height,
            orderIndex: prototypeScreens.orderIndex,
            updatedAt: prototypeScreens.updatedAt,
          })
          .from(prototypeScreens)
          .where(
            and(
              eq(prototypeScreens.studyId, study.id),
              eq(prototypeScreens.screenKind, 'screen'),
            ),
          )
          .orderBy(asc(prototypeScreens.orderIndex))
      : Promise.resolve([]),
    study.targetType === 'web'
      ? db
          .select({
            id: pageSnapshots.id,
            normalizedUrl: pageSnapshots.normalizedUrl,
            mimeType: pageSnapshots.mimeType,
            docW: pageSnapshots.docW,
            docH: pageSnapshots.docH,
          })
          .from(pageSnapshots)
          .where(eq(pageSnapshots.studyId, study.id))
      : Promise.resolve([]),
  ]);

  const visuals: ReportTaskVisual[] = [];

  if (study.targetType === 'prototype') {
    if (screens.length === 0) return [];
    const screenById = new Map(screens.map((s) => [s.id, s]));

    for (const m of studyMissions) {
      const mClicks = rawClicks.filter((c) => c.missionId === m.id);
      // Prefer screen with most clicks for this mission; fall back to mission startUrl screen or first screen
      const countsByScreen = new Map<string, number>();
      for (const c of mClicks) {
        const sid = extractScreenId(c.pageUrl);
        if (sid && screenById.has(sid)) {
          countsByScreen.set(sid, (countsByScreen.get(sid) ?? 0) + 1);
        }
      }
      let bestScreenId: string | null = null;
      let bestCount = -1;
      for (const [sid, cnt] of countsByScreen.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestScreenId = sid;
        }
      }
      if (!bestScreenId) {
        const startSid = extractScreenId(m.startUrl);
        bestScreenId = startSid && screenById.has(startSid) ? startSid : screens[0].id;
      }
      const screen = screenById.get(bestScreenId);
      if (!screen) continue;

      const targetUrl = screenPageUrl(screen.id);
      const matchingClicks = mClicks.filter((c) => c.pageUrl === targetUrl);
      const issueClicks = matchingClicks.filter(
        (c) => c.isWrongClick || c.isRageClick || c.isDeadClick,
      ).length;

      visuals.push({
        missionId: m.id,
        orderIndex: m.orderIndex,
        title: m.title,
        surfaceLabel: screen.name,
        imageUrl: `/api/public/prototype/screens/${screen.id}/image?v=${screen.updatedAt.getTime()}`,
        width: screen.width,
        height: screen.height,
        totalClicks: matchingClicks.length,
        issueClicks,
        points: matchingClicks.slice(0, MAX_POINTS_PER_TASK).map((c) => ({
          xPct: c.xPct,
          yPct: c.yPct,
          isWrongClick: c.isWrongClick,
          isRageClick: c.isRageClick,
          isDeadClick: c.isDeadClick,
        })),
      });
    }
    return visuals;
  }

  // Web study: attach uploaded image snapshots when available
  const imageSnapshots = snapshots.filter((s) => s.mimeType.toLowerCase().startsWith('image/'));
  if (imageSnapshots.length === 0) return [];
  const snapByNormUrl = new Map(imageSnapshots.map((s) => [s.normalizedUrl, s]));

  for (const m of studyMissions) {
    const mClicks = rawClicks.filter((c) => c.missionId === m.id);
    const countsByNorm = new Map<string, number>();
    for (const c of mClicks) {
      const norm = normalizeUrl(c.pageUrl);
      if (snapByNormUrl.has(norm)) {
        countsByNorm.set(norm, (countsByNorm.get(norm) ?? 0) + 1);
      }
    }
    let bestNorm: string | null = null;
    let bestCount = -1;
    for (const [norm, cnt] of countsByNorm.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestNorm = norm;
      }
    }
    if (!bestNorm) {
      const startNorm = normalizeUrl(m.startUrl);
      if (snapByNormUrl.has(startNorm)) bestNorm = startNorm;
    }
    if (!bestNorm) continue;

    const snap = snapByNormUrl.get(bestNorm)!;
    const matchingClicks = mClicks.filter((c) => normalizeUrl(c.pageUrl) === bestNorm);
    const issueClicks = matchingClicks.filter(
      (c) => c.isWrongClick || c.isRageClick || c.isDeadClick,
    ).length;

    const imageUrl = opts?.shareToken
      ? `/api/public/reports/${encodeURIComponent(opts.shareToken)}/snapshot/${snap.id}`
      : `/api/studies/${study.id}/heatmap/snapshot/${snap.id}`;

    visuals.push({
      missionId: m.id,
      orderIndex: m.orderIndex,
      title: m.title,
      surfaceLabel: bestNorm,
      imageUrl,
      width: snap.docW,
      height: snap.docH,
      totalClicks: matchingClicks.length,
      issueClicks,
      points: matchingClicks.slice(0, MAX_POINTS_PER_TASK).map((c) => ({
        xPct: c.xPct,
        yPct: c.yPct,
        isWrongClick: c.isWrongClick,
        isRageClick: c.isRageClick,
        isDeadClick: c.isDeadClick,
      })),
    });
  }

  return visuals;
}
