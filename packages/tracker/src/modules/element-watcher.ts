export function isElementVisible(el: Element): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export class ElementVisibilityWatcher {
  private observer: MutationObserver | null = null;
  private throttleTimer: number | null = null;

  start(selector: string, onVisible: () => void) {
    this.stop();
    const check = () => {
      try {
        const el = document.querySelector(selector);
        if (el && isElementVisible(el)) {
          this.stop();
          onVisible();
        }
      } catch {
        // invalid selector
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
