import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, eq, lte, ne } from 'drizzle-orm';
import {
  computeTwoProportionSignificance,
  hasAttemptError,
  normalizeGuardrailConfig,
  summarizeRound,
  type MissionResultStatus,
} from '@utest/shared';
import { db } from '../db/index.js';
import { missions, missionResults, sessions, studies, surveyQuestions, studyRetests } from '../db/schema.js';
import { clonePrototypeForStudy } from './prototype-sync.js';
import { missionConfigVersion } from './mission-trace.js';
import { resolveExpiredDropOffs } from './dropoff-resolver.js';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function duplicateStudy(
  tx: Transaction,
  study: typeof studies.$inferSelect,
  suffix = ' (Salinan)',
) {
  const [cloned] = await tx
    .insert(studies)
    .values({
      userId: study.userId,
      shortCode: randomBytes(4).toString('hex'),
      title: `${study.title.slice(0, 200 - suffix.length)}${suffix}`,
      description: study.description,
      projectName: study.projectName,
      isArchived: false,
      baseUrl: study.baseUrl,
      targetOrigin: study.targetOrigin,
      targetType: study.targetType,
      prototypeConfig: study.prototypeConfig,
      status: 'draft',
      maxRespondents: study.maxRespondents,
      welcomeTitle: study.welcomeTitle,
      welcomeMessage: study.welcomeMessage,
      collectParticipantName: study.collectParticipantName,
      profileFields: study.profileFields,
      screeningRules: study.screeningRules,
      segmentQuota: study.segmentQuota,
      thankYouTitle: study.thankYouTitle,
      thankYouMessage: study.thankYouMessage,
      demoAccountEnabled: study.demoAccountEnabled,
      demoAccountLabel: study.demoAccountLabel,
      demoAccountEmail: study.demoAccountEmail,
      demoAccountPassword: study.demoAccountPassword,
      demoAccountNote: study.demoAccountNote,
      enableClickTracking: study.enableClickTracking,
      enableSessionReplay: study.enableSessionReplay,
      enableSus: study.enableSus,
      enableWarmup: study.enableWarmup,
      oneResponsePerDevice: study.oneResponsePerDevice,
      consentEnabled: study.consentEnabled,
      consentText: study.consentText,
      devicePolicy: study.devicePolicy,
    })
    .returning();

  const clonedIds =
    study.targetType === 'prototype'
      ? await clonePrototypeForStudy(study.id, cloned.id, tx)
      : null;

  const origMissions = await tx
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const missionMap = new Map<string, string>();
  if (origMissions.length > 0) {
    await tx.insert(missions).values(
      origMissions.map((m) => {
        let nextStartUrl = m.startUrl;
        let nextSuccessValue = m.successValue;
        let nextGuardrail = normalizeGuardrailConfig(m.guardrailConfig);

        if (clonedIds) {
          nextStartUrl = clonedIds.screenIdMap.get(m.startUrl) ?? m.startUrl;
          if (m.successType === 'screen_reached') {
            nextSuccessValue = clonedIds.screenIdMap.get(m.successValue) ?? m.successValue;
          } else if (m.successType === 'hotspot_click') {
            nextSuccessValue = clonedIds.hotspotIdMap.get(m.successValue) ?? m.successValue;
          }
          const cfg = normalizeGuardrailConfig(m.guardrailConfig);
          nextGuardrail = {
            ...cfg,
            blockedSelectors: cfg.blockedSelectors.map(
              (id) => clonedIds.hotspotIdMap.get(id) ?? id,
            ),
            allowedSelectors: cfg.allowedSelectors.map(
              (id) => clonedIds.hotspotIdMap.get(id) ?? id,
            ),
            allowedUrlPatterns: cfg.allowedUrlPatterns.map(
              (id) => clonedIds.screenIdMap.get(id) ?? id,
            ),
            visualHintSelector:
              clonedIds.hotspotIdMap.get(cfg.visualHintSelector) ?? cfg.visualHintSelector,
          };
        }

        const id = randomUUID();
        missionMap.set(m.id, id);
        return {
          id,
          studyId: cloned.id,
          orderIndex: m.orderIndex,
          title: m.title,
          contextText: m.contextText,
          instruction: m.instruction,
          hintText: m.hintText,
          guardrailConfig: nextGuardrail,
          startUrl: nextStartUrl,
          successType: m.successType,
          successValue: nextSuccessValue,
          postSeqEnabled: m.postSeqEnabled,
          postSeqPrompt: m.postSeqPrompt,
          postTextEnabled: m.postTextEnabled,
          postTextPrompt: m.postTextPrompt,
        };
      }),
    );
  }

  const origQuestions = await tx
    .select()
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id))
    .orderBy(asc(surveyQuestions.orderIndex));

  if (origQuestions.length > 0) {
    await tx.insert(surveyQuestions).values(
      origQuestions.map((q) => ({
        studyId: cloned.id,
        orderIndex: q.orderIndex,
        questionType: q.questionType,
        prompt: q.prompt,
        options: q.options,
        isRequired: q.isRequired,
      })),
    );
  }

  return { study: cloned, missionMap };
}

