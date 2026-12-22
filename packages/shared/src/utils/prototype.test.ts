import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePrototypeFlow,
  detectStartSuccessConflict,
  extractScreenId,
  findShortestScreenPath,
  isAllowedFigmaImageUrl,
  normalizeHotspotBounds,
  parseFigmaUrl,
  screenPageUrl,
} from '../index.js';

describe('Figma prototype shared helpers', () => {
  it('parses file, design, and proto Figma URLs with node-id', () => {
    assert.deepEqual(
      parseFigmaUrl('https://www.figma.com/design/abc123XYZ/Mobile-App?node-id=12-345&t=foo'),
      { fileKey: 'abc123XYZ', nodeId: '12:345' },
    );
    assert.deepEqual(
      parseFigmaUrl('https://www.figma.com/proto/FileKey99/Checkout?node-id=1-2'),
      { fileKey: 'FileKey99', nodeId: '1:2' },
    );
    assert.equal(parseFigmaUrl('https://example.com/design/abc123'), null);
    assert.equal(parseFigmaUrl('not-a-url'), null);
  });

  it('normalizes hotspot bounds within [0, 100] percentages', () => {
    const b = normalizeHotspotBounds(
      { x: 195, y: 400, width: 195, height: 100 },
      { x: 100, y: 200, width: 390, height: 800 },
    );
    assert.equal(Math.round(b.xPct), 24);
    assert.equal(b.yPct, 25);
    assert.equal(b.wPct, 50);
    assert.equal(b.hPct, 12.5);

    const clamped = normalizeHotspotBounds(
      { x: -50, y: 900, width: 500, height: 300 },
      { x: 0, y: 0, width: 400, height: 1000 },
    );
    assert.equal(clamped.xPct, 0);
    assert.equal(clamped.yPct, 90);
    assert.equal(clamped.hPct, 10);
  });

  it('builds and extracts screen page URLs cleanly', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    assert.equal(screenPageUrl(id), `screen:${id}`);
    assert.equal(extractScreenId(`screen:${id}`), id);
    assert.equal(extractScreenId('/products'), null);
  });

  it('detects start vs success conflict for screen_reached without touching web rules', () => {
    const same = detectStartSuccessConflict('screen-1', 'screen_reached', 'screen-1');
    assert.ok(same?.includes('Screen Mulai'));
    assert.equal(detectStartSuccessConflict('screen-1', 'screen_reached', 'screen-2'), null);
  });

  it('allows official Figma image URLs and rejects SSRF targets', () => {
    assert.equal(
      isAllowedFigmaImageUrl('https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/abc'),
      true,
    );
    assert.equal(isAllowedFigmaImageUrl('https://s3-alpha-sig.figma.com/img/abc'), true);
    assert.equal(isAllowedFigmaImageUrl('http://s3-alpha-sig.figma.com/img/abc'), false);
    assert.equal(isAllowedFigmaImageUrl('https://localhost/img/abc'), false);
    assert.equal(isAllowedFigmaImageUrl('https://169.254.169.254/latest/meta-data'), false);
    assert.equal(isAllowedFigmaImageUrl('https://evil-bucket.s3.amazonaws.com/x'), false);
    assert.equal(isAllowedFigmaImageUrl('https://figma.com.evil.com/x'), false);
    assert.equal(isAllowedFigmaImageUrl('https://user:pass@figma.com/x'), false);
    assert.equal(isAllowedFigmaImageUrl('https://figma.com:8443/x'), false);
  });

  it('detects dead-end and orphan screens in prototype flow health', () => {
    const health = analyzePrototypeFlow(
      [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }],
      [
        { screenId: 's1', actionType: 'navigate', targetScreenId: 's2' },
        { screenId: 's2', actionType: 'navigate', targetScreenId: 's3' },
      ],
      [{ startUrl: 's1', successType: 'screen_reached', successValue: 's3' }],
    );
    assert.deepEqual(health.deadEndScreenIds, ['s4']);
    assert.deepEqual(health.orphanScreenIds, ['s4']);
  });

  it('finds shortest screen path and detects unreachable targets', () => {
    const screens = [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }];
    const hotspots = [
      { screenId: 's1', actionType: 'navigate', targetScreenId: 's2' },
      { screenId: 's2', actionType: 'overlay', targetScreenId: 's3' },
      { screenId: 's1', actionType: 'navigate', targetScreenId: 's3' },
      { screenId: 's3', actionType: 'back', targetScreenId: null },
    ];
    assert.deepEqual(findShortestScreenPath(screens, hotspots, 's1', 's3'), ['s1', 's3']);
    assert.deepEqual(findShortestScreenPath(screens, hotspots, 's1', 's2'), ['s1', 's2']);
    assert.deepEqual(findShortestScreenPath(screens, hotspots, 's2', 's2'), ['s2']);
    assert.equal(findShortestScreenPath(screens, hotspots, 's1', 's4'), null);
    assert.equal(findShortestScreenPath(screens, hotspots, 's1', 'missing'), null);
  });
});
