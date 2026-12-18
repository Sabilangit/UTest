(() => {
  const scriptEl = document.currentScript as HTMLScriptElement | null;
  if (!scriptEl) return;

  const studyId = scriptEl.getAttribute('data-study-id') || '';
  let apiOrigin = '';
  try {
    apiOrigin = new URL(scriptEl.src, window.location.href).origin;
  } catch {
    return;
  }

  const url = new URL(window.location.href);
  const params = url.searchParams;

  const stripParams = (keys: string[]) => {
    let changed = false;
    for (const k of keys) {
      if (params.has(k)) {
        params.delete(k);
        changed = true;
      }
    }
    if (changed) {
      const next = url.pathname + (params.toString() ? `?${params.toString()}` : '') + url.hash;
      try {
        window.history.replaceState(window.history.state, '', next);
      } catch {
        // ignore
      }
    }
  };

  const captureNative = () => {
    const w = window as unknown as Record<string, unknown>;
    if (!w.__utest_native) {
      try {
        Object.defineProperty(w, '__utest_native', {
          value: {
            add: EventTarget.prototype.addEventListener,
            rem: EventTarget.prototype.removeEventListener,
            fetch: window.fetch.bind(window),
          },
          configurable: false,
          enumerable: false,
          writable: false,
        });
      } catch {
        // ignore if non-configurable
      }
    }
  };

  const injectScript = (file: string, extraAttrs: Record<string, string> = {}) => {
    captureNative();
    const s = document.createElement('script');
    s.src = `${apiOrigin}/sdk/${file}`;
    s.setAttribute('data-api-origin', apiOrigin);
    if (studyId) s.setAttribute('data-study-id', studyId);
    for (const [k, v] of Object.entries(extraAttrs)) {
      s.setAttribute(k, v);
    }
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  };

  // Priority 1: Verify installation
  if (params.get('utest_verify') === '1') {
    captureNative();
    const verifyStudyId = params.get('utest_study_id') || studyId;
    stripParams(['utest_verify', 'utest_study_id']);
    fetch(`${apiOrigin}/api/public/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studyId: verifyStudyId }),
    })
      .then((res) => {
        if (!res.ok) return;
        const toast = document.createElement('div');
        toast.id = 'utest-verify-toast';
        toast.textContent = '✓ UTest terhubung!';
        if ('adoptedStyleSheets' in document && typeof CSSStyleSheet !== 'undefined') {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(
            '#utest-verify-toast{position:fixed;bottom:20px;right:20px;z-index:2147483647;background:#18181B;color:#FFF;padding:10px 14px;border-radius:8px;font:500 13px/1.3 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.12);}',
          );
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        } else {
          Object.assign(toast.style, {
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            zIndex: '2147483647',
            background: '#18181B',
            color: '#FFF',
            padding: '10px 14px',
            borderRadius: '8px',
            font: '500 13px/1.3 system-ui,sans-serif',
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
          });
        }
        document.body?.appendChild(toast);
        setTimeout(() => toast.remove(), 4000);
      })
      .catch(() => {});
    return;
  }

  // Priority 2: Visual Element Picker
  const pickerTokenParam = params.get('utest_picker_token');
  const isPicker = params.get('utest_picker') === '1';
  const storedPickerToken = sessionStorage.getItem('__utest_picker_token');

  if (isPicker || storedPickerToken) {
    const token = pickerTokenParam || storedPickerToken || '';
    if (token) {
      sessionStorage.setItem('__utest_picker_token', token);
    }
    const qStudyId = params.get('utest_study_id');
    if (qStudyId) {
      sessionStorage.setItem('__utest_picker_study_id', qStudyId);
    }
    const qPurpose = params.get('utest_picker_purpose');
    if (qPurpose) {
      sessionStorage.setItem('__utest_picker_purpose', qPurpose);
    }
    stripParams(['utest_picker', 'utest_picker_token', 'utest_study_id', 'utest_picker_purpose']);
    injectScript('picker.js');
    return;
  }

  // Priority 3: Participant / Preview Session
  const sessionParam = params.get('utest_session');
  const previewParam = params.get('utest_preview');
  const singleTaskParam = params.get('utest_single_task');
  const LS_KEY = '__utest_active_session';
  let storedSession = sessionStorage.getItem('__utest_session');

  if (sessionParam) {
    sessionStorage.setItem('__utest_session', sessionParam);
    sessionStorage.removeItem('__utest_preview_idx');
    if (previewParam === '1') {
      sessionStorage.setItem('__utest_preview', '1');
    } else {
      sessionStorage.removeItem('__utest_preview');
    }
    if (singleTaskParam === '1') {
      sessionStorage.setItem('__utest_single_task', '1');
    } else {
      sessionStorage.removeItem('__utest_single_task');
    }
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          t: sessionParam,
          p: previewParam === '1' ? '1' : '',
          s: singleTaskParam === '1' ? '1' : '',
          exp: Date.now() + 86400000,
        }),
      );
    } catch {
      // ignore storage restrictions
    }
    stripParams(['utest_session', 'utest_preview', 'utest_single_task']);
    storedSession = sessionParam;
  } else if (!storedSession) {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { t?: string; p?: string; s?: string; exp?: number };
        if (parsed.t && typeof parsed.exp === 'number' && parsed.exp > Date.now()) {
          storedSession = parsed.t;
          sessionStorage.setItem('__utest_session', parsed.t);
          if (parsed.p === '1') sessionStorage.setItem('__utest_preview', '1');
          if (parsed.s === '1') sessionStorage.setItem('__utest_single_task', '1');
        } else {
          localStorage.removeItem(LS_KEY);
        }
      }
    } catch {
      // ignore
    }
  }

  if (storedSession) {
    const w = window as unknown as { __UTEST_LOADED__?: boolean };
    if (w.__UTEST_LOADED__) return;
    w.__UTEST_LOADED__ = true;

    injectScript('runner.js');
  }
})();
