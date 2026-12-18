import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  STUDY_TEMPLATES,
  buildAutoIssueFlags,
  createPickerSessionSchema,
  createStudySchema,
  normalizeGuardrailConfig,
  updateStudySchema,
  updateStudyStatusSchema,
  type HintSource,
  type MissionResultStatus,
} from '@utest/shared';
import { db, ensurePrototypeSchema, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  missionResults,
  missions,
  prototypeScreens,
  sessions,
  studies,
  surveyQuestions,
} from '../db/schema.js';
import { env } from '../config/env.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { buildSnippets } from '../services/snippets.js';
import { createPickerSession, getPickerSession } from '../services/picker-store.js';
import { clonePrototypeForStudy } from '../services/prototype-sync.js';

export const studyRoutes = new Hono<{ Variables: AuthVariables }>();

studyRoutes.use('*', requireAuth);

function generateShortCode(): string {
  return crypto.randomBytes(4).toString('hex');
}

function extractOrigin(baseUrl: string): string {
  return new URL(baseUrl).origin;
}

studyRoutes.get('/', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const userStudies = await db
    .select()
    .from(studies)
    .where(eq(studies.userId, user.sub))
    .orderBy(desc(studies.updatedAt));

  const items = await Promise.all(
    userStudies.map(async (study) => {
      const nonPreviewSessions = await db
        .select({
          id: sessions.id,
          status: sessions.status,
          susScore: sessions.susScore,
          startedAt: sessions.startedAt,
          completedAt: sessions.completedAt,
        })
        .from(sessions)
        .where(and(eq(sessions.studyId, study.id), eq(sessions.isPreview, false)));

      const studyMissions = await db
        .select({ id: missions.id })
        .from(missions)
        .where(eq(missions.studyId, study.id));

      const nonPreviewIds = nonPreviewSessions.map((s) => s.id);
      const studyResults =
        nonPreviewIds.length > 0
          ? await db
              .select({
                status: missionResults.status,
                usedHint: missionResults.usedHint,
                hintSource: missionResults.hintSource,
                wrongClickCount: missionResults.wrongClickCount,
                offPathCount: missionResults.offPathCount,
                rageClickCount: missionResults.rageClickCount,
                deadClickCount: missionResults.deadClickCount,
                seqScore: missionResults.seqScore,
                usabilityIssue: missionResults.usabilityIssue,
              })
              .from(missionResults)
              .where(inArray(missionResults.sessionId, nonPreviewIds))
          : [];

      let openIssueCount = 0;
      for (const r of studyResults) {
        const flags = buildAutoIssueFlags({
          status: r.status as MissionResultStatus,
          usedHint: r.usedHint,
          hintSource: r.hintSource as HintSource,
          wrongClickCount: r.wrongClickCount,
          offPathCount: r.offPathCount,
          rageClickCount: r.rageClickCount,
          deadClickCount: r.deadClickCount,
          seqScore: r.seqScore,
        });
        if (flags.length > 0 || r.usabilityIssue.trim() !== '') {
          openIssueCount += 1;
        }
      }

      let firstScreenImageUrl: string | null = null;
      if (study.targetType === 'prototype') {
        const [firstScreen] = await db
          .select({ id: prototypeScreens.id })
          .from(prototypeScreens)
          .where(eq(prototypeScreens.studyId, study.id))
          .orderBy(asc(prototypeScreens.orderIndex))
          .limit(1);
        if (firstScreen) {
          firstScreenImageUrl = `/api/public/prototype/screens/${firstScreen.id}/image`;
        }
      }

      let lastResponseMs = 0;
      for (const s of nonPreviewSessions) {
        const dt = s.completedAt ?? s.startedAt;
        if (dt && dt.getTime() > lastResponseMs) {
          lastResponseMs = dt.getTime();
        }
      }

      const sessionCount = nonPreviewSessions.length;
      const completedCount = nonPreviewSessions.filter((s) => s.status === 'completed').length;
      const completionRate =
        sessionCount > 0 ? Math.round((completedCount / sessionCount) * 1000) / 10 : 0;
      const susScores = nonPreviewSessions
        .map((s) => s.susScore)
        .filter((v): v is number => v !== null);
      const avgSusScore =
        susScores.length > 0
          ? Math.round((susScores.reduce((a, b) => a + b, 0) / susScores.length) * 10) / 10
          : null;

      return {
        id: study.id,
        shortCode: study.shortCode,
        title: study.title,
        description: study.description,
        baseUrl: study.baseUrl,
        targetType: study.targetType,
        prototypeConfig: study.prototypeConfig,
        status: study.status,
        maxRespondents: study.maxRespondents,
        verifiedAt: study.verifiedAt,
        missionCount: studyMissions.length,
        openIssueCount,
        firstScreenImageUrl,
        lastResponseAt: lastResponseMs > 0 ? new Date(lastResponseMs).toISOString() : null,
        sessionCount,
        completedCount,
        completionRate,
        avgSusScore,
        createdAt: study.createdAt,
        updatedAt: study.updatedAt,
      };
    }),
  );

  return c.json({ studies: items });
});

studyRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = createStudySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data studi tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  await ensurePrototypeSchema();
  await ensureResearchUpgradeSchema();
  const {
    title,
    description,
    targetType,
    baseUrl,
    prototypeViewport,
    template,
    maxRespondents,
  } = parsed.data;
  const isPrototype = targetType === 'prototype';
  const resolvedTemplateKey = isPrototype
    ? template === 'prototype_sus_3tasks'
      ? 'prototype_sus_3tasks'
      : 'blank'
    : template === 'web_sus_3tasks'
      ? 'web_sus_3tasks'
      : 'blank';
  const tpl = STUDY_TEMPLATES[resolvedTemplateKey];
  const effectiveBaseUrl = isPrototype ? 'https://prototype.utest.local' : baseUrl;
  const targetOrigin = isPrototype ? extractOrigin(env.APP_URL) : extractOrigin(effectiveBaseUrl);

  let shortCode = generateShortCode();
  for (let i = 0; i < 5; i++) {
    const [exists] = await db
      .select({ id: studies.id })
      .from(studies)
      .where(eq(studies.shortCode, shortCode));
    if (!exists) break;
    shortCode = generateShortCode();
  }

  const [created] = await db
    .insert(studies)
    .values({
      userId: user.sub,
      shortCode,
      title: title.trim(),
      description: description.trim(),
      baseUrl: effectiveBaseUrl,
      targetOrigin,
      targetType,
      prototypeConfig: isPrototype
        ? {
            viewportPreset: prototypeViewport,
            figmaFileKey: null,
            figmaFileName: null,
            lastSyncedAt: null,
          }
        : null,
      status: 'draft',
      maxRespondents,
      profileFields: tpl.profileFields,
      enableSus: tpl.enableSus,
    })
    .returning();

  if (tpl.missions.length > 0) {
    await db.insert(missions).values(
      tpl.missions.map((m, idx) => ({
        studyId: created.id,
        orderIndex: idx + 1,
        title: m.title,
        contextText: m.contextText,
        instruction: m.instruction,
        hintText: m.hintText,
        guardrailConfig: m.guardrailConfig,
        startUrl: m.startUrl,
        successType: m.successType,
        successValue: m.successValue,
      })),
    );
  }

  return c.json({ study: created }, 201);
});

studyRoutes.get('/:studyId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const studyQuestions = await db
    .select()
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id))
    .orderBy(asc(surveyQuestions.orderIndex));

  const appBase = env.APP_URL.replace(/\/$/, '');

  return c.json({
    study: {
      ...study,
      missions: studyMissions.map((m) => ({
        ...m,
        guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
      })),
      surveyQuestions: studyQuestions,
      snippets: buildSnippets(study.id),
      shareUrl: `${appBase}/t/${study.shortCode}`,
    },
  });
});

studyRoutes.patch('/:studyId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateStudySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data pembaruan studi tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const data = parsed.data;
  const updatePayload: Record<string, unknown> = {
    ...data,
    updatedAt: new Date(),
  };
  if (data.baseUrl) {
    updatePayload.targetOrigin = extractOrigin(data.baseUrl);
  }

  const [updated] = await db
    .update(studies)
    .set(updatePayload)
    .where(eq(studies.id, study.id))
    .returning();

  return c.json({ study: updated });
});

studyRoutes.patch('/:studyId/status', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateStudyStatusSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Status studi tidak valid.');
  }

  if (parsed.data.status === 'active') {
    const studyMissions = await db
      .select({ id: missions.id })
      .from(missions)
      .where(eq(missions.studyId, study.id));
    if (studyMissions.length === 0) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        'Studi wajib memiliki minimal 1 task sebelum dipublikasikan.',
      );
    }
  }

  const [updated] = await db
    .update(studies)
    .set({ status: parsed.data.status, updatedAt: new Date() })
    .where(eq(studies.id, study.id))
    .returning();

  return c.json({ study: updated });
});

