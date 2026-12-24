import { Hono, type Context } from 'hono';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  createHotspotSchema,
  figmaHotspotsChunkSchema,
  figmaImportBatchSchema,
  figmaImportFinalizeEnvelopeSchema,
  figmaImportInitSchema,
  figmaPageFramesSchema,
  figmaRenderUrlsSchema,
  figmaRestImportSchema,
  mergeFigmaDiagnostics,
  prototypeConfigSchema,
  reorderScreensSchema,
  updateHotspotSchema,
  updateScreenSchema,
  type PrototypeActionPayload,
  type PrototypeTriggerConfig,
} from '@utest/shared';
import { db, ensurePrototypeSchema } from '../db/index.js';
import { prototypeHotspots, prototypeScreens, studies } from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { compressScreenImage } from '../utils/compress-image.js';
import {
  FigmaImportError,
  buildFigmaImportPlan,
  extractFigmaHotspotsChunk,
  fetchFigmaPageFrames,
  fetchFigmaRenderUrls,
  finalizeFigmaImport,
  importFigmaScreenBatch,
  importFromFigmaRestApi,
  initFigmaImport,
} from '../services/figma-importer.js';
import {
  PROTOTYPE_SCREEN_META_COLUMNS,
  parseHotspotsPerItem,
  serializeHotspotRow,
  serializeScreenRow,
  PROTOTYPE_SYNC_TOKEN_TTL_SEC,
  signPrototypeSyncToken,
} from '../services/prototype-sync.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';
import {
  getCachedPrototypeMeta,
  invalidatePrototypeMetaCache,
  invalidateStudyCache,
} from '../services/cache.js';

export const prototypeRoutes = new Hono<{ Variables: AuthVariables }>();

prototypeRoutes.use('*', requireAuth);

