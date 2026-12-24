import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildWebTourSteps } from './tutorial-tour.js';

describe('tutorial-tour step builder', () => {
  it('builds split-screen desktop steps with only enabled study buttons', () => {
    const steps = buildWebTourSteps({
      isSplitActive: true,
      isMobile: false,
      hasContext: true,
      hasHint: true,
      demoAccountEnabled: true,
      isManualSuccess: false,
    });

    assert.deepEqual(
      steps.map((s) => s.tourTargetId),
      ['split', 'ctx', 'demo', 'hint', 'pin', 'skip'],
    );
    assert.match(steps[0].description, /otomatis meringkas/i);
  });

  it('omits optional buttons when study/mission does not use them', () => {
    const steps = buildWebTourSteps({
      isSplitActive: false,
      isMobile: false,
      hasContext: false,
      hasHint: false,
      demoAccountEnabled: false,
      isManualSuccess: true,
    });

    assert.deepEqual(
      steps.map((s) => s.tourTargetId),
      ['drag', 'pin', 'done', 'skip'],
    );
  });

  it('adapts first step for mobile viewport', () => {
    const steps = buildWebTourSteps({
      isSplitActive: false,
      isMobile: true,
      hasContext: false,
      hasHint: true,
      demoAccountEnabled: false,
      isManualSuccess: false,
    });

    assert.equal(steps[0].tourTargetId, 'mobile-min');
    assert.deepEqual(
      steps.map((s) => s.tourTargetId),
      ['mobile-min', 'hint', 'pin', 'skip'],
    );
  });
});
