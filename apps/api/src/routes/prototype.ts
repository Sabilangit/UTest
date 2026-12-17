import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import {
  createHotspotSchema,
  figmaRestImportSchema,
  prototypeConfigSchema,
  reorderScreensSchema,
  updateHotspotSchema,
  updateScreenSchema,
} from '@utest/shared';
import { db, ensurePrototypeSchema } from '../db/index.js';
import { prototypeHotspots, prototypeScreens, studies } from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { FigmaImportError, importFromFigmaRestApi } from '../services/figma-importer.js';
import {
  PROTOTYPE_SCREEN_META_COLUMNS,
  serializeHotspotRow,
  serializeScreenRow,
  signPrototypeSyncToken,
} from '../services/prototype-sync.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';

export const prototypeRoutes = new Hono<{ Variables: AuthVariables }>();

prototypeRoutes.use('*', requireAuth);

prototypeRoutes.get('/:studyId/prototype', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const screens = await db
    .select(PROTOTYPE_SCREEN_META_COLUMNS)
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, study.id))
    .orderBy(asc(prototypeScreens.orderIndex));

  const hotspots = await db
    .select()
    .from(prototypeHotspots)
    .where(eq(prototypeHotspots.studyId, study.id));

  return c.json({
    prototypeConfig: study.prototypeConfig ?? {
      viewportPreset: 'auto',
      figmaFileKey: null,
      figmaFileName: null,
      lastSyncedAt: null,
    },
    screens: screens.map(serializeScreenRow),
    hotspots: hotspots.map(serializeHotspotRow),
  });
});

prototypeRoutes.patch('/:studyId/prototype/config', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = prototypeConfigSchema.partial().safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Konfigurasi prototype tidak valid.');
  }

  const nextConfig = {
    viewportPreset: parsed.data.viewportPreset ?? study.prototypeConfig?.viewportPreset ?? 'auto',
    figmaFileKey:
      parsed.data.figmaFileKey !== undefined
        ? parsed.data.figmaFileKey
        : (study.prototypeConfig?.figmaFileKey ?? null),
    figmaFileName:
      parsed.data.figmaFileName !== undefined
        ? parsed.data.figmaFileName
        : (study.prototypeConfig?.figmaFileName ?? null),
    lastSyncedAt:
      parsed.data.lastSyncedAt !== undefined
        ? parsed.data.lastSyncedAt
        : (study.prototypeConfig?.lastSyncedAt ?? null),
  };

  await db
    .update(studies)
    .set({ prototypeConfig: nextConfig, updatedAt: new Date() })
    .where(eq(studies.id, study.id));

  return c.json({ prototypeConfig: nextConfig });
});

prototypeRoutes.post('/:studyId/prototype/screens', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'File gambar screen wajib diunggah.');
  }
  if (file.size > 3 * 1024 * 1024) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Ukuran gambar per screen maksimal 3 MB.');
  }

  const existing = await db
    .select({ id: prototypeScreens.id })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, study.id));

  const name = String(form?.get('name') || file.name.replace(/\.[^.]+$/, '') || `Screen ${existing.length + 1}`).slice(0, 200);
  const width = Math.max(100, Math.min(4096, Number(form?.get('width')) || 390));
  const height = Math.max(100, Math.min(16000, Number(form?.get('height')) || 844));
  const scrollDirection = String(form?.get('scrollDirection')) === 'vertical' ? 'vertical' : 'none';
  const figmaNodeId = String(form?.get('figmaNodeId') || '').slice(0, 120);
  const buf = Buffer.from(await file.arrayBuffer());

  const [created] = await db
    .insert(prototypeScreens)
    .values({
      studyId: study.id,
      figmaNodeId,
      name,
      orderIndex: existing.length + 1,
      width,
      height,
      scrollDirection,
      imageBytes: buf,
      mimeType: file.type || 'image/png',
    })
    .returning(PROTOTYPE_SCREEN_META_COLUMNS);

  await db
    .update(studies)
    .set({ verifiedAt: study.verifiedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(studies.id, study.id));

  return c.json({ screen: serializeScreenRow(created) }, 201);
});

