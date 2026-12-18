import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  PARTICIPANT_PIN_TAG_PREFIX,
  calculateSusBreakdown,
  getViewportBucket,
  missionHintSchema,
  missionStateSchema,
  normalizeGuardrailConfig,
  participantPinNoteSchema,
  pickerSelectSchema,
  startSessionSchema,
  submitSurveySchema,
} from '@utest/shared';
import { db, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  missionResults,
  missions,
  replayChunks,
  replayNotes,
  sessions,
  studies,
  surveyAnswers,
  surveyQuestions,
} from '../db/schema.js';
import { env } from '../config/env.js';
import { dynamicCors, parseJsonOrTextBody } from '../middleware/dynamic-cors.js';
import { completePickerSession } from '../services/picker-store.js';
import { apiError } from '../utils/api-error.js';

export const publicRunnerRoutes = new Hono();

publicRunnerRoutes.use('*', dynamicCors);

async function countCompletedNonPreview(studyId: string): Promise<number> {
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.studyId, studyId),
        eq(sessions.isPreview, false),
        eq(sessions.status, 'completed'),
      ),
    );
  return rows.length;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

publicRunnerRoutes.post('/verify', async (c) => {
  const body = (await parseJsonOrTextBody(c)) as { studyId?: string } | null;
  const studyId = body?.studyId;
  if (!studyId || !UUID_REGEX.test(studyId)) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'studyId wajib berupa UUID yang valid.');
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, studyId));
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  await db
    .update(studies)
    .set({ verifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(studies.id, study.id));

  return c.json({ ok: true });
});

publicRunnerRoutes.post('/picker/select', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = pickerSelectSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload picker tidak valid.');
  }

  const updated = await completePickerSession(parsed.data.pickerToken, {
    selector: parsed.data.selector || '',
    pageUrl: parsed.data.pageUrl,
    elementTag: parsed.data.elementTag,
    elementText: parsed.data.elementText,
    payload: parsed.data.payload,
  });

  if (!updated) {
    return apiError(c, 404, 'NOT_FOUND', 'Token picker tidak ditemukan atau kedaluwarsa.');
  }

  return c.json({ ok: true });
});

publicRunnerRoutes.get('/studies/:shortCode', async (c) => {
  await ensureResearchUpgradeSchema();
  const { shortCode } = c.req.param();
  const previewToken = c.req.query('previewToken');

  const [study] = await db.select().from(studies).where(eq(studies.shortCode, shortCode));
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  let isPreview = false;
  if (previewToken) {
    const [prevSession] = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.studyId, study.id),
          eq(sessions.sessionToken, previewToken),
          eq(sessions.isPreview, true),
        ),
      );
    if (prevSession) isPreview = true;
  }

  const studyMissions = await db
    .select({ id: missions.id })
    .from(missions)
    .where(eq(missions.studyId, study.id));

  const studyQuestions = await db
    .select()
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id))
    .orderBy(asc(surveyQuestions.orderIndex));

  const completedCount = await countCompletedNonPreview(study.id);
  const isQuotaReached =
    !isPreview && study.maxRespondents !== null && completedCount >= study.maxRespondents;

  return c.json({
    study: {
      shortCode: study.shortCode,
      title: study.title,
      welcomeTitle: study.welcomeTitle,
      welcomeMessage: study.welcomeMessage,
      thankYouTitle: study.thankYouTitle,
      thankYouMessage: study.thankYouMessage,
      collectParticipantName: study.collectParticipantName,
      profileFields: study.profileFields,
      targetType: study.targetType,
      prototypeViewport: study.prototypeConfig?.viewportPreset ?? null,
      status: study.status,
      isQuotaReached,
      isPreview,
      missionCount: studyMissions.length,
      enableSus: study.enableSus,
      enableClickTracking: study.enableClickTracking,
      enableSessionReplay: study.enableSessionReplay,
      consentEnabled: study.consentEnabled,
      consentText: study.consentText,
      devicePolicy: study.devicePolicy,
      surveyQuestions: studyQuestions,
    },
  });
});

