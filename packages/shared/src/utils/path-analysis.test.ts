import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMissionPathAnalysis } from './path-analysis.js';

describe('buildMissionPathAnalysis', () => {
  it('classifies direct success, indirect success (loop/hint), and failed paths cleanly', () => {
    const result = buildMissionPathAnalysis({
      missionId: 'm1',
      orderIndex: 1,
      title: 'Checkout',
      startStepKey: '/home',
      expectedShortestSteps: 3,
      resolveStep: (key) => ({ label: key }),
      attempts: [
        { sessionId: 's1', participantCode: 'R1', status: 'success', durationSec: 12, usedHint: false, offPathCount: 0 },
        { sessionId: 's2', participantCode: 'R2', status: 'success', durationSec: 16, usedHint: false, offPathCount: 0 },
        { sessionId: 's3', participantCode: 'R3', status: 'success', durationSec: 34, usedHint: false, offPathCount: 0 },
        { sessionId: 's4', participantCode: 'R4', status: 'give_up', durationSec: 45, usedHint: true, offPathCount: 1 },
      ],
      clicks: [
        // R1: direct /home -> /cart -> /pay
        { sessionId: 's1', stepKey: '/home', timestampMs: 100, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's1', stepKey: '/home', timestampMs: 120, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's1', stepKey: '/cart', timestampMs: 200, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's1', stepKey: '/pay', timestampMs: 300, isWrongClick: false, isRageClick: false, isDeadClick: false },
        // R2: identical direct path
        { sessionId: 's2', stepKey: '/home', timestampMs: 100, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's2', stepKey: '/cart', timestampMs: 200, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's2', stepKey: '/pay', timestampMs: 300, isWrongClick: false, isRageClick: false, isDeadClick: false },
        // R3: indirect (loop /home -> /faq -> /home -> /cart -> /pay)
        { sessionId: 's3', stepKey: '/home', timestampMs: 100, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's3', stepKey: '/faq', timestampMs: 200, isWrongClick: true, isRageClick: false, isDeadClick: false },
        { sessionId: 's3', stepKey: '/home', timestampMs: 300, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's3', stepKey: '/cart', timestampMs: 400, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's3', stepKey: '/pay', timestampMs: 500, isWrongClick: false, isRageClick: false, isDeadClick: false },
        // R4: failed on /promo
        { sessionId: 's4', stepKey: '/home', timestampMs: 100, isWrongClick: false, isRageClick: false, isDeadClick: false },
        { sessionId: 's4', stepKey: '/promo', timestampMs: 250, isWrongClick: true, isRageClick: true, isDeadClick: false },
      ],
    });

    assert.equal(result.totalSessions, 4);
    assert.equal(result.directSuccessCount, 2);
    assert.equal(result.indirectSuccessCount, 1);
    assert.equal(result.failedCount, 1);
    assert.equal(result.directSuccessPct, 50);
    assert.equal(result.paths.length, 3);

    // Most common path should be the 2-respondent direct path
    assert.equal(result.paths[0].outcome, 'direct_success');
    assert.equal(result.paths[0].respondentCount, 2);
    assert.equal(result.paths[0].avgDurationSec, 14);
    assert.deepEqual(
      result.paths[0].steps.map((s) => s.key),
      ['/home', '/cart', '/pay'],
    );
    // R1 clicked /home twice + R2 once = 3 clicks
    assert.equal(result.paths[0].steps[0].clickCount, 3);

    // Loop detected on R3
    const indirect = result.paths.find((p) => p.outcome === 'indirect_success');
    assert.ok(indirect && indirect.hasLoop);

    // Dropoff hotspot prioritizes /promo
    assert.equal(result.dropoffHotspots[0].key, '/promo');
    assert.equal(result.dropoffHotspots[0].dropOffCount, 1);
    assert.equal(result.dropoffHotspots[0].issueClickCount, 1);
  });

  it('handles sessions without clicks by falling back to startStepKey', () => {
    const result = buildMissionPathAnalysis({
      missionId: 'm2',
      orderIndex: 2,
      title: 'Daftar',
      startStepKey: '/signup',
      resolveStep: (key) => ({ label: key }),
      attempts: [
        { sessionId: 's1', participantCode: 'R1', status: 'drop_off', durationSec: 5, usedHint: false, offPathCount: 0 },
      ],
      clicks: [],
    });

    assert.equal(result.failedCount, 1);
    assert.equal(result.paths[0].steps[0].key, '/signup');
    assert.equal(result.dropoffHotspots[0].key, '/signup');
  });
});