prototypeRoutes.put('/:studyId/prototype/screens/reorder', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = reorderScreensSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Urutan screen tidak valid.');
  }

  const { orderedIds } = parsed.data;
  for (let i = 0; i < orderedIds.length; i++) {
    await db
      .update(prototypeScreens)
      .set({ orderIndex: i + 1, updatedAt: new Date() })
      .where(and(eq(prototypeScreens.id, orderedIds[i]), eq(prototypeScreens.studyId, study.id)));
  }

  const screens = await db
    .select(PROTOTYPE_SCREEN_META_COLUMNS)
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, study.id))
    .orderBy(asc(prototypeScreens.orderIndex));

  return c.json({ screens: screens.map(serializeScreenRow) });
});

prototypeRoutes.patch('/:studyId/prototype/screens/:screenId', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId, screenId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateScreenSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Pembaruan screen tidak valid.');
  }

  const [updated] = await db
    .update(prototypeScreens)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(prototypeScreens.id, screenId), eq(prototypeScreens.studyId, study.id)))
    .returning(PROTOTYPE_SCREEN_META_COLUMNS);

  if (!updated) return apiError(c, 404, 'NOT_FOUND', 'Screen tidak ditemukan.');
  return c.json({ screen: serializeScreenRow(updated) });
});

prototypeRoutes.delete('/:studyId/prototype/screens/:screenId', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId, screenId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [deleted] = await db
    .delete(prototypeScreens)
    .where(and(eq(prototypeScreens.id, screenId), eq(prototypeScreens.studyId, study.id)))
    .returning({ id: prototypeScreens.id });

  if (!deleted) return apiError(c, 404, 'NOT_FOUND', 'Screen tidak ditemukan.');

  const remaining = await db
    .select({ id: prototypeScreens.id, orderIndex: prototypeScreens.orderIndex })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, study.id))
    .orderBy(asc(prototypeScreens.orderIndex));

  for (let i = 0; i < remaining.length; i++) {
    if (remaining[i].orderIndex !== i + 1) {
      await db
        .update(prototypeScreens)
        .set({ orderIndex: i + 1 })
        .where(eq(prototypeScreens.id, remaining[i].id));
    }
  }

  return c.json({ ok: true });
});

prototypeRoutes.post('/:studyId/prototype/hotspots', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = createHotspotSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data hotspot tidak valid.');
  }

  const [created] = await db
    .insert(prototypeHotspots)
    .values({
      studyId: study.id,
      ...parsed.data,
    })
    .returning();

  return c.json({ hotspot: serializeHotspotRow(created) }, 201);
});

prototypeRoutes.patch('/:studyId/prototype/hotspots/:hotspotId', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId, hotspotId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateHotspotSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Pembaruan hotspot tidak valid.');
  }

  const [updated] = await db
    .update(prototypeHotspots)
    .set(parsed.data)
    .where(and(eq(prototypeHotspots.id, hotspotId), eq(prototypeHotspots.studyId, study.id)))
    .returning();

  if (!updated) return apiError(c, 404, 'NOT_FOUND', 'Hotspot tidak ditemukan.');
  return c.json({ hotspot: serializeHotspotRow(updated) });
});

prototypeRoutes.delete('/:studyId/prototype/hotspots/:hotspotId', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId, hotspotId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [deleted] = await db
    .delete(prototypeHotspots)
    .where(and(eq(prototypeHotspots.id, hotspotId), eq(prototypeHotspots.studyId, study.id)))
    .returning({ id: prototypeHotspots.id });

  if (!deleted) return apiError(c, 404, 'NOT_FOUND', 'Hotspot tidak ditemukan.');
  return c.json({ ok: true });
});

prototypeRoutes.post('/:studyId/prototype/import/figma-rest', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaRestImportSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'URL Figma atau Personal Access Token tidak valid.');
  }

  try {
    const result = await importFromFigmaRestApi({
      studyId: study.id,
      figmaUrl: parsed.data.figmaUrl,
      accessToken: parsed.data.accessToken,
    });
    return c.json(result);
  } catch (err) {
    if (err instanceof FigmaImportError) {
      return apiError(c, err.status, err.code, err.message);
    }
    return apiError(c, 500, 'INTERNAL_ERROR', 'Gagal mengimpor dari Figma REST API.');
  }
});

prototypeRoutes.post('/:studyId/prototype/sync-token', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const syncToken = await signPrototypeSyncToken(study.id, user.sub);
  return c.json({ syncToken, expiresInSec: 900 });
});
