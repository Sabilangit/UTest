import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeWallClockDurationMs,
  restoreMissionTimerState,
} from './mission-timer.js';

describe('mission-timer wall-clock duration', () => {
  it('measures exact duration from Mulai Task click across MPA page navigation & reload until before SEQ modal', () => {
    // 1. Respondent clicks "Mulai Task" on /proyek at t=100_000
    const page1Start = 100_000;
    const savedOnPage1 = {
      startMs: page1Start,
      briefingStarted: true,
      // Even if legacy/stale visibility state had resumedAtMs=0 during page unload, wall-clock ignores it
      resumedAtMs: 0,
      accumulatedMs: 2_378,
    };

    // 2. Full MPA navigation to /proyek/129 finishes at t=102_500
    const restoredOnPage2 = restoreMissionTimerState(savedOnPage1, 102_500);
    assert.equal(restoredOnPage2.briefingStarted, true);
    assert.equal(restoredOnPage2.startMs, page1Start);

    // 3. Respondent completes task on /proyek/129 at t=161_200 (right before SEQ 1-7 modal opens)
    const durationMs = computeWallClockDurationMs(restoredOnPage2, 161_200);
    assert.equal(durationMs, 61_200);
  });

  it('returns 0 if respondent gives up on briefing before clicking Mulai Task', () => {
    const state = restoreMissionTimerState({ startMs: 100_000, briefingStarted: false }, 105_000);
    assert.equal(state.briefingStarted, false);
    assert.equal(computeWallClockDurationMs(state, 120_000), 0);
  });

  it('clamps negative clock drift safely to 0', () => {
    assert.equal(
      computeWallClockDurationMs({ startMs: 200_000, briefingStarted: true }, 199_500),
      0,
    );
  });
});
