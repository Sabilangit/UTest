import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { db } from '../db/index.js';
import { studies } from '../db/schema.js';
import { apiError } from '../utils/api-error.js';

export async function getOwnedStudy(c: Context, studyId: string, userId: string) {
  const [study] = await db.select().from(studies).where(eq(studies.id, studyId));
  if (!study) {
    return { error: apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.'), study: null };
  }
  if (study.userId !== userId) {
    return { error: apiError(c, 403, 'FORBIDDEN', 'Anda tidak memiliki akses ke studi ini.'), study: null };
  }
  return { error: null, study };
}
