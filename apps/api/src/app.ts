import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { checkDbConnection } from './db/index.js';
import { authRoutes } from './routes/auth.js';
import { studyRoutes } from './routes/studies.js';
import { missionRoutes } from './routes/missions.js';
import { prototypeRoutes } from './routes/prototype.js';
import { publicRunnerRoutes } from './routes/public-runner.js';
import { publicPrototypeRoutes } from './routes/public-prototype.js';
import { ingestRoutes } from './routes/ingest.js';
import { analyticsRoutes } from './routes/analytics.js';
import { combinedExportRoutes } from './routes/combined-export.js';
import { exportRoutes } from './routes/export.js';
import { publicReportRoutes, reportSettingsRoutes } from './routes/report-share.js';
import { apiError } from './utils/api-error.js';

export const app = new Hono();

app.use('*', compress());

app.onError((err, c) => {
  console.error('Unhandled API error:', err);
  return apiError(c, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server.');
});

app.get('/api/health', async (c) => {
  const dbOk = await checkDbConnection();
  if (!dbOk) {
    return c.json({ ok: false, db: 'disconnected' }, 503);
  }
  return c.json({ ok: true, db: 'connected' });
});

app.route('/api/auth', authRoutes);
app.route('/api/studies/combined', combinedExportRoutes);
app.route('/api/studies', studyRoutes);
app.route('/api/studies', missionRoutes);
app.route('/api/studies', prototypeRoutes);
app.route('/api/studies', analyticsRoutes);
app.route('/api/studies', exportRoutes);
app.route('/api/studies', reportSettingsRoutes);
app.route('/api/public/reports', publicReportRoutes);
app.route('/api/public/prototype', publicPrototypeRoutes);
app.route('/api/public/ingest', ingestRoutes);
app.route('/api/public', publicRunnerRoutes);
