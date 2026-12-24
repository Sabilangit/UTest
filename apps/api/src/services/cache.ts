import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { PrototypeScreenMeta } from '@utest/shared';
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
const ANALYTICS_TTL_MS = 8_000;
const SCREEN_IMAGE_TTL_MS = 10 * 60_000;
const SCREEN_IMAGE_MAX_BYTES = 24 * 1024 * 1024;
const SCREEN_IMAGE_MAX_ENTRIES = 120;
const REPLAY_EVENTS_TTL_MS = 5 * 60_000;
const ACTIVITY_REFRESH_THROTTLE_MS = 30_000;

export interface CachedScreenImage {
  studyId: string;
  buf: Buffer;
  mimeType: string;
  etag: string;
  expiresAt: number;
}

export interface CachedReplayEvents {
  events: unknown[];
  replayRanges: { start: number; end: number }[];
}

interface AnalyticsCacheEntry {
  studyId: string;
  value: unknown;
}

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
  screenKind: string;
  screenMeta: PrototypeScreenMeta;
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
const analyticsCache = new BoundedTtlCache<AnalyticsCacheEntry>(ANALYTICS_TTL_MS, 100);
const analyticsInFlight = new Map<string, Promise<unknown>>();
const replayEventsCache = new BoundedTtlCache<CachedReplayEvents>(REPLAY_EVENTS_TTL_MS, 20);
const lastActivityWriteAt = new Map<string, number>();

const screenImageCache = new Map<string, CachedScreenImage>();
let screenImageCacheBytes = 0;

function evictScreenImagesIfNeeded(incomingBytes: number): void {
  while (
    screenImageCache.size > 0 &&
    (screenImageCache.size >= SCREEN_IMAGE_MAX_ENTRIES ||
      screenImageCacheBytes + incomingBytes > SCREEN_IMAGE_MAX_BYTES)
  ) {
    const oldestKey = screenImageCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = screenImageCache.get(oldestKey);
    screenImageCache.delete(oldestKey);
    if (evicted) screenImageCacheBytes -= evicted.buf.length;
  }
}

export function getCachedScreenImage(screenId: string): CachedScreenImage | undefined {
  const entry = screenImageCache.get(screenId);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    screenImageCache.delete(screenId);
    screenImageCacheBytes -= entry.buf.length;
    return undefined;
  }
  screenImageCache.delete(screenId);
  screenImageCache.set(screenId, entry);
  return entry;
}

export function setCachedScreenImage(
  screenId: string,
  studyId: string,
  buf: Buffer,
  mimeType: string,
): CachedScreenImage {
  const etag = `"${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;
  const entry: CachedScreenImage = {
    studyId,
    buf,
    mimeType,
    etag,
    expiresAt: Date.now() + SCREEN_IMAGE_TTL_MS,
  };
  const prev = screenImageCache.get(screenId);
  if (prev) {
    screenImageCache.delete(screenId);
    screenImageCacheBytes -= prev.buf.length;
  }
  if (buf.length <= 4 * 1024 * 1024) {
    evictScreenImagesIfNeeded(buf.length);
    screenImageCache.set(screenId, entry);
    screenImageCacheBytes += buf.length;
  }
  return entry;
}

export function invalidateScreenImagesByStudy(studyId: string): void {
  for (const [screenId, entry] of screenImageCache.entries()) {
    if (entry.studyId === studyId) {
      screenImageCache.delete(screenId);
      screenImageCacheBytes -= entry.buf.length;
    }
  }
}

export async function coalesceAnalyticsCompute<T>(
  cacheKey: string,
  studyId: string,
  compute: () => Promise<T>,
): Promise<T> {
  const cached = analyticsCache.get(cacheKey);
  if (cached) return cached.value as T;

  const pending = analyticsInFlight.get(cacheKey);
  if (pending) return pending as Promise<T>;

  const promise = compute()
    .then((result) => {
      if (result !== null && result !== undefined) {
        analyticsCache.set(cacheKey, { studyId, value: result });
      }
      return result;
    })
    .finally(() => {
      analyticsInFlight.delete(cacheKey);
    });

  analyticsInFlight.set(cacheKey, promise);
  return promise;
}

export function invalidateStudyAnalyticsCache(studyId: string): void {
  analyticsCache.deleteWhere((entry) => entry.studyId === studyId);
}

export function getCachedReplayEvents(
  sessionId: string,
  replayBytesTotal: number,
): CachedReplayEvents | undefined {
  return replayEventsCache.get(`${sessionId}:${replayBytesTotal}`);
}

export function setCachedReplayEvents(
  sessionId: string,
  replayBytesTotal: number,
  value: CachedReplayEvents,
): void {
  replayEventsCache.set(`${sessionId}:${replayBytesTotal}`, value);
}

export function shouldRefreshSessionActivity(sessionId: string): boolean {
  const now = Date.now();
  const prev = lastActivityWriteAt.get(sessionId);
  if (prev !== undefined && now - prev < ACTIVITY_REFRESH_THROTTLE_MS) {
    return false;
  }
  lastActivityWriteAt.set(sessionId, now);
  if (lastActivityWriteAt.size > 4000) {
    const oldestKey = lastActivityWriteAt.keys().next().value;
    if (oldestKey) lastActivityWriteAt.delete(oldestKey);
  }
  return true;
}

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
      .where(eq(prototypeHotspots.studyId, studyId))
      .orderBy(asc(prototypeHotspots.zIndex), asc(prototypeHotspots.createdAt)),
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
  invalidateStudyAnalyticsCache(studyId);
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
  invalidateStudyAnalyticsCache(studyId);
}

export function invalidateStudySurveyQuestionsCache(studyId: string): void {
  surveyQuestionsCache.delete(studyId);
  invalidateStudyAnalyticsCache(studyId);
}

export function invalidatePrototypeMetaCache(studyId: string): void {
  prototypeMetaCache.delete(studyId);
  invalidateScreenImagesByStudy(studyId);
}

export function invalidateAllStudyCaches(studyId: string, shortCode?: string): void {
  invalidateStudyCache(studyId, shortCode);
  invalidateStudyMissionsCache(studyId);
  invalidateStudySurveyQuestionsCache(studyId);
  invalidatePrototypeMetaCache(studyId);
  invalidateStudyAnalyticsCache(studyId);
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
