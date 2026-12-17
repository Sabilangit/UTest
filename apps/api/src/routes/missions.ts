import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  createMissionSchema,
  normalizeGuardrailConfig,
  reorderMissionsSchema,
  syncSurveyQuestionsSchema,
  updateMissionSchema,
} from '@utest/shared';
import { db, ensureMissionEnumValues } from '../db/index.js';
import { missions, surveyQuestions } from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';

export const missionRoutes = new Hono<{ Variables: AuthVariables }>();

missionRoutes.use('*', requireAuth);

missionRoutes.post('/:studyId/missions', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = createMissionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data task tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  await ensureMissionEnumValues();
  const existing = await db
    .select({ id: missions.id })
    .from(missions)
    .where(eq(missions.studyId, study.id));

  const data = parsed.data;
  const [created] = await db
    .insert(missions)
    .values({
      studyId: study.id,
      orderIndex: existing.length + 1,
      title: data.title,
      contextText: data.contextText ?? '',
      instruction: data.instruction,
      hintText: data.hintText ?? '',
      guardrailConfig: normalizeGuardrailConfig(data.guardrailConfig ?? DEFAULT_GUARDRAIL_CONFIG),
      startUrl: data.startUrl,
      successType: data.successType ?? 'url_contains',
      successValue: data.successValue ?? '',
      postSeqEnabled: data.postSeqEnabled ?? true,
      postSeqPrompt: data.postSeqPrompt ?? 'Seberapa mudah tugas ini?',
      postTextEnabled: data.postTextEnabled ?? true,
      postTextPrompt: data.postTextPrompt ?? 'Ada kendala atau saran?',
    })
    .returning();

  return c.json(
    {
      mission: {
        ...created,
        guardrailConfig: normalizeGuardrailConfig(created.guardrailConfig),
      },
    },
    201,
  );
});

missionRoutes.put('/:studyId/missions/reorder', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = reorderMissionsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Daftar urutan task tidak valid.');
  }

  const { orderedIds } = parsed.data;
  for (let i = 0; i < orderedIds.length; i++) {
    await db
      .update(missions)
      .set({ orderIndex: i + 1, updatedAt: new Date() })
      .where(and(eq(missions.id, orderedIds[i]), eq(missions.studyId, study.id)));
  }

  const updated = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  return c.json({ missions: updated });
});

missionRoutes.patch('/:studyId/missions/:missionId', async (c) => {
  const user = c.get('user');
  const { studyId, missionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateMissionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data pembaruan task tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  await ensureMissionEnumValues();
  const patchPayload = {
    ...parsed.data,
    ...(parsed.data.guardrailConfig
      ? { guardrailConfig: normalizeGuardrailConfig(parsed.data.guardrailConfig) }
      : {}),
    updatedAt: new Date(),
  };

  const [updated] = await db
    .update(missions)
    .set(patchPayload)
    .where(and(eq(missions.id, missionId), eq(missions.studyId, study.id)))
    .returning();

  if (!updated) {
    return apiError(c, 404, 'NOT_FOUND', 'Task tidak ditemukan.');
  }

  return c.json({
    mission: {
      ...updated,
      guardrailConfig: normalizeGuardrailConfig(updated.guardrailConfig),
    },
  });
});

missionRoutes.post('/:studyId/missions/:missionId/duplicate', async (c) => {
  const user = c.get('user');
  const { studyId, missionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  await ensureMissionEnumValues();

  const existing = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  const origIdx = existing.findIndex((m) => m.id === missionId);
  if (origIdx === -1) {
    return apiError(c, 404, 'NOT_FOUND', 'Task tidak ditemukan.');
  }

  const orig = existing[origIdx];
  const [cloned] = await db
    .insert(missions)
    .values({
      studyId: study.id,
      orderIndex: origIdx + 2,
      title: `${orig.title} (Salinan)`,
      contextText: orig.contextText,
      instruction: orig.instruction,
      hintText: orig.hintText,
      guardrailConfig: normalizeGuardrailConfig(orig.guardrailConfig),
      startUrl: orig.startUrl,
      successType: orig.successType,
      successValue: orig.successValue,
      postSeqEnabled: orig.postSeqEnabled,
      postSeqPrompt: orig.postSeqPrompt,
      postTextEnabled: orig.postTextEnabled,
      postTextPrompt: orig.postTextPrompt,
    })
    .returning();

  const reordered = [
    ...existing.slice(0, origIdx + 1),
    cloned,
    ...existing.slice(origIdx + 1),
  ];

  for (let i = 0; i < reordered.length; i++) {
    if (reordered[i].orderIndex !== i + 1) {
      await db
        .update(missions)
        .set({ orderIndex: i + 1 })
        .where(eq(missions.id, reordered[i].id));
      reordered[i] = { ...reordered[i], orderIndex: i + 1 };
    }
  }

  return c.json(
    {
      mission: {
        ...cloned,
        orderIndex: origIdx + 2,
        guardrailConfig: normalizeGuardrailConfig(cloned.guardrailConfig),
      },
      missions: reordered.map((m) => ({
        ...m,
        guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
      })),
    },
    201,
  );
});

missionRoutes.delete('/:studyId/missions/:missionId', async (c) => {
  const user = c.get('user');
  const { studyId, missionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [deleted] = await db
    .delete(missions)
    .where(and(eq(missions.id, missionId), eq(missions.studyId, study.id)))
    .returning({ id: missions.id });

  if (!deleted) {
    return apiError(c, 404, 'NOT_FOUND', 'Task tidak ditemukan.');
  }

  const remaining = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, study.id))
    .orderBy(asc(missions.orderIndex));

  for (let i = 0; i < remaining.length; i++) {
    if (remaining[i].orderIndex !== i + 1) {
      await db
        .update(missions)
        .set({ orderIndex: i + 1 })
        .where(eq(missions.id, remaining[i].id));
    }
  }

  return c.json({ ok: true });
});

missionRoutes.put('/:studyId/survey-questions', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = syncSurveyQuestionsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Daftar pertanyaan kustom tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  await db.delete(surveyQuestions).where(eq(surveyQuestions.studyId, study.id));

  let inserted: (typeof surveyQuestions.$inferSelect)[] = [];
  if (parsed.data.questions.length > 0) {
    inserted = await db
      .insert(surveyQuestions)
      .values(
        parsed.data.questions.map((q, idx) => ({
          studyId: study.id,
          orderIndex: idx + 1,
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options ?? [],
          isRequired: q.isRequired ?? true,
        })),
      )
      .returning();
  }

  return c.json({ surveyQuestions: inserted });
});
