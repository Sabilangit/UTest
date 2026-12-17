import { findElementByText, isElementVisible } from '../modules/element-watcher.js';

export class SpotlightOverlay {
  private shadow: ShadowRoot;
  private box: HTMLDivElement;
  private label: HTMLDivElement;
  private targetEl: Element | null = null;
  private hideTimer: number | null = null;
  private rafId: number | null = null;
  private boundClick: ((e: MouseEvent) => void) | null = null;

  constructor(shadow: ShadowRoot) {
    this.shadow = shadow;
    this.box = document.createElement('div');
    this.box.className = 'spotlight-box';
    this.box.style.display = 'none';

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
      this.box.style.display = 'block';
      this.box.style.top = `${Math.max(2, rect.top - 4)}px`;
      this.box.style.left = `${Math.max(2, rect.left - 4)}px`;
      this.box.style.width = `${rect.width + 8}px`;
      this.box.style.height = `${rect.height + 8}px`;
      this.rafId = window.requestAnimationFrame(updatePosition);
    };

    updatePosition();

    this.boundClick = (ev: MouseEvent) => {
      const clicked = ev.target as Element | null;
      if (clicked && this.targetEl && (clicked === this.targetEl || this.targetEl.contains(clicked))) {
        this.hide();
      }
    };
    window.addEventListener('click', this.boundClick, true);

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
      window.removeEventListener('click', this.boundClick, true);
      this.boundClick = null;
    }
    this.targetEl = null;
    this.box.style.display = 'none';
  }
}
