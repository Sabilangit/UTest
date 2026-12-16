import { generateStableSelector } from './modules/selector-gen.js';

(() => {
  const scriptEl = document.currentScript as HTMLScriptElement | null;
  const apiOrigin = scriptEl?.getAttribute('data-api-origin') || '';
  const pickerToken = sessionStorage.getItem('__utest_picker_token') || '';

  if (!apiOrigin || !pickerToken) return;
  if (document.getElementById('utest-picker-root')) return;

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
      gap: 8px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.2);
      font-size: 12px;
      max-width: calc(100vw - 24px);
      flex-wrap: wrap;
    }
    .btn {
      background: #27272A;
      color: #FAFAFA;
      border: 1px solid #3F3F46;
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn.active { background: #FFFFFF; color: #18181B; border-color: #FFFFFF; }
    .btn.primary { background: #10B981; color: #FFFFFF; border-color: #10B981; }
    .sel-preview {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      background: #09090B;
      color: #E4E4E7;
      padding: 4px 8px;
      border-radius: 6px;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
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
  toolbar.innerHTML = `
    <button class="btn active" id="mode-pick">🎯 Pilih</button>
    <button class="btn" id="mode-nav">🧭 Navigasi</button>
    <span class="sel-preview" id="sel-text">Arahkan ke elemen...</span>
    <button class="btn primary" id="btn-send">Kirim ke UTest</button>
    <button class="btn" id="btn-copy">Salin</button>
    <button class="btn" id="btn-url">Pakai URL Ini</button>
    <button class="btn" id="btn-close">Tutup</button>
  `;
  shadow.appendChild(toolbar);

  let pickMode = true;
  let pickedData: {
    selector: string;
    pageUrl: string;
    elementTag: string;
    elementText: string;
  } | null = null;

  const btnPick = shadow.getElementById('mode-pick')!;
  const btnNav = shadow.getElementById('mode-nav')!;
  const selText = shadow.getElementById('sel-text')!;
  const btnSend = shadow.getElementById('btn-send')!;
  const btnCopy = shadow.getElementById('btn-copy')!;
  btnSend.style.display = 'none';
  btnCopy.style.display = 'none';
  const btnUrl = shadow.getElementById('btn-url')!;
  const btnClose = shadow.getElementById('btn-close')!;

  const updateMode = (isPick: boolean) => {
    pickMode = isPick;
    btnPick.classList.toggle('active', isPick);
    btnNav.classList.toggle('active', !isPick);
    if (!isPick) highlight.style.display = 'none';
  };

  btnPick.addEventListener('click', () => updateMode(true));
  btnNav.addEventListener('click', () => updateMode(false));

  const sendSelection = async (payload: {
    selector: string;
    pageUrl: string;
    elementTag: string;
    elementText: string;
  }) => {
    try {
      const res = await fetch(`${apiOrigin}/api/public/picker/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pickerToken,
          ...payload,
        }),
      });
      if (res.ok) {
        selText.textContent = '✓ Terkirim ke UTest!';
        btnSend.style.display = 'none';
      } else {
        selText.textContent = 'Gagal mengirim (token kedaluwarsa)';
      }
    } catch {
      selText.textContent = 'Gagal mengirim ke UTest';
    }
  };

  btnSend.addEventListener('click', () => {
    if (pickedData) {
      void sendSelection(pickedData);
    }
  });

  btnCopy.addEventListener('click', () => {
    if (pickedData) {
      navigator.clipboard?.writeText(pickedData.selector);
      selText.textContent = `Disalin: ${pickedData.selector}`;
    }
  });

  btnUrl.addEventListener('click', () => {
    void sendSelection({
      selector: window.location.pathname,
      pageUrl: window.location.pathname,
      elementTag: 'URL',
      elementText: document.title,
    });
  });

  btnClose.addEventListener('click', () => {
    sessionStorage.removeItem('__utest_picker_token');
    sessionStorage.removeItem('__utest_picker_study_id');
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('click', onClick, true);
    host.remove();
  });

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
    if (!pickMode) return;
    const target = e.target as Element | null;
    if (!target || target === host || host.contains(target)) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const selector = generateStableSelector(target);
    pickedData = {
      selector,
      pageUrl: window.location.pathname,
      elementTag: target.tagName,
      elementText: (target.textContent || '').trim().slice(0, 120),
    };
    selText.textContent = selector;
    btnSend.style.display = 'inline-block';
    btnCopy.style.display = 'inline-block';
  };

  window.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('click', onClick, true);
})();
