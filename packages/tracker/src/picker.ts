import {
  normalizeRouteUrl,
  type CheckpointType,
  type MissionCheckpoint,
  type MissionSuccessType,
  type PickerPurpose,
  type PickerRichPayload,
} from '@utest/shared';
import { nativeAddListener, nativeFetch, nativeRemoveListener } from './modules/native-dom.js';
import { generateStableSelector } from './modules/selector-gen.js';
import { ICONS } from './ui/icons.js';
import { TopLayerHostManager } from './ui/top-layer.js';

interface RecordedStep {
  id: string;
  kind: 'url' | 'click' | 'input' | 'pin_visible';
  label: string;
  routeUrl: string;
  selector: string;
  text: string;
  inputValue: string;
  matchType: CheckpointType;
  included: boolean;
  required: boolean;
  checkInputValue: boolean;
}

interface FlowRecState {
  phase: 'ready' | 'recording' | 'confirm';
  startUrl: string;
  visitedUrls: string[];
  steps: RecordedStep[];
  finalStepId: string | null;
  checkpointOrder: 'any' | 'strict';
  customFinalMode: 'step' | 'current_url' | 'custom_element';
  customSelector: string;
  customText: string;
}

const CLICK_RESOLVE_SELECTOR =
  'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], label, summary, input[type="submit"], input[type="button"]';

