import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  OVERLAY_EXIT_GRACE_MS,
  doesOverlayCollideWithLeftRail,
  evaluateOverlayAutoFloat,
  isFullViewportBox,
  isOutOfFlowOverlayStyle,
  isOverlayStyleVisible,
  isPersistentEdgeChrome,
} from './split-overlay-watcher.js';

const DESKTOP_VP = { width: 1440, height: 900 };
const RAIL_W = 360;

describe('split-overlay-watcher collision & anti-oscillation helpers', () => {
  it('detects left slide-over drawer colliding with the split rail', () => {
    const leftDrawer = { left: 0, top: 0, right: 320, bottom: 900, width: 320, height: 900 };
    assert.equal(doesOverlayCollideWithLeftRail(leftDrawer, RAIL_W, DESKTOP_VP, false), true);
  });

  it('detects wide centered modal whose left edge crosses into the left rail', () => {
    // 960px wide modal centered on 1440px -> left = 240px < 360px
    const wideModal = { left: 240, top: 120, right: 1200, bottom: 760, width: 960, height: 640 };
    assert.equal(doesOverlayCollideWithLeftRail(wideModal, RAIL_W, DESKTOP_VP, false), true);
  });

  it('ignores right-side drawers and narrow centered modals clear of the left rail', () => {
    const rightDrawer = { left: 1080, top: 0, right: 1440, bottom: 900, width: 360, height: 900 };
    const narrowCenterModal = { left: 480, top: 200, right: 960, bottom: 640, width: 480, height: 440 };

    assert.equal(doesOverlayCollideWithLeftRail(rightDrawer, RAIL_W, DESKTOP_VP, false), false);
    assert.equal(doesOverlayCollideWithLeftRail(narrowCenterModal, RAIL_W, DESKTOP_VP, false), false);
  });

  it('ignores off-screen slide-out drawers (translated to negative x)', () => {
    const hiddenDrawer = { left: -320, top: 0, right: 0, bottom: 900, width: 320, height: 900 };
    assert.equal(doesOverlayCollideWithLeftRail(hiddenDrawer, RAIL_W, DESKTOP_VP, false), false);
    assert.equal(doesOverlayCollideWithLeftRail(hiddenDrawer, RAIL_W, DESKTOP_VP, true), false);
  });

  it('applies hysteresis around the rail boundary to prevent flicker', () => {
    // 2px inside rail -> ignored on enter (requires >8px overlap), stays active once entered
    const edgeBoundary = { left: 358, top: 120, right: 720, bottom: 520, width: 362, height: 400 };
    assert.equal(doesOverlayCollideWithLeftRail(edgeBoundary, RAIL_W, DESKTOP_VP, false), false);
    assert.equal(doesOverlayCollideWithLeftRail(edgeBoundary, RAIL_W, DESKTOP_VP, true), true);
  });

  it('identifies thin persistent top/bottom bars as edge chrome, not floating drawers', () => {
    const topNav = { left: 0, top: 0, right: 1440, bottom: 64, width: 1440, height: 64 };
    const bottomCookieBar = { left: 0, top: 836, right: 1440, bottom: 900, width: 1440, height: 64 };
    const tallFloatingPanel = { left: 0, top: 64, right: 420, bottom: 700, width: 420, height: 636 };

    assert.equal(isPersistentEdgeChrome(topNav, DESKTOP_VP), true);
    assert.equal(isPersistentEdgeChrome(bottomCookieBar, DESKTOP_VP), true);
    assert.equal(isPersistentEdgeChrome(tallFloatingPanel, DESKTOP_VP), false);
  });

  it('distinguishes full-viewport backdrops and out-of-flow visible overlay styles', () => {
    assert.equal(
      isFullViewportBox({ left: 0, top: 0, right: 1440, bottom: 900, width: 1440, height: 900 }, DESKTOP_VP),
      true,
    );
    assert.equal(
      isFullViewportBox({ left: 0, top: 0, right: 320, bottom: 900, width: 320, height: 900 }, DESKTOP_VP),
      false,
    );

    const fixedVisible = {
      position: 'fixed',
      zIndex: 40,
      display: 'block',
      visibility: 'visible',
      opacity: 1,
      pointerEvents: 'auto',
      isTopLayer: false,
      isDialogSemantics: false,
    };
    const staticFlow = { ...fixedVisible, position: 'static', zIndex: 0 };
    const decorativeOverlay = { ...fixedVisible, pointerEvents: 'none' };

    assert.equal(isOverlayStyleVisible(fixedVisible), true);
    assert.equal(isOutOfFlowOverlayStyle(fixedVisible), true);
    assert.equal(isOutOfFlowOverlayStyle(staticFlow), false);
    assert.equal(isOverlayStyleVisible(decorativeOverlay), false);
  });

  it('holds auto-float through the exit grace period and returns to split once cleared', () => {
    const t0 = 10_000;
    const enter = evaluateOverlayAutoFloat(true, false, t0, 0);
    assert.equal(enter.shouldAutoFloat, true);
    assert.equal(enter.nextLastCollidingAt, t0);

    // 100ms after overlay disappears -> still holds auto-float (anti-flicker grace window)
    const duringGrace = evaluateOverlayAutoFloat(false, true, t0 + 100, enter.nextLastCollidingAt);
    assert.equal(duringGrace.shouldAutoFloat, true);

    // After grace period expires -> returns to split-screen left
    const afterGrace = evaluateOverlayAutoFloat(
      false,
      true,
      t0 + OVERLAY_EXIT_GRACE_MS + 10,
      enter.nextLastCollidingAt,
    );
    assert.equal(afterGrace.shouldAutoFloat, false);
  });
});
