export interface MissionTimerState {
  startMs: number;
  briefingStarted: boolean;
}

/**
 * Restores persisted mission start timestamp across MPA navigations / reloads.
 * Preserves the original `startMs` from the moment the participant clicked "Mulai Task"
 * regardless of `visibilitychange` events fired during page unload.
 */
export function restoreMissionTimerState(
  parsed: { startMs?: unknown; briefingStarted?: unknown } | null | undefined,
  nowMs: number,
): MissionTimerState {
  const briefingStarted = Boolean(parsed?.briefingStarted);
  const rawStart = parsed?.startMs;
  const startMs =
    briefingStarted && typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart > 0
      ? rawStart
      : nowMs;
  return { startMs, briefingStarted };
}

/**
 * Computes exact wall-clock Time on Task (ISO 25062):
 * from clicking "Mulai Task" (`startMs`) until task completion right before
 * the post-task SEQ (1-7) modal appears (`endedAtMs`).
 */
export function computeWallClockDurationMs(
  state: MissionTimerState,
  endedAtMs: number,
): number {
  if (!state.briefingStarted || !Number.isFinite(state.startMs) || state.startMs <= 0) {
    return 0;
  }
  return Math.max(0, Math.round(endedAtMs - state.startMs));
}
