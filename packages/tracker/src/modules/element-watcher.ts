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

function getFastText(el: Element): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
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

  // Zero-reflow fast exit when none of the target strings exist anywhere in body textContent
  const bodyFastText = getFastText(document.body);
  if (!bodyFastText || !alts.some((a) => bodyFastText.includes(a))) {
    return null;
  }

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
      // Pre-filter with layout-free textContent before calling innerText / getComputedStyle
      const fastText = getFastText(el);
      if (fastText && alts.some((a) => fastText.includes(a)) && isElementVisible(el)) {
        const rendered = getRenderedText(el);
        if (rendered && alts.some((a) => rendered.includes(a))) {
          best = el;
        }
      }
    }
    current = walker.nextNode();
  }
  return best;
}

export function isVisibleTextMatch(needle: string): boolean {
  return findElementByText(needle) !== null;
}

function getFastActionText(el: Element): string {
  return (
    getFastText(el) ||
    el.getAttribute('aria-label')?.trim().toLowerCase() ||
    (el as HTMLInputElement).value?.trim().toLowerCase() ||
    ''
  );
}

function getElementActionText(el: Element): string {
  return (
    getRenderedText(el) ||
    el.getAttribute('aria-label')?.trim().toLowerCase() ||
    (el as HTMLInputElement).value?.trim().toLowerCase() ||
    ''
  );
}

/**
 * Finds the best visible interactive element matching any `|`-separated label.
 */
export function findClickableElementByText(rawNeedle: string): Element | null {
  const alts = splitTargetAlternatives(rawNeedle).map((s) => s.toLowerCase());
  if (alts.length === 0 || !document.body) return null;

  const candidates = document.querySelectorAll(CLICK_TEXT_ANCESTOR);
  let best: Element | null = null;
  let bestScore = -1;
  let bestLen = Number.POSITIVE_INFINITY;

  for (const el of Array.from(candidates)) {
    if (isInsideUtestHost(el)) continue;
    // Layout-free pre-filter before calling getComputedStyle / getBoundingClientRect / innerText
    const fast = getFastActionText(el);
    if (!fast || fast.length > 400 || !alts.some((a) => fast.includes(a))) continue;
    if (!isElementVisible(el)) continue;
    const text = getElementActionText(el);
    if (!text || text.length > 300 || !alts.some((a) => text.includes(a))) continue;

    let score = 0;
    if (el.closest('dialog[open], [role="dialog"], [role="menu"]')) score += 4;
    if (alts.some((a) => text === a)) score += 2;

    if (score > bestScore || (score === bestScore && text.length < bestLen)) {
      best = el;
      bestScore = score;
      bestLen = text.length;
    }
  }
  return best;
}

/**
 * Finds a visible link or unselected tab matching a route/hash checkpoint target.
 */
export function findNavElementForUrl(rawTarget: string): Element | null {
  const needles = splitTargetAlternatives(rawTarget);
  if (needles.length === 0 || !document.body) return null;

  const findVisible = (selector: string): Element | null => {
    try {
      const matches = document.querySelectorAll(selector);
      return (
        Array.from(matches).find((el) => !isInsideUtestHost(el) && isElementVisible(el)) ?? null
      );
    } catch {
      return null;
    }
  };

  for (const needle of needles) {
    if (needle.startsWith('#')) {
      const slug = needle.slice(1).toLowerCase();
      const hashLink = findVisible(`a[href$="${needle}"]:not([aria-current="page"])`);
      if (hashLink) return hashLink;

      const byTabId =
        findVisible(`#tab-${slug}[aria-selected="false"]`) ??
        findVisible(`[id$="-${slug}"][role="tab"][aria-selected="false"]`);
      if (byTabId) return byTabId;

      const tabs = document.querySelectorAll('[role="tab"][aria-selected="false"], button.tab[aria-selected="false"]');
      const byTabText = Array.from(tabs).find(
        (el) => !isInsideUtestHost(el) && isElementVisible(el) && getRenderedText(el).includes(slug),
      );
      if (byTabText) return byTabText;
    } else if (needle.startsWith('/')) {
      const links = Array.from(document.querySelectorAll('a[href]')).filter(
        (el) =>
          !isInsideUtestHost(el) &&
          isElementVisible(el) &&
          el.getAttribute('aria-current') !== 'page',
      );
      const exact = links.find((el) => el.getAttribute('href') === needle);
      if (exact) return exact;
      const partial = links.find((el) => (el.getAttribute('href') ?? '').includes(needle));
      if (partial) return partial;
    }
  }
  return null;
}

export function matchesClickText(target: Element, rawNeedle: string): boolean {
  const alts = splitTargetAlternatives(rawNeedle).map((s) => s.toLowerCase());
  if (alts.length === 0 || isInsideUtestHost(target)) return false;

  const interactive = target.closest(CLICK_TEXT_ANCESTOR);
  if (interactive) {
    const text = getElementActionText(interactive);
    return text.length > 0 && text.length <= 300 && alts.some((a) => text.includes(a));
  }

  if (target.children.length > 3) return false;
  const text = getElementActionText(target);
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
