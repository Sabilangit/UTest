import { isSusStraightLining } from './text.js';

export type SessionQualityFlagCode = 'sus_straight_lining' | 'speeder' | 'all_failed';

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
}

export const SESSION_QUALITY_FLAG_LABELS: Record<SessionQualityFlagCode, string> = {
  sus_straight_lining: 'SUS Seragam',
  speeder: 'Terlalu Cepat',
  all_failed: 'Semua Task Gagal',
};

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
 * Flags SUS straight-lining, unrealistically fast "speeder" runs, and all-failed runs.
 */
export function evaluateSessionQuality(input: SessionQualityInput): SessionQualityResult {
  const flags: SessionQualityFlag[] = [];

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