export function retestConfigVersion(
  study: typeof studies.$inferSelect,
  mission: typeof missions.$inferSelect,
): string {
  const config = [
    missionConfigVersion(study.baseUrl, mission), study.devicePolicy, study.consentEnabled,
    study.profileFields.map(field => [field.id, field.label, field.fieldType, field.required, field.options ?? []]),
    study.screeningRules.map(rule => [rule.fieldId, [...rule.acceptedValues].sort()]),
    study.segmentQuota?.fieldId ?? null, Object.entries(study.segmentQuota?.limits ?? {}).sort(),
  ];
  return createHash('sha256').update(JSON.stringify(config)).digest('hex');
}

export async function getRetestReport(study: typeof studies.$inferSelect) {
  const [link] = await db.select().from(studyRetests).where(eq(studyRetests.targetStudyId, study.id));
  if (!link) return null;
  if (!link.sourceStudyId || !link.sourceMissionId || !link.targetMissionId) return { available: false };
  const [sourceStudy] = await db.select().from(studies)
    .where(and(eq(studies.id, link.sourceStudyId), eq(studies.userId, study.userId)));
  if (!sourceStudy) return { available: false };

  const [sourceMission] = await db.select().from(missions)
    .where(and(eq(missions.id, link.sourceMissionId), eq(missions.studyId, sourceStudy.id)));
  const [targetMission] = await db.select().from(missions)
    .where(and(eq(missions.id, link.targetMissionId), eq(missions.studyId, study.id)));
  if (!sourceMission || !targetMission) return { available: false };

  await resolveExpiredDropOffs(sourceStudy.id);
  await resolveExpiredDropOffs(study.id);
  async function round(studyId: string, missionId: string, cutoff?: Date) {
    const rows = await db.select({
      status: missionResults.status,
      usedHint: missionResults.usedHint,
      durationMs: missionResults.durationMs,
      wrongClickCount: missionResults.wrongClickCount,
      offPathCount: missionResults.offPathCount,
      rageClickCount: missionResults.rageClickCount,
      deadClickCount: missionResults.deadClickCount,
      seqScore: missionResults.seqScore,
      susScore: sessions.susScore,
      device: sessions.viewportBucket,
    }).from(missionResults).innerJoin(sessions, eq(sessions.id, missionResults.sessionId))
      .where(and(
        eq(missionResults.missionId, missionId),
        eq(sessions.studyId, studyId),
        eq(sessions.isPreview, false),
        eq(sessions.excludedFromStats, false),
        ne(missionResults.status, 'in_progress'),
        cutoff ? lte(missionResults.endedAt, cutoff) : undefined,
      ));
    const errorCount = rows.filter(row =>
      hasAttemptError({
        status: row.status as MissionResultStatus,
        wrongClickCount: row.wrongClickCount,
        offPathCount: row.offPathCount,
        rageClickCount: row.rageClickCount,
        deadClickCount: row.deadClickCount,
      }),
    ).length;
    const seqValues = rows
      .map(r => r.seqScore)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const susValues = rows
      .map(r => r.susScore)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return {
      ...summarizeRound(rows),
      errorCount,
      errorRatePct: rows.length > 0 ? Math.round((errorCount / rows.length) * 1000) / 10 : null,
      avgSeqScore:
        seqValues.length > 0
          ? Math.round((seqValues.reduce((a, b) => a + b, 0) / seqValues.length) * 10) / 10
          : null,
      avgSusScore:
        susValues.length > 0
          ? Math.round((susValues.reduce((a, b) => a + b, 0) / susValues.length) * 10) / 10
          : null,
      devices: Object.fromEntries(['desktop', 'tablet', 'mobile'].map(device =>
        [device, rows.filter(row => row.device === device).length],
      )),
    };
  }
  const [before, after] = await Promise.all([
    round(sourceStudy.id, sourceMission.id, link.beforeCutoff), round(study.id, targetMission.id),
  ]);
  const sourceChanged = retestConfigVersion(sourceStudy, sourceMission) !== link.sourceConfigVersion;
  const conditionsChanged = retestConfigVersion(study, targetMission) !== link.sourceConfigVersion;
  const comparable = !sourceChanged && !conditionsChanged;
  const difference = comparable && before.ended && after.ended
    ? 100 * (after.unassisted / after.ended - before.unassisted / before.ended) : null;
  const significance = comparable && before.ended >= 2 && after.ended >= 2
    ? computeTwoProportionSignificance(before.unassisted, before.ended, after.unassisted, after.ended)
    : null;
  return {
    available: true, comparable, sourceChanged, difference, significance, before, after,
    sourceStudyId: sourceStudy.id, sourceMissionId: sourceMission.id, targetMissionId: targetMission.id,
    sourceTitle: sourceMission.title, targetTitle: targetMission.title,
    cutoff: link.beforeCutoff,
    conditions: [sourceMission, targetMission].map((task, index) => ({
      instruction: task.instruction, startUrl: task.startUrl, successType: task.successType,
      successValue: task.successValue, checkpoints: task.guardrailConfig.checkpoints?.map(step => step.label) ?? [],
      hint: Boolean(task.hintText), policy: (index === 0 ? sourceStudy : study).devicePolicy,
      autoHint: task.guardrailConfig.smartFrictionEnabled || task.guardrailConfig.offPathGuardEnabled ||
        task.guardrailConfig.strictGuardEnabled,
    })),
  };
}
