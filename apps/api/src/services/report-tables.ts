import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Context } from 'hono';
import {
  INVITE_SOURCES,
  PARTICIPANT_PIN_TAG_PREFIX,
  buildAutoIssueFlags,
  buildOpenTextInsights,
  buildStudyDropoffFunnel,
  calculateSusBreakdown,
  computeAdjustedWaldCI,
  computeDescriptiveStats,
  computeSegmentCrossTabs,
  computeUsabilityMetrics,
  formatMissionObjective,
  generateNarrativeSummary,
  getSusInterpretation,
  hasAttemptError,
  normalizeGuardrailConfig,
  type HintSource,
  type InviteSource,
  type MissionResultStatus,
  type NarrativeTaskStat,
  type OpenTextQuoteInput,
  type ProfileFieldDef,
  type ResponseTimelinePoint,
  type SessionStatus,
  type TaskScenarioRow,
  type UsabilityMetricTaskInput,
  type ViewportBucket,
} from '@utest/shared';
import { db, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  missionResults,
  missions,
  replayNotes,
  sessions,
  studies,
  studyRetests,
  surveyAnswers,
  surveyQuestions,
} from '../db/schema.js';
import { summarizeSegmentCapacity } from './recruitment.js';
import { resolveExpiredDropOffs } from './dropoff-resolver.js';
import { getStudyIssuesWithEvidence } from './issue-synthesis.js';
import {
  coalesceAnalyticsCompute,
  getCachedStudyMissions,
  getCachedSurveyQuestions,
} from './cache.js';

export interface AnalyticsSegmentationFilters {
  viewport?: ViewportBucket;
  profileFieldId?: string;
  profileValue?: string;
  profileFilters?: Record<string, string>;
  inviteSource?: InviteSource | 'unknown';
  sessionStatus?: SessionStatus;
  dateFrom?: string;
  dateTo?: string;
}

export function parseSegmentationFilters(c: Context): AnalyticsSegmentationFilters {
  const rawViewport = c.req.query('viewport');
  const viewport: ViewportBucket | undefined =
    rawViewport === 'desktop' || rawViewport === 'tablet' || rawViewport === 'mobile'
      ? rawViewport
      : undefined;

  const profileFieldId = c.req.query('profileField')?.trim() || undefined;
  const profileValue = c.req.query('profileValue')?.trim() || undefined;

  const profileFilters: Record<string, string> = {};
  if (profileFieldId && profileValue) {
    profileFilters[profileFieldId] = profileValue;
  }
  const rawProfileFilters = c.req.query('profileFilters');
  if (rawProfileFilters) {
    try {
      const parsed = JSON.parse(rawProfileFilters) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const cleanK = k.trim();
          const cleanV = typeof v === 'string' ? v.trim() : '';
          if (cleanK && cleanV) profileFilters[cleanK] = cleanV;
        }
      }
    } catch {
      // ignore malformed filter JSON
    }
  }

  const rawInvite = c.req.query('inviteSource')?.trim();
  const inviteSource: InviteSource | 'unknown' | undefined =
    rawInvite === 'direct' ||
    rawInvite === 'whatsapp' ||
    rawInvite === 'qr' ||
    rawInvite === 'unknown'
      ? rawInvite
      : undefined;

  const rawStatus = c.req.query('sessionStatus')?.trim();
  const sessionStatus: SessionStatus | undefined =
    rawStatus === 'completed' || rawStatus === 'abandoned' || rawStatus === 'in_progress'
      ? rawStatus
      : undefined;

  const rawDateFrom = c.req.query('dateFrom')?.trim();
  const dateFrom = rawDateFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawDateFrom) ? rawDateFrom : undefined;

  const rawDateTo = c.req.query('dateTo')?.trim();
  const dateTo = rawDateTo && /^\d{4}-\d{2}-\d{2}$/.test(rawDateTo) ? rawDateTo : undefined;

  return {
    viewport,
    profileFieldId,
    profileValue,
    profileFilters: Object.keys(profileFilters).length > 0 ? profileFilters : undefined,
    inviteSource,
    sessionStatus,
    dateFrom,
    dateTo,
  };
}

