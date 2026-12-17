const CLICK_TEXT_ANCESTOR =
  'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], label, summary';

function isInsideUtestHost(el: Element): boolean {
  return Boolean(el.closest('#utest-root, #utest-picker-root'));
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

export function findElementByText(needle: string): Element | null {
  const clean = needle.trim().toLowerCase();
  if (!clean || !document.body) return null;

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
  let current: Node | null = walker.currentNode;
  while (current) {
    const el = current as Element;
    const text = (el.textContent || '').trim().toLowerCase();
    if (text.includes(clean) && isElementVisible(el)) {
      best = el;
    }
    current = walker.nextNode();
  }
  return best;
}

export function isVisibleTextMatch(needle: string): boolean {
  return findElementByText(needle) !== null;
}

export function matchesClickText(target: Element, needle: string): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean || isInsideUtestHost(target)) return false;

  const interactive = target.closest(CLICK_TEXT_ANCESTOR);
  const candidate = interactive || target;
  const text = (
    (candidate as HTMLElement).innerText ||
    candidate.textContent ||
    candidate.getAttribute('aria-label') ||
    (candidate as HTMLInputElement).value ||
    ''
  )
    .trim()
    .toLowerCase();
  return text.includes(clean);
}

export class ElementVisibilityWatcher {
  private observer: MutationObserver | null = null;
  private throttleTimer: number | null = null;

  start(selector: string, onVisible: () => void) {
    this.observe(() => {
      try {
        const el = document.querySelector(selector);
        return Boolean(el && isElementVisible(el));
      } catch {
        return false;
      }
    }, onVisible);
  }

  startText(needle: string, onVisible: () => void) {
    this.observe(() => isVisibleTextMatch(needle), onVisible);
  }

  private observe(predicate: () => boolean, onVisible: () => void) {
    this.stop();
    const check = () => {
      if (predicate()) {
        this.stop();
        onVisible();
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
