import type { RectBox } from '@utest/shared';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

export type SurfaceTone = 'light' | 'dark';

function parseRgbLuminance(color: string): number | null {
  const m = color.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  );
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  if (!Number.isFinite(a) || a < 0.15) return null;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function readElementBackgroundLuminance(el: Element | null): number | null {
  let cur: Element | null = el;
  while (cur) {
    if (cur.id !== 'utest-root' && cur.id !== 'utest-picker-root') {
      const bg = window.getComputedStyle(cur).backgroundColor;
      const lum = parseRgbLuminance(bg);
      if (lum !== null) return lum;
    }
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Detects whether the target page surface behind the floating panel is dark or light,
 * updating on theme toggles and system color-scheme changes.
 */
export class AdaptiveThemeWatcher {
  private tone: SurfaceTone = 'light';
  private onChange: ((tone: SurfaceTone) => void) | null = null;
  private mediaQuery: MediaQueryList | null = null;
  private mediaListener: (() => void) | null = null;
  private observer: MutationObserver | null = null;
  private throttleTimer: number | null = null;
  private lastRect: RectBox | null = null;

  start(onChange: (tone: SurfaceTone) => void, initialRect?: RectBox | null) {
    this.stop();
    this.onChange = onChange;
    this.lastRect = initialRect ?? null;
    this.tone = this.detectTone(this.lastRect);

    if (typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaListener = () => this.scheduleRefresh();
      if (typeof this.mediaQuery.addEventListener === 'function') {
        nativeAddListener(this.mediaQuery, 'change', this.mediaListener);
      }
    }

    this.observer = new MutationObserver(() => this.scheduleRefresh());
    if (document.documentElement) {
      this.observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'],
      });
    }
    if (document.body) {
      this.observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'],
      });
    }
  }

  getTone(): SurfaceTone {
    return this.tone;
  }

  refresh(rect?: RectBox | null) {
    if (rect !== undefined) {
      this.lastRect = rect;
    }
    const next = this.detectTone(this.lastRect);
    if (next !== this.tone) {
      this.tone = next;
      this.onChange?.(next);
    }
  }

  private scheduleRefresh() {
    if (this.throttleTimer !== null) return;
    this.throttleTimer = window.setTimeout(() => {
      this.throttleTimer = null;
      this.refresh();
    }, 180);
  }

  private detectTone(rect: RectBox | null): SurfaceTone {
    if (rect && typeof document.elementsFromPoint === 'function') {
      const samplePoints: [number, number][] = [
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
        [rect.left + Math.min(24, rect.width / 3), rect.top + Math.min(24, rect.height / 3)],
      ];
      for (const [x, y] of samplePoints) {
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        try {
          const stack = document.elementsFromPoint(x, y);
          for (const node of stack) {
            if (node.closest('#utest-root, #utest-picker-root')) continue;
            const lum = readElementBackgroundLuminance(node);
            if (lum !== null) {
              return lum < 115 ? 'dark' : 'light';
            }
          }
        } catch {
          // ignore elementsFromPoint failure
        }
      }
    }

    const bodyLum =
      readElementBackgroundLuminance(document.body) ??
      readElementBackgroundLuminance(document.documentElement);
    if (bodyLum !== null) {
      return bodyLum < 115 ? 'dark' : 'light';
    }

    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  }

  stop() {
    if (this.throttleTimer !== null) {
      window.clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.mediaQuery && this.mediaListener) {
      if (typeof this.mediaQuery.removeEventListener === 'function') {
        nativeRemoveListener(this.mediaQuery, 'change', this.mediaListener);
      }
    }
    this.mediaQuery = null;
    this.mediaListener = null;
    this.onChange = null;
  }
}
