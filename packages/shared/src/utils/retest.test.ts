import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeRound } from './retest.js';

test('retest counts assistance and uses only known successful durations', () => {
  assert.deepEqual(summarizeRound([
    { status: 'success', usedHint: false, durationMs: 10_000 },
    { status: 'success', usedHint: false, durationMs: 20_000 },
    { status: 'success', usedHint: true, durationMs: null },
    { status: 'give_up', usedHint: true, durationMs: 1000 },
    { status: 'in_progress', usedHint: false, durationMs: null },
  ]), {
    ended: 4, unassisted: 2, assisted: 1, hintUsed: 2, giveUp: 1, dropOff: 0,
    medianDurationMs: 15_000, durationCount: 2,
  });
  assert.equal(summarizeRound([]).medianDurationMs, null);
});
