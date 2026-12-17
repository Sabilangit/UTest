import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

const HOST_CSS_TEXT = [
  'all: initial !important',
  'position: fixed !important',
  'top: 0 !important',
  'right: 0 !important',
  'bottom: 0 !important',
  'left: 0 !important',
  'width: 100% !important',
  'height: 100% !important',
  'max-width: none !important',
  'max-height: none !important',
  'margin: 0 !important',
  'padding: 0 !important',
  'border: 0 !important',
  'outline: 0 !important',
  'background: transparent !important',
  'overflow: visible !important',
  'pointer-events: none !important',
  'z-index: 2147483647 !important',
  'display: block !important',
  'visibility: visible !important',
  'opacity: 1 !important',
  'transform: none !important',
  'filter: none !important',
  'contain: none !important',
  'isolation: auto !important',
].join('; ') + ';';

const BUBBLE_STOP_EVENTS = [
  'pointerdown',
  'mousedown',
  'mouseup',
  'click',
  'touchstart',
  'focusin',
] as const;

type PopoverEl = HTMLElement & {
  showPopover?: () => void;
  hidePopover?: () => void;
};

function supportsPopover(el: HTMLElement): el is PopoverEl {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const target = el as PopoverEl;
  return (
    'popover' in proto &&
    typeof target.showPopover === 'function' &&
    typeof target.hidePopover === 'function'
  );
}

function findTopmostModalDialog(): HTMLDialogElement | null {
  try {
    const modals = document.querySelectorAll('dialog:modal');
    if (modals.length === 0) return null;
    return modals[modals.length - 1] as HTMLDialogElement;
  } catch {
    return null;
  }
}

export class TopLayerHostManager {
  private host: HTMLDivElement;
  private observer: MutationObserver | null = null;
  private rafId: number | null = null;
  private isPromoting = false;
  private paused = false;
  private pendingPromote = false;
  private pendingCycle = false;
  private mounted = false;

  private boundStopBubble = (ev: Event) => {
    ev.stopPropagation();
  };

  private boundToggle = (ev: Event) => {
    if (ev.target === this.host) return;
    const newState = (ev as Event & { newState?: string }).newState;
    if (!newState || newState === 'open') {
      this.schedulePromote(true);
    }
  };

  private boundDialogClose = (ev: Event) => {
    if (ev.target instanceof HTMLDialogElement) {
      this.schedulePromote(false);
    }
  };

  constructor(host: HTMLDivElement) {
    this.host = host;
  }

  mount() {
    if (this.mounted) return;
    this.mounted = true;

    this.applyHostStyles();
    if (supportsPopover(this.host)) {
      this.host.setAttribute('popover', 'manual');
    }

    for (const evt of BUBBLE_STOP_EVENTS) {
      nativeAddListener(this.host, evt, this.boundStopBubble, false);
    }

    this.promote(false);

    this.observer = new MutationObserver((mutations) => {
      if (this.isPromoting) return;
      let shouldPromote = !this.host.isConnected;
      let forceCycle = false;

      if (!shouldPromote) {
        for (const m of mutations) {
          if (m.target === this.host || this.host.contains(m.target)) continue;

          if (m.type === 'attributes') {
            shouldPromote = true;
            forceCycle = true;
            break;
          }

          if (m.type === 'childList') {
            if (
              m.target === document.documentElement ||
              m.target === document.body
            ) {
              if (m.addedNodes.length > 0 || m.removedNodes.length > 0) {
                shouldPromote = true;
                forceCycle = m.addedNodes.length > 0;
                break;
              }
            }

            for (const node of Array.from(m.addedNodes)) {
              if (!(node instanceof Element)) continue;
              if (
                node.tagName === 'DIALOG' ||
                node.hasAttribute('popover') ||
                node.querySelector('dialog, [popover]') !== null
              ) {
                shouldPromote = true;
                forceCycle = true;
                break;
              }
            }
            if (shouldPromote) break;
          }
        }
      }

      if (shouldPromote) {
        this.schedulePromote(forceCycle);
      }
    });

    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'popover'],
    });

    nativeAddListener(document, 'toggle', this.boundToggle, true);
    nativeAddListener(document, 'close', this.boundDialogClose, true);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused && this.pendingPromote) {
      const cycle = this.pendingCycle;
      this.pendingPromote = false;
      this.pendingCycle = false;
      this.schedulePromote(cycle);
    }
  }

  private static hostSheetMounted = false;

  private applyHostStyles() {
    if ('adoptedStyleSheets' in document && typeof CSSStyleSheet !== 'undefined') {
      if (!TopLayerHostManager.hostSheetMounted) {
        try {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`#utest-root, #utest-picker-root { ${HOST_CSS_TEXT} }`);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          TopLayerHostManager.hostSheetMounted = true;
          return;
        } catch {
          // fallback below if adoptedStyleSheets rejects
        }
      } else {
        return;
      }
    }
    if (this.host.style.cssText !== HOST_CSS_TEXT) {
      this.host.style.cssText = HOST_CSS_TEXT;
    }
  }

  private schedulePromote(forceCycle: boolean) {
    if (!this.mounted) return;
    if (this.paused) {
      this.pendingPromote = true;
      this.pendingCycle = this.pendingCycle || forceCycle;
      return;
    }
    this.pendingCycle = this.pendingCycle || forceCycle;
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      const cycle = this.pendingCycle;
      this.pendingCycle = false;
      this.promote(cycle);
    });
  }

  promote(forceCycle = false) {
    if (!this.mounted) return;
    if (this.paused) {
      this.pendingPromote = true;
      this.pendingCycle = this.pendingCycle || forceCycle;
      return;
    }

    this.isPromoting = true;
    try {
      const targetContainer = findTopmostModalDialog() ?? document.documentElement;
      if (this.host.parentNode !== targetContainer) {
        targetContainer.appendChild(this.host);
      } else if (
        targetContainer === document.documentElement &&
        document.documentElement.lastElementChild !== this.host
      ) {
        document.documentElement.appendChild(this.host);
      }

      this.applyHostStyles();

      if (supportsPopover(this.host)) {
        let isOpen = false;
        try {
          isOpen = this.host.matches(':popover-open');
        } catch {
          isOpen = false;
        }
        if (!isOpen) {
          try {
            this.host.showPopover?.();
          } catch {
            // ignore if element cannot enter popover state yet
          }
        } else if (forceCycle) {
          try {
            this.host.hidePopover?.();
            this.host.showPopover?.();
          } catch {
            // ignore
          }
        }
      }
    } finally {
      this.isPromoting = false;
    }
  }

  destroy() {
    if (!this.mounted) return;
    this.mounted = false;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    nativeRemoveListener(document, 'toggle', this.boundToggle, true);
    nativeRemoveListener(document, 'close', this.boundDialogClose, true);
    for (const evt of BUBBLE_STOP_EVENTS) {
      nativeRemoveListener(this.host, evt, this.boundStopBubble, false);
    }

    if (supportsPopover(this.host)) {
      try {
        if (this.host.matches(':popover-open')) {
          this.host.hidePopover?.();
        }
      } catch {
        // ignore
      }
    }
    this.host.remove();
  }
}