export function hasActiveSegmentationFilters(filters?: AnalyticsSegmentationFilters): boolean {
  if (!filters) return false;
  return Boolean(
    filters.viewport ||
      (filters.profileFieldId && filters.profileValue) ||
      (filters.profileFilters && Object.keys(filters.profileFilters).length > 0) ||
      filters.inviteSource ||
      filters.sessionStatus ||
      filters.dateFrom ||
      filters.dateTo,
  );
}

export function matchesAnalyticsSegment(
  session: Pick<typeof sessions.$inferSelect, 'viewportBucket' | 'participantProfile'> & {
    inviteSource?: InviteSource | null;
    status?: string;
    startedAt?: Date | string;
  },
  filters?: AnalyticsSegmentationFilters,
): boolean {
  if (!filters) return true;
  if (filters.viewport && session.viewportBucket !== filters.viewport) return false;
  if (filters.inviteSource && (session.inviteSource ?? 'unknown') !== filters.inviteSource) {
    return false;
  }
  if (filters.sessionStatus && session.status && session.status !== filters.sessionStatus) {
    return false;
  }
  if ((filters.dateFrom || filters.dateTo) && session.startedAt) {
    const d = session.startedAt instanceof Date ? session.startedAt : new Date(session.startedAt);
    if (!Number.isNaN(d.getTime())) {
      const isoDay = d.toISOString().slice(0, 10);
      if (filters.dateFrom && isoDay < filters.dateFrom) return false;
      if (filters.dateTo && isoDay > filters.dateTo) return false;
    }
  }
  if (filters.profileFilters && Object.keys(filters.profileFilters).length > 0) {
    for (const [fid, expected] of Object.entries(filters.profileFilters)) {
      if ((session.participantProfile?.[fid] ?? '').trim() !== expected) return false;
    }
    return true;
  }
  if (!filters.profileFieldId || !filters.profileValue) return true;
  return (session.participantProfile?.[filters.profileFieldId] ?? '').trim() === filters.profileValue;
}

export async function getStudyAnalyticsAndTables(
  studyId: string,
  filters?: AnalyticsSegmentationFilters,
  preloadedStudy?: typeof studies.$inferSelect,
) {
  const pfKey = filters?.profileFilters
    ? Object.entries(filters.profileFilters)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join('&')
    : `${filters?.profileFieldId ?? ''}=${filters?.profileValue ?? ''}`;
  const cacheKey = `${studyId}|${filters?.viewport ?? ''}|${pfKey}|${filters?.inviteSource ?? ''}|${filters?.sessionStatus ?? ''}|${filters?.dateFrom ?? ''}|${filters?.dateTo ?? ''}`;
  return coalesceAnalyticsCompute(cacheKey, studyId, () =>
    computeStudyAnalyticsAndTables(studyId, filters, preloadedStudy),
  );
}

