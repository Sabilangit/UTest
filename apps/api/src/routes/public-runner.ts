import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  PARTICIPANT_PIN_TAG_PREFIX,
  calculateSusBreakdown,
  getViewportBucket,
  missionHintSchema,
  missionStateSchema,
  normalizeGuardrailConfig,
  normalizeInviteSource,
  participantPinNoteSchema,
  pickerSelectSchema,
  startSessionSchema,
  submitSurveySchema,
  traceRequestSchema,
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
import { expireStudySessions } from '../services/dropoff-resolver.js';
import { screenParticipant } from '../services/recruitment.js';
import { missionConfigVersion, recordMissionTrace } from '../services/mission-trace.js';
import {
  getCachedMissionConfigVersion,
  getCachedStudyByShortCode,
  getCachedStudyMissions,
  getCachedSurveyQuestions,
  invalidateStudyAnalyticsCache,
  invalidateStudyCache,
} from '../services/cache.js';
import { finishSessionTx, lockSession, needsStudySurvey } from '../services/session-management.js';
import { apiError } from '../utils/api-error.js';

export const publicRunnerRoutes = new Hono();

publicRunnerRoutes.use('*', dynamicCors);

async function countCompletedNonPreview(studyId: string): Promise<number> {
  return db.$count(
    sessions,
    and(
      eq(sessions.studyId, studyId),
      eq(sessions.isPreview, false),
      eq(sessions.status, 'completed'),
    ),
  );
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
  invalidateStudyCache(study.id, study.shortCode);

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

  const study = await getCachedStudyByShortCode(shortCode);
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const [prevSessionRows, studyMissions, studyQuestions, completedCount] = await Promise.all([
    previewToken
      ? db
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              eq(sessions.studyId, study.id),
              eq(sessions.sessionToken, previewToken),
              eq(sessions.isPreview, true),
            ),
          )
      : Promise.resolve([]),
    getCachedStudyMissions(study.id),
    getCachedSurveyQuestions(study.id),
    countCompletedNonPreview(study.id),
  ]);
  const isPreview = prevSessionRows.length > 0;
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
      targetOrigin: study.targetType === 'web' ? study.targetOrigin : null,
      prototypeViewport: study.prototypeConfig?.viewportPreset ?? null,
      status: study.status,
      isQuotaReached,
      isPreview,
      missionCount: studyMissions.length,
      demoAccountEnabled: Boolean(study.demoAccountEnabled),
      hasAnyHint: studyMissions.some(
        (m) =>
          m.hintText.trim().length > 0 ||
          normalizeGuardrailConfig(m.guardrailConfig).visualHintEnabled,
      ),
      hasManualMission: studyMissions.some((m) => m.successType === 'manual'),
      hasContextText: studyMissions.some((m) => m.contextText.trim().length > 0),
      enableSus: study.enableSus,
      enableWarmup: study.enableWarmup,
      oneResponsePerDevice: study.oneResponsePerDevice,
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
  if (study.segmentQuota) {
    const active = await db.transaction(tx => lockSession(tx, sessionToken));
    if (active?.session.status !== 'in_progress') return c.json({ resumable: false, reason: 'inactive' });
  }

  if (session.status !== 'in_progress' || study.status !== 'active') {
    return c.json({ resumable: false, reason: 'inactive' });
  }

  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const needsSurvey = await needsStudySurvey(db, study);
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
    inviteSource,
    viewportW,
    viewportH,
    previewToken,
    consentAccepted,
  } = parsed.data;

  const study = await getCachedStudyByShortCode(shortCode);
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const studyMissions = await getCachedStudyMissions(study.id);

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

  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(studies).where(eq(studies.id, study.id)).for('update');
    if (current?.status !== 'active') {
      return apiError(c, 403, 'STUDY_NOT_ACTIVE', 'Studi ini sedang tidak aktif.');
    }
    const eligibility = screenParticipant(current.profileFields, current.screeningRules, participantProfile);
    if (eligibility === 'invalid') {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Lengkapi jawaban penyaring peserta.');
    }
    if (eligibility === 'ineligible') {
      return apiError(c, 403, 'SCREENED_OUT', 'Terima kasih. Studi ini memerlukan profil peserta yang berbeda.');
    }

    let quotaSegment: string | null = null;
    if (current.segmentQuota) {
      const { fieldId, limits } = current.segmentQuota;
      quotaSegment = participantProfile[fieldId] ?? null;
      if (!quotaSegment || !Object.hasOwn(limits, quotaSegment)) {
        return apiError(c, 400, 'VALIDATION_ERROR', 'Pilih profil segmen yang valid.');
      }
      await expireStudySessions(tx, study.id);
      const occupied = await tx.$count(sessions, and(
        eq(sessions.studyId, study.id), eq(sessions.isPreview, false),
        eq(sessions.quotaSegment, quotaSegment), inArray(sessions.status, ['in_progress', 'completed']),
      ));
      if (occupied >= limits[quotaSegment]) {
        return apiError(c, 403, 'SEGMENT_FULL', 'Kuota segmen ini sedang penuh.');
      }
    }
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
        inviteSource: normalizeInviteSource(inviteSource),
        quotaSegment,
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

    invalidateStudyAnalyticsCache(study.id);
    return c.json({
      sessionToken: inserted.sessionToken, isPreview: false, redirectUrl: buildRedirect(inserted.sessionToken, false),
    }, 201);
  });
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

  const [study, studyMissions, studyQuestions, chunkMaxRows] = await Promise.all([
    db.select().from(studies).where(eq(studies.id, session.studyId)).then((rows) => rows[0]),
    getCachedStudyMissions(session.studyId),
    getCachedSurveyQuestions(session.studyId),
    db
      .select({ maxIdx: sql<number>`COALESCE(MAX(${replayChunks.chunkIndex}), -1)` })
      .from(replayChunks)
      .where(eq(replayChunks.sessionId, session.id)),
  ]);
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const appBase = env.APP_URL.replace(/\/$/, '');
  const needsSurvey = study.enableSus || studyQuestions.length > 0;
  const returnPath = needsSurvey
    ? `/t/${study.shortCode}/survey?sessionToken=${encodeURIComponent(session.sessionToken)}${session.isPreview ? '&preview=1' : ''}`
    : `/t/${study.shortCode}/thanks${session.isPreview ? '?preview=1' : ''}`;

  let usedHint = false;
  let hintSource: string = 'none';
  const currentMission = studyMissions[session.currentMissionIndex];
  if (!session.isPreview && currentMission) {
    const [mr] = await db
      .select({ usedHint: missionResults.usedHint, hintSource: missionResults.hintSource })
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

  const chunkMaxRow = chunkMaxRows[0];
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
      configVersion: getCachedMissionConfigVersion(study.baseUrl, m),
    })),
    usedHint,
    hintSource,
    returnUrl: `${appBase}${returnPath}`,
  });
});

