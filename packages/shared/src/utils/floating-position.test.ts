import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCK_CORNER_ORDER,
  FLOATING_CORNER_MARGIN,
  FLOATING_EDGE_SNAP_THRESHOLD,
  FLOATING_MARGIN,
  clampFloatingPoint,
  computeDodgePosition,
  detectEdgePeekIntent,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  parseDockCorner,
  parseEdgeTabState,
  parseMobileDockEdge,
  parsePersistedPosition,
  projectMomentum,
  reanchorOnResize,
  rectsOverlap,
  rubberbandOffset,
  snapFloatingPointToEdges,
  toNormalizedPosition,
} from './floating-position.js';

describe('floating-position utilities', () => {
  const viewport = { width: 1280, height: 800 };
  const panel = { width: 350, height: 220 };

  it('cycles through all 4 dock corners and parses defaults safely', () => {
    assert.equal(parseDockCorner(null), 'bottom-right');
    assert.equal(parseDockCorner('invalid'), 'bottom-right');
    assert.equal(parseDockCorner('top-left'), 'top-left');

    let corner = parseDockCorner(null);
    const visited: string[] = [corner];
    for (let i = 0; i < 3; i += 1) {
      corner = getNextDockCorner(corner);
      visited.push(corner);
    }
    assert.deepEqual(visited, [...DOCK_CORNER_ORDER]);
    assert.equal(getNextDockCorner(corner), 'bottom-right');
  });

  it('parses mobile dock edge safely', () => {
    assert.equal(parseMobileDockEdge(null), 'top');
    assert.equal(parseMobileDockEdge('other'), 'top');
    assert.equal(parseMobileDockEdge('top'), 'top');
    assert.equal(parseMobileDockEdge('bottom'), 'bottom');
  });

  it('clamps out-of-bounds coordinates inside viewport margins', () => {
    assert.deepEqual(clampFloatingPoint({ x: -50, y: -20 }, panel, viewport), {
      x: FLOATING_MARGIN,
      y: FLOATING_MARGIN,
    });
    assert.deepEqual(clampFloatingPoint({ x: 1200, y: 780 }, panel, viewport), {
      x: viewport.width - panel.width - FLOATING_MARGIN,
      y: viewport.height - panel.height - FLOATING_MARGIN,
    });
  });

  it('centers safely when panel exceeds narrow viewport dimensions', () => {
    const narrowViewport = { width: 320, height: 200 };
    const clamped = clampFloatingPoint({ x: 50, y: 50 }, panel, narrowViewport);
    assert.deepEqual(clamped, { x: 0, y: 0 });
  });

  it('snaps softly to edges within threshold and preserves free positions outside threshold', () => {
    // Near top-left within 20px of margin (12 + 15 = 27)
    assert.deepEqual(
      snapFloatingPointToEdges({ x: 27, y: 30 }, panel, viewport),
      { x: FLOATING_MARGIN, y: FLOATING_MARGIN },
    );

    // Near right edge within threshold, free on Y
    const maxX = viewport.width - panel.width - FLOATING_MARGIN;
    assert.deepEqual(
      snapFloatingPointToEdges(
        { x: maxX - (FLOATING_EDGE_SNAP_THRESHOLD - 2), y: 240 },
        panel,
        viewport,
      ),
      { x: maxX, y: 240 },
    );

    // Free center placement remains exact
    assert.deepEqual(snapFloatingPointToEdges({ x: 420, y: 260 }, panel, viewport), {
      x: 420,
      y: 260,
    });
  });

  it('round-trips normalized persisted positions across viewports', () => {
    const point = { x: 400, y: 150 };
    const norm = toNormalizedPosition(point, panel, viewport);
    const restored = fromNormalizedPosition(norm, panel, viewport);
    assert.deepEqual(restored, point);

    const smallerViewport = { width: 900, height: 600 };
    const restoredSmall = fromNormalizedPosition(norm, panel, smallerViewport);
    assert.ok(restoredSmall.x >= FLOATING_MARGIN);
    assert.ok(restoredSmall.x + panel.width <= smallerViewport.width - FLOATING_MARGIN);
    assert.ok(restoredSmall.y >= FLOATING_MARGIN);
    assert.ok(restoredSmall.y + panel.height <= smallerViewport.height - FLOATING_MARGIN);
  });

  it('reanchors on size change preserving nearest edge (bottom-right vs top-left)', () => {
    const compact = { width: 320, height: 42 };
    const expanded = { width: 350, height: 240 };

    // Panel anchored near bottom-right
    const brCompactPos = {
      x: viewport.width - compact.width - FLOATING_MARGIN,
      y: viewport.height - compact.height - FLOATING_MARGIN,
    };
    assert.deepEqual(reanchorOnResize(brCompactPos, compact, expanded, viewport), {
      x: viewport.width - expanded.width - FLOATING_MARGIN,
      y: viewport.height - expanded.height - FLOATING_MARGIN,
    });

    // Panel anchored near top-left
    const tlCompactPos = { x: FLOATING_MARGIN, y: FLOATING_MARGIN };
    assert.deepEqual(reanchorOnResize(tlCompactPos, compact, expanded, viewport), {
      x: FLOATING_MARGIN,
      y: FLOATING_MARGIN,
    });
  });

  it('parses persisted position JSON safely and rejects malformed inputs', () => {
    assert.equal(parsePersistedPosition(null), null);
    assert.equal(parsePersistedPosition('{bad json'), null);
    assert.equal(parsePersistedPosition('{"rx": "0.5", "ry": 0.5}'), null);
    assert.equal(parsePersistedPosition('{"rx": null, "ry": 0.5}'), null);
    assert.deepEqual(parsePersistedPosition('{"rx": 1.4, "ry": -0.2}'), { rx: 1, ry: 0 });
    assert.deepEqual(parsePersistedPosition('{"rx": 0.25, "ry": 0.75}'), {
      rx: 0.25,
      ry: 0.75,
    });
  });

  it('formats compact instructions by stripping backticks, bold, bullets, and collapsing whitespace', () => {
    assert.equal(
      formatCompactInstruction('  - Cari **kopi arabika** `promo`\n 1. klik `Tambah`  '),
      'Cari kopi arabika promo klik Tambah',
    );
  });

  it('parses edge tab state safely and clamps ry', () => {
    assert.equal(parseEdgeTabState(null), null);
    assert.equal(parseEdgeTabState('{bad'), null);
    assert.equal(parseEdgeTabState('{"edge":"top","ry":0.5}'), null);
    assert.deepEqual(parseEdgeTabState('{"edge":"left","ry":1.5}'), { edge: 'left', ry: 1 });
    assert.deepEqual(parseEdgeTabState('{"edge":"right","ry":0.35}'), { edge: 'right', ry: 0.35 });
  });

  it('projects momentum with threshold and max clamp, and computes rubberband resistance', () => {
    assert.equal(projectMomentum(80), 0);
    assert.equal(projectMomentum(Number.NaN), 0);
    assert.equal(projectMomentum(5000), 220);
    assert.equal(projectMomentum(-5000), -220);
    assert.ok(projectMomentum(600) > 0 && projectMomentum(600) <= 220);

    assert.equal(rubberbandOffset(0), 0);
    const rb = rubberbandOffset(40, 160, 0.55);
    assert.ok(rb > 0 && rb < 40);
    assert.ok(rubberbandOffset(-40, 160, 0.55) < 0);
  });

  it('detects magnetic edge-peek intent on overshoot or fast fling', () => {
    assert.equal(detectEdgePeekIntent(-25, 0, panel, viewport), 'left');
    assert.equal(detectEdgePeekIntent(14, -500, panel, viewport), 'left');
    assert.equal(detectEdgePeekIntent(viewport.width - panel.width + 25, 0, panel, viewport), 'right');
    assert.equal(detectEdgePeekIntent(viewport.width - panel.width - 14, 500, panel, viewport), 'right');
    assert.equal(detectEdgePeekIntent(300, 100, panel, viewport), null);
  });

  it('detects overlap and computes nearest non-overlapping dodge corner or null when cramped', () => {
    const panelBox = {
      left: viewport.width - panel.width - FLOATING_CORNER_MARGIN,
      top: viewport.height - panel.height - FLOATING_CORNER_MARGIN,
      right: viewport.width - FLOATING_CORNER_MARGIN,
      bottom: viewport.height - FLOATING_CORNER_MARGIN,
      width: panel.width,
      height: panel.height,
    };
    const obstacleBR = {
      left: viewport.width - 180,
      top: viewport.height - 90,
      right: viewport.width - 40,
      bottom: viewport.height - 30,
      width: 140,
      height: 60,
    };
    assert.equal(rectsOverlap(panelBox, obstacleBR), true);

    const dodge = computeDodgePosition(panelBox, obstacleBR, viewport);
    assert.ok(dodge !== null);
    assert.notEqual(dodge.corner, 'bottom-right');

    // Cramped viewport where obstacle covers everything
    const tinyViewport = { width: 400, height: 300 };
    const hugeObstacle = { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 };
    assert.equal(computeDodgePosition(panelBox, hugeObstacle, tinyViewport), null);
  });
});