prototypeRoutes.get('/:studyId/prototype', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const { screens, hotspots } = await getCachedPrototypeMeta(study.id);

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
    flowStartFigmaNodeIds:
      parsed.data.flowStartFigmaNodeIds !== undefined
        ? parsed.data.flowStartFigmaNodeIds
        : (study.prototypeConfig?.flowStartFigmaNodeIds ?? []),
    lastImportDiagnostics:
      parsed.data.lastImportDiagnostics !== undefined
        ? parsed.data.lastImportDiagnostics
        : (study.prototypeConfig?.lastImportDiagnostics ?? []),
    initialVariables:
      parsed.data.initialVariables !== undefined
        ? parsed.data.initialVariables
        : (study.prototypeConfig?.initialVariables ?? {}),
  };

  await db
    .update(studies)
    .set({ prototypeConfig: nextConfig, updatedAt: new Date() })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);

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

  const [maxRow] = await db
    .select({ maxOrder: sql<number>`COALESCE(MAX(${prototypeScreens.orderIndex}), 0)::int` })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, study.id));
  const nextOrder = Number(maxRow?.maxOrder ?? 0) + 1;

  const name = String(form?.get('name') || file.name.replace(/\.[^.]+$/, '') || `Screen ${nextOrder}`).slice(0, 200);
  const width = Math.max(100, Math.min(4096, Number(form?.get('width')) || 390));
  const height = Math.max(100, Math.min(16000, Number(form?.get('height')) || 844));
  const scrollDirection = String(form?.get('scrollDirection')) === 'vertical' ? 'vertical' : 'none';
  const figmaNodeId = String(form?.get('figmaNodeId') || '').slice(0, 120);
  const rawBuf = Buffer.from(await file.arrayBuffer());
  const compressed = await compressScreenImage(rawBuf, file.type || 'image/png');

  const [created] = await db
    .insert(prototypeScreens)
    .values({
      studyId: study.id,
      figmaNodeId,
      name,
      orderIndex: nextOrder,
      width,
      height,
      scrollDirection,
      imageBytes: compressed.buf,
      mimeType: compressed.mimeType,
    })
    .returning(PROTOTYPE_SCREEN_META_COLUMNS);

  await db
    .update(studies)
    .set({ verifiedAt: study.verifiedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);
  invalidatePrototypeMetaCache(study.id);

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
  if (orderedIds.length > 0) {
    const cases = sql.join(
      orderedIds.map((id, idx) => sql`WHEN ${id}::uuid THEN ${idx + 1}::int`),
      sql` `,
    );
    await db
      .update(prototypeScreens)
      .set({
        orderIndex: sql`CASE ${prototypeScreens.id} ${cases} END`,
        updatedAt: new Date(),
      })
      .where(and(eq(prototypeScreens.studyId, study.id), inArray(prototypeScreens.id, orderedIds)));
  }
  invalidatePrototypeMetaCache(study.id);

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
  invalidatePrototypeMetaCache(study.id);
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

  const updates: { id: string; orderIndex: number }[] = [];
  for (let i = 0; i < remaining.length; i++) {
    if (remaining[i].orderIndex !== i + 1) {
      updates.push({ id: remaining[i].id, orderIndex: i + 1 });
    }
  }
  if (updates.length > 0) {
    const cases = sql.join(
      updates.map((u) => sql`WHEN ${u.id}::uuid THEN ${u.orderIndex}::int`),
      sql` `,
    );
    await db
      .update(prototypeScreens)
      .set({ orderIndex: sql`CASE ${prototypeScreens.id} ${cases} END` })
      .where(and(eq(prototypeScreens.studyId, study.id), inArray(prototypeScreens.id, updates.map((u) => u.id))));
  }
  invalidatePrototypeMetaCache(study.id);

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

  const checkIds = [parsed.data.screenId];
  if (parsed.data.targetScreenId) checkIds.push(parsed.data.targetScreenId);
  const ownedScreens = await db
    .select({ id: prototypeScreens.id })
    .from(prototypeScreens)
    .where(and(eq(prototypeScreens.studyId, study.id), inArray(prototypeScreens.id, checkIds)));
  const ownedSet = new Set(ownedScreens.map((s) => s.id));
  if (!ownedSet.has(parsed.data.screenId)) {
    return apiError(c, 404, 'NOT_FOUND', 'Screen sumber tidak ditemukan pada studi ini.');
  }
  if (parsed.data.targetScreenId && !ownedSet.has(parsed.data.targetScreenId)) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Screen tujuan tidak berada pada studi ini.');
  }

  const [created] = await db
    .insert(prototypeHotspots)
    .values({
      studyId: study.id,
      ...parsed.data,
      triggerConfig: parsed.data.triggerConfig as PrototypeTriggerConfig,
      actionPayload: parsed.data.actionPayload as PrototypeActionPayload,
    })
    .returning();
  invalidatePrototypeMetaCache(study.id);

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

  if (parsed.data.targetScreenId) {
    const [target] = await db
      .select({ id: prototypeScreens.id })
      .from(prototypeScreens)
      .where(
        and(
          eq(prototypeScreens.id, parsed.data.targetScreenId),
          eq(prototypeScreens.studyId, study.id),
        ),
      );
    if (!target) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'Screen tujuan tidak berada pada studi ini.');
    }
  }

  const [updated] = await db
    .update(prototypeHotspots)
    .set({
      ...parsed.data,
      ...(parsed.data.triggerConfig !== undefined
        ? { triggerConfig: parsed.data.triggerConfig as PrototypeTriggerConfig }
        : {}),
      ...(parsed.data.actionPayload !== undefined
        ? { actionPayload: parsed.data.actionPayload as PrototypeActionPayload }
        : {}),
    })
    .where(and(eq(prototypeHotspots.id, hotspotId), eq(prototypeHotspots.studyId, study.id)))
    .returning();

  if (!updated) return apiError(c, 404, 'NOT_FOUND', 'Hotspot tidak ditemukan.');
  invalidatePrototypeMetaCache(study.id);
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
  invalidatePrototypeMetaCache(study.id);
  return c.json({ ok: true });
});

