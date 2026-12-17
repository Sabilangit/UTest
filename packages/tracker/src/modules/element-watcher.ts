import { splitTargetAlternatives } from '@utest/shared';

const CLICK_TEXT_ANCESTOR =
  'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], label, summary';

function isInsideUtestHost(el: Element): boolean {
  return Boolean(el.closest('#utest-root, #utest-picker-root'));
}

function getRenderedText(el: Element): string {
  const htmlEl = el as HTMLElement;
  const raw = typeof htmlEl.innerText === 'string' ? htmlEl.innerText : el.textContent || '';
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isElementVisible(el: Element): boolean {
  if (isInsideUtestHost(el)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function findElementByText(rawNeedle: string): Element | null {
  const alts = splitTargetAlternatives(rawNeedle).map((s) => s.toLowerCase());
  if (alts.length === 0 || !document.body) return null;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as Element;
      const tag = el.tagName;
      if (
        el.id === 'utest-root' ||
        el.id === 'utest-picker-root' ||
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        tag === 'NOSCRIPT'
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let best: Element | null = null;
  let current: Node | null = walker.nextNode();
  while (current) {
    const el = current as Element;
    if (el !== document.body) {
      const text = getRenderedText(el);
      if (text && alts.some((a) => text.includes(a)) && isElementVisible(el)) {
        best = el;
      }
    }
    current = walker.nextNode();
  }
  return best;
}

export function isVisibleTextMatch(needle: string): boolean {
  return findElementByText(needle) !== null;
}

export function matchesClickText(target: Element, rawNeedle: string): boolean {
  const alts = splitTargetAlternatives(rawNeedle).map((s) => s.toLowerCase());
  if (alts.length === 0 || isInsideUtestHost(target)) return false;

  const interactive = target.closest(CLICK_TEXT_ANCESTOR);
  if (interactive) {
    const text = (
      getRenderedText(interactive) ||
      interactive.getAttribute('aria-label')?.trim().toLowerCase() ||
      (interactive as HTMLInputElement).value?.trim().toLowerCase() ||
      ''
    );
    return text.length > 0 && text.length <= 300 && alts.some((a) => text.includes(a));
  }

  if (target.children.length > 3) return false;
  const text = (
    getRenderedText(target) ||
    target.getAttribute('aria-label')?.trim().toLowerCase() ||
    (target as HTMLInputElement).value?.trim().toLowerCase() ||
    ''
  );
  return text.length > 0 && text.length <= 160 && alts.some((a) => text.includes(a));
}

export class ElementVisibilityWatcher {
  private observer: MutationObserver | null = null;
  private throttleTimer: number | null = null;

  start(selector: string, onVisible: () => boolean | void) {
    const alts = splitTargetAlternatives(selector);
    this.observe(() => {
      return alts.some((sel) => {
        try {
          const matches = document.querySelectorAll(sel);
          return Array.from(matches).some((el) => isElementVisible(el));
        } catch {
          return false;
        }
      });
    }, onVisible);
  }

  startText(needle: string, onVisible: () => boolean | void) {
    this.observe(() => isVisibleTextMatch(needle), onVisible);
  }

  private observe(predicate: () => boolean, onVisible: () => boolean | void) {
    this.stop();
    const check = () => {
      if (predicate()) {
        const handled = onVisible();
        if (handled !== false) {
          this.stop();
        }
      }
    };

    check();
    this.observer = new MutationObserver(() => {
      if (this.throttleTimer !== null) return;
      this.throttleTimer = window.setTimeout(() => {
        this.throttleTimer = null;
        check();
      }, 150);
    });

    if (document.body) {
      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      });
    }
  }

  stop() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.throttleTimer !== null) {
      window.clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }
  }
}
