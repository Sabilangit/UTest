import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  buildMissionPathAnalysis,
  extractScreenId,
  findShortestScreenPath,
  normalizeUrl,
  screenPageUrl,
  type MissionPathAnalysis,
  type MissionResultStatus,
} from '@utest/shared';
import { db, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  clickEvents,
  missionResults,
  missions,
  prototypeHotspots,
  prototypeScreens,
  sessions,
  studies,
} from '../db/schema.js';
import { matchesAnalyticsSegment, type AnalyticsSegmentationFilters } from './report-tables.js';

function shortenWebUrlLabel(rawUrl: string): string {
  const norm = normalizeUrl(rawUrl);
  try {
    const u = new URL(norm);
    const path = `${u.pathname}${u.hash || ''}`;
    return path || '/';
  } catch {
    return norm || '/';
  }
}

export async function getStudyPathAnalysis(
  study: typeof studies.$inferSelect,
  filters?: AnalyticsSegmentationFilters,
  onlyMissionId?: string,
): Promise<{ tasks: MissionPathAnalysis[] }> {
  await ensureResearchUpgradeSchema();

  const [studyMissions, rawSessions, screens, hotspots] = await Promise.all([
    db
      .select()
      .from(missions)
      .where(
        onlyMissionId
          ? and(eq(missions.studyId, study.id), eq(missions.id, onlyMissionId))
          : eq(missions.studyId, study.id),
      )
      .orderBy(asc(missions.orderIndex)),
    db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.studyId, study.id),
          eq(sessions.isPreview, false),
          eq(sessions.excludedFromStats, false),
        ),
      )
      .orderBy(asc(sessions.participantSeq)),
    study.targetType === 'prototype'
      ? db
          .select({
            id: prototypeScreens.id,
            name: prototypeScreens.name,
            updatedAt: prototypeScreens.updatedAt,
          })
          .from(prototypeScreens)
          .where(
            and(
              eq(prototypeScreens.studyId, study.id),
              eq(prototypeScreens.screenKind, 'screen'),
            ),
          )
      : Promise.resolve([]),
    study.targetType === 'prototype'
      ? db
          .select({
            screenId: prototypeHotspots.screenId,
            actionType: prototypeHotspots.actionType,
            actionPayload: prototypeHotspots.actionPayload,
            targetScreenId: prototypeHotspots.targetScreenId,
          })
          .from(prototypeHotspots)
          .where(eq(prototypeHotspots.studyId, study.id))
      : Promise.resolve([]),
  ]);

  const filteredSessions = rawSessions.filter((s) => matchesAnalyticsSegment(s, filters));
  const sessionIds = filteredSessions.map((s) => s.id);
  const sessionMap = new Map(filteredSessions.map((s) => [s.id, s]));
  const missionIds = studyMissions.map((m) => m.id);

  const [results, clicks] =
    sessionIds.length > 0 && missionIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(missionResults)
            .where(
              and(
                inArray(missionResults.sessionId, sessionIds),
                inArray(missionResults.missionId, missionIds),
              ),
            ),
          db
            .select({
              sessionId: clickEvents.sessionId,
              missionId: clickEvents.missionId,
              pageUrl: clickEvents.pageUrl,
              timestampMs: clickEvents.timestampMs,
              isWrongClick: clickEvents.isWrongClick,
              isRageClick: clickEvents.isRageClick,
              isDeadClick: clickEvents.isDeadClick,
            })
            .from(clickEvents)
            .where(
              and(
                eq(clickEvents.studyId, study.id),
                inArray(clickEvents.sessionId, sessionIds),
                inArray(clickEvents.missionId, missionIds),
              ),
            )
            .orderBy(asc(clickEvents.timestampMs)),
        ])
      : [[], []];

  const screenById = new Map(screens.map((s) => [s.id, s]));

  const resolveStep = (key: string): { label: string; imageUrl?: string | null } => {
    if (study.targetType === 'prototype') {
      const sid = extractScreenId(key) ?? key;
      const scr = screenById.get(sid);
      if (scr) {
        return {
          label: scr.name,
          imageUrl: `/api/public/prototype/screens/${scr.id}/image?v=${scr.updatedAt.getTime()}`,
        };
      }
    }
    return { label: shortenWebUrlLabel(key), imageUrl: null };
  };

  const tasks: MissionPathAnalysis[] = studyMissions.map((m) => {
    const mResults = results
      .filter((r) => r.missionId === m.id)
      .sort((a, b) => {
        const sa = sessionMap.get(a.sessionId)?.participantSeq ?? 0;
        const sb = sessionMap.get(b.sessionId)?.participantSeq ?? 0;
        return sa - sb;
      });

    const mClicks = clicks
      .filter((c) => c.missionId === m.id)
      .map((c) => {
        const stepKey =
          study.targetType === 'prototype'
            ? (extractScreenId(c.pageUrl) ? screenPageUrl(extractScreenId(c.pageUrl)!) : c.pageUrl)
            : normalizeUrl(c.pageUrl);
        return {
          sessionId: c.sessionId,
          stepKey,
          timestampMs: Number(c.timestampMs),
          isWrongClick: c.isWrongClick,
          isRageClick: c.isRageClick,
          isDeadClick: c.isDeadClick,
        };
      });

    let startStepKey: string | null = null;
    let expectedShortestSteps: number | null = null;

    if (study.targetType === 'prototype') {
      const startSid = extractScreenId(m.startUrl) ?? screens[0]?.id ?? null;
      if (startSid) startStepKey = screenPageUrl(startSid);
      if (startSid && m.successType === 'screen_reached' && m.successValue) {
        const targetSid = extractScreenId(m.successValue) ?? m.successValue;
        const shortest = findShortestScreenPath(screens, hotspots, startSid, targetSid);
        if (shortest && shortest.length > 0) {
          expectedShortestSteps = shortest.length;
        }
      }
    } else if (m.startUrl) {
      startStepKey = normalizeUrl(m.startUrl);
    }

    return buildMissionPathAnalysis({
      missionId: m.id,
      orderIndex: m.orderIndex,
      title: m.title,
      startStepKey,
      expectedShortestSteps,
      resolveStep,
      attempts: mResults.map((r) => {
        const sess = sessionMap.get(r.sessionId);
        return {
          sessionId: r.sessionId,
          participantCode: `R${sess?.participantSeq ?? '?'}`,
          status: r.status as MissionResultStatus,
          durationSec:
            r.durationMs !== null ? Math.round((r.durationMs / 1000) * 100) / 100 : 0,
          usedHint: r.usedHint,
          offPathCount: r.offPathCount,
        };
      }),
      clicks: mClicks,
    });
  });

  return { tasks };
}