publicRunnerRoutes.post('/sessions/mission-trace', async c => {
  const parsed = traceRequestSchema.safeParse(await parseJsonOrTextBody(c));
  if (!parsed.success) return apiError(c, 400, 'VALIDATION_ERROR', 'Jejak tugas tidak valid.');
  const { sessionToken, trace } = parsed.data;
  return db.transaction(async tx => {
    const locked = await lockSession(tx, sessionToken);
    if (!locked || (locked.study.targetType !== 'web' && locked.study.targetType !== 'prototype')) {
      return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    }
    const { session, study } = locked;
    const [mission] = await tx.select().from(missions)
      .where(and(eq(missions.id, trace.missionId), eq(missions.studyId, study.id)));
    if (!mission || (session.isPreview && !session.previewMissionVersions?.[mission.id])) {
      return apiError(c, 404, 'NOT_FOUND', 'Tugas tidak tersedia dalam sesi.');
    }
    if (!session.isPreview && trace.outcome) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Simpan outcome bersama hasil tugas.');
    }
    const outcome = await recordMissionTrace(tx, session, study.baseUrl, mission, trace);
    if (outcome === 'stale') return apiError(c, 409, 'CONFLICT', 'Pengaturan tugas sudah berubah.');
    if (outcome === 'invalid') return apiError(c, 400, 'VALIDATION_ERROR', 'Langkah tugas tidak valid.');
    if (outcome === 'unavailable') return apiError(c, 404, 'NOT_FOUND', 'Percobaan tugas tidak tersedia.');
    if (!session.isPreview && session.status === 'in_progress') {
      await tx.update(sessions).set({ lastActivityAt: new Date() }).where(eq(sessions.id, session.id));
    }
    return c.json({ ok: true });
  });
});