studyRoutes.post('/:studyId/duplicate', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [cloned] = await db
    .insert(studies)
    .values({
      userId: user.sub,
      shortCode: generateShortCode(),
      title: `${study.title} (Salinan)`,
      description: study.description,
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
      consentEnabled: study.consentEnabled,
      consentText: study.consentText,
      devicePolicy: study.devicePolicy,
    })
    .returning();

  const clonedIds =
    study.targetType === 'prototype'
      ? await clonePrototypeForStudy(study.id, cloned.id)
      : null;

  const origMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  if (origMissions.length > 0) {
    await db.insert(missions).values(
      origMissions.map((m) => {
        let nextStartUrl = m.startUrl;
        let nextSuccessValue = m.successValue;
        let nextGuardrail = m.guardrailConfig;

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

        return {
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

  const origQuestions = await db
    .select()
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id))
    .orderBy(asc(surveyQuestions.orderIndex));

  if (origQuestions.length > 0) {
    await db.insert(surveyQuestions).values(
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

  return c.json({ study: cloned }, 201);
});

studyRoutes.post('/:studyId/preview', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = (await c.req.json().catch(() => ({}))) as { missionId?: string } | null;
  const requestedMissionId = typeof body?.missionId === 'string' ? body.missionId : undefined;

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const foundIdx = requestedMissionId
    ? studyMissions.findIndex((m) => m.id === requestedMissionId)
    : 0;
  const missionIdx = foundIdx >= 0 ? foundIdx : 0;

  const previewToken = `prev_${crypto.randomBytes(16).toString('hex')}`;
  await db
    .update(studies)
    .set({ previewRunAt: new Date(), updatedAt: new Date() })
    .where(eq(studies.id, study.id));

  await db.insert(sessions).values({
    studyId: study.id,
    isPreview: true,
    participantSeq: null,
    participantName: 'Preview Peneliti',
    participantProfile: {},
    sessionToken: previewToken,
    status: 'in_progress',
    currentMissionIndex: missionIdx,
  });

  const targetMission = studyMissions[missionIdx];
  const appBase = env.APP_URL.replace(/\/$/, '');
  let directTargetUrl: string | undefined;
  if (study.targetType === 'prototype') {
    directTargetUrl = `${appBase}/t/${study.shortCode}/prototype?sessionToken=${encodeURIComponent(previewToken)}&preview=1${requestedMissionId ? '&singleTask=1' : ''}`;
  } else if (targetMission) {
    try {
      const targetUrl = targetMission.startUrl.startsWith('http')
        ? new URL(targetMission.startUrl)
        : new URL(targetMission.startUrl || '/', study.baseUrl);
      targetUrl.searchParams.set('utest_session', previewToken);
      targetUrl.searchParams.set('utest_preview', '1');
      if (requestedMissionId) {
        targetUrl.searchParams.set('utest_single_task', '1');
      }
      directTargetUrl = targetUrl.toString();
    } catch {
      directTargetUrl = undefined;
    }
  }

  return c.json({
    previewToken,
    welcomePreviewUrl: `${appBase}/t/${study.shortCode}?previewToken=${previewToken}`,
    directTargetUrl,
  });
});

studyRoutes.delete('/:studyId', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  await db.delete(studies).where(eq(studies.id, study.id));
  return c.json({ ok: true });
});

studyRoutes.get('/:studyId/verify-status', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  return c.json({ verifiedAt: study.verifiedAt });
});

studyRoutes.post('/:studyId/picker-session', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => ({}));
  const parsed = createPickerSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Konfigurasi picker tidak valid.');
  }

  const entry = await createPickerSession(study.id, user.sub, parsed.data.purpose);
  const rawTarget = parsed.data.targetUrl?.trim() || study.baseUrl;
  const resolvedUrl = rawTarget.startsWith('http')
    ? new URL(rawTarget)
    : new URL(rawTarget, study.baseUrl);
  resolvedUrl.searchParams.set('utest_picker', '1');
  resolvedUrl.searchParams.set('utest_picker_token', entry.token);
  resolvedUrl.searchParams.set('utest_study_id', study.id);
  resolvedUrl.searchParams.set('utest_picker_purpose', parsed.data.purpose);

  return c.json({
    pickerToken: entry.token,
    pickerUrl: resolvedUrl.toString(),
  });
});

studyRoutes.get('/:studyId/picker-session/:pickerToken', async (c) => {
  const user = c.get('user');
  const { studyId, pickerToken } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const entry = await getPickerSession(pickerToken);
  if (!entry || entry.studyId !== study.id) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi picker tidak ditemukan atau sudah kedaluwarsa.');
  }

  if (entry.status === 'pending') {
    return c.json({ status: 'pending' });
  }

  return c.json({
    status: 'picked',
    selector: entry.selector,
    pageUrl: entry.pageUrl,
    elementTag: entry.elementTag,
    elementText: entry.elementText,
    payload: entry.payload,
  });
});
