import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FigmaDiagnosticAccumulator, type FigmaPlanHotspot } from '@utest/shared';

process.env.DATABASE_URL ||= 'postgres://user:pass@localhost:5432/utest_unit_test';
process.env.JWT_SECRET ||= 'unit-test-secret-key-at-least-16-chars';

const {
  collectHotspotsFromNode,
  collectPageFrames,
  extractFigmaHotspotsChunk,
  fetchFigmaRenderUrls,
  mapPageNodeToFrames,
  resolvePageIdFromScopedDoc,
} = await import('../src/services/figma-importer.js');
const { parseHotspotsPerItem } = await import('../src/services/prototype-sync.js');

test('collectPageFrames traverses nested SECTIONs and reports GROUPs containing frames', () => {
  const diag = new FigmaDiagnosticAccumulator();
  const page = {
    id: '0:1',
    type: 'CANVAS',
    children: [
      { id: '1:1', name: 'Home', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 844 } },
      {
        id: 'sec1',
        type: 'SECTION',
        children: [
          {
            id: 'sec2',
            type: 'SECTION',
            children: [
              { id: '1:2', name: 'Deep', type: 'FRAME', absoluteBoundingBox: { x: 500, y: 0, width: 390, height: 844 } },
            ],
          },
        ],
      },
      {
        id: 'grp1',
        name: 'Grouped Screens',
        type: 'GROUP',
        children: [
          { id: '1:3', name: 'HiddenInGroup', type: 'FRAME', absoluteBoundingBox: { x: 900, y: 0, width: 390, height: 844 } },
        ],
      },
    ],
  };

  const frames = collectPageFrames(page, diag);
  assert.deepEqual(frames.map((f) => f.id), ['1:1', '1:2']);
  assert.ok(diag.list().some((d) => d.code === 'nested_container_skipped'));
});

