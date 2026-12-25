import { Hono } from 'hono';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { apiError } from '../utils/api-error.js';
import { getStudyAnalyticsAndTables, parseSegmentationFilters } from '../services/report-tables.js';
import { buildCsvExport } from '../services/csv-exporter.js';
import { buildXlsxExport } from '../services/xlsx-exporter.js';

export const exportRoutes = new Hono<{ Variables: AuthVariables }>();

exportRoutes.use('*', requireAuth);

exportRoutes.get('/:studyId/export.csv', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const filters = parseSegmentationFilters(c);
  const data = await getStudyAnalyticsAndTables(studyId, filters, study);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  const type = (c.req.query('type') || 'all') as
    | 'all'
    | 'profiles'
    | 'scenarios'
    | 'metrics'
    | 'quantitative'
    | 'qualitative'
    | 'sus_raw'
    | 'sus_calc'
    | 'issues';
  const missionId = c.req.query('missionId') || undefined;

  const csv = buildCsvExport(data, type, missionId);
  const filename = `utest-${study.shortCode}-${type}.csv`;

  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
});

exportRoutes.get('/:studyId/export.xlsx', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const filters = parseSegmentationFilters(c);
  const data = await getStudyAnalyticsAndTables(studyId, filters, study);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  const buffer = await buildXlsxExport(data);
  const filename = `utest-${study.shortCode}-report.xlsx`;

  return c.body(new Uint8Array(buffer), 200, {
    'Content-Type':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
});
