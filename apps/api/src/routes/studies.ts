import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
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
  studyIssues,
  studyRetests,
  surveyQuestions,
} from '../db/schema.js';
import { env } from '../config/env.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { invalidateAllStudyCaches, invalidateStudyCache } from '../services/cache.js';
import { buildSnippets } from '../services/snippets.js';
import { createPickerSession, getPickerSession } from '../services/picker-store.js';
import { validateScreening, validateSegmentQuota } from '../services/recruitment.js';
import { getPreflight, missionConfigVersion } from '../services/mission-trace.js';
import { duplicateStudy, getRetestReport, retestConfigVersion } from '../services/study-retest.js';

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

  if (userStudies.length === 0) {
    return c.json({ studies: [] });
  }

  const studyIds = userStudies.map((s) => s.id);
  const prototypeStudyIds = userStudies
    .filter((s) => s.targetType === 'prototype')
    .map((s) => s.id);

  const [sessionStatsRows, missionCountRows, resultRows, firstScreenRows] = await Promise.all([
    db
      .select({
        studyId: sessions.studyId,
        sessionCount: sql<number>`COUNT(*)::int`,
        completedCount: sql<number>`COUNT(*) FILTER (WHERE ${sessions.status} = 'completed')::int`,
        avgSusScore: sql<number | null>`AVG(${sessions.susScore})`,
        lastResponseAt: sql<Date | null>`MAX(COALESCE(${sessions.completedAt}, ${sessions.startedAt}))`,
      })
      .from(sessions)
      .where(and(inArray(sessions.studyId, studyIds), eq(sessions.isPreview, false)))
      .groupBy(sessions.studyId),
    db
      .select({
        studyId: missions.studyId,
        missionCount: sql<number>`COUNT(*)::int`,
      })
      .from(missions)
      .where(inArray(missions.studyId, studyIds))
      .groupBy(missions.studyId),
    db
      .select({
        studyId: sessions.studyId,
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
      .innerJoin(sessions, eq(sessions.id, missionResults.sessionId))
      .where(and(inArray(sessions.studyId, studyIds), eq(sessions.isPreview, false))),
    prototypeStudyIds.length > 0
      ? db
          .selectDistinctOn([prototypeScreens.studyId], {
            studyId: prototypeScreens.studyId,
            id: prototypeScreens.id,
          })
          .from(prototypeScreens)
          .where(inArray(prototypeScreens.studyId, prototypeStudyIds))
          .orderBy(prototypeScreens.studyId, asc(prototypeScreens.orderIndex))
      : Promise.resolve([]),
  ]);

  const sessionStatsMap = new Map(sessionStatsRows.map((row) => [row.studyId, row]));
  const missionCountMap = new Map(missionCountRows.map((row) => [row.studyId, Number(row.missionCount)]));
  const firstScreenMap = new Map(firstScreenRows.map((row) => [row.studyId, row.id]));
  const openIssueCountMap = new Map<string, number>();

  for (const r of resultRows) {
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
      openIssueCountMap.set(r.studyId, (openIssueCountMap.get(r.studyId) ?? 0) + 1);
    }
  }

  const items = userStudies.map((study) => {
    const stats = sessionStatsMap.get(study.id);
    const sessionCount = Number(stats?.sessionCount ?? 0);
    const completedCount = Number(stats?.completedCount ?? 0);
    const completionRate =
      sessionCount > 0 ? Math.round((completedCount / sessionCount) * 1000) / 10 : 0;
    const rawAvgSus = stats?.avgSusScore;
    const avgSusScore =
      rawAvgSus !== null && rawAvgSus !== undefined
        ? Math.round(Number(rawAvgSus) * 10) / 10
        : null;
    const lastResp = stats?.lastResponseAt ? new Date(stats.lastResponseAt) : null;
    const firstScreenId = firstScreenMap.get(study.id);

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
      missionCount: missionCountMap.get(study.id) ?? 0,
      openIssueCount: openIssueCountMap.get(study.id) ?? 0,
      firstScreenImageUrl: firstScreenId
        ? `/api/public/prototype/screens/${firstScreenId}/image`
        : null,
      lastResponseAt: lastResp && Number.isFinite(lastResp.getTime()) ? lastResp.toISOString() : null,
      sessionCount,
      completedCount,
      completionRate,
      avgSusScore,
      createdAt: study.createdAt,
      updatedAt: study.updatedAt,
    };
  });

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
  return db.transaction(async tx => {
    const [current] = await tx.select().from(studies).where(eq(studies.id, study.id)).for('update');
    if (!current) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
    const fields = data.profileFields ?? current.profileFields;
    const rules = data.screeningRules ?? current.screeningRules;
    const quota = data.segmentQuota === undefined ? current.segmentQuota : data.segmentQuota;
    const maximum = data.maxRespondents === undefined ? current.maxRespondents : data.maxRespondents;
    if (!validateScreening(fields, rules)) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Periksa field wajib dan opsi pada penyaring peserta.');
    }
    if (!validateSegmentQuota(fields, rules, quota, maximum)) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Periksa opsi segmen dan jumlah kuota.');
    }
    const previous = current.segmentQuota;
    const quotaChanged = quota?.fieldId !== previous?.fieldId ||
      Object.keys(quota?.limits ?? {}).length !== Object.keys(previous?.limits ?? {}).length ||
      Object.entries(quota?.limits ?? {}).some(([key, value]) => previous?.limits[key] !== value);
    if (quotaChanged && (current.status !== 'draft' || await tx.$count(
      sessions, and(eq(sessions.studyId, study.id), eq(sessions.isPreview, false)),
    ) > 0)) {
      return apiError(c, 409, 'CONFLICT', 'Kuota segmen hanya bisa diatur sebelum menerima peserta.');
    }
    const [updated] = await tx.update(studies).set({
      ...data, updatedAt: new Date(), ...(data.baseUrl ? { targetOrigin: extractOrigin(data.baseUrl) } : {}),
    }).where(eq(studies.id, study.id)).returning();
    invalidateStudyCache(study.id, study.shortCode);
    return c.json({ study: updated });
  });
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
  invalidateStudyCache(study.id, study.shortCode);

  return c.json({ study: updated });
});

