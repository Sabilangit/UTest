import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCK_CORNER_ORDER,
  FLOATING_EDGE_SNAP_THRESHOLD,
  FLOATING_MARGIN,
  clampFloatingPoint,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  parseDockCorner,
  parseMobileDockEdge,
  parsePersistedPosition,
  reanchorOnResize,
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
});
