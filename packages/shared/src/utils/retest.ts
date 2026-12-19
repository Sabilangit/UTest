import type { MissionResultStatus } from '../types/index.js';

export interface RoundRow {
  status: MissionResultStatus;
  usedHint: boolean;
  durationMs: number | null;
}

export function summarizeRound(rows: RoundRow[]) {
  const endedRows = rows.filter(row => row.status !== 'in_progress');
  const successes = endedRows.filter(row => row.status === 'success');
  const durations = successes.flatMap(row => row.durationMs !== null &&
    Number.isFinite(row.durationMs) && row.durationMs >= 0 ? [row.durationMs] : []).sort((a, b) => a - b);
  const middle = Math.floor(durations.length / 2);
  const medianDurationMs = durations.length === 0 ? null
    : durations.length % 2 === 1 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2;
  return {
    ended: endedRows.length,
    unassisted: successes.filter(row => !row.usedHint).length,
    assisted: successes.filter(row => row.usedHint).length,
    hintUsed: endedRows.filter(row => row.usedHint).length,
    giveUp: endedRows.filter(row => row.status === 'give_up').length,
    dropOff: endedRows.filter(row => row.status === 'drop_off').length,
    medianDurationMs,
    durationCount: durations.length,
  };
}
export type RoundSummary = ReturnType<typeof summarizeRound>;