studyRoutes.post('/:studyId/duplicate', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const cloned = await db.transaction(tx => duplicateStudy(tx, study));
  return c.json({ study: cloned.study }, 201);
});

const createRetestSchema = z.object({ missionId: z.string().uuid(), requestId: z.string().uuid() });

studyRoutes.post('/:studyId/issues/:issueId/retests', async c => {
  const { studyId, issueId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, c.get('user').sub);
  if (error || !study) return error;
  const parsed = createRetestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(issueId).success || study.targetType !== 'web') {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Studi atau tugas uji ulang tidak valid.');
  }
  const { requestId, missionId } = parsed.data;
  return db.transaction(async tx => {
    const [source] = await tx.select().from(studies).where(eq(studies.id, studyId)).for('update');
    if (!source) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
    const [existing] = await tx.select().from(studyRetests)
      .where(and(eq(studyRetests.sourceStudyId, studyId), eq(studyRetests.requestId, requestId)));
    if (existing) {
      if (existing.issueId !== issueId || existing.sourceMissionId !== missionId || !existing.targetMissionId) {
        return apiError(c, 409, 'CONFLICT', 'Permintaan uji ulang sudah digunakan.');
      }
      return c.json({ studyId: existing.targetStudyId, missionId: existing.targetMissionId });
    }
    const [issue] = await tx.select().from(studyIssues)
      .where(and(eq(studyIssues.id, issueId), eq(studyIssues.studyId, studyId))).for('share');
    const [task] = await tx.select().from(missions)
      .where(and(eq(missions.id, missionId), eq(missions.studyId, studyId))).for('share');
    if (!issue || !task || (issue.missionId && issue.missionId !== task.id)) {
      return apiError(c, 404, 'NOT_FOUND', 'Isu atau tugas tidak ditemukan.');
    }
    const cloned = await duplicateStudy(tx, source, ' (Uji ulang)');
    const targetMissionId = cloned.missionMap.get(task.id)!;
    await tx.insert(studyRetests).values({
      sourceStudyId: studyId, targetStudyId: cloned.study.id, issueId,
      sourceMissionId: missionId, targetMissionId, requestId, beforeCutoff: new Date(),
      sourceConfigVersion: retestConfigVersion(source, task),
    });
    return c.json({ studyId: cloned.study.id, missionId: targetMissionId }, 201);
  });
});

studyRoutes.get('/:studyId/retest', async c => {
  const { error, study } = await getOwnedStudy(c, c.req.param('studyId'), c.get('user').sub);
  if (error || !study) return error;
  return c.json(await getRetestReport(study));
});

studyRoutes.get('/:studyId/preflight', async c => {
  const { error, study } = await getOwnedStudy(c, c.req.param('studyId'), c.get('user').sub);
  if (error || !study) return error;
  const tasks = await db.select().from(missions).where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));
  return c.json({ missions: study.targetType === 'web' ? await getPreflight(study.id, study.baseUrl, tasks) : [] });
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
  if (foundIdx < 0) return apiError(c, 404, 'NOT_FOUND', 'Tugas tidak ditemukan.');
  const missionIdx = foundIdx;
  const previewMissionVersions = study.targetType === 'web' ? Object.fromEntries(
    (requestedMissionId ? [studyMissions[missionIdx]] : studyMissions)
      .map(mission => [mission.id, missionConfigVersion(study.baseUrl, mission)]),
  ) : null;

  const previewToken = `prev_${crypto.randomBytes(16).toString('hex')}`;
  await db
    .update(studies)
    .set({ previewRunAt: new Date(), updatedAt: new Date() })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);

  await db.insert(sessions).values({
    studyId: study.id,
    isPreview: true,
    participantSeq: null,
    previewMissionVersions,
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
  invalidateAllStudyCaches(study.id, study.shortCode);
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
