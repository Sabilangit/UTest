import { Hono, type Context } from 'hono';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { studies } from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { apiError } from '../utils/api-error.js';
import { getStudyAnalyticsAndTables } from '../services/report-tables.js';
import {
  buildCombinedCsvExport,
  buildCombinedReport,
  buildCombinedXlsxExport,
  type CombinedCsvType,
  type ReportBundle,
} from '../services/combined-report.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_CSV_TYPES = new Set<CombinedCsvType>([
  'all',
  'summary',
  'profiles',
  'sus_raw',
  'sus_calc',
]);

export const combinedExportRoutes = new Hono<{ Variables: AuthVariables }>();

combinedExportRoutes.use('*', requireAuth);

async function resolveOwnedBundles(
  c: Context,
  userId: string,
): Promise<{ error: Response; bundles: null } | { error: null; bundles: ReportBundle[] }> {
  const rawIds = c.req.query('ids') || '';
  const ids = Array.from(
    new Set(
      rawIds
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  if (ids.length === 0 || ids.length > 20 || !ids.every((id) => UUID_REGEX.test(id))) {
    return {
      error: apiError(c, 400, 'VALIDATION_ERROR', 'Pilih 1 hingga 20 studi yang valid.'),
      bundles: null,
    };
  }

  const owned = await db
    .select()
    .from(studies)
    .where(and(eq(studies.userId, userId), inArray(studies.id, ids)));

  if (owned.length !== ids.length) {
    return {
      error: apiError(c, 404, 'NOT_FOUND', 'Sebagian studi tidak ditemukan.'),
      bundles: null,
    };
  }

  const ownedMap = new Map(owned.map((s) => [s.id, s]));
  const results = await Promise.all(
    ids.map((id) => getStudyAnalyticsAndTables(id, undefined, ownedMap.get(id))),
  );
  const bundles = results.filter((b): b is ReportBundle => b !== null);
  if (bundles.length !== ids.length) {
    return {
      error: apiError(c, 404, 'NOT_FOUND', 'Sebagian studi tidak ditemukan.'),
      bundles: null,
    };
  }

  return { error: null, bundles };
}

combinedExportRoutes.get('/summary', async (c) => {
  const user = c.get('user');
  const { error, bundles } = await resolveOwnedBundles(c, user.sub);
  if (error || !bundles) return error;

  const report = buildCombinedReport(bundles);
  return c.json({
    overall: report.overall,
    studies: report.studies,
  });
});

combinedExportRoutes.get('/reports', async (c) => {
  const user = c.get('user');
  const { error, bundles } = await resolveOwnedBundles(c, user.sub);
  if (error || !bundles) return error;

  return c.json({ bundles });
});

combinedExportRoutes.get('/export.xlsx', async (c) => {
  const user = c.get('user');
  const { error, bundles } = await resolveOwnedBundles(c, user.sub);
  if (error || !bundles) return error;

  const buffer = await buildCombinedXlsxExport(bundles);
  const filename = `utest-gabungan-${bundles.length}-studi.xlsx`;

  return c.body(new Uint8Array(buffer), 200, {
    'Content-Type':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
});

combinedExportRoutes.get('/export.csv', async (c) => {
  const user = c.get('user');
  const { error, bundles } = await resolveOwnedBundles(c, user.sub);
  if (error || !bundles) return error;

  const rawType = c.req.query('type') || 'sus_calc';
  const type: CombinedCsvType = VALID_CSV_TYPES.has(rawType as CombinedCsvType)
    ? (rawType as CombinedCsvType)
    : 'sus_calc';

  const csv = buildCombinedCsvExport(bundles, type);
  const filename = `utest-gabungan-${bundles.length}-studi-${type}.csv`;

  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
});
