import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePrototypeFlow,
  applyVariableAction,
  clipHotspotBounds,
  detectStartSuccessConflict,
  evaluateConditionalBlocks,
  evaluateVariableExpr,
  extractScreenId,
  findShortestScreenPath,
  inferInitialVariablesFromActions,
  isAllowedFigmaImageUrl,
  mapFigmaOverlayPosition,
  matchesFigmaKeyCodes,
  normalizeFigmaExpression,
  normalizeHotspotBounds,
  parseFigmaUrl,
  sanitizeFigmaNodeId,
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

  it('parses Figma branch URLs using branchKey as fileKey', () => {
    assert.deepEqual(
      parseFigmaUrl('https://www.figma.com/design/MainKey1/App/branch/BranchKey9/V2?node-id=4-5'),
      { fileKey: 'BranchKey9', nodeId: '4:5', isBranch: true },
    );
  });

  it('clips off-frame hotspots safely and never yields wPct/hPct < 0.5', () => {
    const frame = { x: 0, y: 0, width: 390, height: 844 };
    assert.equal(clipHotspotBounds({ x: 450, y: 100, width: 100, height: 50 }, frame), null);
    assert.equal(clipHotspotBounds({ x: -200, y: 100, width: 100, height: 50 }, frame), null);
    assert.equal(clipHotspotBounds({ x: 10, y: 900, width: 100, height: 50 }, frame), null);

    const sliver = clipHotspotBounds({ x: 389.5, y: 843.5, width: 10, height: 10 }, frame);
    assert.ok(sliver);
    assert.ok(sliver.wPct >= 0.5 && sliver.xPct + sliver.wPct <= 100);
    assert.ok(sliver.hPct >= 0.5 && sliver.yPct + sliver.hPct <= 100);
  });

  it('deterministically sanitizes long nested Figma INSTANCE node IDs to <= 120 chars', () => {
    const longId = `I${Array.from({ length: 30 }, (_, i) => `${i + 1}:${i + 10}`).join(';')}`;
    assert.ok(longId.length > 120);
    const a = sanitizeFigmaNodeId(longId);
    const b = sanitizeFigmaNodeId(longId);
    assert.equal(a, b);
    assert.ok(a.length <= 120);
    assert.equal(sanitizeFigmaNodeId('12:34'), '12:34');
  });

  it('maps all Figma overlay positions including manual and corners accurately', () => {
    assert.equal(mapFigmaOverlayPosition('BOTTOM_CENTER'), 'bottom');
    assert.equal(mapFigmaOverlayPosition('BOTTOM_LEFT'), 'bottom_left');
    assert.equal(mapFigmaOverlayPosition('BOTTOM_RIGHT'), 'bottom_right');
    assert.equal(mapFigmaOverlayPosition('TOP_LEFT'), 'top_left');
    assert.equal(mapFigmaOverlayPosition('TOP_CENTER'), 'top_center');
    assert.equal(mapFigmaOverlayPosition('TOP_RIGHT'), 'top_right');
    assert.equal(mapFigmaOverlayPosition('MANUAL'), 'manual');
    assert.equal(mapFigmaOverlayPosition('CENTER'), 'center');
    assert.equal(mapFigmaOverlayPosition(undefined), 'center');
  });

  it('parses Figma prototype URLs with starting-point-node-id and page-id', () => {
    assert.deepEqual(
      parseFigmaUrl(
        'https://www.figma.com/proto/ProtoKey77/App?page-id=0%3A1&node-id=10-20&starting-point-node-id=10%3A20',
      ),
      {
        fileKey: 'ProtoKey77',
        nodeId: '10:20',
        startingPointNodeId: '10:20',
        pageId: '0:1',
      },
    );
  });

  it('clips hotspots against ancestor clipsContent containers', () => {
    const frame = { x: 0, y: 0, width: 390, height: 844 };
    const clipContainer = { x: 20, y: 100, width: 100, height: 100 };
    // Button lies inside frame but completely outside its clipping parent
    assert.equal(
      clipHotspotBounds({ x: 150, y: 110, width: 80, height: 40 }, frame, [clipContainer]),
      null,
    );
    // Partially overlapping button gets clipped cleanly to the visible portion
    const partial = clipHotspotBounds({ x: 80, y: 110, width: 80, height: 40 }, frame, [
      clipContainer,
    ]);
    assert.ok(partial);
    assert.ok(partial.xPct >= 20 && partial.xPct + partial.wPct <= 31);
  });

  it('evaluates Figma variable expressions, SET_VARIABLE, CONDITIONAL, and key codes', () => {
    const emailExpr = normalizeFigmaExpression({
      type: 'STRING',
      value: 'budi@mail.com',
    });
    assert.deepEqual(emailExpr, { kind: 'literal', value: 'budi@mail.com' });

    let vars = applyVariableAction(
      { variableId: 'var:email', variableValue: emailExpr },
      { 'var:email': '' },
    );
    assert.equal(vars['var:email'], 'budi@mail.com');

    const condExpr = normalizeFigmaExpression({
      type: 'EXPRESSION',
      value: {
        expressionFunction: 'EQUALS',
        expressionArguments: [
          { type: 'VARIABLE_ALIAS', value: { type: 'VARIABLE_ALIAS', id: 'var:email' } },
          { type: 'STRING', value: 'budi@mail.com' },
        ],
      },
    });
    assert.equal(evaluateVariableExpr(condExpr, vars), true);

    const matched = evaluateConditionalBlocks(
      [
        { condition: condExpr, actions: [{ type: 'navigate', targetFigmaNodeId: 'home' }] },
        { condition: null, actions: [{ type: 'overlay', targetFigmaNodeId: 'err' }] },
      ],
      vars,
    );
    assert.equal(matched[0]?.targetFigmaNodeId, 'home');

    const inferred = inferInitialVariablesFromActions([
      { type: 'set_variable', variableId: 'var:count', variableValue: { kind: 'literal', value: 1 } },
      { type: 'set_variable', variableId: 'var:flag', variableValue: { kind: 'literal', value: true } },
    ]);
    assert.equal(inferred['var:count'], 0);
    assert.equal(inferred['var:flag'], false);

    assert.equal(matchesFigmaKeyCodes({ key: 'Enter', keyCode: 13 }, [13]), true);
    assert.equal(matchesFigmaKeyCodes({ key: 'a' }, [65]), true);
    assert.equal(matchesFigmaKeyCodes({ key: 'b' }, [65]), false);

    // Real Figma expressionFunction names: ADDITION, SUBTRACTION, MULTIPLICATION, DIVISION, STRINGIFY
    const addExpr = normalizeFigmaExpression({
      type: 'EXPRESSION',
      value: {
        expressionFunction: 'ADDITION',
        expressionArguments: [
          { type: 'FLOAT', value: 10 },
          { type: 'FLOAT', value: 5 },
          { type: 'FLOAT', value: 3 },
        ],
      },
    });
    assert.equal(evaluateVariableExpr(addExpr, {}), 18);

    const concatExpr = normalizeFigmaExpression({
      type: 'EXPRESSION',
      value: {
        expressionFunction: 'ADDITION',
        expressionArguments: [
          { type: 'STRING', value: 'Bab ' },
          {
            type: 'EXPRESSION',
            value: {
              expressionFunction: 'STRINGIFY',
              expressionArguments: [
                {
                  type: 'EXPRESSION',
                  value: {
                    expressionFunction: 'SUBTRACTION',
                    expressionArguments: [
                      { type: 'FLOAT', value: 6 },
                      { type: 'FLOAT', value: 2 },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    });
    assert.equal(evaluateVariableExpr(concatExpr, {}), 'Bab 4');

    const divExpr = normalizeFigmaExpression({
      type: 'EXPRESSION',
      value: {
        expressionFunction: 'DIVISION',
        expressionArguments: [
          {
            type: 'EXPRESSION',
            value: {
              expressionFunction: 'MULTIPLICATION',
              expressionArguments: [
                { type: 'FLOAT', value: 60 },
                { type: 'FLOAT', value: 6.24 },
              ],
            },
          },
          { type: 'FLOAT', value: 100 },
        ],
      },
    });
    assert.equal(Math.round(Number(evaluateVariableExpr(divExpr, {})) * 100) / 100, 3.74);
  });

  it('handles overlays, self-loops, hotspot_click goals, and multiple flow starts in flow health', () => {
    const health = analyzePrototypeFlow(
      [{ id: 's1' }, { id: 's2' }, { id: 'ov' }, { id: 'start2' }, { id: 'loop' }],
      [
        { id: 'h1', screenId: 's1', actionType: 'overlay', targetScreenId: 'ov' },
        { id: 'h2', screenId: 's1', actionType: 'navigate', targetScreenId: 's2' },
        { id: 'h3', screenId: 'loop', actionType: 'navigate', targetScreenId: 'loop' },
        { id: 'h4', screenId: 'start2', actionType: 'navigate', targetScreenId: 's2' },
      ],
      [{ startUrl: 's1', successType: 'hotspot_click', successValue: 'h2' }],
      { flowStartScreenIds: ['start2'] },
    );
    assert.deepEqual(health.deadEndScreenIds, ['loop']);
    assert.deepEqual(health.orphanScreenIds, ['loop']);
    assert.deepEqual(health.overlayWithoutCloseScreenIds, ['ov']);
    assert.deepEqual(health.selfLoopHotspotIds, ['h3']);
  });
});