publicRunnerRoutes.post('/sessions/mission-hint', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = missionHintSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload hint tidak valid.');
  }

  const { sessionToken, missionId, source, timestampMs } = parsed.data;
  return db.transaction(async tx => {
    const locked = await lockSession(tx, sessionToken);
    if (!locked) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    const { session } = locked;
    if (session.isPreview) return c.json({ ok: true });

    if (session.status === 'abandoned') return apiError(c, 409, 'CONFLICT', 'Sesi sudah berakhir.');
    const hintDate = new Date(timestampMs ?? Date.now());
    const [updated] = await tx.update(missionResults).set({
      usedHint: true,
      hintUsedAt: sql`LEAST(${missionResults.hintUsedAt}, ${hintDate.toISOString()}::timestamptz)`,
      hintSource: sql`CASE WHEN ${missionResults.hintUsedAt} IS NULL
        OR ${missionResults.hintUsedAt} > ${hintDate.toISOString()}::timestamptz
        THEN ${source}::hint_source ELSE ${missionResults.hintSource} END`,
    }).where(and(
      eq(missionResults.sessionId, session.id), eq(missionResults.missionId, missionId),
    )).returning({ id: missionResults.id });
    if (!updated) return apiError(c, 404, 'NOT_FOUND', 'Percobaan tugas tidak ditemukan.');
    await tx.update(sessions).set({ lastActivityAt: new Date() }).where(eq(sessions.id, session.id));
    invalidateStudyAnalyticsCache(session.studyId);
    return c.json({ ok: true });
  });
});

publicRunnerRoutes.post('/sessions/pin-note', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = participantPinNoteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload penanda momen tidak valid.');
  }

  const { sessionToken, missionId, note, chip, pageUrl, timestampMs } = parsed.data;
  await ensureResearchUpgradeSchema();
  return db.transaction(async tx => {
    const locked = await lockSession(tx, sessionToken);
    if (!locked) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    const { session } = locked;
    if (session.isPreview) return c.json({ ok: true, isPreview: true });
    if (session.status === 'abandoned') return apiError(c, 409, 'CONFLICT', 'Sesi sudah berakhir.');

    const [countRow] = await tx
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
      const [m] = await tx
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

    const [inserted] = await tx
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

    await tx
      .update(sessions)
      .set({ lastActivityAt: new Date() })
      .where(eq(sessions.id, session.id));

    invalidateStudyAnalyticsCache(session.studyId);
    return c.json({ ok: true, noteId: inserted.id }, 201);
  });
});