test('collectHotspotsFromNode handles root-frame click, off-frame skip, multi-action priority, SWAP, CONDITIONAL, triggers, broken links, and long IDs', () => {
  const diag = new FigmaDiagnosticAccumulator();
  const out: FigmaPlanHotspot[] = [];
  const longId = `I${Array.from({ length: 30 }, (_, i) => `${i + 1}:${i + 10}`).join(';')}`;
  const frame = {
    id: '10:1',
    name: 'Splash',
    type: 'FRAME',
    absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 844 },
    interactions: [
      {
        trigger: { type: 'ON_CLICK' },
        actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '10:2' }],
      },
    ],
    children: [
      {
        id: 'btn-multi',
        name: 'Confirm',
        type: 'FRAME',
        absoluteBoundingBox: { x: 20, y: 700, width: 150, height: 48 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [
              { type: 'CLOSE' },
              { type: 'NODE', navigation: 'NAVIGATE', destinationId: '10:3' },
            ],
          },
        ],
      },
      {
        id: 'btn-swap',
        name: 'Swap Sheet',
        type: 'FRAME',
        absoluteBoundingBox: { x: 200, y: 700, width: 150, height: 48 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'NODE', navigation: 'SWAP', destinationId: '10:4' }],
          },
        ],
      },
      {
        id: 'btn-off',
        name: 'Carousel Offscreen',
        type: 'FRAME',
        absoluteBoundingBox: { x: 500, y: 100, width: 100, height: 50 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '10:2' }],
          },
        ],
      },
      {
        id: 'btn-hover',
        name: 'Hover Tip',
        type: 'FRAME',
        absoluteBoundingBox: { x: 20, y: 100, width: 100, height: 40 },
        interactions: [
          {
            trigger: { type: 'ON_HOVER' },
            actions: [{ type: 'NODE', navigation: 'OVERLAY', destinationId: '10:4' }],
          },
        ],
      },
      {
        id: 'btn-cond',
        name: 'If Else Login',
        type: 'FRAME',
        absoluteBoundingBox: { x: 20, y: 200, width: 100, height: 40 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'CONDITIONAL' }],
          },
        ],
      },
      {
        id: 'btn-broken',
        name: 'Broken Wire',
        type: 'FRAME',
        absoluteBoundingBox: { x: 20, y: 300, width: 100, height: 40 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: null }],
          },
        ],
      },
      {
        id: longId,
        name: 'Nested Instance CTA',
        type: 'INSTANCE',
        absoluteBoundingBox: { x: 20, y: 400, width: 100, height: 40 },
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '10:2' }],
          },
        ],
      },
      {
        id: 'btn-legacy-skip',
        name: 'Variant Toggle',
        type: 'INSTANCE',
        absoluteBoundingBox: { x: 20, y: 500, width: 100, height: 40 },
        transitionNodeID: '10:9',
        interactions: [
          {
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'NODE', navigation: 'CHANGE_TO', destinationId: '10:9' }],
          },
        ],
      },
    ],
  };

  const nodeIndex = new Map([
    ['10:4', { name: 'Bottom Sheet', type: 'FRAME', visible: true, isTopLevelScreen: true, overlayPositionType: 'BOTTOM_CENTER' }],
  ]);

  collectHotspotsFromNode(frame, frame.id, frame.absoluteBoundingBox, out, {
    frameLabel: frame.name,
    diag,
    nodeIndex,
  });

  // Root hotspot comes FIRST so child hotspots render above it
  assert.equal(out[0].figmaNodeId, '10:1');
  assert.equal(out[0].wPct, 100);
  assert.equal(out[0].hPct, 100);

  const confirm = out.find((h) => h.figmaNodeId === 'btn-multi');
  assert.equal(confirm?.actionType, 'navigate');
  assert.equal(confirm?.targetFigmaNodeId, '10:3');

  const swap = out.find((h) => h.figmaNodeId === 'btn-swap');
  assert.equal(swap?.actionType, 'overlay');
  assert.equal(swap?.overlayPosition, 'bottom');

  const longHs = out.find((h) => h.label === 'Nested Instance CTA');
  assert.ok(longHs && longHs.figmaNodeId.length <= 120);

  assert.equal(out.some((h) => h.label === 'Carousel Offscreen'), false);
  assert.equal(out.some((h) => h.label === 'Variant Toggle'), false);

  const codes = new Set(diag.list().map((d) => d.code));
  assert.ok(codes.has('root_frame_hotspot'));
  assert.ok(codes.has('multi_action_prioritized'));
  assert.ok(codes.has('swap_overlay_mapped'));
  assert.ok(codes.has('off_frame_hotspot'));
  assert.ok(codes.has('trigger_unsupported'));
  assert.ok(codes.has('conditional_action'));
  assert.ok(codes.has('broken_destination_in_figma'));
  assert.ok(codes.has('action_unsupported'));
});

test('resolvePageIdFromScopedDoc locates owning page instead of always returning Page 1', () => {
  const pages = [{ id: '0:1' }, { id: '0:2' }, { id: '0:3' }];
  const scopedDoc = {
    children: [
      { id: '0:1', type: 'CANVAS', children: [] },
      { id: '0:2', type: 'CANVAS', children: [] },
      {
        id: '0:3',
        type: 'CANVAS',
        children: [{ id: '30:9', type: 'FRAME' }],
      },
    ],
  };
  assert.equal(resolvePageIdFromScopedDoc(pages, scopedDoc, '30:9'), '0:3');
});

test('mapPageNodeToFrames preserves small overlay sizes, clamps >4096px, and exports all flowStartingPoints', () => {
  const mapped = mapPageNodeToFrames(
    {
      id: '0:1',
      type: 'CANVAS',
      flowStartingPoints: [{ nodeId: 'f2' }, { nodeId: 'f3' }],
      children: [
        { id: 'f1', name: 'Tooltip', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 80, height: 36 } },
        { id: 'f2', name: 'Flow 1', type: 'FRAME', absoluteBoundingBox: { x: 200, y: 0, width: 5000, height: 800 } },
        { id: 'f3', name: 'Flow 2', type: 'FRAME', absoluteBoundingBox: { x: 900, y: 0, width: 390, height: 844 } },
      ],
    },
    null,
  );

  assert.equal(mapped.frames[0].figmaNodeId, 'f2');
  assert.equal(mapped.frames[0].width, 4096);
  assert.equal(mapped.frames.find((f) => f.figmaNodeId === 'f1')?.width, 80);
  assert.deepEqual(mapped.flowStartFigmaNodeIds, ['f2', 'f3']);
  assert.ok(mapped.diagnostics.some((d) => d.code === 'dimension_clamped'));
});

