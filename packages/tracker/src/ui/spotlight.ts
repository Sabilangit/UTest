import { splitTargetAlternatives } from '@utest/shared';
import {
  findClickableElementByText,
  findElementByText,
  findNavElementForUrl,
  isElementVisible,
} from '../modules/element-watcher.js';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

export class SpotlightOverlay {
  private shadow: ShadowRoot;
  private box: HTMLDivElement;
  private callout: HTMLDivElement;
  private textEl: HTMLSpanElement;
  private posSheet: CSSStyleSheet | null = null;
  private targetEl: Element | null = null;
  private hideTimer: number | null = null;
  private rafId: number | null = null;
  private boundClick: ((e: MouseEvent) => void) | null = null;
  private getMinLeft: () => number;

  constructor(shadow: ShadowRoot, getMinLeft?: () => number) {
    this.shadow = shadow;
    this.getMinLeft = getMinLeft ?? (() => 0);
    this.box = document.createElement('div');
    this.box.className = 'spotlight-box is-hidden';

    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet !== 'undefined') {
      this.posSheet = new CSSStyleSheet();
      this.shadow.adoptedStyleSheets = [...this.shadow.adoptedStyleSheets, this.posSheet];
    }

    this.callout = document.createElement('div');
    this.callout.className = 'spotlight-callout';

    this.textEl = document.createElement('span');
    this.textEl.className = 'spotlight-text';
    this.textEl.textContent = 'Klik di sini';

    const arrowEl = document.createElement('span');
    arrowEl.className = 'spotlight-arrow';
    arrowEl.setAttribute('aria-hidden', 'true');
    arrowEl.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';

    this.callout.appendChild(this.textEl);
    this.callout.appendChild(arrowEl);
    this.box.appendChild(this.callout);

    this.shadow.appendChild(this.box);
  }

  ensureMounted() {
    if (!this.shadow.contains(this.box)) {
      this.shadow.appendChild(this.box);
    }
  }

  private setBoxRect(
    top: number,
    left: number,
    width: number,
    height: number,
    calloutRelLeft: number,
  ) {
    this.box.classList.remove('is-hidden');
    if (this.posSheet) {
      this.posSheet.replaceSync(
        `.spotlight-box { display: block; top: ${top}px; left: ${left}px; width: ${width}px; height: ${height}px; } .spotlight-callout { left: ${calloutRelLeft}px; }`,
      );
    } else {
      this.box.style.display = 'block';
      this.box.style.top = `${top}px`;
      this.box.style.left = `${left}px`;
      this.box.style.width = `${width}px`;
      this.box.style.height = `${height}px`;
      this.callout.style.left = `${calloutRelLeft}px`;
    }
  }

  show(
    targetValue: string,
    mode: 'selector' | 'text' | 'click_text' | 'url',
    labelText?: string,
  ): boolean {
    this.hide();
    const clean = targetValue.trim();
    if (!clean) return false;

    let el: Element | null = null;
    if (mode === 'selector') {
      const alts = splitTargetAlternatives(clean);
      for (const sel of alts) {
        try {
          const matches = document.querySelectorAll(sel);
          const candidate = Array.from(matches).find(
            (node) => !node.closest('#utest-root, #utest-picker-root') && isElementVisible(node),
          );
          if (candidate) {
            el = candidate;
            break;
          }
        } catch {
          // ignore invalid selector alt
        }
      }
    } else if (mode === 'click_text') {
      el = findClickableElementByText(clean);
    } else if (mode === 'url') {
      el = findNavElementForUrl(clean);
    } else {
      el = findElementByText(clean);
    }

    if (!el) return false;

    const cleanLabel = (labelText ?? '').replace(/\s+/g, ' ').trim();
    const displayLabel =
      cleanLabel.length > 90
        ? `${cleanLabel.slice(0, 89)}…`
        : cleanLabel || 'Klik di sini';
    this.textEl.textContent = displayLabel;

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
      const boxTop = Math.max(2, rect.top - 4);
      const boxLeft = Math.max(2, rect.left - 4);
      const boxWidth = rect.width + 8;
      const boxHeight = rect.height + 8;

      if (rect.top < 84) {
        this.box.classList.add('callout-below');
      } else {
        this.box.classList.remove('callout-below');
      }

      const vw = window.innerWidth;
      const minLeft = Math.max(12, this.getMinLeft() + 12);
      const calloutW = Math.min(240, this.callout.getBoundingClientRect().width || 180);
      const desiredLeft = Math.max(
        minLeft,
        Math.min(vw - calloutW - 12, boxLeft + boxWidth / 2 - calloutW / 2),
      );
      const calloutRelLeft = Math.round(desiredLeft - boxLeft);

      this.setBoxRect(boxTop, boxLeft, boxWidth, boxHeight, calloutRelLeft);
      this.rafId = window.requestAnimationFrame(updatePosition);
    };

    updatePosition();

    this.boundClick = (ev: MouseEvent) => {
      const clicked = ev.target as Element | null;
      if (
        clicked &&
        this.targetEl &&
        (clicked === this.targetEl || this.targetEl.contains(clicked))
      ) {
        this.hide();
      }
    };
    nativeAddListener(window, 'click', this.boundClick as EventListener, true);

    this.hideTimer = window.setTimeout(() => {
      this.hide();
    }, 12000);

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
    this.box.classList.remove('callout-below');
    if (this.posSheet) {
      this.posSheet.replaceSync('.spotlight-box.is-hidden { display: none; }');
    } else {
      this.box.style.display = 'none';
    }
  }
}
