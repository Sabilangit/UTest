import { recoverLegacySessions } from '../services/session-recovery.js';
import { pool } from './index.js';

function parseArguments(args: string[]) {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!key.startsWith('--') || values.has(key)) throw new Error(`Invalid argument: ${key}`);
    if (key === '--apply') {
      values.set(key, 'true');
      continue;
    }
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
    values.set(key, value);
  }
  const studyId = values.get('--study-id');
  const before = values.get('--before');
  const sessionIds = values.get('--session-ids');
  if (!studyId || !/^[0-9a-f-]{36}$/i.test(studyId) || !before ||
      values.has('--apply') !== Boolean(sessionIds)) {
    throw new Error('Usage: --study-id UUID --before ISO-UTC [--apply --session-ids UUID,UUID]');
  }
  const cutoff = new Date(before);
  const ids = sessionIds?.split(',');
  if (!Number.isFinite(cutoff.getTime()) || !before.endsWith('Z') ||
      ids?.some(id => !/^[0-9a-f-]{36}$/i.test(id))) throw new Error('Invalid UTC cutoff or session ID');
  return { studyId, before: cutoff, ...(ids ? { applySessionIds: ids } : {}) };
}

try {
  const result = await recoverLegacySessions(parseArguments(process.argv.slice(2)));
  console.log(JSON.stringify({
    candidates: result.candidates.map(({ sessionId, completedAt }) => ({ sessionId, completedAt })),
    count: result.candidates.length, applied: result.applied, skipped: result.skipped,
    completedBefore: result.completedBefore, completedAfter: result.completedAfter,
    closesStudy: result.closesStudy,
  }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
