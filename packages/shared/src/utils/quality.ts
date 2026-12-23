import { isSusStraightLining } from './text.js';

export type SessionQualityFlagCode =
  | 'sus_straight_lining'
  | 'speeder'
  | 'all_failed'
  | 'duplicate_respondent'
  | 'idle_outlier';

export interface SessionQualityFlag {
  code: SessionQualityFlagCode;
  label: string;
  detail: string;
}

export interface SessionQualityResult {
  isFlagged: boolean;
  flags: SessionQualityFlag[];
  avgTaskDurationSec: number | null;
}

export interface SessionQualityInput {
  susAnswers?: (number | null)[] | null;
  taskDurationsSec: number[];
  taskStatuses: string[];
  studyMedianTaskDurationSec?: number | null;
  studySessionCount?: number;
  duplicateOfCodes?: string[];
}

export interface DuplicateCandidateSession {
  id: string;
  participantCode: string;
  participantName: string;
  participantProfile?: Record<string, string> | null;
  userAgent?: string | null;
  startedAtMs?: number | null;
}

export const SESSION_QUALITY_FLAG_LABELS: Record<SessionQualityFlagCode, string> = {
  sus_straight_lining: 'SUS Seragam',
  speeder: 'Terlalu Cepat',
  all_failed: 'Semua Task Gagal',
  duplicate_respondent: 'Duplikat Responden',
  idle_outlier: 'Durasi Ekstrem',
};

const GENERIC_PARTICIPANT_NAMES = new Set([
  'anonim',
  'anonymous',
  'peserta',
  'responden',
  'respondent',
  'user',
  'guest',
  'tamu',
  'tester',
]);

function normalizeParticipantName(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (clean.length < 2 || GENERIC_PARTICIPANT_NAMES.has(clean)) return '';
  return clean;
}

function profileSignature(profile?: Record<string, string> | null): string {
  if (!profile) return '';
  const entries = Object.entries(profile)
    .map(([k, v]) => [k.trim(), (v ?? '').trim().toLowerCase()] as const)
    .filter(([, v]) => v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return '';
  return entries.map(([k, v]) => `${k}=${v}`).join('|');
}

/**
 * Deterministically detects potential duplicate respondents within a study:
 * 1) Same non-generic normalized participantName (e.g. "fal" and "FAL", "raihan" twice), OR
 * 2) Same non-empty profile + identical User-Agent within 24 hours.
 */
export function detectDuplicateRespondents(
  sessions: DuplicateCandidateSession[],
): Map<string, string[]> {
  const peersById = new Map<string, Set<string>>();
  const linkPair = (a: DuplicateCandidateSession, b: DuplicateCandidateSession) => {
    if (a.id === b.id) return;
    if (!peersById.has(a.id)) peersById.set(a.id, new Set());
    if (!peersById.has(b.id)) peersById.set(b.id, new Set());
    peersById.get(a.id)!.add(b.participantCode);
    peersById.get(b.id)!.add(a.participantCode);
  };

  // Group by normalized name
  const byName = new Map<string, DuplicateCandidateSession[]>();
  for (const s of sessions) {
    const norm = normalizeParticipantName(s.participantName || '');
    if (!norm) continue;
    const list = byName.get(norm) ?? [];
    list.push(s);
    byName.set(norm, list);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        linkPair(group[i], group[j]);
      }
    }
  }

  // Group by identical non-empty profile + same userAgent within 24h
  const byDeviceProfile = new Map<string, DuplicateCandidateSession[]>();
  for (const s of sessions) {
    const pSig = profileSignature(s.participantProfile);
    const ua = (s.userAgent ?? '').trim();
    if (!pSig || ua.length < 16) continue;
    const key = `${ua}::${pSig}`;
    const list = byDeviceProfile.get(key) ?? [];
    list.push(s);
    byDeviceProfile.set(key, list);
  }
  const DAY_MS = 24 * 60 * 60 * 1000;
  for (const group of byDeviceProfile.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const ta = group[i].startedAtMs;
        const tb = group[j].startedAtMs;
        if (typeof ta === 'number' && typeof tb === 'number' && Math.abs(ta - tb) > DAY_MS) {
          continue;
        }
        linkPair(group[i], group[j]);
      }
    }
  }

  const out = new Map<string, string[]>();
  for (const [id, codes] of peersById.entries()) {
    out.set(id, Array.from(codes).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  }
  return out;
}