publicRunnerRoutes.get('/sessions/:sessionToken/status', async (c) => {
  await ensureResearchUpgradeSchema();
  const { sessionToken } = c.req.param();
  const shortCode = c.req.query('shortCode');

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session || session.isPreview) {
    return c.json({ resumable: false, reason: 'not_found' });
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, session.studyId));
  if (!study || (shortCode && study.shortCode !== shortCode)) {
    return c.json({ resumable: false, reason: 'not_found' });
  }

  if (session.status === 'completed') {
    return c.json({ resumable: false, reason: 'completed' });
  }

  if (session.status !== 'in_progress' || study.status !== 'active') {
    return c.json({ resumable: false, reason: 'inactive' });
  }

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const studyQuestions = await db
    .select({ id: surveyQuestions.id })
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id));

  const needsSurvey = study.enableSus || studyQuestions.length > 0;
  const appBase = env.APP_URL.replace(/\/$/, '');
  const idx = session.currentMissionIndex;
  const currentMission = studyMissions[idx];

  let resumeUrl = '';
  if (!currentMission || idx >= studyMissions.length) {
    resumeUrl = needsSurvey
      ? `${appBase}/t/${study.shortCode}/survey?sessionToken=${encodeURIComponent(session.sessionToken)}`
      : `${appBase}/t/${study.shortCode}/thanks`;
  } else if (study.targetType === 'prototype') {
    resumeUrl = `${appBase}/t/${study.shortCode}/prototype?sessionToken=${encodeURIComponent(session.sessionToken)}`;
  } else {
    const target = currentMission.startUrl.startsWith('http')
      ? new URL(currentMission.startUrl)
      : new URL(currentMission.startUrl, study.baseUrl);
    target.searchParams.set('utest_session', session.sessionToken);
    resumeUrl = target.toString();
  }

  return c.json({
    resumable: true,
    participantName: session.participantName,
    currentMissionIndex: idx,
    totalMissions: studyMissions.length,
    currentMissionTitle: currentMission?.title ?? '',
    needsSurvey: idx >= studyMissions.length && needsSurvey,
    resumeUrl,
  });
});

publicRunnerRoutes.post('/sessions', async (c) => {
  await ensureResearchUpgradeSchema();
  const body = await c.req.json().catch(() => null);
  const parsed = startSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data sesi responden tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const {
    shortCode,
    participantName,
    participantProfile,
    viewportW,
    viewportH,
    previewToken,
    consentAccepted,
  } = parsed.data;

  const [study] = await db.select().from(studies).where(eq(studies.shortCode, shortCode));
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  if (studyMissions.length === 0) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Studi belum memiliki task.');
  }

  const firstMission = studyMissions[0];
  const appBase = env.APP_URL.replace(/\/$/, '');
  const buildRedirect = (token: string, isPreview: boolean, missionIdx = 0) => {
    if (study.targetType === 'prototype') {
      return `${appBase}/t/${study.shortCode}/prototype?sessionToken=${encodeURIComponent(token)}${isPreview ? '&preview=1' : ''}`;
    }
    const startMission = studyMissions[missionIdx] ?? firstMission;
    const target = startMission.startUrl.startsWith('http')
      ? new URL(startMission.startUrl)
      : new URL(startMission.startUrl, study.baseUrl);
    target.searchParams.set('utest_session', token);
    if (isPreview) target.searchParams.set('utest_preview', '1');
    return target.toString();
  };

  if (previewToken) {
    const [prevSession] = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.studyId, study.id),
          eq(sessions.sessionToken, previewToken),
          eq(sessions.isPreview, true),
        ),
      );
    if (!prevSession) {
      return apiError(c, 404, 'NOT_FOUND', 'Token preview tidak valid.');
    }
    return c.json({
      sessionToken: prevSession.sessionToken,
      isPreview: true,
      redirectUrl: buildRedirect(prevSession.sessionToken, true, prevSession.currentMissionIndex),
    });
  }

  if (study.status !== 'active') {
    return apiError(c, 403, 'STUDY_NOT_ACTIVE', 'Studi ini sedang tidak aktif.');
  }

  if (study.maxRespondents !== null) {
    const completedCount = await countCompletedNonPreview(study.id);
    if (completedCount >= study.maxRespondents) {
      return apiError(c, 403, 'STUDY_QUOTA_REACHED', 'Kuota responden studi telah penuh.');
    }
  }

  if (study.consentEnabled && !consentAccepted) {
    return apiError(
      c,
      400,
      'VALIDATION_ERROR',
      'Harap setujui pernyataan privasi sebelum memulai sesi.',
    );
  }

  const viewportBucket = getViewportBucket(viewportW);
  if (study.devicePolicy === 'desktop_only' && viewportBucket === 'mobile') {
    return apiError(
      c,
      403,
      'DEVICE_NOT_SUPPORTED',
      'Studi ini wajib dibuka melalui perangkat desktop atau laptop.',
    );
  }
  if (study.devicePolicy === 'mobile_only' && viewportBucket !== 'mobile') {
    return apiError(
      c,
      403,
      'DEVICE_NOT_SUPPORTED',
      'Studi ini wajib dibuka melalui perangkat HP (mobile).',
    );
  }

  const sessionToken = crypto.randomBytes(24).toString('hex');
  const userAgent = c.req.header('User-Agent') || '';

  const createdSession = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM studies WHERE id = ${study.id} FOR UPDATE`);

    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(${sessions.participantSeq}), 0)`,
      })
      .from(sessions)
      .where(and(eq(sessions.studyId, study.id), eq(sessions.isPreview, false)));

    const nextSeq = Number(maxRow?.maxSeq ?? 0) + 1;

    const [inserted] = await tx
      .insert(sessions)
      .values({
        studyId: study.id,
        isPreview: false,
        participantSeq: nextSeq,
        participantName: participantName.trim(),
        participantProfile,
        sessionToken,
        status: 'in_progress',
        currentMissionIndex: 0,
        viewportW,
        viewportH,
        viewportBucket,
        userAgent,
        consentAcceptedAt: consentAccepted ? new Date() : null,
      })
      .returning();

    await tx.insert(missionResults).values({
      sessionId: inserted.id,
      missionId: firstMission.id,
      status: 'in_progress',
    });

    return inserted;
  });

  return c.json(
    {
      sessionToken: createdSession.sessionToken,
      isPreview: false,
      redirectUrl: buildRedirect(createdSession.sessionToken, false),
    },
    201,
  );
});

