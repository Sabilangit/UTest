import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPrototypeDataFromPages,
  type FigmaPageNode,
} from '../services/figma-importer.js';

describe('Figma REST Importer — Universal Hotspot, Component, Variable, Overlay & Scroll Extraction', () => {
  it('imports cross-page Interactive Component CHANGE_TO (e.g. click email input -> filled text variant appears)', () => {
    const designSystemPage: FigmaPageNode = {
      id: '0:2',
      name: 'Design System',
      type: 'CANVAS',
      children: [
        {
          id: '10:0',
          name: 'Input Email',
          type: 'COMPONENT_SET',
          absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 120 },
          children: [
            {
              id: '10:1',
              name: 'State=Empty',
              type: 'COMPONENT',
              absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 48 },
              children: [
                {
                  id: '10:5',
                  name: 'Input Field Box',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 48 },
                  interactions: [
                    {
                      trigger: { type: 'ON_CLICK' },
                      actions: [
                        {
                          type: 'NODE',
                          navigation: 'CHANGE_TO',
                          destinationId: '10:2',
                          transition: { type: 'DISSOLVE', duration: 0.15 },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              id: '10:2',
              name: 'State=Filled',
              type: 'COMPONENT',
              absoluteBoundingBox: { x: 0, y: 60, width: 320, height: 48 },
              interactions: [
                {
                  trigger: { type: 'ON_CLICK' },
                  actions: [
                    {
                      type: 'NODE',
                      navigation: 'CHANGE_TO',
                      destinationId: '10:1',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const protoPage: FigmaPageNode = {
      id: '0:1',
      name: 'Prototype',
      type: 'CANVAS',
      flowStartingPoints: [{ nodeId: '20:1', name: 'Login Flow' }],
      children: [
        {
          id: '20:1',
          name: 'Login Screen',
          type: 'FRAME',
          absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 844 },
          children: [
            {
              id: '50:10',
              name: 'Email Input Instance',
              type: 'INSTANCE',
              componentId: '10:1',
              absoluteBoundingBox: { x: 20, y: 200, width: 350, height: 48 },
              children: [
                {
                  id: 'I50:10;10:5',
                  name: 'Input Field Box',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 20, y: 200, width: 350, height: 48 },
                },
              ],
            },
          ],
        },
      ],
    };

    const result = extractPrototypeDataFromPages({
      pages: [protoPage, designSystemPage],
      selectedNodeIds: ['20:1'],
      activePageId: '0:1',
    });

    // 1. Login Screen hotspot inherited from cross-page master component child (10:5) -> CHANGE_TO(10:2)
    const loginChangeHs = result.hotspots.find(
      (h) => h.screenFigmaNodeId === '20:1' && h.actionType === 'change_to',
    );
    assert.ok(loginChangeHs, 'Expected CHANGE_TO hotspot on Login Screen');
    assert.equal(loginChangeHs.actionPayload?.instanceNodeId, '50:10');
    assert.equal(loginChangeHs.actionPayload?.targetVariantFigmaNodeId, '10:2');

    // 2. screenMeta records the interactive instance bounds and initial variant
    const loginMeta = result.screenMetaUpdates['20:1'];
    assert.equal(loginMeta?.interactiveInstances?.length, 1);
    assert.equal(loginMeta?.interactiveInstances?.[0].instanceNodeId, '50:10');
    assert.equal(loginMeta?.interactiveInstances?.[0].initialVariantFigmaNodeId, '10:1');

    // 3. Both variants (10:1 & 10:2) emitted as auxiliary PNG variant sprites
    const variantIds = result.auxiliaryScreens
      .filter((s) => s.screenKind === 'variant')
      .map((s) => s.figmaNodeId);
    assert.ok(variantIds.includes('10:1'));
    assert.ok(variantIds.includes('10:2'));
    assert.ok(result.overlayTargetIds.includes('10:2'));

    // 4. Reverse hotspot inside State=Filled (10:2) -> CHANGE_TO(10:1) also extracted!
    const reverseHs = result.hotspots.find(
      (h) => h.screenFigmaNodeId === '10:2' && h.actionType === 'change_to',
    );
    assert.ok(reverseHs, 'Expected reverse CHANGE_TO hotspot inside Filled variant');
    assert.equal(reverseHs.actionPayload?.targetVariantFigmaNodeId, '10:1');
  });

  it('imports SET_VARIABLE text/visibility bindings (including hidden text) and CONDITIONAL navigation', () => {
    const page: FigmaPageNode = {
      id: '0:1',
      name: 'Auth',
      type: 'CANVAS',
      children: [
        {
          id: '1:1',
          name: 'Form',
          type: 'FRAME',
          absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 844 },
          children: [
            {
              id: '1:2',
              name: 'Email Box',
              type: 'FRAME',
              absoluteBoundingBox: { x: 20, y: 120, width: 350, height: 48 },
              interactions: [
                {
                  trigger: { type: 'ON_CLICK' },
                  actions: [
                    {
                      type: 'SET_VARIABLE',
                      variableId: 'VariableID:email',
                      variableValue: { type: 'STRING', value: 'rina@utest.id' },
                    },
                    {
                      type: 'SET_VARIABLE',
                      variableId: 'VariableID:filled',
                      variableValue: { type: 'BOOLEAN', value: true },
                    },
                  ],
                },
              ],
              children: [
                {
                  id: '1:3',
                  name: 'Email Text',
                  type: 'TEXT',
                  characters: 'Masukkan email',
                  absoluteBoundingBox: { x: 32, y: 132, width: 280, height: 24 },
                  boundVariables: {
                    characters: { type: 'VARIABLE_ALIAS', id: 'VariableID:email' },
                  },
                },
                {
                  id: '1:4',
                  name: 'Check Icon Text',
                  type: 'TEXT',
                  visible: false,
                  characters: 'Valid!',
                  absoluteBoundingBox: { x: 320, y: 132, width: 40, height: 24 },
                  boundVariables: {
                    visible: { type: 'VARIABLE_ALIAS', id: 'VariableID:filled' },
                  },
                },
              ],
            },
            {
              id: '1:5',
              name: 'Submit Button',
              type: 'FRAME',
              absoluteBoundingBox: { x: 20, y: 200, width: 350, height: 48 },
              interactions: [
                {
                  trigger: { type: 'ON_CLICK' },
                  actions: [
                    {
                      type: 'CONDITIONAL',
                      conditionalBlocks: [
                        {
                          condition: {
                            type: 'EXPRESSION',
                            value: {
                              expressionFunction: 'EQUALS',
                              expressionArguments: [
                                { type: 'VARIABLE_ALIAS', value: { type: 'VARIABLE_ALIAS', id: 'VariableID:filled' } },
                                { type: 'BOOLEAN', value: true },
                              ],
                            },
                          },
                          actions: [
                            { type: 'NODE', navigation: 'NAVIGATE', destinationId: '1:9' },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: '1:9',
          name: 'Home',
          type: 'FRAME',
          absoluteBoundingBox: { x: 500, y: 0, width: 390, height: 844 },
        },
      ],
    };

    const result = extractPrototypeDataFromPages({
      pages: [page],
      selectedNodeIds: ['1:1', '1:9'],
      activePageId: '0:1',
    });

    // Multi-action SET_VARIABLE chain preserved
    const emailHs = result.hotspots.find((h) => h.figmaNodeId === '1:2');
    assert.equal(emailHs?.actionType, 'multi_action');
    assert.equal(emailHs?.actionPayload?.actions?.length, 2);

    // Variable bindings include BOTH text and initially-hidden visible_text
    const bindings = result.screenMetaUpdates['1:1']?.variableBindings ?? [];
    assert.equal(bindings.length, 2);
    assert.ok(bindings.some((b) => b.kind === 'text' && b.variableId === 'VariableID:email'));
    assert.ok(
      bindings.some(
        (b) => b.kind === 'visible_text' && b.variableId === 'VariableID:filled' && b.initialVisible === false,
      ),
    );
    assert.equal(result.initialVariables['VariableID:email'], 'Masukkan email');
    assert.equal(result.initialVariables['VariableID:filled'], false);

    // Conditional button preserved
    const submitHs = result.hotspots.find((h) => h.figmaNodeId === '1:5');
    assert.equal(submitHs?.actionType, 'conditional');
    assert.equal(submitHs?.actionPayload?.conditionalBlocks?.[0]?.actions?.[0]?.targetFigmaNodeId, '1:9');
  });

  it('supports all triggers, SECTION targets, MANUAL overlays, cross-page auto-pull, nested scroll, fixed bars, and zIndex order', () => {
    const page1: FigmaPageNode = {
      id: '0:1',
      name: 'Main',
      type: 'CANVAS',
      prototypeDevice: { size: { width: 390, height: 844 } },
      children: [
        {
          id: '100:1',
          name: 'Splash',
          type: 'FRAME',
          overflowDirection: 'VERTICAL_SCROLLING',
          absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 1600 },
          interactions: [
            {
              trigger: { type: 'AFTER_TIMEOUT', timeout: 1.2 },
              actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '200:0' }],
            },
            {
              trigger: { type: 'ON_KEY_DOWN', keyCodes: [13] },
              actions: [{ type: 'URL', url: 'https://utest.example.com' }],
            },
          ],
          children: [
            {
              id: '100:2',
              name: 'Tooltip Trigger',
              type: 'FRAME',
              absoluteBoundingBox: { x: 40, y: 100, width: 120, height: 40 },
              interactions: [
                {
                  trigger: { type: 'ON_HOVER' },
                  actions: [
                    {
                      type: 'NODE',
                      navigation: 'OVERLAY',
                      destinationId: '300:1',
                      overlayRelativePosition: { x: 10, y: 45 },
                    },
                  ],
                },
                {
                  trigger: { type: 'ON_CLICK' },
                  actions: [{ type: 'NODE', navigation: 'SCROLL_TO', destinationId: '100:9' }],
                },
              ],
            },
            {
              id: '100:5',
              name: 'Horizontal Carousel Viewport',
              type: 'FRAME',
              overflowDirection: 'HORIZONTAL_SCROLLING',
              clipsContent: true,
              absoluteBoundingBox: { x: 0, y: 300, width: 390, height: 180 },
              children: [
                {
                  id: '100:6',
                  name: 'Carousel Track',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 0, y: 300, width: 900, height: 180 },
                  children: [
                    {
                      id: '100:7',
                      name: 'Slide 3 Card (Off-screen initially)',
                      type: 'FRAME',
                      absoluteBoundingBox: { x: 620, y: 310, width: 250, height: 160 },
                      interactions: [
                        {
                          trigger: { type: 'ON_CLICK' },
                          actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '200:1' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              id: '100:8',
              name: 'Bottom Navbar',
              type: 'FRAME',
              scrollBehavior: 'FIXED',
              absoluteBoundingBox: { x: 0, y: 780, width: 390, height: 64 },
              children: [
                {
                  id: '100:81',
                  name: 'Home Tab',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 10, y: 790, width: 80, height: 44 },
                  interactions: [
                    {
                      trigger: { type: 'ON_CLICK' },
                      actions: [{ type: 'NODE', navigation: 'NAVIGATE', destinationId: '200:1' }],
                    },
                  ],
                },
              ],
            },
            {
              id: '100:9',
              name: 'Pricing Anchor',
              type: 'FRAME',
              absoluteBoundingBox: { x: 0, y: 1200, width: 390, height: 300 },
            },
          ],
        },
        {
          id: '200:0',
          name: 'Checkout Section',
          type: 'SECTION',
          absoluteBoundingBox: { x: 500, y: 0, width: 500, height: 900 },
          children: [
            {
              id: '200:1',
              name: 'Cart',
              type: 'FRAME',
              absoluteBoundingBox: { x: 520, y: 20, width: 390, height: 844 },
            },
          ],
        },
      ],
    };

    const page2: FigmaPageNode = {
      id: '0:2',
      name: 'Overlays',
      type: 'CANVAS',
      children: [
        {
          id: '300:1',
          name: 'Manual Tooltip',
          type: 'FRAME',
          overlayPositionType: 'MANUAL',
          overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
          absoluteBoundingBox: { x: 0, y: 0, width: 180, height: 60 },
        },
      ],
    };

    const res = extractPrototypeDataFromPages({
      pages: [page1, page2],
      selectedNodeIds: ['100:1', '200:1'],
      activePageId: '0:1',
    });

    // AFTER_TIMEOUT mapped with timeoutMs=1200 & SECTION 200:0 mapped to first screen 200:1
    const delayHs = res.hotspots.find((h) => h.triggerType === 'after_timeout');
    assert.ok(delayHs);
    assert.equal(delayHs.triggerConfig?.timeoutMs, 1200);
    assert.equal(delayHs.targetFigmaNodeId, '200:1');
    assert.equal(delayHs.actionPayload?.targetSectionFigmaNodeId, '200:0');

    // ON_KEY_DOWN -> open_url
    const keyHs = res.hotspots.find((h) => h.triggerType === 'on_key_down');
    assert.deepEqual(keyHs?.triggerConfig?.keyCodes, [13]);
    assert.equal(keyHs?.actionType, 'open_url');
    assert.equal(keyHs?.actionPayload?.url, 'https://utest.example.com');

    // Multi-trigger on same node (ON_HOVER manual overlay + ON_CLICK scroll_to)
    const hoverHs = res.hotspots.find((h) => h.figmaNodeId === '100:2' && h.triggerType === 'on_hover');
    const scrollHs = res.hotspots.find((h) => h.figmaNodeId === '100:2' && h.triggerType === 'on_click');
    assert.ok(hoverHs && scrollHs);
    assert.equal(hoverHs.overlayPosition, 'manual');
    assert.equal(hoverHs.targetFigmaNodeId, '300:1');
    assert.ok(typeof hoverHs.actionPayload?.overlayRelativeX === 'number');
    assert.equal(scrollHs.actionType, 'scroll_to');
    assert.equal(scrollHs.actionPayload?.scrollToYPct, 75);

    // Cross-page overlay 300:1 was auto-pulled into auxiliaryScreens!
    assert.ok(res.auxiliaryScreens.some((s) => s.figmaNodeId === '300:1' && s.screenKind === 'screen'));

    // Nested horizontal carousel preserved Slide 3 Card hotspot on layer 100:6!
    assert.equal(res.screenMetaUpdates['100:1']?.nestedScrollLayers?.length, 1);
    assert.ok(res.hotspots.some((h) => h.screenFigmaNodeId === '100:6' && h.figmaNodeId === '100:7'));

    // Fixed bottom navbar extracted to fixedLayers with pin='bottom' and its Home Tab hotspot preserved!
    assert.equal(res.screenMetaUpdates['100:1']?.fixedLayers?.[0]?.pin, 'bottom');
    assert.ok(res.hotspots.some((h) => h.screenFigmaNodeId === '100:8' && h.figmaNodeId === '100:81'));

    // Root hotspots have lower zIndex than child hotspots
    assert.ok((delayHs.zIndex ?? 0) < (scrollHs.zIndex ?? 0));
  });

  it('detects Figma REST API null string redaction, captures ancestor bgColor, fills/size bindings, and SET_VARIABLE_MODE', () => {
    const page: FigmaPageNode = {
      id: '0:1',
      name: 'Login',
      type: 'CANVAS',
      children: [
        {
          id: '176:887',
          name: 'Masuk · Akun belum memiliki password',
          type: 'FRAME',
          absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 900 },
          fills: [{ type: 'SOLID', color: { r: 0.98, g: 0.96, b: 0.92, a: 1 } }],
          children: [
            {
              id: '176:919',
              name: 'Aksi · Mahasiswa',
              type: 'FRAME',
              absoluteBoundingBox: { x: 776, y: 247, width: 111, height: 46 },
              interactions: [
                {
                  trigger: { type: 'ON_CLICK' },
                  actions: [
                    {
                      type: 'SET_VARIABLE',
                      variableId: 'VariableID:259:241',
                      variableValue: { value: null, type: 'STRING', resolvedType: 'STRING' },
                    },
                    {
                      type: 'SET_VARIABLE_MODE',
                      variableCollectionId: 'Col:1',
                      variableModeId: 'Mode:mhs',
                    },
                  ],
                },
              ],
            },
            {
              id: '176:925',
              name: 'Role Label',
              type: 'TEXT',
              characters: 'Dosen',
              absoluteBoundingBox: { x: 863, y: 301, width: 41, height: 18 },
              boundVariables: {
                characters: { type: 'VARIABLE_ALIAS', id: 'VariableID:259:241' },
                fills: [{ type: 'VARIABLE_ALIAS', id: 'VariableID:role_color' }],
              },
            },
            {
              id: '176:950',
              name: 'Progress Fill',
              type: 'FRAME',
              absoluteBoundingBox: { x: 100, y: 400, width: 200, height: 8 },
              fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.5, b: 0.3, a: 1 } }],
              boundVariables: {
                size: { x: { type: 'VARIABLE_ALIAS', id: 'VariableID:prog_w' } },
              },
            },
          ],
        },
      ],
    };

    const res = extractPrototypeDataFromPages({
      pages: [page],
      selectedNodeIds: ['176:887'],
      activePageId: '0:1',
    });

    // Emits explicit warning about Figma REST API string literal null redaction
    const redactedDiag = res.diagnostics.find((d) => d.code === 'rest_api_string_vars_redacted');
    assert.ok(redactedDiag, 'expected rest_api_string_vars_redacted diagnostic');
    assert.equal(redactedDiag.severity, 'warning');
    assert.equal(redactedDiag.count, 1);

    // Captures SET_VARIABLE_MODE in multi_action chain
    const mhsHs = res.hotspots.find((h) => h.figmaNodeId === '176:919');
    assert.equal(mhsHs?.actionType, 'multi_action');
    assert.ok(
      mhsHs?.actionPayload?.actions?.some(
        (s) => s.type === 'set_variable_mode' && s.variableCollectionId === 'Col:1' && s.variableModeId === 'Mode:mhs',
      ),
    );

    // Captures parent cream bgColor, colorVariableId, and width_px progress bar binding
    const bindings = res.screenMetaUpdates['176:887']?.variableBindings ?? [];
    const roleBinding = bindings.find((b) => b.kind === 'text' && b.variableId === 'VariableID:259:241');
    assert.ok(roleBinding);
    assert.equal(roleBinding.bgColor, 'rgba(250, 245, 235, 1)');
    assert.equal(roleBinding.colorVariableId, 'VariableID:role_color');

    const widthBinding = bindings.find((b) => b.kind === 'width_px' && b.variableId === 'VariableID:prog_w');
    assert.ok(widthBinding);
    assert.equal(widthBinding.defaultPx, 200);
  });
});
