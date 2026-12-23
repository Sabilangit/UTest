import { asc, eq } from 'drizzle-orm';
import { db, ensureReportUpgradeSchema } from '../db/index.js';
import {
  missions,
  prototypeHotspots,
  prototypeScreens,
  studies,
  surveyQuestions,
} from '../db/schema.js';
import { missionConfigVersion } from './mission-trace.js';
import { PROTOTYPE_SCREEN_META_COLUMNS } from './prototype-sync.js';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class BoundedTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh insertion order for basic LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  deleteWhere(predicate: (value: T, key: string) => boolean): void {
    for (const [k, entry] of this.store.entries()) {
      if (predicate(entry.value, k)) {
        this.store.delete(k);
      }
    }
  }
}

// 30s TTL for rarely-changing study/config metadata; explicit invalidation runs
// on every mutation so single-container deployments see fresh data immediately
// while multi-instance/serverless deployments stay within a 30s staleness window.
const STUDY_META_TTL_MS = 30_000;
const INGEST_SESSION_TTL_MS = 60_000;

export type StudyRow = typeof studies.$inferSelect;
export type MissionRow = typeof missions.$inferSelect;
export type SurveyQuestionRow = typeof surveyQuestions.$inferSelect;
export interface CachedPrototypeScreenMeta {
  id: string;
  studyId: string;
  figmaNodeId: string;
  name: string;
  orderIndex: number;
  width: number;
  height: number;
  scrollDirection: string;
  fixedTopPx: number;
  fixedBottomPx: number;
  mimeType: string;
  createdAt: Date;
  updatedAt: Date;
}
export type PrototypeHotspotRow = typeof prototypeHotspots.$inferSelect;

export interface CachedPrototypeMeta {
  screens: CachedPrototypeScreenMeta[];
  hotspots: PrototypeHotspotRow[];
}

export interface CachedIngestSession {
  id: string;
  studyId: string;
  isPreview: boolean;
}

const studyByIdCache = new BoundedTtlCache<StudyRow>(STUDY_META_TTL_MS, 500);
const shortCodeToIdCache = new BoundedTtlCache<string>(STUDY_META_TTL_MS, 500);
const missionsCache = new BoundedTtlCache<MissionRow[]>(STUDY_META_TTL_MS, 500);
const missionVersionCache = new BoundedTtlCache<string>(STUDY_META_TTL_MS, 2000);
const surveyQuestionsCache = new BoundedTtlCache<SurveyQuestionRow[]>(STUDY_META_TTL_MS, 500);
const prototypeMetaCache = new BoundedTtlCache<CachedPrototypeMeta>(STUDY_META_TTL_MS, 300);
const ingestSessionCache = new BoundedTtlCache<CachedIngestSession>(INGEST_SESSION_TTL_MS, 2000);

export async function getCachedStudyById(studyId: string): Promise<StudyRow | null> {
  const cached = studyByIdCache.get(studyId);
  if (cached) return cached;

  await ensureReportUpgradeSchema();
  const [study] = await db.select().from(studies).where(eq(studies.id, studyId));
  if (!study) return null;

  studyByIdCache.set(study.id, study);
  shortCodeToIdCache.set(study.shortCode, study.id);
  return study;
}

export async function getCachedStudyByShortCode(shortCode: string): Promise<StudyRow | null> {
  const studyId = shortCodeToIdCache.get(shortCode);
  if (studyId) {
    const cached = studyByIdCache.get(studyId);
    if (cached && cached.shortCode === shortCode) return cached;
  }

  await ensureReportUpgradeSchema();
  const [study] = await db.select().from(studies).where(eq(studies.shortCode, shortCode));
  if (!study) return null;

  studyByIdCache.set(study.id, study);
  shortCodeToIdCache.set(study.shortCode, study.id);
  return study;
}

export async function getCachedStudyMissions(studyId: string): Promise<MissionRow[]> {
  const cached = missionsCache.get(studyId);
  if (cached) return cached;

  const rows = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, studyId))
    .orderBy(asc(missions.orderIndex));

  missionsCache.set(studyId, rows);
  return rows;
}

export function getCachedMissionConfigVersion(baseUrl: string, mission: MissionRow): string {
  const key = `${mission.id}:${mission.updatedAt.getTime()}:${baseUrl}`;
  const cached = missionVersionCache.get(key);
  if (cached) return cached;

  const version = missionConfigVersion(baseUrl, mission);
  missionVersionCache.set(key, version);
  return version;
}

export async function getCachedSurveyQuestions(studyId: string): Promise<SurveyQuestionRow[]> {
  const cached = surveyQuestionsCache.get(studyId);
  if (cached) return cached;

  const rows = await db
    .select()
    .from(surveyQuestions)
    .where(eq(surveyQuestions.studyId, studyId))
    .orderBy(asc(surveyQuestions.orderIndex));

  surveyQuestionsCache.set(studyId, rows);
  return rows;
}

export async function getCachedPrototypeMeta(studyId: string): Promise<CachedPrototypeMeta> {
  const cached = prototypeMetaCache.get(studyId);
  if (cached) return cached;

  const [screens, hotspots] = await Promise.all([
    db
      .select(PROTOTYPE_SCREEN_META_COLUMNS)
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, studyId))
      .orderBy(asc(prototypeScreens.orderIndex)),
    db
      .select()
      .from(prototypeHotspots)
      .where(eq(prototypeHotspots.studyId, studyId)),
  ]);

  const value = { screens, hotspots };
  prototypeMetaCache.set(studyId, value);
  return value;
}

export function getCachedIngestSession(sessionToken: string): CachedIngestSession | undefined {
  return ingestSessionCache.get(sessionToken);
}

export function setCachedIngestSession(sessionToken: string, value: CachedIngestSession): void {
  ingestSessionCache.set(sessionToken, value);
}

export function invalidateStudyCache(studyId: string, shortCode?: string): void {
  const existing = studyByIdCache.get(studyId);
  studyByIdCache.delete(studyId);
  if (shortCode) shortCodeToIdCache.delete(shortCode);
  if (existing) shortCodeToIdCache.delete(existing.shortCode);
  shortCodeToIdCache.deleteWhere((id) => id === studyId);
}

export function invalidateStudyMissionsCache(studyId: string): void {
  const cached = missionsCache.get(studyId);
  if (cached) {
    const ids = new Set(cached.map((m) => m.id));
    missionVersionCache.deleteWhere((_, key) => {
      const missionId = key.split(':', 1)[0];
      return ids.has(missionId);
    });
  }
  missionsCache.delete(studyId);
}

export function invalidateStudySurveyQuestionsCache(studyId: string): void {
  surveyQuestionsCache.delete(studyId);
}

export function invalidatePrototypeMetaCache(studyId: string): void {
  prototypeMetaCache.delete(studyId);
}

export function invalidateAllStudyCaches(studyId: string, shortCode?: string): void {
  invalidateStudyCache(studyId, shortCode);
  invalidateStudyMissionsCache(studyId);
  invalidateStudySurveyQuestionsCache(studyId);
  invalidatePrototypeMetaCache(studyId);
  ingestSessionCache.deleteWhere((s) => s.studyId === studyId);
}

export function invalidateIngestSessionById(sessionId: string): void {
  ingestSessionCache.deleteWhere((s) => s.id === sessionId);
}

export function invalidateIngestSessionsByIds(sessionIds: readonly string[]): void {
  if (sessionIds.length === 0) return;
  const set = new Set(sessionIds);
  ingestSessionCache.deleteWhere((s) => set.has(s.id));
}