publicRunnerRoutes.post('/sessions/mission-state', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = missionStateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload mission-state tidak valid.');
  }

  const { sessionToken, missionId, startedAtMs, hintUsedAtMs, usedHint, hintSource, trace, ...fields } = parsed.data;
  return db.transaction(async tx => {
    const locked = await lockSession(tx, sessionToken);
    if (!locked) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    const { session, study } = locked;
    if (session.isPreview) return c.json({ ok: true });

    const [result] = await tx.select().from(missionResults).where(and(
      eq(missionResults.sessionId, session.id), eq(missionResults.missionId, missionId),
    ));
    if (!result) return apiError(c, 404, 'NOT_FOUND', 'Percobaan tugas tidak ditemukan.');
    if (result.status !== 'in_progress') {
      const matches = Object.entries(fields).every(([key, value]) =>
        JSON.stringify(result[key as keyof typeof result]) === JSON.stringify(value),
      );
      return matches
        ? c.json({ ok: true })
        : apiError(c, 409, 'CONFLICT', 'Hasil tugas sudah tercatat.');
    }
    const studyMissions = await tx.select().from(missions)
      .where(eq(missions.studyId, study.id)).orderBy(asc(missions.orderIndex));
    if (session.status !== 'in_progress' || studyMissions[session.currentMissionIndex]?.id !== missionId) {
      return apiError(c, 409, 'CONFLICT', 'Tugas ini sedang tidak aktif.');
    }

    const now = new Date();
    const validStartedAt =
      typeof startedAtMs === 'number' &&
      Number.isFinite(startedAtMs) &&
      startedAtMs <= now.getTime() + 5_000 &&
      startedAtMs >= session.startedAt.getTime() - 60_000
        ? new Date(startedAtMs)
        : null;
    const incomingHint = usedHint ? new Date(hintUsedAtMs ?? now.getTime()) : null;
    const keepSavedHint = result.usedHint && (
      !incomingHint || (result.hintUsedAt !== null && result.hintUsedAt <= incomingHint)
    );
    await tx.update(missionResults).set({
      ...fields,
      ...(validStartedAt ? { startedAt: validStartedAt } : {}),
      endedAt: now,
      usedHint: result.usedHint || usedHint,
      hintSource: keepSavedHint ? result.hintSource : usedHint ? hintSource : 'none',
      hintUsedAt: keepSavedHint ? result.hintUsedAt : incomingHint,
    }).where(eq(missionResults.id, result.id));

    if (trace?.outcome === fields.status) {
      await recordMissionTrace(tx, session, study.baseUrl, studyMissions[session.currentMissionIndex], trace);
    }

    const nextIndex = session.currentMissionIndex + 1;
    await tx.update(sessions).set({ currentMissionIndex: nextIndex, lastActivityAt: now })
      .where(eq(sessions.id, session.id));

    const nextMission = studyMissions[nextIndex];
    if (nextMission) {
      await tx.insert(missionResults).values({ sessionId: session.id, missionId: nextMission.id })
        .onConflictDoNothing();
    } else if (!await needsStudySurvey(tx, study)) {
      await finishSessionTx(tx, session.id, study, now);
    }
    invalidateStudyAnalyticsCache(study.id);
    return c.json({ ok: true });
  });
});

publicRunnerRoutes.post('/sessions/:sessionToken/survey', async (c) => {
  const parsed = submitSurveySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return apiError(c, 400, 'VALIDATION_ERROR', 'Jawaban survei tidak valid.');

  return db.transaction(async tx => {
    const locked = await lockSession(tx, c.req.param('sessionToken'));
    if (!locked) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    const { session, study } = locked;
    if (session.isPreview) return c.json({ ok: true, isPreview: true });
    if (session.status === 'completed') return c.json({ ok: true, susScore: session.susScore });

    const taskCount = await tx.$count(missions, eq(missions.studyId, study.id));
    if (session.status !== 'in_progress' || session.currentMissionIndex < taskCount) {
      return apiError(c, 409, 'CONFLICT', 'Survei ini sedang tidak aktif.');
    }
    const questions = await tx.select({ id: surveyQuestions.id }).from(surveyQuestions)
      .where(eq(surveyQuestions.studyId, study.id));
    const questionIds = new Set(questions.map(q => q.id));
    const { susAnswers, customAnswers } = parsed.data;
    if (customAnswers.some(answer => !questionIds.has(answer.questionId))) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Pertanyaan tidak tersedia dalam studi ini.');
    }
    const susScore = study.enableSus && susAnswers ? calculateSusBreakdown(susAnswers).totalScore : null;
    await tx.update(sessions).set({ susAnswers: susAnswers ?? null, susScore }).where(eq(sessions.id, session.id));
    if (customAnswers.length > 0) {
      await tx.insert(surveyAnswers).values(customAnswers.map(answer => ({ ...answer, sessionId: session.id })))
        .onConflictDoNothing();
    }
    await finishSessionTx(tx, session.id, study, new Date());
    invalidateStudyAnalyticsCache(study.id);
    return c.json({ ok: true, susScore });
  });
});