publicRunnerRoutes.get('/runner/config', async (c) => {
  const sessionToken = c.req.query('sessionToken');
  if (!sessionToken) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'sessionToken wajib diisi.');
  }

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, session.studyId));
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const studyQuestions = await db
    .select({ id: surveyQuestions.id })
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, study.id));

  const appBase = env.APP_URL.replace(/\/$/, '');
  const needsSurvey = study.enableSus || studyQuestions.length > 0;
  const returnPath = needsSurvey
    ? `/t/${study.shortCode}/survey?sessionToken=${encodeURIComponent(session.sessionToken)}${session.isPreview ? '&preview=1' : ''}`
    : `/t/${study.shortCode}/thanks`;

  let usedHint = false;
  let hintSource: string = 'none';
  const currentMission = studyMissions[session.currentMissionIndex];
  if (!session.isPreview && currentMission) {
    const [mr] = await db
      .select()
      .from(missionResults)
      .where(
        and(
          eq(missionResults.sessionId, session.id),
          eq(missionResults.missionId, currentMission.id),
        ),
      );
    if (mr) {
      usedHint = mr.usedHint;
      hintSource = mr.hintSource;
    }
  }

  const [chunkMaxRow] = await db
    .select({ maxIdx: sql<number>`COALESCE(MAX(${replayChunks.chunkIndex}), -1)` })
    .from(replayChunks)
    .where(eq(replayChunks.sessionId, session.id));
  const nextReplayChunkIndex = Number(chunkMaxRow?.maxIdx ?? -1) + 1;

  return c.json({
    isPreview: session.isPreview,
    sessionToken: session.sessionToken,
    status: session.status,
    currentMissionIndex: session.currentMissionIndex,
    nextReplayChunkIndex,
    baseUrl: study.baseUrl,
    enableClickTracking: study.enableClickTracking,
    enableSessionReplay: study.enableSessionReplay,
    enableSus: study.enableSus,
    demoAccount: {
      enabled: study.demoAccountEnabled,
      label: study.demoAccountLabel,
      email: study.demoAccountEmail,
      password: study.demoAccountPassword,
      note: study.demoAccountNote,
    },
    missions: studyMissions.map((m) => ({
      ...m,
      guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
    })),
    usedHint,
    hintSource,
    returnUrl: `${appBase}${returnPath}`,
  });
});

publicRunnerRoutes.post('/sessions/mission-hint', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = missionHintSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload hint tidak valid.');
  }

  const { sessionToken, missionId, source, timestampMs } = parsed.data;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  if (session.isPreview) {
    return c.json({ ok: true });
  }

  const hintDate = new Date(timestampMs || Date.now());
  await db
    .update(missionResults)
    .set({
      usedHint: true,
      hintUsedAt: sql`COALESCE(${missionResults.hintUsedAt}, ${hintDate})`,
      hintSource: sql`CASE WHEN ${missionResults.hintSource} = 'none' THEN ${source}::hint_source ELSE ${missionResults.hintSource} END`,
    })
    .where(
      and(
        eq(missionResults.sessionId, session.id),
        eq(missionResults.missionId, missionId),
      ),
    );

  await db
    .update(sessions)
    .set({ lastActivityAt: new Date() })
    .where(eq(sessions.id, session.id));

  return c.json({ ok: true });
});