export function computeNumericMedian(values: number[]): number | null {
  const valid = values
    .filter((v) => Number.isFinite(v) && v >= 0)
    .slice()
    .sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return Math.round(((valid[mid - 1] + valid[mid]) / 2) * 100) / 100;
}

/**
 * Deterministic, rule-based quality detector for participant sessions.
 * Flags SUS straight-lining, unrealistically fast "speeder" runs, extreme idle outliers,
 * duplicate respondents, and all-failed runs.
 */
export function evaluateSessionQuality(input: SessionQualityInput): SessionQualityResult {
  const flags: SessionQualityFlag[] = [];

  if (Array.isArray(input.duplicateOfCodes) && input.duplicateOfCodes.length > 0) {
    flags.push({
      code: 'duplicate_respondent',
      label: SESSION_QUALITY_FLAG_LABELS.duplicate_respondent,
      detail: `Nama atau profil/perangkat sama dengan ${input.duplicateOfCodes.join(', ')}.`,
    });
  }

  if (Array.isArray(input.susAnswers) && isSusStraightLining(input.susAnswers)) {
    const val = input.susAnswers[0];
    flags.push({
      code: 'sus_straight_lining',
      label: SESSION_QUALITY_FLAG_LABELS.sus_straight_lining,
      detail: `Semua 10 butir SUS dijawab sama (${val}).`,
    });
  }

  const positiveDurations = input.taskDurationsSec.filter((d) => Number.isFinite(d) && d > 0);
  const avgTaskDurationSec =
    positiveDurations.length > 0
      ? Math.round(
          (positiveDurations.reduce((a, b) => a + b, 0) / positiveDurations.length) * 100,
        ) / 100
      : null;

  if (avgTaskDurationSec !== null && positiveDurations.length > 0) {
    const absoluteFast = avgTaskDurationSec < 3;
    const relativeFast =
      typeof input.studyMedianTaskDurationSec === 'number' &&
      input.studyMedianTaskDurationSec >= 10 &&
      (input.studySessionCount ?? 0) >= 4 &&
      avgTaskDurationSec < input.studyMedianTaskDurationSec * 0.35;

    if (absoluteFast || relativeFast) {
      flags.push({
        code: 'speeder',
        label: SESSION_QUALITY_FLAG_LABELS.speeder,
        detail: relativeFast
          ? `Rata-rata durasi ${avgTaskDurationSec.toFixed(1)} dtk (< 35% median studi ${input.studyMedianTaskDurationSec!.toFixed(1)} dtk).`
          : `Rata-rata durasi ${avgTaskDurationSec.toFixed(1)} dtk (< 3 dtk/task).`,
      });
    }

    const maxTaskDurationSec = Math.max(...positiveDurations);
    const absoluteIdle = maxTaskDurationSec >= 600;
    const relativeIdleThreshold =
      typeof input.studyMedianTaskDurationSec === 'number' &&
      input.studyMedianTaskDurationSec >= 10 &&
      (input.studySessionCount ?? 0) >= 4
        ? Math.max(300, input.studyMedianTaskDurationSec * 5)
        : null;
    const relativeIdle =
      relativeIdleThreshold !== null && maxTaskDurationSec >= relativeIdleThreshold;

    if (absoluteIdle || relativeIdle) {
      flags.push({
        code: 'idle_outlier',
        label: SESSION_QUALITY_FLAG_LABELS.idle_outlier,
        detail: `Ada task berdurasi ${Math.round(maxTaskDurationSec)} dtk (indikasi tab sempat ditinggal lama).`,
      });
    }
  }

  const endedStatuses = input.taskStatuses.filter(
    (s) => s === 'success' || s === 'give_up' || s === 'drop_off',
  );
  if (endedStatuses.length >= 2 && endedStatuses.every((s) => s !== 'success')) {
    flags.push({
      code: 'all_failed',
      label: SESSION_QUALITY_FLAG_LABELS.all_failed,
      detail: `0 dari ${endedStatuses.length} task berhasil diselesaikan.`,
    });
  }

  return {
    isFlagged: flags.length > 0,
    flags,
    avgTaskDurationSec,
  };
}