async function computeStudyAnalyticsAndTables(
  studyId: string,
  filters?: AnalyticsSegmentationFilters,
  preloadedStudy?: typeof studies.$inferSelect,
) {
  await ensureResearchUpgradeSchema();
  await resolveExpiredDropOffs(studyId);

  const [studyRow, studyMissions, allStudySessionsRaw, studyQuestions, retestRows] = await Promise.all([
    preloadedStudy
      ? Promise.resolve(preloadedStudy)
      : db.select().from(studies).where(eq(studies.id, studyId)).then((rows) => rows[0]),
    getCachedStudyMissions(studyId),
    db
      .select()
      .from(sessions)
      .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
      .orderBy(asc(sessions.participantSeq)),
    getCachedSurveyQuestions(studyId),
    db
      .select({
        sourceStudyId: studyRetests.sourceStudyId,
        sourceMissionId: studyRetests.sourceMissionId,
        targetMissionId: studyRetests.targetMissionId,
      })
      .from(studyRetests)
      .where(eq(studyRetests.targetStudyId, studyId))
      .limit(1),
  ]);
  const study = studyRow;
  if (!study) return null;

  const excludedCount = allStudySessionsRaw.filter((s) => s.excludedFromStats).length;
  const allStudySessions = allStudySessionsRaw.filter((s) => !s.excludedFromStats);

  const profileFields = (study.profileFields ?? []) as ProfileFieldDef[];
  const viewports = { desktop: 0, tablet: 0, mobile: 0 };
  const inviteSourceCounts = { direct: 0, whatsapp: 0, qr: 0, unknown: 0 };
  const statusCounts = { completed: 0, abandoned: 0, in_progress: 0 };
  const profileValuesMap: Record<string, Set<string>> = {};
  for (const pf of profileFields) {
    profileValuesMap[pf.id] = new Set<string>();
  }

  for (const s of allStudySessions) {
    if (s.viewportBucket === 'desktop') viewports.desktop += 1;
    else if (s.viewportBucket === 'tablet') viewports.tablet += 1;
    else if (s.viewportBucket === 'mobile') viewports.mobile += 1;

    const inv = (s.inviteSource ?? 'unknown') as keyof typeof inviteSourceCounts;
    if (inv in inviteSourceCounts) inviteSourceCounts[inv] += 1;
    if (s.status in statusCounts) statusCounts[s.status as keyof typeof statusCounts] += 1;

    for (const pf of profileFields) {
      const val = (s.participantProfile?.[pf.id] ?? '').trim();
      if (val) profileValuesMap[pf.id].add(val);
    }
  }

  const profileValues: Record<string, string[]> = {};
  for (const pf of profileFields) {
    profileValues[pf.id] = Array.from(profileValuesMap[pf.id]).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  }

  const filterOptions = {
    totalUnfilteredSessions: allStudySessions.length,
    excludedCount,
    viewports,
    inviteSources: inviteSourceCounts,
    statuses: statusCounts,
    profileValues,
  };

  const studySessions = allStudySessions.filter((session) =>
    matchesAnalyticsSegment(session, filters),
  );

  const sessionIds = studySessions.map((s) => s.id);
  const [allResults, allSurveyAnswers, allReplayNotes] =
    sessionIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(missionResults)
            .where(inArray(missionResults.sessionId, sessionIds)),
          db
            .select()
            .from(surveyAnswers)
            .where(inArray(surveyAnswers.sessionId, sessionIds)),
          db
            .select()
            .from(replayNotes)
            .where(and(eq(replayNotes.studyId, studyId), inArray(replayNotes.sessionId, sessionIds)))
            .orderBy(asc(replayNotes.timestampMs)),
        ])
      : [[], [], []];

  const sessionMap = new Map(studySessions.map((s) => [s.id, s]));

  const completedSessions = studySessions.filter((s) => s.status === 'completed');
  const inviteSources = [...INVITE_SOURCES, 'unknown' as const].map(source => ({
    source,
    started: studySessions.filter(session => (session.inviteSource ?? 'unknown') === source).length,
    completed: completedSessions.filter(session => (session.inviteSource ?? 'unknown') === source).length,
  }));
  const totalSessions = studySessions.length;
  const completedCount = completedSessions.length;
  const overallCompletionRate =
    totalSessions > 0 ? Math.round((completedCount / totalSessions) * 1000) / 10 : 0;

  const profiles = studySessions.map((s) => ({
    sessionId: s.id,
    participantCode: `R${s.participantSeq ?? '?'}`,
    participantName: s.participantName || 'Anonim',
    viewportBucket: s.viewportBucket,
    status: s.status,
    profile: s.participantProfile,
    startedAt: s.startedAt,
    completedAt: s.completedAt,
  }));

  const narrativeTasks: NarrativeTaskStat[] = [];
  const metricTaskInputs: UsabilityMetricTaskInput[] = [];
  const taskScenarios: TaskScenarioRow[] = studyMissions.map((mission) => {
    const guardrail = normalizeGuardrailConfig(mission.guardrailConfig);
    const checkpointCount = Array.isArray(guardrail.checkpoints) ? guardrail.checkpoints.length : 0;
    return {
      missionId: mission.id,
      orderIndex: mission.orderIndex,
      title: mission.title,
      contextText: mission.contextText ?? '',
      instruction: mission.instruction ?? '',
      hintText: mission.hintText ?? '',
      startUrl: mission.startUrl ?? '/',
      successType: mission.successType,
      successValue: mission.successValue ?? '',
      checkpointCount,
      objectiveText: formatMissionObjective({
        startUrl: mission.startUrl ?? '/',
        successType: mission.successType,
        successValue: mission.successValue ?? '',
        checkpointCount,
      }),
    };
  });
  const taskTables = studyMissions.map((mission) => {
    const rows = allResults
      .filter((r) => r.missionId === mission.id)
      .sort((a, b) => {
        const sa = sessionMap.get(a.sessionId)?.participantSeq ?? 0;
        const sb = sessionMap.get(b.sessionId)?.participantSeq ?? 0;
        return sa - sb;
      });

    let unassistedSuccessCount = 0;
    let assistedSuccessCount = 0;
    let manualHintCount = 0;
    let autoHintCount = 0;
    let wrongOrOffPathCount = 0;
    let rageOrDeadCount = 0;
    let giveUpCount = 0;
    let dropOffCount = 0;
    let issueFlaggedCount = 0;
    let wrongClickTotal = 0;
    let offPathTotal = 0;
    let rageClickTotal = 0;
    let deadClickTotal = 0;
    let hintUsedCount = 0;
    let errorAttemptCount = 0;

    const quantitative = rows.map((r) => {
      const sess = sessionMap.get(r.sessionId);
      const durationSec =
        r.durationMs !== null ? Math.round((r.durationMs / 1000) * 100) / 100 : 0;
      const isSuccess = r.status === 'success';
      const successRatePct = isSuccess ? 100 : 0;

      if (isSuccess && !r.usedHint) unassistedSuccessCount += 1;
      if (isSuccess && r.usedHint) assistedSuccessCount += 1;
      if (r.status === 'give_up') giveUpCount += 1;
      if (r.status === 'drop_off') dropOffCount += 1;
      if (r.usedHint) {
        hintUsedCount += 1;
        if (r.hintSource === 'manual') manualHintCount += 1;
        else if (r.hintSource !== 'none') autoHintCount += 1;
      }

      wrongClickTotal += r.wrongClickCount;
      offPathTotal += r.offPathCount;
      rageClickTotal += r.rageClickCount;
      deadClickTotal += r.deadClickCount;

      if (r.wrongClickCount > 0 || r.offPathCount > 0) wrongOrOffPathCount += 1;
      if (r.rageClickCount > 0 || r.deadClickCount >= 2) rageOrDeadCount += 1;
      if (
        hasAttemptError({
          status: r.status as MissionResultStatus,
          wrongClickCount: r.wrongClickCount,
          offPathCount: r.offPathCount,
          rageClickCount: r.rageClickCount,
          deadClickCount: r.deadClickCount,
        })
      ) {
        errorAttemptCount += 1;
      }

      return {
        resultId: r.id,
        sessionId: r.sessionId,
        participantCode: `R${sess?.participantSeq ?? '?'}`,
        status: r.status as MissionResultStatus,
        durationSec,
        clickCount: r.clickCount,
        wrongClickCount: r.wrongClickCount,
        offPathCount: r.offPathCount,
        rageClickCount: r.rageClickCount,
        deadClickCount: r.deadClickCount,
        usedHint: r.usedHint,
        hintSource: r.hintSource as HintSource,
        successRatePct,
      };
    });

    const qualitative = rows.map((r) => {
      const sess = sessionMap.get(r.sessionId);
      const autoFlags = buildAutoIssueFlags({
        status: r.status as MissionResultStatus,
        usedHint: r.usedHint,
        hintSource: r.hintSource as HintSource,
        wrongClickCount: r.wrongClickCount,
        offPathCount: r.offPathCount,
        rageClickCount: r.rageClickCount,
        deadClickCount: r.deadClickCount,
        seqScore: r.seqScore,
      });

      if (autoFlags.length > 0 || r.usabilityIssue.trim() !== '') {
        issueFlaggedCount += 1;
      }

      return {
        resultId: r.id,
        sessionId: r.sessionId,
        participantCode: `R${sess?.participantSeq ?? '?'}`,
        status: r.status as MissionResultStatus,
        usedHint: r.usedHint,
        hintSource: r.hintSource as HintSource,
        seqScore: r.seqScore,
        feedbackText: r.feedbackText ?? '',
        feedbackTags: Array.isArray(r.feedbackTags) ? r.feedbackTags : [],
        autoFlags,
        usabilityIssue: r.usabilityIssue,
        researcherNote: r.researcherNote,
      };
    });

    const tagCountsMap = new Map<string, number>();
    for (const q of qualitative) {
      for (const t of q.feedbackTags) {
        tagCountsMap.set(t, (tagCountsMap.get(t) ?? 0) + 1);
      }
    }
    const feedbackTagCounts = Array.from(tagCountsMap.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);

    const avgDurationSec =
      quantitative.length > 0
        ? Math.round(
            (quantitative.reduce((acc, q) => acc + q.durationSec, 0) /
              quantitative.length) *
              100,
          ) / 100
        : 0;
    const maxDurationSec =
      quantitative.length > 0
        ? Math.max(...quantitative.map((q) => q.durationSec), 0.1)
        : 1;

    const seqScores = qualitative
      .map((q) => q.seqScore)
      .filter((v): v is number => v !== null);
    const avgSeqScore =
      seqScores.length > 0
        ? Math.round((seqScores.reduce((a, b) => a + b, 0) / seqScores.length) * 10) / 10
        : null;

    narrativeTasks.push({
      orderIndex: mission.orderIndex,
      title: mission.title,
      totalAttempts: rows.length,
      unassistedSuccessCount,
      assistedSuccessCount,
      giveUpCount,
      dropOffCount,
      avgDurationSec,
      avgSeqScore,
      wrongClickTotal,
      offPathTotal,
      rageClickTotal,
      deadClickTotal,
      hintUsedCount,
    });

    metricTaskInputs.push({
      orderIndex: mission.orderIndex,
      title: mission.title,
      totalAttempts: rows.length,
      unassistedSuccessCount,
      assistedSuccessCount,
      giveUpCount,
      dropOffCount,
      avgDurationSec,
      errorAttemptCount,
      wrongClickTotal,
      offPathTotal,
      rageClickTotal,
      deadClickTotal,
    });

    const durationStats = computeDescriptiveStats(
      quantitative.filter((q) => q.durationSec > 0).map((q) => q.durationSec),
      2,
    );
    const successCI = computeAdjustedWaldCI(
      unassistedSuccessCount + assistedSuccessCount,
      quantitative.length,
    );
    const seqDistribution = [1, 2, 3, 4, 5, 6, 7].map((score) => ({
      score,
      count: seqScores.filter((v) => v === score).length,
    }));

    return {
      missionId: mission.id,
      orderIndex: mission.orderIndex,
      title: mission.title,
      issueSummary: {
        unassistedSuccessCount,
        manualHintCount,
        autoHintCount,
        wrongOrOffPathCount,
        rageOrDeadCount,
        failedCount: giveUpCount + dropOffCount,
        issueFlaggedCount,
      },
      maxDurationSec,
      quantitative,
      summary: {
        avgDurationSec,
        medianDurationSec: durationStats.n > 0 ? durationStats.median : 0,
        geometricMeanDurationSec: durationStats.geometricMean,
        sdDurationSec: durationStats.n >= 2 ? durationStats.sd : null,
        avgSeqScore,
        seqCount: seqScores.length,
        seqDistribution,
        successCiLowPct: quantitative.length > 0 ? successCI.lowPct : null,
        successCiHighPct: quantitative.length > 0 ? successCI.highPct : null,
        avgClicks:
          quantitative.length > 0
            ? Math.round(
                (quantitative.reduce((a, b) => a + b.clickCount, 0) / quantitative.length) *
                  10,
              ) / 10
            : 0,
        wrongClickTotal,
        offPathTotal,
        rageClickTotal,
        deadClickTotal,
        successRatePct:
          quantitative.length > 0
            ? Math.round(
                ((unassistedSuccessCount + assistedSuccessCount) / quantitative.length) *
                  1000,
              ) / 10
            : 0,
      },
      qualitative,
      feedbackTagCounts,
    };
  });

  // SUS tables
  const susSessions = studySessions.filter(
    (s) => Array.isArray(s.susAnswers) && s.susAnswers.length === 10,
  );
  const rawTable = susSessions.map((s) => ({
    sessionId: s.id,
    participantCode: `R${s.participantSeq ?? '?'}`,
    answers: s.susAnswers as number[],
  }));

  const calculationTable = susSessions.map((s) => {
    const breakdown = calculateSusBreakdown(s.susAnswers as number[]);
    const interp = getSusInterpretation(breakdown.totalScore);
    return {
      sessionId: s.id,
      participantCode: `R${s.participantSeq ?? '?'}`,
      convertedScores: breakdown.convertedScores,
      rawSum: breakdown.rawSum,
      totalScore: breakdown.totalScore,
      grade: interp.grade,
      adjective: interp.adjective,
      acceptability: interp.acceptability,
    };
  });

  const avgSusScore =
    calculationTable.length > 0
      ? Math.round(
          (calculationTable.reduce((a, b) => a + b.totalScore, 0) /
            calculationTable.length) *
            10,
        ) / 10
      : null;

  const susInterpretation =
    avgSusScore !== null ? getSusInterpretation(avgSusScore) : null;

  const narrativeSummary = generateNarrativeSummary({
    studyTitle: study.title,
    completedSessionCount: completedCount,
    totalSessionCount: totalSessions,
    overallCompletionRate,
    avgSusScore,
    tasks: narrativeTasks,
  });

  const allTaskDurations = taskTables.flatMap((t) => t.quantitative.map((q) => q.durationSec));
  const avgTaskDurationSec =
    allTaskDurations.length > 0
      ? Math.round(
          (allTaskDurations.reduce((a, b) => a + b, 0) / allTaskDurations.length) * 10,
        ) / 10
      : 0;

  const customSurvey = studyQuestions.map((q) => {
    const qAnswers = allSurveyAnswers
      .filter((a) => a.questionId === q.id && a.answerValue.trim() !== '')
      .sort((a, b) => {
        const sa = sessionMap.get(a.sessionId)?.participantSeq ?? 0;
        const sb = sessionMap.get(b.sessionId)?.participantSeq ?? 0;
        return sa - sb;
      });

    const responseCount = qAnswers.length;
    let avgScale: number | null = null;
    let distribution: { label: string; count: number; pct: number }[] = [];

    if (q.questionType === 'scale_5') {
      const nums = qAnswers
        .map((a) => Number(a.answerValue.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
      if (nums.length > 0) {
        avgScale = Math.round((nums.reduce((acc, v) => acc + v, 0) / nums.length) * 10) / 10;
      }
      distribution = ['1', '2', '3', '4', '5'].map((lbl) => {
        const count = nums.filter((n) => String(n) === lbl).length;
        return {
          label: lbl,
          count,
          pct: nums.length > 0 ? Math.round((count / nums.length) * 100) : 0,
        };
      });
    } else if (q.questionType === 'multiple_choice') {
      const counts = new Map<string, number>();
      for (const opt of q.options ?? []) {
        counts.set(opt, 0);
      }
      for (const a of qAnswers) {
        const val = a.answerValue.trim();
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
      distribution = Array.from(counts.entries()).map(([label, count]) => ({
        label,
        count,
        pct: responseCount > 0 ? Math.round((count / responseCount) * 100) : 0,
      }));
    }

    return {
      questionId: q.id,
      orderIndex: q.orderIndex,
      questionType: q.questionType,
      prompt: q.prompt,
      options: q.options ?? [],
      responseCount,
      avgScale,
      distribution,
      responses: qAnswers.map((a) => ({
        sessionId: a.sessionId,
        participantCode: `R${sessionMap.get(a.sessionId)?.participantSeq ?? '?'}`,
        answerValue: a.answerValue,
      })),
    };
  });

  const isUnfiltered = !hasActiveSegmentationFilters(filters);
  const allIncludedSessionIds = allStudySessions.map((s) => s.id);
  const crossTabResults = isUnfiltered
    ? allResults
    : allIncludedSessionIds.length > 0
      ? await db
          .select()
          .from(missionResults)
          .where(inArray(missionResults.sessionId, allIncludedSessionIds))
      : [];

  const crossTabs = computeSegmentCrossTabs({
    sessions: allStudySessions.map((s) => ({
      id: s.id,
      viewportBucket: s.viewportBucket as ViewportBucket,
      inviteSource: (s.inviteSource ?? 'unknown') as InviteSource | 'unknown',
      status: s.status,
      participantProfile: s.participantProfile ?? {},
      susScore: s.susScore,
    })),
    attempts: crossTabResults.map((r) => ({
      sessionId: r.sessionId,
      missionId: r.missionId,
      status: r.status,
      durationSec: r.durationMs !== null ? Math.round((r.durationMs / 1000) * 100) / 100 : 0,
      usedHint: r.usedHint,
      wrongClickCount: r.wrongClickCount,
      offPathCount: r.offPathCount,
      rageClickCount: r.rageClickCount,
      deadClickCount: r.deadClickCount,
    })),
    profileFields,
    missions: studyMissions.map((m) => ({
      missionId: m.id,
      orderIndex: m.orderIndex,
      title: m.title,
    })),
  });

  const timelineMap = new Map<string, { started: number; completed: number }>();
  for (const s of studySessions) {
    const day = s.startedAt.toISOString().slice(0, 10);
    const cur = timelineMap.get(day) ?? { started: 0, completed: 0 };
    cur.started += 1;
    if (s.status === 'completed') cur.completed += 1;
    timelineMap.set(day, cur);
  }
  const responseTimeline: ResponseTimelinePoint[] = Array.from(timelineMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, val]) => ({ date, started: val.started, completed: val.completed }));

  const { issues: clusteredIssues } = await getStudyIssuesWithEvidence(studyId, {
    missions: studyMissions,
    sessions: isUnfiltered ? allStudySessions : studySessions,
    missionResults: allResults,
  });

  const usabilityMetrics = computeUsabilityMetrics(metricTaskInputs);

  const surveyAnsweredSessions = new Set<string>();
  for (const s of studySessions) {
    if (s.susScore !== null) surveyAnsweredSessions.add(s.id);
  }
  for (const a of allSurveyAnswers) {
    if (a.answerValue.trim() !== '') surveyAnsweredSessions.add(a.sessionId);
  }

  const studyFunnel = buildStudyDropoffFunnel({
    totalSessions,
    completedSessions: completedCount,
    screeningEnabled: (study.screeningRules?.length ?? 0) > 0,
    enableSus: study.enableSus,
    hasCustomSurvey: studyQuestions.length > 0,
    missions: studyMissions.map((m) => ({
      missionId: m.id,
      orderIndex: m.orderIndex,
      title: m.title,
    })),
    attempts: allResults.map((r) => ({
      sessionId: r.sessionId,
      missionId: r.missionId,
      status: r.status as MissionResultStatus,
    })),
    surveyRespondedSessionCount: surveyAnsweredSessions.size,
  });

  const openTextInputs: OpenTextQuoteInput[] = [];
  for (const t of taskTables) {
    for (const q of t.qualitative) {
      if (q.feedbackText.trim()) {
        openTextInputs.push({
          id: `tf_${q.resultId}`,
          source: 'task_feedback',
          sourceLabel: `Task ${t.orderIndex}: ${t.title}`,
          sessionId: q.sessionId,
          participantCode: q.participantCode,
          missionId: t.missionId,
          taskOrderIndex: t.orderIndex,
          status: q.status,
          seqScore: q.seqScore,
          text: q.feedbackText,
        });
      }
      const noteCombined = [q.usabilityIssue.trim(), q.researcherNote.trim()]
        .filter(Boolean)
        .join(' — ');
      if (noteCombined) {
        openTextInputs.push({
          id: `rn_${q.resultId}`,
          source: 'researcher_note',
          sourceLabel: `Catatan Peneliti · Task ${t.orderIndex}`,
          sessionId: q.sessionId,
          participantCode: q.participantCode,
          missionId: t.missionId,
          taskOrderIndex: t.orderIndex,
          status: q.status,
          seqScore: q.seqScore,
          text: noteCombined,
        });
      }
    }
  }
  for (const sq of customSurvey) {
    if (sq.questionType !== 'open_text') continue;
    for (const resp of sq.responses) {
      if (resp.answerValue.trim()) {
        openTextInputs.push({
          id: `so_${sq.questionId}_${resp.sessionId}`,
          source: 'survey_open',
          sourceLabel: `Survei: ${sq.prompt}`,
          sessionId: resp.sessionId,
          participantCode: resp.participantCode,
          text: resp.answerValue,
        });
      }
    }
  }
  const missionByIdMap = new Map(studyMissions.map((m) => [m.id, m]));
  for (const rn of allReplayNotes) {
    const cleanNote = rn.note.trim();
    if (!cleanNote) continue;
    const sess = sessionMap.get(rn.sessionId);
    const m = rn.missionId ? missionByIdMap.get(rn.missionId) : undefined;
    const isPin = rn.tag.startsWith(PARTICIPANT_PIN_TAG_PREFIX);
    const pinChip = isPin
      ? rn.tag.slice(PARTICIPANT_PIN_TAG_PREFIX.length).replace(/^:\s*/, '').trim()
      : '';
    openTextInputs.push({
      id: `note_${rn.id}`,
      source: isPin ? 'participant_pin' : 'replay_note',
      sourceLabel: isPin
        ? `Pin Responden${pinChip ? ` (${pinChip})` : ''}${m ? ` · Task ${m.orderIndex}` : ''}`
        : `Catatan Replay${m ? ` · Task ${m.orderIndex}` : ''}`,
      sessionId: rn.sessionId,
      participantCode: `R${sess?.participantSeq ?? '?'}`,
      missionId: rn.missionId ?? undefined,
      taskOrderIndex: m?.orderIndex,
      timestampMs: rn.timestampMs,
      text: cleanNote,
    });
  }
  const textInsights = buildOpenTextInsights(openTextInputs);

  const retestRow = retestRows[0];
  const retestLink =
    retestRow?.sourceStudyId && retestRow?.sourceMissionId && retestRow?.targetMissionId
      ? {
          sourceStudyId: retestRow.sourceStudyId,
          sourceMissionId: retestRow.sourceMissionId,
          targetMissionId: retestRow.targetMissionId,
        }
      : null;

  return {
    study: {
      id: study.id,
      shortCode: study.shortCode,
      title: study.title,
      description: study.description ?? '',
      baseUrl: study.baseUrl,
      targetType: study.targetType,
      status: study.status,
      maxRespondents: study.maxRespondents,
      profileFields: study.profileFields as ProfileFieldDef[],
      enableSus: study.enableSus,
    },
    analytics: {
      totalSessions,
      inviteSources,
      responseTimeline,
      segmentQuotas: study.segmentQuota ? summarizeSegmentCapacity(study.segmentQuota, allStudySessions) : null,
      completedCount,
      maxRespondents: study.maxRespondents,
      overallCompletionRate,
      avgTaskDurationSec,
      avgSusScore,
      susInterpretation,
      narrativeSummary,
      usabilityMetrics,
      filterOptions,
      crossTabs,
      studyFunnel,
      textInsights,
      retestLink,
      funnel: narrativeTasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.totalAttempts,
        unassistedSuccess: t.unassistedSuccessCount,
        assistedSuccess: t.assistedSuccessCount,
        giveUp: t.giveUpCount,
        dropOff: t.dropOffCount,
      })),
    },
    tables: {
      narrativeSummary,
      filterOptions,
      crossTabs,
      profiles,
      taskScenarios,
      usabilityMetrics,
      tasks: taskTables,
      sus: {
        rawTable,
        calculationTable,
        avgSusScore,
        interpretation: susInterpretation,
      },
      customSurvey,
      issues: clusteredIssues,
    },
  };
}