function handleFigmaError(c: Context, err: unknown, fallbackMessage: string) {
  if (err instanceof FigmaImportError) {
    return apiError(c, err.status, err.code, err.message);
  }
  return apiError(c, 500, 'INTERNAL_ERROR', fallbackMessage);
}

prototypeRoutes.post('/:studyId/prototype/import/figma-plan', async (c) => {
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
    const plan = await buildFigmaImportPlan(parsed.data);
    return c.json(plan);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal memuat daftar frame dari Figma.');
  }
});

prototypeRoutes.post('/:studyId/prototype/import/figma-page-frames', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaPageFramesSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Permintaan daftar frame halaman tidak valid.');
  }

  try {
    const result = await fetchFigmaPageFrames(parsed.data);
    return c.json(result);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal memuat frame halaman Figma.');
  }
});

prototypeRoutes.post('/:studyId/prototype/import/figma-hotspots', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaHotspotsChunkSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Permintaan ekstraksi hotspot tidak valid.');
  }

  try {
    const result = await extractFigmaHotspotsChunk(parsed.data);
    return c.json(result);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal mengekstrak hotspot dari Figma.');
  }
});

prototypeRoutes.post('/:studyId/prototype/import/figma-render-urls', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaRenderUrlsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Permintaan render URL Figma tidak valid.');
  }

  try {
    const result = await fetchFigmaRenderUrls(parsed.data);
    return c.json(result);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal merender gambar frame dari Figma.');
  }
});

prototypeRoutes.post('/:studyId/prototype/import/figma-init', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaImportInitSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload inisialisasi impor tidak valid.');
  }

  await initFigmaImport({ studyId: study.id, ...parsed.data });
  invalidateStudyCache(study.id, study.shortCode);
  invalidatePrototypeMetaCache(study.id);
  return c.json({ ok: true });
});

prototypeRoutes.post('/:studyId/prototype/import/figma-batch', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaImportBatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload batch screen tidak valid.');
  }

  try {
    const result = await importFigmaScreenBatch({
      studyId: study.id,
      syncMode: parsed.data.syncMode,
      frames: parsed.data.frames,
    });
    invalidatePrototypeMetaCache(study.id);
    return c.json(result);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal menyimpan batch screen.');
  }
});

prototypeRoutes.post('/:studyId/prototype/import/figma-finalize', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = figmaImportFinalizeEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload finalisasi impor tidak valid.');
  }

  const { valid: validHotspots, diagnostics: itemDiagnostics } = parseHotspotsPerItem(
    parsed.data.hotspots,
  );
  const result = await finalizeFigmaImport({
    studyId: study.id,
    figmaFileKey: parsed.data.figmaFileKey,
    figmaFileName: parsed.data.figmaFileName,
    syncMode: parsed.data.syncMode,
    replaceHotspotScreenNodeIds: parsed.data.replaceHotspotScreenNodeIds,
    hotspots: validHotspots,
    finish: parsed.data.finish,
    flowStartFigmaNodeIds: parsed.data.flowStartFigmaNodeIds,
    initialVariables: parsed.data.initialVariables,
    variableModes: parsed.data.variableModes,
    diagnostics: mergeFigmaDiagnostics(parsed.data.diagnostics, itemDiagnostics),
  });
  if (parsed.data.finish !== false) {
    invalidateStudyCache(study.id, study.shortCode);
  }
  invalidatePrototypeMetaCache(study.id);
  return c.json(result);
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
    invalidateStudyCache(study.id, study.shortCode);
    invalidatePrototypeMetaCache(study.id);
    return c.json(result);
  } catch (err) {
    return handleFigmaError(c, err, 'Gagal mengimpor dari Figma REST API.');
  }
});

prototypeRoutes.post('/:studyId/prototype/sync-token', async (c) => {
  await ensurePrototypeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const syncToken = await signPrototypeSyncToken(study.id, user.sub);
  return c.json({ syncToken, expiresInSec: PROTOTYPE_SYNC_TOKEN_TTL_SEC });
});