publicRunnerRoutes.post('/sessions/pin-note', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = participantPinNoteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload penanda momen tidak valid.');
  }

  const { sessionToken, missionId, note, chip, pageUrl, timestampMs } = parsed.data;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  if (session.isPreview) {
    return c.json({ ok: true, isPreview: true });
  }

  await ensureResearchUpgradeSchema();

  const [countRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(replayNotes)
    .where(
      and(
        eq(replayNotes.sessionId, session.id),
        sql`${replayNotes.tag} LIKE ${`${PARTICIPANT_PIN_TAG_PREFIX}%`}`,
      ),
    );
  if (Number(countRow?.count ?? 0) >= 30) {
    return apiError(c, 429, 'RATE_LIMITED', 'Batas penanda momen per sesi tercapai.');
  }

  let validMissionId: string | null = null;
  if (missionId) {
    const [m] = await db
      .select({ id: missions.id })
      .from(missions)
      .where(and(eq(missions.id, missionId), eq(missions.studyId, session.studyId)));
    if (m) validMissionId = m.id;
  }

  const tag = chip
    ? `${PARTICIPANT_PIN_TAG_PREFIX}: ${chip}`.slice(0, 64)
    : PARTICIPANT_PIN_TAG_PREFIX;

  const cleanPageUrl = pageUrl.trim();
  const fullNote =
    cleanPageUrl && !note.includes(cleanPageUrl)
      ? `${note} (${cleanPageUrl})`.slice(0, 2000)
      : note.slice(0, 2000);

  const [inserted] = await db
    .insert(replayNotes)
    .values({
      studyId: session.studyId,
      sessionId: session.id,
      missionId: validMissionId,
      issueId: null,
      timestampMs: timestampMs || Date.now(),
      note: fullNote,
      tag,
    })
    .returning({ id: replayNotes.id });

  await db
    .update(sessions)
    .set({ lastActivityAt: new Date() })
    .where(eq(sessions.id, session.id));

  return c.json({ ok: true, noteId: inserted.id }, 201);
});

publicRunnerRoutes.post('/sessions/mission-state', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = missionStateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload mission-state tidak valid.');
  }

  const d = parsed.data;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, d.sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  if (session.isPreview) {
    return c.json({ ok: true });
  }

  const now = new Date();
  await db
    .update(missionResults)
    .set({
      status: d.status,
      endedAt: now,
      durationMs: d.durationMs,
      clickCount: d.clickCount,
      wrongClickCount: d.wrongClickCount,
      offPathCount: d.offPathCount,
      rageClickCount: d.rageClickCount,
      deadClickCount: d.deadClickCount,
      usedHint: d.usedHint,
      hintSource: d.usedHint ? d.hintSource : 'none',
      hintUsedAt: d.hintUsedAtMs ? new Date(d.hintUsedAtMs) : undefined,
      seqScore: d.seqScore,
      feedbackText: d.feedbackText,
      feedbackTags: d.feedbackTags,
    })
    .where(
      and(
        eq(missionResults.sessionId, session.id),
        eq(missionResults.missionId, d.missionId),
      ),
    );

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, session.studyId))
    .orderBy(asc(missions.orderIndex));

  const nextIndex = session.currentMissionIndex + 1;
  await db
    .update(sessions)
    .set({ currentMissionIndex: nextIndex, lastActivityAt: now })
    .where(eq(sessions.id, session.id));

  const nextMission = studyMissions[nextIndex];
  if (nextMission) {
    await db
      .insert(missionResults)
      .values({
        sessionId: session.id,
        missionId: nextMission.id,
        status: 'in_progress',
      })
      .onConflictDoNothing();
  }

  return c.json({ ok: true });
});

publicRunnerRoutes.post('/sessions/:sessionToken/survey', async (c) => {
  const { sessionToken } = c.req.param();
  const body = await c.req.json().catch(() => null);
  const parsed = submitSurveySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Jawaban survei tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  if (session.isPreview) {
    return c.json({ ok: true, isPreview: true });
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, session.studyId));
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  let susScore: number | null = null;
  if (study.enableSus && parsed.data.susAnswers) {
    const breakdown = calculateSusBreakdown(parsed.data.susAnswers);
    susScore = breakdown.totalScore;
  }

  const now = new Date();
  await db
    .update(sessions)
    .set({
      susAnswers: parsed.data.susAnswers ?? null,
      susScore,
      status: 'completed',
      completedAt: now,
      lastActivityAt: now,
    })
    .where(eq(sessions.id, session.id));

  for (const ans of parsed.data.customAnswers) {
    await db
      .insert(surveyAnswers)
      .values({
        sessionId: session.id,
        questionId: ans.questionId,
        answerValue: ans.answerValue,
      })
      .onConflictDoNothing();
  }

  if (study.maxRespondents !== null) {
    const completedCount = await countCompletedNonPreview(study.id);
    if (completedCount >= study.maxRespondents && study.status === 'active') {
      await db
        .update(studies)
        .set({ status: 'closed', updatedAt: now })
        .where(eq(studies.id, study.id));
    }
  }

  return c.json({ ok: true, susScore });
});