(() => {
  const scriptEl = document.currentScript as HTMLScriptElement | null;
  const apiOrigin = scriptEl?.getAttribute('data-api-origin') || '';
  const pickerToken = sessionStorage.getItem('__utest_picker_token') || '';
  const purpose = (sessionStorage.getItem('__utest_picker_purpose') ||
    'success_target') as PickerPurpose;

  if (!apiOrigin || !pickerToken) return;
  if (document.getElementById('utest-picker-root')) return;

  const URLS_KEY = '__utest_picker_urls';
  const FLOW_KEY = '__utest_flow_rec';
  const DOCK_KEY = '__utest_picker_dock';
  const POS_KEY = '__utest_picker_pos';

  const getCurrentRoute = (): string =>
    normalizeRouteUrl(window.location.pathname + window.location.hash);

  const host = document.createElement('div');
  host.id = 'utest-picker-root';
  const shadow = host.attachShadow({ mode: 'open' });

  const css = `
    * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid #FFFFFF;
      outline-offset: 2px;
    }
    .shell {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      max-width: calc(100vw - 16px);
      z-index: 2;
      pointer-events: none;
    }
    .toolbar {
      pointer-events: auto;
      background: #18181B;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 10px;
      padding: 7px 10px;
      display: flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 10px 28px rgba(0,0,0,0.32);
      font-size: 12px;
      max-width: calc(100vw - 16px);
      flex-wrap: wrap;
    }
    .drag-handle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #A1A1AA;
      cursor: grab;
      padding: 3px 2px;
      border-radius: 4px;
      user-select: none;
      touch-action: none;
    }
    .drag-handle:hover { color: #FAFAFA; background: #27272A; }
    .drag-handle:active { cursor: grabbing; }
    .btn {
      background: #27272A;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .btn:hover { background: #3F3F46; }
    .btn.active { background: #FFFFFF; color: #18181B; border-color: #FFFFFF; }
    .btn.primary { background: #10B981; color: #FFFFFF; border-color: #10B981; }
    .btn.primary:hover { background: #059669; }
    .btn.record { background: #E11D48; color: #FFFFFF; border-color: #E11D48; }
    .btn.icon-only { padding: 5px 7px; }
    .sel-preview {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      background: #09090B;
      color: #E4E4E7;
      padding: 4px 8px;
      border-radius: 6px;
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .q-badge {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .q-badge.ok { background: #064E3B; color: #6EE7B7; }
    .q-badge.warn { background: #78350F; color: #FDE68A; }
    .q-badge.rec { background: #881337; color: #FECDD3; }

    .flow-panel {
      pointer-events: auto;
      width: min(680px, calc(100vw - 16px));
      background: #18181B;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 10px;
      box-shadow: 0 12px 32px rgba(0,0,0,0.38);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;
    }
    .flow-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding-bottom: 6px;
      border-bottom: 1px solid #27272A;
    }
    .flow-head-left {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .flow-list {
      max-height: 46vh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-right: 2px;
    }
    .flow-row {
      display: grid;
      grid-template-columns: auto 1fr auto auto auto;
      align-items: center;
      gap: 6px;
      background: #09090B;
      border: 1px solid #27272A;
      border-radius: 7px;
      padding: 6px 8px;
    }
    .flow-row.is-final {
      border-color: #10B981;
      background: rgba(16, 185, 129, 0.08);
    }
    .flow-check {
      accent-color: #10B981;
      width: 14px;
      height: 14px;
      cursor: pointer;
    }
    .flow-label-input {
      min-width: 120px;
      background: #18181B;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 5px;
      padding: 4px 7px;
      font-size: 11.5px;
    }
    .flow-select {
      background: #18181B;
      color: #E4E4E7;
      border: 1px solid #3F3F46;
      border-radius: 5px;
      padding: 4px 6px;
      font-size: 11px;
      cursor: pointer;
    }
    .flow-target-btn {
      background: #27272A;
      color: #D4D4D8;
      border: 1px solid #3F3F46;
      border-radius: 5px;
      padding: 4px 7px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .flow-target-btn.active {
      background: #10B981;
      color: #FFFFFF;
      border-color: #10B981;
    }
    .flow-del-btn {
      background: transparent;
      color: #A1A1AA;
      border: none;
      padding: 4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      border-radius: 4px;
    }
    .flow-del-btn:hover { color: #FB7185; background: #27272A; }
    .flow-foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-top: 6px;
      border-top: 1px solid #27272A;
      font-size: 11px;
      color: #A1A1AA;
    }
    .flow-empty {
      text-align: center;
      padding: 14px 8px;
      color: #A1A1AA;
      font-size: 11.5px;
      background: #09090B;
      border: 1px dashed #3F3F46;
      border-radius: 7px;
    }

    .highlight {
      position: fixed;
      border: 2px solid #10B981;
      background: rgba(16, 185, 129, 0.12);
      box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.95), 0 0 0 4px rgba(24, 24, 27, 0.4);
      border-radius: 4px;
      pointer-events: none;
      display: none;
      z-index: 1;
    }
    .highlight-tag {
      position: absolute;
      left: 0;
      top: -22px;
      background: #18181B;
      color: #6EE7B7;
      border: 1px solid #10B981;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 4px;
      white-space: nowrap;
      max-width: 280px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .flow-panel.is-hidden, .highlight.is-hidden { display: none; }
    .flow-target-val { color: #FAFAFA; }
    .flow-status-ok { color: #6EE7B7; }
  `;
  let shellDynamicSheet: CSSStyleSheet | null = null;
  let hlDynamicSheet: CSSStyleSheet | null = null;
  if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet !== 'undefined') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shellDynamicSheet = new CSSStyleSheet();
    hlDynamicSheet = new CSSStyleSheet();
    shadow.adoptedStyleSheets = [sheet, shellDynamicSheet, hlDynamicSheet];
  } else {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.appendChild(style);
  }

  const highlight = document.createElement('div');
  highlight.className = 'highlight is-hidden';
  const highlightTag = document.createElement('div');
  highlightTag.className = 'highlight-tag';
  highlight.appendChild(highlightTag);
  shadow.appendChild(highlight);

  const shell = document.createElement('div');
  shell.className = 'shell';
  shadow.appendChild(shell);

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  const flowPanel = document.createElement('div');
  flowPanel.className = 'flow-panel is-hidden';
  shell.appendChild(toolbar);
  shell.appendChild(flowPanel);

  const hideHighlight = () => {
    highlight.classList.add('is-hidden');
    if (hlDynamicSheet) {
      hlDynamicSheet.replaceSync('');
    } else {
      highlight.style.display = 'none';
    }
  };

  const setHighlightRect = (rect: DOMRect) => {
    highlight.classList.remove('is-hidden');
    const tagTop = rect.top < 28 ? `${rect.height + 4}px` : '-22px';
    if (hlDynamicSheet) {
      hlDynamicSheet.replaceSync(
        `.highlight { display: block; top: ${rect.top}px; left: ${rect.left}px; width: ${rect.width}px; height: ${rect.height}px; } .highlight-tag { top: ${tagTop}; }`,
      );
    } else {
      highlight.style.display = 'block';
      highlight.style.top = `${rect.top}px`;
      highlight.style.left = `${rect.left}px`;
      highlight.style.width = `${rect.width}px`;
      highlight.style.height = `${rect.height}px`;
      highlightTag.style.top = tagTop;
    }
  };

  const setFlowPanelVisible = (visible: boolean) => {
    flowPanel.classList.toggle('is-hidden', !visible);
    if (!shellDynamicSheet) {
      flowPanel.style.display = visible ? 'flex' : 'none';
    }
  };

  const topLayer = new TopLayerHostManager(host);
  topLayer.mount();

  let dockPos: 'top' | 'bottom' =
    sessionStorage.getItem(DOCK_KEY) === 'bottom' ? 'bottom' : 'top';
  let dragPos: { x: number; y: number } | null = (() => {
    try {
      const raw = sessionStorage.getItem(POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof p.x === 'number' && typeof p.y === 'number') {
        return { x: p.x, y: p.y };
      }
    } catch {
      // ignore
    }
    return null;
  })();

  const applyShellPosition = () => {
    const isBottomLayout =
      dockPos === 'bottom' || (dragPos !== null && dragPos.y > window.innerHeight * 0.55);

    if (isBottomLayout) {
      if (shell.firstChild !== flowPanel) {
        shell.appendChild(flowPanel);
        shell.appendChild(toolbar);
      }
    } else {
      if (shell.firstChild !== toolbar) {
        shell.appendChild(toolbar);
        shell.appendChild(flowPanel);
      }
    }

    if (dragPos) {
      const rect = shell.getBoundingClientRect();
      const w = rect.width || 320;
      const h = rect.height || 44;
      const clampedX = Math.max(8, Math.min(window.innerWidth - w - 8, dragPos.x));
      const clampedY = Math.max(8, Math.min(window.innerHeight - h - 8, dragPos.y));
      dragPos = { x: clampedX, y: clampedY };
      if (shellDynamicSheet) {
        shellDynamicSheet.replaceSync(
          `.shell { left: ${clampedX}px; top: ${clampedY}px; bottom: auto; transform: none; }`,
        );
      } else {
        shell.style.left = `${clampedX}px`;
        shell.style.top = `${clampedY}px`;
        shell.style.bottom = 'auto';
        shell.style.transform = 'none';
      }
    } else if (dockPos === 'bottom') {
      if (shellDynamicSheet) {
        shellDynamicSheet.replaceSync(
          `.shell { left: 50%; top: auto; bottom: 12px; transform: translateX(-50%); }`,
        );
      } else {
        shell.style.left = '50%';
        shell.style.top = 'auto';
        shell.style.bottom = '12px';
        shell.style.transform = 'translateX(-50%)';
      }
    } else {
      if (shellDynamicSheet) {
        shellDynamicSheet.replaceSync(
          `.shell { left: 50%; top: 12px; bottom: auto; transform: translateX(-50%); }`,
        );
      } else {
        shell.style.left = '50%';
        shell.style.top = '12px';
        shell.style.bottom = 'auto';
        shell.style.transform = 'translateX(-50%)';
      }
    }
  };

  const countMatches = (selector: string): number => {
    try {
      return document.querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  };

  const cleanupStorage = () => {
    sessionStorage.removeItem('__utest_picker_token');
    sessionStorage.removeItem('__utest_picker_study_id');
    sessionStorage.removeItem('__utest_picker_purpose');
    sessionStorage.removeItem(URLS_KEY);
    sessionStorage.removeItem(FLOW_KEY);
  };

  const loadUrls = (): string[] => {
    try {
      const raw = sessionStorage.getItem(URLS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };
  const saveUrls = (urls: string[]) => {
    sessionStorage.setItem(URLS_KEY, JSON.stringify(urls));
  };

  const loadFlow = (): FlowRecState => {
    try {
      const raw = sessionStorage.getItem(FLOW_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FlowRecState>;
        return {
          phase: parsed.phase || 'ready',
          startUrl: parsed.startUrl || getCurrentRoute(),
          visitedUrls: Array.isArray(parsed.visitedUrls) ? parsed.visitedUrls : [],
          steps: Array.isArray(parsed.steps) ? parsed.steps : [],
          finalStepId: parsed.finalStepId ?? null,
          checkpointOrder: parsed.checkpointOrder === 'strict' ? 'strict' : 'any',
          customFinalMode: parsed.customFinalMode || 'step',
          customSelector: parsed.customSelector || '',
          customText: parsed.customText || '',
        };
      }
    } catch {
      // ignore
    }
    return {
      phase: 'ready',
      startUrl: getCurrentRoute(),
      visitedUrls: [],
      steps: [],
      finalStepId: null,
      checkpointOrder: 'any',
      customFinalMode: 'step',
      customSelector: '',
      customText: '',
    };
  };
  const saveFlow = (s: FlowRecState) => {
    sessionStorage.setItem(FLOW_KEY, JSON.stringify(s));
  };

  let pickMode = purpose !== 'start_url' && purpose !== 'allowed_urls' && purpose !== 'record_flow';
  let pinPickMode = false;
  let selectedEl: Element | null = null;
  let pickedSelector = '';
  let pickedText = '';
  let useTextMode = false;
  let multiSelectors: string[] = [];
  let multiUrls: string[] = loadUrls();
  let flowState: FlowRecState = loadFlow();
  let statusMessage = '';
  let lastClickSig = { sig: '', at: 0 };
  let inputDebounceTimer: number | null = null;
  let routePollTimer: number | null = null;

  const isPickingActive = () => pickMode || pinPickMode;

  const origPush = window.history.pushState;
  const origReplace = window.history.replaceState;

  const getLastRecordedUrl = (): string => {
    for (let i = flowState.steps.length - 1; i >= 0; i -= 1) {
      if (flowState.steps[i].kind === 'url') {
        return flowState.steps[i].routeUrl;
      }
    }
    return flowState.startUrl;
  };

  const addUrlStepIfNeeded = (cur: string) => {
    if (!flowState.visitedUrls.includes(cur)) {
      flowState.visitedUrls.push(cur);
    }
    if (cur !== getLastRecordedUrl()) {
      flowState.steps.push({
        id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'url',
        label: `Buka ${cur}`,
        routeUrl: cur,
        selector: '',
        text: '',
        inputValue: '',
        matchType: 'url_contains',
        included: true,
        required: true,
        checkInputValue: false,
      });
    }
    saveFlow(flowState);
    renderToolbar();
  };

  const recordCurrentUrlIfNeeded = () => {
    if (purpose !== 'record_flow' || flowState.phase !== 'recording') return;
    const cur = getCurrentRoute();
    const needsVisit = !flowState.visitedUrls.includes(cur);
    const needsStep = cur !== getLastRecordedUrl();
    if (needsVisit || needsStep) {
      addUrlStepIfNeeded(cur);
    }
  };

  const onHistoryChange = () => {
    recordCurrentUrlIfNeeded();
  };

  if (purpose === 'record_flow') {
    window.history.pushState = function (...args) {
      const r = origPush.apply(this, args);
      onHistoryChange();
      return r;
    };
    window.history.replaceState = function (...args) {
      const r = origReplace.apply(this, args);
      onHistoryChange();
      return r;
    };
    nativeAddListener(window, 'popstate', onHistoryChange);
    nativeAddListener(window, 'hashchange', onHistoryChange);
    routePollTimer = window.setInterval(recordCurrentUrlIfNeeded, 400);
    recordCurrentUrlIfNeeded();
  }

  // Prevent target-app focus stealing when clicking buttons inside toolbar/flowPanel
  const preventButtonFocusSteal = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement | null;
    if (!t) return;
    if (t.closest('input, select, textarea')) return;
    if (t.closest('button')) {
      ev.preventDefault();
    }
  };
  toolbar.addEventListener('mousedown', preventButtonFocusSteal);
  flowPanel.addEventListener('mousedown', preventButtonFocusSteal);

  const getCleanElementLabel = (el: Element): string => {
    const raw =
      el.getAttribute('aria-label') ||
      (el as HTMLElement).innerText ||
      el.textContent ||
      (el as HTMLInputElement).value ||
      '';
    return raw.replace(/\s+/g, ' ').trim();
  };

  const getInputFieldLabel = (el: Element): string => {
    const inp = el as HTMLInputElement;
    const id = inp.id;
    let labelText = '';
    if (id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (lbl) labelText = (lbl.textContent || '').trim();
      } catch {
        // ignore
      }
    }
    return (
      labelText ||
      inp.getAttribute('aria-label') ||
      inp.placeholder ||
      inp.name ||
      id ||
      'kolom'
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
  };

  const upsertInputStep = (el: Element) => {
    if (purpose !== 'record_flow' || flowState.phase !== 'recording') return;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
      return;
    }
    if (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'button' || el.type === 'hidden')) {
      return;
    }
    const selector = generateStableSelector(el);
    const isSecret = el instanceof HTMLInputElement && el.type === 'password';
    let val = '';
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      if (!el.checked) return;
      val = el.value || 'checked';
    } else {
      val = isSecret ? '' : (el.value || '').trim().slice(0, 120);
      if (!isSecret && !val) return;
    }

    const fieldLabel = getInputFieldLabel(el);
    const existing = [...flowState.steps]
      .reverse()
      .find((s) => s.kind === 'input' && s.selector === selector);

    if (existing) {
      existing.inputValue = val;
      existing.label = `Isi ${fieldLabel}`;
    } else {
      flowState.steps.push({
        id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'input',
        label: `Isi ${fieldLabel}`,
        routeUrl: getCurrentRoute(),
        selector,
        text: fieldLabel,
        inputValue: val,
        matchType: 'input_filled',
        included: true,
        required: true,
        checkInputValue: false,
      });
    }
    saveFlow(flowState);
    renderToolbar();
  };

  const onInputCapture = (ev: Event) => {
    if (purpose !== 'record_flow' || flowState.phase !== 'recording') return;
    const path = ev.composedPath?.() ?? [];
    if (path.includes(host)) return;
    const target = ev.target as Element | null;
    if (!target) return;
    if (ev.type === 'change') {
      if (inputDebounceTimer !== null) {
        window.clearTimeout(inputDebounceTimer);
        inputDebounceTimer = null;
      }
      upsertInputStep(target);
      return;
    }
    if (inputDebounceTimer !== null) window.clearTimeout(inputDebounceTimer);
    inputDebounceTimer = window.setTimeout(() => {
      inputDebounceTimer = null;
      upsertInputStep(target);
    }, 350);
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!isPickingActive()) return;
    const path = e.composedPath?.() ?? [];
    if (path.includes(host)) {
      hideHighlight();
      return;
    }
    const target = e.target as Element | null;
    if (!target || target === host || host.contains(target)) {
      hideHighlight();
      return;
    }
    const rect = target.getBoundingClientRect();
    setHighlightRect(rect);

    const shortText = getCleanElementLabel(target).slice(0, 28);
    const tagName = target.tagName.toLowerCase();
    highlightTag.textContent = shortText ? `<${tagName}> ${shortText}` : `<${tagName}>`;
  };

  const interceptPointerBeforeApp = (e: Event) => {
    if (!isPickingActive()) return;
    const path = e.composedPath?.() ?? [];
    if (path.includes(host)) return;
    if (e.type === 'mousedown') {
      e.preventDefault();
    }
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  const onClick = (e: MouseEvent) => {
    const path = e.composedPath?.() ?? [];
    if (path.includes(host)) return;

    const target = e.target as Element | null;
    if (!target || target === host || host.contains(target)) return;

    // Recording phase auto-capture (when not manually pinning an element)
    if (purpose === 'record_flow' && flowState.phase === 'recording' && !pinPickMode) {
      if (
        target instanceof HTMLInputElement &&
        target.type !== 'submit' &&
        target.type !== 'button' &&
        target.type !== 'checkbox' &&
        target.type !== 'radio'
      ) {
        return;
      }
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        return;
      }

      const resolved = target.closest(CLICK_RESOLVE_SELECTOR) || target;
      const selector = generateStableSelector(resolved);
      const cleanText = getCleanElementLabel(resolved);
      const useText = cleanText.length >= 2 && cleanText.length <= 45;
      const sig = `${selector}|${cleanText}`;
      const now = Date.now();

      if (sig !== lastClickSig.sig || now - lastClickSig.at > 800) {
        lastClickSig = { sig, at: now };
        flowState.steps.push({
          id: `step_${now}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'click',
          label: useText ? `Klik "${cleanText}"` : `Klik ${resolved.tagName.toLowerCase()}`,
          routeUrl: getCurrentRoute(),
          selector,
          text: cleanText.slice(0, 80),
          inputValue: '',
          matchType: useText ? 'click_text' : 'element_click',
          included: true,
          required: true,
          checkInputValue: false,
        });
        saveFlow(flowState);
        renderToolbar();
      }
      setTimeout(recordCurrentUrlIfNeeded, 80);
      return;
    }

    if (!isPickingActive()) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    selectedEl = target;
    pickedSelector = generateStableSelector(target);
    pickedText = getCleanElementLabel(target).slice(0, 120);
    useTextMode = false;
    statusMessage = '';

    if (purpose === 'record_flow' && flowState.phase === 'recording' && pinPickMode) {
      const useText = pickedText.length >= 2 && pickedText.length <= 60;
      flowState.steps.push({
        id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'pin_visible',
        label: useText ? `Tampil "${pickedText.slice(0, 32)}"` : `Elemen ${target.tagName.toLowerCase()} tampil`,
        routeUrl: getCurrentRoute(),
        selector: pickedSelector,
        text: pickedText.slice(0, 80),
        inputValue: '',
        matchType: useText ? 'text_visible' : 'element_visible',
        included: true,
        required: true,
        checkInputValue: false,
      });
      pinPickMode = false;
      hideHighlight();
      saveFlow(flowState);
    } else if (purpose === 'record_flow' && flowState.phase === 'confirm') {
      flowState.customFinalMode = 'custom_element';
      flowState.customSelector = pickedSelector;
      flowState.customText = pickedText;
      flowState.finalStepId = null;
      pickMode = false;
      hideHighlight();
      saveFlow(flowState);
    } else if (purpose === 'guardrail_selector') {
      if (!multiSelectors.includes(pickedSelector)) {
        multiSelectors = [...multiSelectors, pickedSelector];
      }
    }

    renderToolbar();
  };

  const onResize = () => {
    if (dragPos) applyShellPosition();
  };

  const closePicker = () => {
    cleanupStorage();
    if (inputDebounceTimer !== null) {
      window.clearTimeout(inputDebounceTimer);
      inputDebounceTimer = null;
    }
    if (routePollTimer !== null) {
      window.clearInterval(routePollTimer);
      routePollTimer = null;
    }
    if (purpose === 'record_flow') {
      window.history.pushState = origPush;
      window.history.replaceState = origReplace;
      nativeRemoveListener(window, 'popstate', onHistoryChange);
      nativeRemoveListener(window, 'hashchange', onHistoryChange);
    }
    nativeRemoveListener(window, 'mousemove', onMouseMove as EventListener, true);
    nativeRemoveListener(window, 'pointerdown', interceptPointerBeforeApp, true);
    nativeRemoveListener(window, 'mousedown', interceptPointerBeforeApp, true);
    nativeRemoveListener(window, 'mouseup', interceptPointerBeforeApp, true);
    nativeRemoveListener(window, 'click', onClick as EventListener, true);
    nativeRemoveListener(window, 'input', onInputCapture, true);
    nativeRemoveListener(window, 'change', onInputCapture, true);
    nativeRemoveListener(window, 'resize', onResize);
    topLayer.destroy();
  };

  const sendSelection = async (
    payloadData: {
      selector: string;
      pageUrl: string;
      elementTag: string;
      elementText: string;
      payload?: PickerRichPayload;
    },
    autoCloseDelayMs = 900,
  ) => {
    try {
      const res = await nativeFetch(`${apiOrigin}/api/public/picker/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pickerToken,
          ...payloadData,
        }),
      });
      if (res.ok) {
        statusMessage = '✓ Terkirim ke UTest!';
        renderToolbar();
        if (autoCloseDelayMs > 0) {
          setTimeout(() => {
            cleanupStorage();
          }, autoCloseDelayMs);
        }
      } else {
        statusMessage = 'Gagal mengirim (token kedaluwarsa)';
        renderToolbar();
      }
    } catch {
      statusMessage = 'Gagal mengirim ke UTest';
      renderToolbar();
    }
  };

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const commonChromeHtml = () => `
    <button type="button" class="btn icon-only" id="btn-flip" title="Pindah atas/bawah">${
      dockPos === 'top' ? ICONS.arrowDown : ICONS.arrowUp
    }</button>
  `;

  const bindCommonChrome = () => {
    const handle = toolbar.querySelector<HTMLElement>('#picker-drag-handle');
    if (handle) {
      handle.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        const rect = shell.getBoundingClientRect();
        const offsetX = ev.clientX - rect.left;
        const offsetY = ev.clientY - rect.top;
        topLayer.setPaused(true);

        const onMove = (mEv: PointerEvent) => {
          const w = shell.getBoundingClientRect().width || rect.width;
          const h = shell.getBoundingClientRect().height || rect.height;
          dragPos = {
            x: Math.max(8, Math.min(window.innerWidth - w - 8, mEv.clientX - offsetX)),
            y: Math.max(8, Math.min(window.innerHeight - h - 8, mEv.clientY - offsetY)),
          };
          applyShellPosition();
        };

        const onUp = () => {
          topLayer.setPaused(false);
          if (dragPos) {
            sessionStorage.setItem(POS_KEY, JSON.stringify(dragPos));
          }
          nativeRemoveListener(window, 'pointermove', onMove as EventListener);
          nativeRemoveListener(window, 'pointerup', onUp);
          nativeRemoveListener(window, 'pointercancel', onUp);
        };

        nativeAddListener(window, 'pointermove', onMove as EventListener);
        nativeAddListener(window, 'pointerup', onUp);
        nativeAddListener(window, 'pointercancel', onUp);
      });
    }

    toolbar.querySelector('#btn-flip')?.addEventListener('click', () => {
      dockPos = dockPos === 'top' ? 'bottom' : 'top';
      dragPos = null;
      sessionStorage.setItem(DOCK_KEY, dockPos);
      sessionStorage.removeItem(POS_KEY);
      renderToolbar();
    });
  };

  const getStepTargetValue = (step: RecordedStep): string => {
    if (step.matchType === 'url_contains') return step.routeUrl;
    if (step.matchType === 'click_text' || step.matchType === 'text_visible') {
      return step.text || step.selector;
    }
    return step.selector || step.text;
  };

  const mapStepToSuccessType = (mt: CheckpointType): MissionSuccessType => {
    if (mt === 'url_contains') return 'url_contains';
    if (mt === 'click_text') return 'click_text';
    if (mt === 'element_click') return 'element_click';
    if (mt === 'text_visible') return 'text_visible';
    return 'element_visible';
  };

  function renderFlowConfirmPanel() {
    setFlowPanelVisible(true);
    const steps = flowState.steps;
    const finalStep =
      flowState.customFinalMode === 'step'
        ? steps.find((s) => s.id === flowState.finalStepId) || null
        : null;

    const includedCheckpoints = steps.filter(
      (s) => s.included && s.id !== finalStep?.id,
    );

    const finalDesc =
      flowState.customFinalMode === 'custom_element'
        ? flowState.customSelector || '(klik elemen di halaman)'
        : flowState.customFinalMode === 'current_url'
          ? getCurrentRoute()
          : finalStep
            ? finalStep.label
            : getCurrentRoute();

    const matchTypeOptions: { value: CheckpointType; label: string }[] = [
      { value: 'url_contains', label: 'URL' },
      { value: 'click_text', label: 'Klik Teks' },
      { value: 'element_click', label: 'Klik Elemen' },
      { value: 'input_filled', label: 'Kolom Terisi' },
      { value: 'element_visible', label: 'Elemen Muncul' },
      { value: 'text_visible', label: 'Teks Muncul' },
    ];

    flowPanel.innerHTML = `
      <div class="flow-head">
        <div class="flow-head-left">
          <span class="q-badge ok">Start: ${escapeHtml(flowState.startUrl)}</span>
          <select class="flow-select" id="flow-order-select" aria-label="Urutan checkpoint">
            <option value="any" ${flowState.checkpointOrder === 'any' ? 'selected' : ''}>Urutan Bebas</option>
            <option value="strict" ${flowState.checkpointOrder === 'strict' ? 'selected' : ''}>Urutan Ketat</option>
          </select>
        </div>
        <div class="flow-head-left">
          <button type="button" class="btn ${flowState.customFinalMode === 'current_url' ? 'active' : ''}" id="flow-final-url">Target: URL Ini</button>
          <button type="button" class="btn ${flowState.customFinalMode === 'custom_element' ? 'active' : ''}" id="flow-final-pick">${ICONS.crosshair} Pilih Target</button>
          <button type="button" class="btn" id="flow-resume-rec">${ICONS.recordDot} Rekam Lagi</button>
        </div>
      </div>

      <div class="flow-list">
        ${
          steps.length === 0
            ? `<div class="flow-empty">Belum ada langkah terekam. Klik "Rekam Lagi" atau pakai "Target: URL Ini" / "Pilih Target".</div>`
            : steps
                .map((s) => {
                  const isFinal = flowState.customFinalMode === 'step' && s.id === finalStep?.id;
                  return `
                    <div class="flow-row ${isFinal ? 'is-final' : ''}" data-step-id="${escapeHtml(s.id)}">
                      <input type="checkbox" class="flow-check" data-action="toggle-inc" ${
                        s.included && !isFinal ? 'checked' : ''
                      } ${isFinal ? 'disabled title="Langkah ini adalah Target Akhir"' : 'title="Jadikan Checkpoint Wajib"'} />
                      <input type="text" class="flow-label-input" data-action="edit-label" value="${escapeHtml(s.label)}" />
                      <select class="flow-select" data-action="edit-type">
                        ${matchTypeOptions
                          .map(
                            (opt) =>
                              `<option value="${opt.value}" ${
                                s.matchType === opt.value ? 'selected' : ''
                              }>${opt.label}</option>`,
                          )
                          .join('')}
                      </select>
                      <button type="button" class="flow-target-btn ${isFinal ? 'active' : ''}" data-action="set-final">
                        ${isFinal ? '✓ Akhir' : 'Akhir'}
                      </button>
                      <button type="button" class="flow-del-btn" data-action="del-step" title="Hapus langkah">${ICONS.trash}</button>
                    </div>
                  `;
                })
                .join('')
        }
      </div>

      <div class="flow-foot">
        <span>${Math.min(10, includedCheckpoints.length)} checkpoint wajib • Target: <strong class="flow-target-val">${escapeHtml(finalDesc)}</strong></span>
        ${statusMessage ? `<span class="flow-status-ok">${escapeHtml(statusMessage)}</span>` : ''}
      </div>
    `;

    flowPanel.querySelector<HTMLSelectElement>('#flow-order-select')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      flowState.checkpointOrder = val === 'strict' ? 'strict' : 'any';
      saveFlow(flowState);
      renderToolbar();
    });

    flowPanel.querySelector('#flow-final-url')?.addEventListener('click', () => {
      flowState.customFinalMode = 'current_url';
      flowState.finalStepId = null;
      pickMode = false;
      hideHighlight();
      saveFlow(flowState);
      renderToolbar();
    });

    flowPanel.querySelector('#flow-final-pick')?.addEventListener('click', () => {
      flowState.customFinalMode = 'custom_element';
      flowState.finalStepId = null;
      pickMode = true;
      saveFlow(flowState);
      renderToolbar();
    });

    flowPanel.querySelector('#flow-resume-rec')?.addEventListener('click', () => {
      flowState.phase = 'recording';
      pickMode = false;
      pinPickMode = false;
      hideHighlight();
      saveFlow(flowState);
      renderToolbar();
    });

    flowPanel.querySelectorAll<HTMLElement>('.flow-row').forEach((row) => {
      const sid = row.dataset.stepId || '';
      const step = flowState.steps.find((s) => s.id === sid);
      if (!step) return;

      row.querySelector<HTMLInputElement>('[data-action="toggle-inc"]')?.addEventListener('change', (e) => {
        step.included = (e.target as HTMLInputElement).checked;
        saveFlow(flowState);
        renderToolbar();
      });

      row.querySelector<HTMLInputElement>('[data-action="edit-label"]')?.addEventListener('input', (e) => {
        step.label = (e.target as HTMLInputElement).value;
        saveFlow(flowState);
      });

      row.querySelector<HTMLSelectElement>('[data-action="edit-type"]')?.addEventListener('change', (e) => {
        step.matchType = (e.target as HTMLSelectElement).value as CheckpointType;
        saveFlow(flowState);
      });

      row.querySelector<HTMLButtonElement>('[data-action="set-final"]')?.addEventListener('click', () => {
        flowState.customFinalMode = 'step';
        flowState.finalStepId = step.id;
        pickMode = false;
        hideHighlight();
        saveFlow(flowState);
        renderToolbar();
      });

      row.querySelector<HTMLButtonElement>('[data-action="del-step"]')?.addEventListener('click', () => {
        flowState.steps = flowState.steps.filter((s) => s.id !== sid);
        if (flowState.finalStepId === sid) {
          const last = flowState.steps[flowState.steps.length - 1];
          flowState.finalStepId = last ? last.id : null;
        }
        saveFlow(flowState);
        renderToolbar();
      });
    });
  }

  function renderToolbar() {
    setFlowPanelVisible(false);

    if (purpose === 'record_flow') {
      if (flowState.phase === 'ready') {
        toolbar.innerHTML = `
          <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
          <span class="sel-preview">Rekam Alur Task</span>
          <button type="button" class="btn record" id="rec-start">${ICONS.recordDot} Mulai Rekam</button>
          ${commonChromeHtml()}
          <button type="button" class="btn" id="btn-close">Tutup</button>
        `;
        bindCommonChrome();
        toolbar.querySelector('#rec-start')?.addEventListener('click', () => {
          const cur = getCurrentRoute();
          flowState = {
            phase: 'recording',
            startUrl: cur,
            visitedUrls: [cur],
            steps: [],
            finalStepId: null,
            checkpointOrder: 'any',
            customFinalMode: 'step',
            customSelector: '',
            customText: '',
          };
          saveFlow(flowState);
          pickMode = false;
          pinPickMode = false;
          renderToolbar();
        });
        toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
        applyShellPosition();
        return;
      }

      if (flowState.phase === 'recording') {
        const curRoute = getCurrentRoute();
        toolbar.innerHTML = `
          <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
          <span class="q-badge rec">${ICONS.recordDot} Merekam • ${flowState.steps.length} langkah</span>
          <span class="sel-preview">${escapeHtml(curRoute)}</span>
          <button type="button" class="btn ${pinPickMode ? 'active' : ''}" id="rec-pin">${ICONS.pin} ${
            pinPickMode ? 'Klik Elemen...' : '+ Tandai Elemen'
          }</button>
          <button type="button" class="btn primary" id="rec-stop">${ICONS.squareStop} Selesai & Atur</button>
          ${commonChromeHtml()}
          <button type="button" class="btn" id="btn-close">Batal</button>
        `;
        bindCommonChrome();
        toolbar.querySelector('#rec-pin')?.addEventListener('click', () => {
          pinPickMode = !pinPickMode;
          if (!pinPickMode) hideHighlight();
          renderToolbar();
        });
        toolbar.querySelector('#rec-stop')?.addEventListener('click', () => {
          recordCurrentUrlIfNeeded();
          pinPickMode = false;
          pickMode = false;
          hideHighlight();
          flowState.phase = 'confirm';

          if (
            flowState.customFinalMode === 'step' &&
            (!flowState.finalStepId || !flowState.steps.some((s) => s.id === flowState.finalStepId))
          ) {
            const lastStep = flowState.steps[flowState.steps.length - 1];
            flowState.finalStepId = lastStep ? lastStep.id : null;
          }

          let includedCount = 0;
          for (const s of flowState.steps) {
            if (s.id === flowState.finalStepId) continue;
            if (s.included && includedCount < 10) {
              includedCount += 1;
            } else if (includedCount >= 10) {
              s.included = false;
            }
          }

          saveFlow(flowState);
          renderToolbar();
        });
        toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
        applyShellPosition();
        return;
      }

      // confirm phase
      toolbar.innerHTML = `
        <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
        <span class="q-badge ok">Atur Alur (${flowState.steps.length} langkah)</span>
        <button type="button" class="btn primary" id="rec-send">Kirim Alur ke UTest</button>
        ${commonChromeHtml()}
        <button type="button" class="btn" id="btn-close">Tutup</button>
      `;
      bindCommonChrome();
      renderFlowConfirmPanel();

      toolbar.querySelector('#rec-send')?.addEventListener('click', () => {
        const finalStep =
          flowState.customFinalMode === 'step'
            ? flowState.steps.find((s) => s.id === flowState.finalStepId) || null
            : null;

        const checkpoints: MissionCheckpoint[] = flowState.steps
          .filter((s) => s.included && s.id !== finalStep?.id)
          .slice(0, 10)
          .map((s) => {
            const val = getStepTargetValue(s).slice(0, 500);
            const cp: MissionCheckpoint = {
              id: s.id,
              label: (s.label || 'Langkah').slice(0, 160),
              type: s.matchType,
              value: val || getCurrentRoute(),
              required: s.required !== false,
            };
            if (s.matchType === 'input_filled' && s.checkInputValue && s.inputValue) {
              cp.expectedText = s.inputValue.slice(0, 255);
            }
            return cp;
          });

        let successType: MissionSuccessType = 'url_contains';
        let successValue = getCurrentRoute();

        if (flowState.customFinalMode === 'custom_element' && flowState.customSelector) {
          successType = 'element_visible';
          successValue = flowState.customSelector;
        } else if (flowState.customFinalMode === 'current_url') {
          successType = 'url_contains';
          successValue = getCurrentRoute();
        } else if (finalStep) {
          successType = mapStepToSuccessType(finalStep.matchType);
          successValue = getStepTargetValue(finalStep) || getCurrentRoute();
        }

        void sendSelection({
          selector: successValue.slice(0, 255),
          pageUrl: getCurrentRoute(),
          elementTag: 'FLOW',
          elementText: '',
          payload: {
            mode: 'record_flow',
            recordedFlow: {
              startUrl: flowState.startUrl,
              successType,
              successValue,
              allowedUrlPatterns: flowState.visitedUrls,
              checkpoints,
              checkpointOrder: flowState.checkpointOrder,
            },
          },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      applyShellPosition();
      return;
    }

    if (purpose === 'start_url') {
      const curRoute = getCurrentRoute();
      toolbar.innerHTML = `
        <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
        <span class="sel-preview">${escapeHtml(statusMessage || curRoute)}</span>
        <button type="button" class="btn primary" id="btn-use-url">${ICONS.check} Pakai URL Ini</button>
        ${commonChromeHtml()}
        <button type="button" class="btn" id="btn-close">Tutup</button>
      `;
      bindCommonChrome();
      toolbar.querySelector('#btn-use-url')?.addEventListener('click', () => {
        const route = getCurrentRoute();
        void sendSelection({
          selector: route,
          pageUrl: route,
          elementTag: 'URL',
          elementText: document.title,
          payload: { mode: 'url' },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      applyShellPosition();
      return;
    }

    if (purpose === 'allowed_urls') {
      const curRoute = getCurrentRoute();
      toolbar.innerHTML = `
        <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
        <span class="q-badge ok">${multiUrls.length} URL dipilih</span>
        <span class="sel-preview">${escapeHtml(statusMessage || curRoute)}</span>
        <button type="button" class="btn" id="btn-add-url">+ Tambah URL Ini</button>
        ${multiUrls.length > 0 ? `<button type="button" class="btn" id="btn-undo-url">Hapus Terakhir</button>` : ''}
        ${
          multiUrls.length > 0
            ? `<button type="button" class="btn primary" id="btn-send-urls">Kirim Semua (${multiUrls.length})</button>`
            : ''
        }
        ${commonChromeHtml()}
        <button type="button" class="btn" id="btn-close">Tutup</button>
      `;
      bindCommonChrome();
      toolbar.querySelector('#btn-add-url')?.addEventListener('click', () => {
        const cur = getCurrentRoute();
        if (!multiUrls.includes(cur)) {
          multiUrls = [...multiUrls, cur];
          saveUrls(multiUrls);
        }
        statusMessage = `Ditambahkan: ${cur}`;
        renderToolbar();
      });
      toolbar.querySelector('#btn-undo-url')?.addEventListener('click', () => {
        multiUrls = multiUrls.slice(0, -1);
        saveUrls(multiUrls);
        renderToolbar();
      });
      toolbar.querySelector('#btn-send-urls')?.addEventListener('click', () => {
        const route = getCurrentRoute();
        void sendSelection({
          selector: multiUrls[0] || route,
          pageUrl: route,
          elementTag: 'URL_LIST',
          elementText: '',
          payload: { mode: 'multi_url', urls: multiUrls },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      applyShellPosition();
      return;
    }

    if (purpose === 'guardrail_selector') {
      toolbar.innerHTML = `
        <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
        <button type="button" class="btn ${pickMode ? 'active' : ''}" id="mode-pick">${ICONS.crosshair} Pilih</button>
        <button type="button" class="btn ${!pickMode ? 'active' : ''}" id="mode-nav">${ICONS.compass} Navigasi</button>
        <span class="q-badge ok">${multiSelectors.length} dipilih</span>
        <span class="sel-preview">${escapeHtml(statusMessage || pickedSelector || 'Klik elemen jebakan/izin...')}</span>
        ${multiSelectors.length > 0 ? `<button type="button" class="btn" id="btn-undo-sel">Hapus Terakhir</button>` : ''}
        ${
          multiSelectors.length > 0
            ? `<button type="button" class="btn primary" id="btn-send-sels">Kirim Semua (${multiSelectors.length})</button>`
            : ''
        }
        ${commonChromeHtml()}
        <button type="button" class="btn" id="btn-close">Tutup</button>
      `;
      bindCommonChrome();
      toolbar.querySelector('#mode-pick')?.addEventListener('click', () => {
        pickMode = true;
        renderToolbar();
      });
      toolbar.querySelector('#mode-nav')?.addEventListener('click', () => {
        pickMode = false;
        hideHighlight();
        renderToolbar();
      });
      toolbar.querySelector('#btn-undo-sel')?.addEventListener('click', () => {
        multiSelectors = multiSelectors.slice(0, -1);
        renderToolbar();
      });
      toolbar.querySelector('#btn-send-sels')?.addEventListener('click', () => {
        void sendSelection({
          selector: multiSelectors[0] || '',
          pageUrl: getCurrentRoute(),
          elementTag: 'SELECTOR_LIST',
          elementText: '',
          payload: { mode: 'multi_selector', selectors: multiSelectors },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      applyShellPosition();
      return;
    }

    // Default single-target pickers: success_target, visual_hint_selector, checkpoint_target
    const matchCount = pickedSelector ? countMatches(pickedSelector) : 0;
    const canTextToggle =
      purpose === 'success_target' &&
      Boolean(pickedText) &&
      pickedText.length <= 80;
    const displayVal = useTextMode ? pickedText : pickedSelector;

    toolbar.innerHTML = `
      <span class="drag-handle" id="picker-drag-handle" title="Geser toolbar">${ICONS.gripVertical}</span>
      <button type="button" class="btn ${pickMode ? 'active' : ''}" id="mode-pick">${ICONS.crosshair} Pilih</button>
      <button type="button" class="btn ${!pickMode ? 'active' : ''}" id="mode-nav">${ICONS.compass} Navigasi</button>
      <span class="sel-preview">${escapeHtml(statusMessage || displayVal || 'Arahkan ke elemen...')}</span>
      ${
        !useTextMode && pickedSelector
          ? `<span class="q-badge ${matchCount === 1 ? 'ok' : 'warn'}">${
              matchCount === 1
                ? `${ICONS.check} 1 elemen`
                : `${ICONS.alertTriangle} ${matchCount} elemen`
            }</span>`
          : ''
      }
      ${
        selectedEl && selectedEl.parentElement && selectedEl.parentElement !== document.documentElement
          ? `<button type="button" class="btn" id="btn-parent">${ICONS.arrowUp} Parent</button>`
          : ''
      }
      ${
        canTextToggle
          ? `<button type="button" class="btn ${useTextMode ? 'active' : ''}" id="btn-text-toggle">Teks</button>`
          : ''
      }
      ${displayVal ? `<button type="button" class="btn primary" id="btn-send">Kirim ke UTest</button>` : ''}
      ${displayVal ? `<button type="button" class="btn" id="btn-copy">Salin</button>` : ''}
      ${
        purpose === 'success_target'
          ? `<button type="button" class="btn" id="btn-url">Pakai URL Ini</button>`
          : ''
      }
      ${commonChromeHtml()}
      <button type="button" class="btn" id="btn-close">Tutup</button>
    `;
    bindCommonChrome();

    toolbar.querySelector('#mode-pick')?.addEventListener('click', () => {
      pickMode = true;
      renderToolbar();
    });
    toolbar.querySelector('#mode-nav')?.addEventListener('click', () => {
      pickMode = false;
      hideHighlight();
      renderToolbar();
    });
    toolbar.querySelector('#btn-parent')?.addEventListener('click', () => {
      if (selectedEl?.parentElement) {
        selectedEl = selectedEl.parentElement;
        pickedSelector = generateStableSelector(selectedEl);
        pickedText = getCleanElementLabel(selectedEl).slice(0, 120);
        useTextMode = false;
        statusMessage = '';
        renderToolbar();
      }
    });
    toolbar.querySelector('#btn-text-toggle')?.addEventListener('click', () => {
      useTextMode = !useTextMode;
      statusMessage = '';
      renderToolbar();
    });
    toolbar.querySelector('#btn-send')?.addEventListener('click', () => {
      if (!displayVal) return;
      const suggestedSuccessType: MissionSuccessType | undefined = useTextMode
        ? 'click_text'
        : undefined;
      void sendSelection({
        selector: displayVal.slice(0, 255),
        pageUrl: getCurrentRoute(),
        elementTag: selectedEl?.tagName || '',
        elementText: pickedText,
        payload: {
          mode: 'single',
          matchCount: useTextMode ? undefined : matchCount,
          suggestedSuccessType,
        },
      });
    });
    toolbar.querySelector('#btn-copy')?.addEventListener('click', () => {
      if (displayVal) {
        navigator.clipboard?.writeText(displayVal);
        statusMessage = `Disalin: ${displayVal}`;
        renderToolbar();
      }
    });
    toolbar.querySelector('#btn-url')?.addEventListener('click', () => {
      const route = getCurrentRoute();
      void sendSelection({
        selector: route,
        pageUrl: route,
        elementTag: 'URL',
        elementText: document.title,
        payload: { mode: 'url', suggestedSuccessType: 'url_contains' },
      });
    });
    toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
    applyShellPosition();
  }

  nativeAddListener(window, 'mousemove', onMouseMove as EventListener, true);
  nativeAddListener(window, 'pointerdown', interceptPointerBeforeApp, true);
  nativeAddListener(window, 'mousedown', interceptPointerBeforeApp, true);
  nativeAddListener(window, 'mouseup', interceptPointerBeforeApp, true);
  nativeAddListener(window, 'click', onClick as EventListener, true);
  nativeAddListener(window, 'input', onInputCapture, true);
  nativeAddListener(window, 'change', onInputCapture, true);
  nativeAddListener(window, 'resize', onResize);
  renderToolbar();
})();
