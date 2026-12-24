import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PrototypeHotspotDto, PrototypeScreenDto } from '@utest/shared';
import {
  buildScreenLookups,
  createInitialRuntimeState,
  executeHotspotInRuntime,
  revertTransientState,
} from '../src/features/prototype/engine/prototypeRuntime.js';
import {
  getEffectiveScrollDirection,
  PrototypeInteractiveStage,
} from '../src/features/prototype/components/PrototypeInteractiveStage.js';

function makeScreen(overrides: Partial<PrototypeScreenDto> & { id: string; figmaNodeId: string }): PrototypeScreenDto {
  return {
    studyId: 'study-1',
    name: overrides.id,
    orderIndex: 1,
    width: 390,
    height: 844,
    scrollDirection: 'none',
    fixedTopPx: 0,
    fixedBottomPx: 0,
    screenKind: 'screen',
    screenMeta: {},
    mimeType: 'image/png',
    imageUrl: `/img/${overrides.id}.png`,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeHotspot(overrides: Partial<PrototypeHotspotDto> & { id: string; screenId: string }): PrototypeHotspotDto {
  return {
    studyId: 'study-1',
    figmaNodeId: overrides.id,
    label: overrides.id,
    xPct: 10,
    yPct: 10,
    wPct: 40,
    hPct: 10,
    zIndex: 0,
    triggerType: 'on_click',
    triggerConfig: {},
    actionType: 'navigate',
    actionPayload: {},
    targetScreenId: null,
    transitionType: 'instant',
    overlayPosition: 'center',
    ...overrides,
  };
}

describe('Prototype Unified Runtime Engine', () => {
  it('handles interactive component CHANGE_TO (click email field -> filled text variant -> toggle back)', () => {
    const login = makeScreen({ id: 'scr-login', figmaNodeId: '1:1' });
    const varEmpty = makeScreen({ id: 'var-empty', figmaNodeId: '10:1', screenKind: 'variant', width: 320, height: 48 });
    const varFilled = makeScreen({ id: 'var-filled', figmaNodeId: '10:2', screenKind: 'variant', width: 320, height: 48 });

    const lookups = buildScreenLookups([login, varEmpty, varFilled]);
    const state0 = createInitialRuntimeState(login.id, {}, lookups.screensById);

    const clickEmail = makeHotspot({
      id: 'hs-email',
      screenId: login.id,
      actionType: 'change_to',
      actionPayload: {
        instanceNodeId: '50:10',
        targetVariantFigmaNodeId: '10:2',
        targetVariantScreenId: varFilled.id,
      },
    });

    const step1 = executeHotspotInRuntime(state0, clickEmail, {
      ...lookups,
      sourceScreenId: login.id,
    });
    assert.equal(step1.nextState.activeVariants['scr-login::50:10'], varFilled.id);
    assert.equal(step1.effects[0]?.type, 'variant_changed');

    // Clicking inside the filled variant (instanceNodeId injected by slot) swaps back to empty
    const clearEmail = makeHotspot({
      id: 'hs-clear',
      screenId: varFilled.id,
      actionType: 'change_to',
      actionPayload: {
        targetVariantFigmaNodeId: '10:1',
        targetVariantScreenId: varEmpty.id,
      },
    });
    const step2 = executeHotspotInRuntime(step1.nextState, clearEmail, {
      ...lookups,
      sourceScreenId: login.id,
      overrideInstanceNodeId: '50:10',
    });
    assert.equal(step2.nextState.activeVariants['scr-login::50:10'], varEmpty.id);
  });

  it('executes SET_VARIABLE + CONDITIONAL branching and multi-action chains', () => {
    const form = makeScreen({ id: 'scr-form', figmaNodeId: '1:1' });
    const home = makeScreen({ id: 'scr-home', figmaNodeId: '1:2' });
    const errModal = makeScreen({ id: 'scr-err', figmaNodeId: '1:3' });
    const lookups = buildScreenLookups([form, home, errModal]);

    let state = createInitialRuntimeState(
      form.id,
      { 'var:email': '', 'var:ready': false },
      lookups.screensById,
    );

    const submitHs = makeHotspot({
      id: 'hs-submit',
      screenId: form.id,
      actionType: 'conditional',
      actionPayload: {
        conditionalBlocks: [
          {
            condition: {
              kind: 'expr',
              op: 'EQUALS',
              args: [
                { kind: 'alias', variableId: 'var:ready' },
                { kind: 'literal', value: true },
              ],
            },
            actions: [{ type: 'navigate', targetScreenId: home.id }],
          },
          {
            condition: null,
            actions: [{ type: 'overlay', targetScreenId: errModal.id, overlayPosition: 'center' }],
          },
        ],
      },
    });

    // Before filling email -> hits else branch (opens Error overlay)
    const beforeFill = executeHotspotInRuntime(state, submitHs, { ...lookups, sourceScreenId: form.id });
    assert.equal(beforeFill.nextState.overlayStack.length, 1);
    assert.equal(beforeFill.nextState.overlayStack[0].screenId, errModal.id);

    // Click email field -> multi-action sets email string & ready=true & closes overlay
    const fillHs = makeHotspot({
      id: 'hs-fill',
      screenId: form.id,
      actionType: 'multi_action',
      actionPayload: {
        actions: [
          { type: 'set_variable', variableId: 'var:email', variableValue: { kind: 'literal', value: 'ani@utest.id' } },
          { type: 'set_variable', variableId: 'var:ready', variableValue: { kind: 'literal', value: true } },
          { type: 'close_overlay' },
        ],
      },
    });
    const filled = executeHotspotInRuntime(beforeFill.nextState, fillHs, { ...lookups, sourceScreenId: form.id });
    assert.equal(filled.nextState.variables['var:email'], 'ani@utest.id');
    assert.equal(filled.nextState.overlayStack.length, 0);

    // Now Submit hits if-branch -> navigates to Home!
    const afterFill = executeHotspotInRuntime(filled.nextState, submitHs, { ...lookups, sourceScreenId: form.id });
    assert.equal(afterFill.nextState.currentScreenId, home.id);
  });

  it('supports overlay stack, SWAP overlay, transient hover revert, and Stateful SECTION memory', () => {
    const s1 = makeScreen({ id: 's1', figmaNodeId: '1:1' });
    const secA = makeScreen({ id: 'sec-a', figmaNodeId: '2:1', screenMeta: { sectionFigmaNodeId: 'sec:1' } });
    const secB = makeScreen({ id: 'sec-b', figmaNodeId: '2:2', screenMeta: { sectionFigmaNodeId: 'sec:1' } });
    const ov1 = makeScreen({ id: 'ov1', figmaNodeId: '3:1' });
    const ov2 = makeScreen({ id: 'ov2', figmaNodeId: '3:2' });
    const lookups = buildScreenLookups([s1, secA, secB, ov1, ov2]);

    let state = createInitialRuntimeState(s1.id, {}, lookups.screensById);

    // Hover opens transient overlay ov1
    const hoverHs = makeHotspot({
      id: 'hs-hover',
      screenId: s1.id,
      triggerType: 'on_hover',
      actionType: 'overlay',
      targetScreenId: ov1.id,
      overlayPosition: 'manual',
      actionPayload: { overlayRelativeX: 25, overlayRelativeY: 30 },
    });
    state = executeHotspotInRuntime(state, hoverHs, {
      ...lookups,
      sourceScreenId: s1.id,
      transientKind: 'hover',
    }).nextState;
    assert.equal(state.overlayStack.length, 1);
    assert.equal(state.overlayStack[0].position, 'manual');

    // Leaving hover reverts transient overlay cleanly
    state = revertTransientState(state, hoverHs.id, null);
    assert.equal(state.overlayStack.length, 0);

    // Open ov1, then SWAP to ov2 (stack length stays 1, top becomes ov2)
    state = executeHotspotInRuntime(
      state,
      makeHotspot({ id: 'hs-ov1', screenId: s1.id, actionType: 'overlay', targetScreenId: ov1.id }),
      { ...lookups, sourceScreenId: s1.id },
    ).nextState;
    state = executeHotspotInRuntime(
      state,
      makeHotspot({ id: 'hs-swap', screenId: ov1.id, actionType: 'swap_overlay', targetScreenId: ov2.id }),
      { ...lookups, sourceScreenId: ov1.id },
    ).nextState;
    assert.equal(state.overlayStack.length, 1);
    assert.equal(state.overlayStack[0].screenId, ov2.id);

    // Visit secB inside section sec:1, go back to s1, then navigate to section sec:1 -> remembers secB!
    state = executeHotspotInRuntime(
      state,
      makeHotspot({ id: 'hs-go-b', screenId: s1.id, actionType: 'navigate', targetScreenId: secB.id }),
      { ...lookups, sourceScreenId: s1.id },
    ).nextState;
    assert.equal(state.sectionLastScreen['sec:1'], secB.id);

    state = executeHotspotInRuntime(
      state,
      makeHotspot({ id: 'hs-back', screenId: secB.id, actionType: 'back' }),
      { ...lookups, sourceScreenId: secB.id },
    ).nextState;
    assert.equal(state.currentScreenId, s1.id);

    state = executeHotspotInRuntime(
      state,
      makeHotspot({
        id: 'hs-sec',
        screenId: s1.id,
        actionType: 'navigate',
        targetScreenId: secA.id,
        actionPayload: { targetSectionFigmaNodeId: 'sec:1' },
      }),
      { ...lookups, sourceScreenId: s1.id },
    ).nextState;
    assert.equal(state.currentScreenId, secB.id);
  });

  it('executes role toggle (Aksi Mahasiswa -> role label + email alias) and SET_VARIABLE_MODE cleanly', () => {
    const login = makeScreen({ id: 's-login', name: 'Masuk' });
    const lookups = buildScreenLookups([login]);

    const variableModes = {
      'col:theme': {
        'mode:dark': { 'var:bg': 'rgba(24,24,27,1)', 'var:label': 'Mode Gelap' },
      },
    };

    let state = createInitialRuntimeState(
      login.id,
      {
        'VariableID:259:241': 'Dosen',
        'VariableID:176:874': 'dosen@univ.ac.id',
        'VariableID:176:875': 'Masukkan email',
        'var:label': 'Mode Terang',
      },
      lookups.screensById,
    );

    // 1. Click "Aksi · Mahasiswa" -> updates display label & demo email variable
    const mhsBtn = makeHotspot({
      id: 'hs-mhs',
      screenId: login.id,
      actionType: 'multi_action',
      actionPayload: {
        actions: [
          {
            type: 'set_variable',
            variableId: 'VariableID:259:241',
            variableValue: { kind: 'literal', value: 'Mahasiswa' },
          },
          {
            type: 'set_variable',
            variableId: 'VariableID:176:874',
            variableValue: { kind: 'literal', value: 'mahasiswa@univ.ac.id' },
          },
        ],
      },
    });
    state = executeHotspotInRuntime(state, mhsBtn, { ...lookups, sourceScreenId: login.id }).nextState;
    assert.equal(state.variables['VariableID:259:241'], 'Mahasiswa');
    assert.equal(state.variables['VariableID:176:874'], 'mahasiswa@univ.ac.id');

    // 2. Click "Input · Email" -> copies demo email alias into email field variable
    const emailInput = makeHotspot({
      id: 'hs-email',
      screenId: login.id,
      actionType: 'set_variable',
      actionPayload: {
        variableId: 'VariableID:176:875',
        variableValue: { kind: 'alias', variableId: 'VariableID:176:874' },
      },
    });
    state = executeHotspotInRuntime(state, emailInput, { ...lookups, sourceScreenId: login.id }).nextState;
    assert.equal(state.variables['VariableID:176:875'], 'mahasiswa@univ.ac.id');

    // 3. Trigger SET_VARIABLE_MODE -> applies all variables for that mode
    const modeBtn = makeHotspot({
      id: 'hs-mode',
      screenId: login.id,
      actionType: 'set_variable_mode',
      actionPayload: { variableCollectionId: 'col:theme', variableModeId: 'mode:dark' },
    });
    state = executeHotspotInRuntime(state, modeBtn, {
      ...lookups,
      sourceScreenId: login.id,
      variableModes,
    }).nextState;
    assert.equal(state.variables['var:label'], 'Mode Gelap');
    assert.equal(state.variables['var:bg'], 'rgba(24,24,27,1)');
  });

  it('keeps tall scrollable prototypes scrollable inside max-h flex containers (even when screenMeta.viewportHeight is absent)', () => {
    const tallMobile = makeScreen({
      id: 's-mhs-beranda',
      name: '[Mahasiswa] 01 - Beranda',
      width: 390,
      height: 2499,
      scrollDirection: 'vertical',
      screenMeta: {},
    });
    const tallUnmarked = makeScreen({
      id: 's-tall-none',
      name: 'Tall Landing',
      width: 390,
      height: 2100,
      scrollDirection: 'none',
      screenMeta: {},
    });
    const normalScreen = makeScreen({
      id: 's-normal',
      name: 'Normal Mobile',
      width: 390,
      height: 844,
      scrollDirection: 'none',
      screenMeta: {},
    });

    assert.equal(getEffectiveScrollDirection(tallMobile), 'vertical');
    assert.equal(getEffectiveScrollDirection(tallUnmarked), 'vertical');
    assert.equal(getEffectiveScrollDirection(normalScreen), 'none');

    const lookups = buildScreenLookups([tallMobile]);
    const runtime = createInitialRuntimeState(tallMobile.id, {}, lookups.screensById);
    const html = renderToStaticMarkup(
      React.createElement(PrototypeInteractiveStage, {
        screen: tallMobile,
        runtime,
        screensById: lookups.screensById,
        hotspotsByScreen: new Map(),
        interactiveEnabled: true,
        mode: 'player',
        scrollContainerClassName: 'max-h-[min(82dvh,780px)] overflow-hidden',
        onTriggerHotspot: () => {},
        onRevertTransient: () => {},
      }),
    );

    // Outer container MUST be flex-col so max-h constrains inner scroll viewport without h-full collapsing to auto
    assert.ok(html.includes('relative flex flex-col bg-white max-h-[min(82dvh,780px)]'));
    // Inner #utest-proto-stage MUST have flex-auto min-h-0 overflow-y-auto
    assert.ok(html.includes('id="utest-proto-stage"'));
    assert.ok(html.includes('flex-auto min-h-0 min-w-0 overscroll-contain overflow-y-auto overflow-x-hidden'));
  });
});