test('parseHotspotsPerItem rejects bad items without dropping valid hotspots', () => {
  const res = parseHotspotsPerItem([
    {
      screenFigmaNodeId: '1:1',
      figmaNodeId: '2:1',
      label: 'Valid',
      xPct: 10,
      yPct: 10,
      wPct: 20,
      hPct: 10,
      actionType: 'navigate',
      targetFigmaNodeId: '1:2',
    },
    {
      screenFigmaNodeId: '1:1',
      figmaNodeId: '2:2',
      label: 'BadZeroWidth',
      xPct: 100,
      yPct: 10,
      wPct: 0,
      hPct: 10,
      actionType: 'navigate',
    },
  ]);

  assert.equal(res.valid.length, 1);
  assert.equal(res.valid[0].label, 'Valid');
  assert.equal(res.diagnostics[0]?.code, 'hotspot_rejected');
  assert.equal(res.diagnostics[0]?.count, 1);
});

test('fetchFigmaRenderUrls reports null renders and extractFigmaHotspotsChunk caches page fetch + inherits COMPONENT interactions', async () => {
  const origFetch = globalThis.fetch;
  let pageFetchCount = 0;

  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('/v1/images/')) {
      return new Response(
        JSON.stringify({
          images: {
            '1:1': 'https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/ok',
            '1:2': null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/v1/files/TestCacheKey/nodes')) {
      pageFetchCount++;
      return new Response(
        JSON.stringify({
          nodes: {
            '0:1': {
              document: {
                id: '0:1',
                type: 'CANVAS',
                flowStartingPoints: [{ nodeId: '1:1' }],
                children: [
                  {
                    id: 'comp-btn',
                    name: 'Nav Button',
                    type: 'COMPONENT',
                    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 40 },
                    interactions: [
                      {
                        trigger: { type: 'ON_CLICK' },
                        actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '1:2' }],
                      },
                    ],
                  },
                  {
                    id: '1:1',
                    name: 'Screen A',
                    type: 'FRAME',
                    absoluteBoundingBox: { x: 200, y: 0, width: 390, height: 844 },
                    children: [
                      {
                        id: 'inst-1',
                        name: 'CTA',
                        type: 'INSTANCE',
                        componentId: 'comp-btn',
                        absoluteBoundingBox: { x: 220, y: 100, width: 120, height: 48 },
                        interactions: [],
                      },
                    ],
                  },
                  {
                    id: '1:2',
                    name: 'Screen B',
                    type: 'FRAME',
                    absoluteBoundingBox: { x: 700, y: 0, width: 390, height: 844 },
                    children: [],
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const render = await fetchFigmaRenderUrls({
      fileKey: 'TestCacheKey',
      accessToken: 'figd_test_token',
      nodeIds: ['1:1', '1:2'],
      format: 'jpg',
      scale: 1,
    });
    assert.deepEqual(render.failedRenderIds, ['1:2']);
    assert.equal(render.diagnostics[0]?.code, 'render_null');

    const chunk1 = await extractFigmaHotspotsChunk({
      fileKey: 'TestCacheKey',
      accessToken: 'figd_test_token',
      pageId: '0:1',
      nodeIds: ['1:1'],
    });
    const chunk2 = await extractFigmaHotspotsChunk({
      fileKey: 'TestCacheKey',
      accessToken: 'figd_test_token',
      pageId: '0:1',
      nodeIds: ['1:2'],
    });

    assert.equal(pageFetchCount, 1);
    assert.equal(chunk1.hotspots.length, 1);
    assert.equal(chunk1.hotspots[0].targetFigmaNodeId, '1:2');
    assert.equal(chunk2.hotspots.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});
