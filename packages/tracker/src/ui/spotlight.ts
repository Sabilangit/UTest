import { findElementByText, isElementVisible } from '../modules/element-watcher.js';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

export class SpotlightOverlay {
  private shadow: ShadowRoot;
  private box: HTMLDivElement;
  private label: HTMLDivElement;
  private posSheet: CSSStyleSheet | null = null;
  private targetEl: Element | null = null;
  private hideTimer: number | null = null;
  private rafId: number | null = null;
  private boundClick: ((e: MouseEvent) => void) | null = null;

  constructor(shadow: ShadowRoot) {
    this.shadow = shadow;
    this.box = document.createElement('div');
    this.box.className = 'spotlight-box is-hidden';

    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet !== 'undefined') {
      this.posSheet = new CSSStyleSheet();
      this.shadow.adoptedStyleSheets = [...this.shadow.adoptedStyleSheets, this.posSheet];
    }

    this.label = document.createElement('div');
    this.label.className = 'spotlight-label';
    this.label.textContent = 'Klik di sini';
    this.box.appendChild(this.label);

    this.shadow.appendChild(this.box);
  }

  ensureMounted() {
    if (!this.shadow.contains(this.box)) {
      this.shadow.appendChild(this.box);
    }
  }

  private setBoxRect(top: number, left: number, width: number, height: number) {
    this.box.classList.remove('is-hidden');
    if (this.posSheet) {
      this.posSheet.replaceSync(
        `.spotlight-box { display: block; top: ${top}px; left: ${left}px; width: ${width}px; height: ${height}px; }`,
      );
    } else {
      this.box.style.display = 'block';
      this.box.style.top = `${top}px`;
      this.box.style.left = `${left}px`;
      this.box.style.width = `${width}px`;
      this.box.style.height = `${height}px`;
    }
  }

  show(targetValue: string, mode: 'selector' | 'text'): boolean {
    this.hide();
    const clean = targetValue.trim();
    if (!clean) return false;

    let el: Element | null = null;
    if (mode === 'selector') {
      try {
        const candidate = document.querySelector(clean);
        if (candidate && isElementVisible(candidate)) {
          el = candidate;
        }
      } catch {
        el = null;
      }
    } else {
      el = findElementByText(clean);
    }

    if (!el) return false;

    this.targetEl = el;
    this.ensureMounted();

    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      // ignore scroll failure
    }

    const updatePosition = () => {
      if (!this.targetEl || !document.contains(this.targetEl)) {
        this.hide();
        return;
      }
      const rect = this.targetEl.getBoundingClientRect();
      this.setBoxRect(
        Math.max(2, rect.top - 4),
        Math.max(2, rect.left - 4),
        rect.width + 8,
        rect.height + 8,
      );
      this.rafId = window.requestAnimationFrame(updatePosition);
    };

    updatePosition();

    this.boundClick = (ev: MouseEvent) => {
      const clicked = ev.target as Element | null;
      if (clicked && this.targetEl && (clicked === this.targetEl || this.targetEl.contains(clicked))) {
        this.hide();
      }
    };
    nativeAddListener(window, 'click', this.boundClick as EventListener, true);

    this.hideTimer = window.setTimeout(() => {
      this.hide();
    }, 8000);

    return true;
  }

  hide() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.boundClick) {
      nativeRemoveListener(window, 'click', this.boundClick as EventListener, true);
      this.boundClick = null;
    }
    this.targetEl = null;
    this.box.classList.add('is-hidden');
    if (this.posSheet) {
      this.posSheet.replaceSync('.spotlight-box.is-hidden { display: none; }');
    } else {
      this.box.style.display = 'none';
    }
  }
}
