import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  buildAutoIssueFlags,
  calculateSusBreakdown,
  generateNarrativeSummary,
  getSusInterpretation,
  type HintSource,
  type MissionResultStatus,
  type NarrativeTaskStat,
  type ProfileFieldDef,
} from '@utest/shared';
import { db } from '../db/index.js';
import { missionResults, missions, sessions, studies } from '../db/schema.js';
import { resolveExpiredDropOffs } from './dropoff-resolver.js';

export async function getStudyAnalyticsAndTables(studyId: string) {
  await resolveExpiredDropOffs(studyId);

  const [study] = await db.select().from(studies).where(eq(studies.id, studyId));
  if (!study) return null;

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, studyId))
    .orderBy(asc(missions.orderIndex));

  const studySessions = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
    .orderBy(asc(sessions.participantSeq));

  const sessionIds = studySessions.map((s) => s.id);
  const allResults =
    sessionIds.length > 0
      ? await db
          .select()
          .from(missionResults)
          .where(inArray(missionResults.sessionId, sessionIds))
      : [];

  const sessionMap = new Map(studySessions.map((s) => [s.id, s]));

  const completedSessions = studySessions.filter((s) => s.status === 'completed');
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
        autoFlags,
        usabilityIssue: r.usabilityIssue,
        researcherNote: r.researcherNote,
      };
    });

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

  return {
    study: {
      id: study.id,
      shortCode: study.shortCode,
      title: study.title,
      baseUrl: study.baseUrl,
      status: study.status,
      maxRespondents: study.maxRespondents,
      profileFields: study.profileFields as ProfileFieldDef[],
      enableSus: study.enableSus,
    },
    analytics: {
      totalSessions,
      completedCount,
      maxRespondents: study.maxRespondents,
      overallCompletionRate,
      avgTaskDurationSec,
      avgSusScore,
      susInterpretation,
      narrativeSummary,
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
      profiles,
      tasks: taskTables,
      sus: {
        rawTable,
        calculationTable,
        avgSusScore,
        interpretation: susInterpretation,
      },
    },
  };
}
