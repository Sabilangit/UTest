import type { MissionSuccessType, PickerPurpose, PickerRichPayload } from '@utest/shared';
import { generateStableSelector } from './modules/selector-gen.js';
import { ICONS } from './ui/icons.js';

interface FlowRecState {
  phase: 'ready' | 'recording' | 'confirm';
  startUrl: string;
  visitedUrls: string[];
  lastClickSelector: string;
  lastClickText: string;
  chosenMode: 'url' | 'click_selector' | 'click_text' | 'custom_element';
  customSelector: string;
  customText: string;
}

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

  const host = document.createElement('div');
  host.id = 'utest-picker-root';
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    pointerEvents: 'none',
  });
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const css = `
    * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
    button:focus-visible { outline: 2px solid #FFFFFF; outline-offset: 2px; }
    .toolbar {
      pointer-events: auto;
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      background: #18181B;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 10px;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.22);
      font-size: 12px;
      max-width: calc(100vw - 24px);
      flex-wrap: wrap;
    }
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
    }
    .btn:hover { background: #3F3F46; }
    .btn.active { background: #FFFFFF; color: #18181B; border-color: #FFFFFF; }
    .btn.primary { background: #10B981; color: #FFFFFF; border-color: #10B981; }
    .btn.primary:hover { background: #059669; }
    .btn.record { background: #E11D48; color: #FFFFFF; border-color: #E11D48; }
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
    }
    .q-badge.ok { background: #064E3B; color: #6EE7B7; }
    .q-badge.warn { background: #78350F; color: #FDE68A; }
    .q-badge.rec { background: #881337; color: #FECDD3; }
    .highlight {
      position: fixed;
      border: 2px solid #18181B;
      background: rgba(24, 24, 27, 0.08);
      border-radius: 4px;
      pointer-events: none;
      display: none;
    }
  `;
  if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet !== 'undefined') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } else {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.appendChild(style);
  }

  const highlight = document.createElement('div');
  highlight.className = 'highlight';
  shadow.appendChild(highlight);

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  shadow.appendChild(toolbar);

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

  const closePicker = () => {
    cleanupStorage();
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('click', onClick, true);
    host.remove();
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
        return JSON.parse(raw) as FlowRecState;
      }
    } catch {
      // ignore
    }
    return {
      phase: 'ready',
      startUrl: window.location.pathname,
      visitedUrls: [],
      lastClickSelector: '',
      lastClickText: '',
      chosenMode: 'url',
      customSelector: '',
      customText: '',
    };
  };
  const saveFlow = (s: FlowRecState) => {
    sessionStorage.setItem(FLOW_KEY, JSON.stringify(s));
  };

  let pickMode = purpose !== 'start_url' && purpose !== 'allowed_urls' && purpose !== 'record_flow';
  let selectedEl: Element | null = null;
  let pickedSelector = '';
  let pickedText = '';
  let useTextMode = false;
  let multiSelectors: string[] = [];
  let multiUrls: string[] = loadUrls();
  let flowState: FlowRecState = loadFlow();
  let statusMessage = '';

  const recordCurrentUrlIfNeeded = () => {
    const cur = window.location.pathname;
    if (purpose === 'record_flow' && flowState.phase === 'recording') {
      if (!flowState.visitedUrls.includes(cur)) {
        flowState.visitedUrls.push(cur);
        saveFlow(flowState);
        renderToolbar();
      }
    }
  };

  if (purpose === 'record_flow') {
    const origPush = window.history.pushState;
    const origReplace = window.history.replaceState;
    window.history.pushState = function (...args) {
      const r = origPush.apply(this, args);
      recordCurrentUrlIfNeeded();
      return r;
    };
    window.history.replaceState = function (...args) {
      const r = origReplace.apply(this, args);
      recordCurrentUrlIfNeeded();
      return r;
    };
    window.addEventListener('popstate', recordCurrentUrlIfNeeded);
    window.addEventListener('hashchange', recordCurrentUrlIfNeeded);
    recordCurrentUrlIfNeeded();
  }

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
      const res = await fetch(`${apiOrigin}/api/public/picker/select`, {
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

  function renderToolbar() {
    if (purpose === 'record_flow') {
      if (flowState.phase === 'ready') {
        toolbar.innerHTML = `
          <span class="sel-preview">Rekam Alur Task</span>
          <button class="btn record" id="rec-start">${ICONS.recordDot} Mulai Rekam</button>
          <button class="btn" id="btn-close">Tutup</button>
        `;
        toolbar.querySelector('#rec-start')?.addEventListener('click', () => {
          const cur = window.location.pathname;
          flowState = {
            phase: 'recording',
            startUrl: cur,
            visitedUrls: [cur],
            lastClickSelector: '',
            lastClickText: '',
            chosenMode: 'url',
            customSelector: '',
            customText: '',
          };
          saveFlow(flowState);
          pickMode = false;
          renderToolbar();
        });
        toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
        return;
      }

      if (flowState.phase === 'recording') {
        toolbar.innerHTML = `
          <span class="q-badge rec">${ICONS.recordDot} Merekam • ${flowState.visitedUrls.length} halaman</span>
          <span class="sel-preview">${escapeHtml(window.location.pathname)}</span>
          <button class="btn primary" id="rec-stop">${ICONS.squareStop} Selesai & Pilih Target</button>
          <button class="btn" id="btn-close">Batal</button>
        `;
        toolbar.querySelector('#rec-stop')?.addEventListener('click', () => {
          recordCurrentUrlIfNeeded();
          const changedUrl =
            flowState.visitedUrls.length > 1 &&
            window.location.pathname !== flowState.startUrl;
          flowState.phase = 'confirm';
          flowState.chosenMode = changedUrl
            ? 'url'
            : flowState.lastClickSelector
              ? 'click_selector'
              : 'url';
          saveFlow(flowState);
          pickMode = false;
          renderToolbar();
        });
        toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
        return;
      }

      // confirm phase
      const inferredTarget =
        flowState.chosenMode === 'url'
          ? window.location.pathname
          : flowState.chosenMode === 'click_selector'
            ? flowState.customSelector || flowState.lastClickSelector
            : flowState.chosenMode === 'click_text'
              ? flowState.customText || flowState.lastClickText
              : flowState.customSelector;

      toolbar.innerHTML = `
        <span class="q-badge ok">Start: ${escapeHtml(flowState.startUrl)} (${flowState.visitedUrls.length} URL)</span>
        <button class="btn ${flowState.chosenMode === 'url' ? 'active' : ''}" id="mode-url">URL Saat Ini</button>
        ${
          flowState.lastClickSelector
            ? `<button class="btn ${flowState.chosenMode === 'click_selector' ? 'active' : ''}" id="mode-click">Klik Terakhir</button>`
            : ''
        }
        ${
          flowState.lastClickText
            ? `<button class="btn ${flowState.chosenMode === 'click_text' ? 'active' : ''}" id="mode-text">Teks Terakhir</button>`
            : ''
        }
        <button class="btn ${flowState.chosenMode === 'custom_element' ? 'active' : ''}" id="mode-pick-el">${ICONS.crosshair} Pilih Elemen</button>
        <span class="sel-preview">${escapeHtml(statusMessage || inferredTarget || '(pilih target)')}</span>
        <button class="btn primary" id="rec-send">Kirim Alur ke UTest</button>
        <button class="btn" id="btn-close">Tutup</button>
      `;

      toolbar.querySelector('#mode-url')?.addEventListener('click', () => {
        flowState.chosenMode = 'url';
        pickMode = false;
        highlight.style.display = 'none';
        saveFlow(flowState);
        renderToolbar();
      });
      toolbar.querySelector('#mode-click')?.addEventListener('click', () => {
        flowState.chosenMode = 'click_selector';
        pickMode = false;
        highlight.style.display = 'none';
        saveFlow(flowState);
        renderToolbar();
      });
      toolbar.querySelector('#mode-text')?.addEventListener('click', () => {
        flowState.chosenMode = 'click_text';
        pickMode = false;
        highlight.style.display = 'none';
        saveFlow(flowState);
        renderToolbar();
      });
      toolbar.querySelector('#mode-pick-el')?.addEventListener('click', () => {
        flowState.chosenMode = 'custom_element';
        pickMode = true;
        saveFlow(flowState);
        renderToolbar();
      });
      toolbar.querySelector('#rec-send')?.addEventListener('click', () => {
        let successType: MissionSuccessType = 'url_contains';
        let successValue = window.location.pathname;
        if (flowState.chosenMode === 'click_selector') {
          successType = 'element_click';
          successValue = flowState.customSelector || flowState.lastClickSelector;
        } else if (flowState.chosenMode === 'click_text') {
          successType = 'click_text';
          successValue = flowState.customText || flowState.lastClickText;
        } else if (flowState.chosenMode === 'custom_element') {
          successType = 'element_visible';
          successValue = flowState.customSelector;
        }
        void sendSelection({
          selector: successValue,
          pageUrl: window.location.pathname,
          elementTag: 'FLOW',
          elementText: '',
          payload: {
            mode: 'record_flow',
            recordedFlow: {
              startUrl: flowState.startUrl,
              successType,
              successValue,
              allowedUrlPatterns: flowState.visitedUrls,
            },
          },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      return;
    }

    if (purpose === 'start_url') {
      toolbar.innerHTML = `
        <span class="sel-preview">${escapeHtml(statusMessage || window.location.pathname)}</span>
        <button class="btn primary" id="btn-use-url">${ICONS.check} Pakai URL Ini</button>
        <button class="btn" id="btn-close">Tutup</button>
      `;
      toolbar.querySelector('#btn-use-url')?.addEventListener('click', () => {
        void sendSelection({
          selector: window.location.pathname,
          pageUrl: window.location.pathname,
          elementTag: 'URL',
          elementText: document.title,
          payload: { mode: 'url' },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      return;
    }

    if (purpose === 'allowed_urls') {
      toolbar.innerHTML = `
        <span class="q-badge ok">${multiUrls.length} URL dipilih</span>
        <span class="sel-preview">${escapeHtml(statusMessage || window.location.pathname)}</span>
        <button class="btn" id="btn-add-url">+ Tambah URL Ini</button>
        ${multiUrls.length > 0 ? `<button class="btn" id="btn-undo-url">Hapus Terakhir</button>` : ''}
        ${
          multiUrls.length > 0
            ? `<button class="btn primary" id="btn-send-urls">Kirim Semua (${multiUrls.length})</button>`
            : ''
        }
        <button class="btn" id="btn-close">Tutup</button>
      `;
      toolbar.querySelector('#btn-add-url')?.addEventListener('click', () => {
        const cur = window.location.pathname;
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
        void sendSelection({
          selector: multiUrls[0] || window.location.pathname,
          pageUrl: window.location.pathname,
          elementTag: 'URL_LIST',
          elementText: '',
          payload: { mode: 'multi_url', urls: multiUrls },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
      return;
    }

    if (purpose === 'guardrail_selector') {
      toolbar.innerHTML = `
        <button class="btn ${pickMode ? 'active' : ''}" id="mode-pick">${ICONS.crosshair} Pilih</button>
        <button class="btn ${!pickMode ? 'active' : ''}" id="mode-nav">${ICONS.compass} Navigasi</button>
        <span class="q-badge ok">${multiSelectors.length} dipilih</span>
        <span class="sel-preview">${escapeHtml(statusMessage || pickedSelector || 'Klik elemen jebakan/izin...')}</span>
        ${multiSelectors.length > 0 ? `<button class="btn" id="btn-undo-sel">Hapus Terakhir</button>` : ''}
        ${
          multiSelectors.length > 0
            ? `<button class="btn primary" id="btn-send-sels">Kirim Semua (${multiSelectors.length})</button>`
            : ''
        }
        <button class="btn" id="btn-close">Tutup</button>
      `;
      toolbar.querySelector('#mode-pick')?.addEventListener('click', () => {
        pickMode = true;
        renderToolbar();
      });
      toolbar.querySelector('#mode-nav')?.addEventListener('click', () => {
        pickMode = false;
        highlight.style.display = 'none';
        renderToolbar();
      });
      toolbar.querySelector('#btn-undo-sel')?.addEventListener('click', () => {
        multiSelectors = multiSelectors.slice(0, -1);
        renderToolbar();
      });
      toolbar.querySelector('#btn-send-sels')?.addEventListener('click', () => {
        void sendSelection({
          selector: multiSelectors[0] || '',
          pageUrl: window.location.pathname,
          elementTag: 'SELECTOR_LIST',
          elementText: '',
          payload: { mode: 'multi_selector', selectors: multiSelectors },
        });
      });
      toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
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
      <button class="btn ${pickMode ? 'active' : ''}" id="mode-pick">${ICONS.crosshair} Pilih</button>
      <button class="btn ${!pickMode ? 'active' : ''}" id="mode-nav">${ICONS.compass} Navigasi</button>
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
          ? `<button class="btn" id="btn-parent">${ICONS.arrowUp} Parent</button>`
          : ''
      }
      ${
        canTextToggle
          ? `<button class="btn ${useTextMode ? 'active' : ''}" id="btn-text-toggle">Teks</button>`
          : ''
      }
      ${displayVal ? `<button class="btn primary" id="btn-send">Kirim ke UTest</button>` : ''}
      ${displayVal ? `<button class="btn" id="btn-copy">Salin</button>` : ''}
      ${
        purpose === 'success_target'
          ? `<button class="btn" id="btn-url">Pakai URL Ini</button>`
          : ''
      }
      <button class="btn" id="btn-close">Tutup</button>
    `;

    toolbar.querySelector('#mode-pick')?.addEventListener('click', () => {
      pickMode = true;
      renderToolbar();
    });
    toolbar.querySelector('#mode-nav')?.addEventListener('click', () => {
      pickMode = false;
      highlight.style.display = 'none';
      renderToolbar();
    });
    toolbar.querySelector('#btn-parent')?.addEventListener('click', () => {
      if (selectedEl?.parentElement) {
        selectedEl = selectedEl.parentElement;
        pickedSelector = generateStableSelector(selectedEl);
        pickedText = (selectedEl.textContent || '').trim().slice(0, 120);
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
        pageUrl: window.location.pathname,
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
      void sendSelection({
        selector: window.location.pathname,
        pageUrl: window.location.pathname,
        elementTag: 'URL',
        elementText: document.title,
        payload: { mode: 'url', suggestedSuccessType: 'url_contains' },
      });
    });
    toolbar.querySelector('#btn-close')?.addEventListener('click', closePicker);
  }

  const onMouseMove = (e: MouseEvent) => {
    if (!pickMode) return;
    const target = e.target as Element | null;
    if (!target || target === host || host.contains(target)) {
      highlight.style.display = 'none';
      return;
    }
    const rect = target.getBoundingClientRect();
    highlight.style.display = 'block';
    highlight.style.top = `${rect.top}px`;
    highlight.style.left = `${rect.left}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
  };

  const onClick = (e: MouseEvent) => {
    const target = e.target as Element | null;
    if (!target || target === host || host.contains(target)) return;

    if (purpose === 'record_flow' && flowState.phase === 'recording') {
      flowState.lastClickSelector = generateStableSelector(target);
      flowState.lastClickText = (target.textContent || '').trim().slice(0, 80);
      saveFlow(flowState);
      setTimeout(recordCurrentUrlIfNeeded, 80);
      return;
    }

    if (!pickMode) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    selectedEl = target;
    pickedSelector = generateStableSelector(target);
    pickedText = (target.textContent || '').trim().slice(0, 120);
    useTextMode = false;
    statusMessage = '';

    if (purpose === 'record_flow' && flowState.phase === 'confirm') {
      flowState.chosenMode = 'custom_element';
      flowState.customSelector = pickedSelector;
      flowState.customText = pickedText;
      pickMode = false;
      highlight.style.display = 'none';
      saveFlow(flowState);
    } else if (purpose === 'guardrail_selector') {
      if (!multiSelectors.includes(pickedSelector)) {
        multiSelectors = [...multiSelectors, pickedSelector];
      }
    }

    renderToolbar();
  };

  window.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('click', onClick, true);
  renderToolbar();
})();
