import {
  computeDodgePosition,
  rectsOverlap,
  type DockCorner,
  type FloatingPoint,
  type RectBox,
} from '@utest/shared';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

export interface AutoDodgeCallbacks {
  getPanelRect: () => RectBox | null;
  isEligible: () => boolean;
  getTargetElements: () => Element[];
  onDodgePoint: (point: FloatingPoint, corner: DockCorner) => void;
  onDodgeCollapse: () => void;
  onGhostChange: (ghosted: boolean) => void;
}

function toRectBox(r: DOMRect): RectBox {
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

function isEditableOrInteractiveFocus(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

function isRectInViewport(r: RectBox): boolean {
  if (r.width <= 0 || r.height <= 0) return false;
  return (
    r.bottom > 0 &&
    r.right > 0 &&
    r.top < window.innerHeight &&
    r.left < window.innerWidth
  );
}

/**
 * Automatically moves or softly ghosts the floating panel when it obstructs
 * focused form controls, active task targets, or while the user is scrolling.
 */
export class AutoDodgeController {
  private callbacks: AutoDodgeCallbacks;
  private boundFocusIn: ((e: FocusEvent) => void) | null = null;
  private boundFocusOut: ((e: FocusEvent) => void) | null = null;
  private boundScroll: (() => void) | null = null;
  private scrollClearTimer: number | null = null;
  private scrollThrottleTimer: number | null = null;
  private targetCheckTimer: number | null = null;
  private lastDodgedElement: Element | null = null;
  private lastDodgeAt = 0;
  private ghosted = false;

  constructor(callbacks: AutoDodgeCallbacks) {
    this.callbacks = callbacks;
  }

  start() {
    this.stop();

    this.boundFocusIn = (ev: FocusEvent) => {
      const target = ev.target as Element | null;
      if (!target || target.closest('#utest-root, #utest-picker-root')) return;
      if (!isEditableOrInteractiveFocus(target)) return;
      if (!this.callbacks.isEligible()) return;

      const dodged = this.tryDodgeObstacle(target);
      if (!dodged) {
        this.setGhost(true);
      }
    };

    this.boundFocusOut = (ev: FocusEvent) => {
      const next = ev.relatedTarget as Element | null;
      if (next && !next.closest('#utest-root, #utest-picker-root') && isEditableOrInteractiveFocus(next)) {
        return;
      }
      this.lastDodgedElement = null;
    this.setGhost(false);
    };

    this.boundScroll = () => {
      if (this.scrollThrottleTimer !== null) return;
      this.scrollThrottleTimer = window.setTimeout(() => {
        this.scrollThrottleTimer = null;
        if (!this.callbacks.isEligible()) return;
        this.setGhost(true);
        if (this.scrollClearTimer !== null) window.clearTimeout(this.scrollClearTimer);
        this.scrollClearTimer = window.setTimeout(() => {
          this.scrollClearTimer = null;
          this.lastDodgedElement = null;
    this.setGhost(false);
        }, 650);
      }, 90);
    };

    nativeAddListener(document, 'focusin', this.boundFocusIn as EventListener, true);
    nativeAddListener(document, 'focusout', this.boundFocusOut as EventListener, true);
    nativeAddListener(window, 'scroll', this.boundScroll, { passive: true });
  }

  checkTargets(delayMs = 350) {
    if (this.targetCheckTimer !== null) {
      window.clearTimeout(this.targetCheckTimer);
    }
    this.targetCheckTimer = window.setTimeout(() => {
      this.targetCheckTimer = null;
      if (!this.callbacks.isEligible()) return;
      const targets = this.callbacks.getTargetElements();
      for (const el of targets) {
        if (!document.contains(el)) continue;
        if (el.closest('#utest-root, #utest-picker-root')) continue;
        if (this.tryDodgeObstacle(el)) break;
      }
    }, delayMs);
  }

  resetMemory() {
    this.lastDodgedElement = null;
    this.lastDodgeAt = 0;
  }

  private setGhost(next: boolean) {
    if (this.ghosted === next) return;
    this.ghosted = next;
    this.callbacks.onGhostChange(next);
  }

  private tryDodgeObstacle(obstacle: Element): boolean {
    const now = Date.now();
    if (this.lastDodgedElement && !document.contains(this.lastDodgedElement)) {
      this.lastDodgedElement = null;
    }
    if (this.lastDodgedElement === obstacle && now - this.lastDodgeAt < 1500) {
      return false;
    }

    const panelRect = this.callbacks.getPanelRect();
    if (!panelRect) return false;

    const rawObRect = obstacle.getBoundingClientRect();
    const obRect = toRectBox(rawObRect);
    if (!isRectInViewport(obRect)) return false;
    if (!rectsOverlap(panelRect, obRect, 10)) return false;

    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const dodge = computeDodgePosition(panelRect, obRect, viewport);

    this.lastDodgedElement = obstacle;
    this.lastDodgeAt = now;

    if (dodge) {
      this.callbacks.onDodgePoint(dodge.point, dodge.corner);
    } else {
      this.callbacks.onDodgeCollapse();
    }
    return true;
  }

  stop() {
    if (this.boundFocusIn) {
      nativeRemoveListener(document, 'focusin', this.boundFocusIn as EventListener, true);
      this.boundFocusIn = null;
    }
    if (this.boundFocusOut) {
      nativeRemoveListener(document, 'focusout', this.boundFocusOut as EventListener, true);
      this.boundFocusOut = null;
    }
    if (this.boundScroll) {
      nativeRemoveListener(window, 'scroll', this.boundScroll);
      this.boundScroll = null;
    }
    if (this.scrollClearTimer !== null) {
      window.clearTimeout(this.scrollClearTimer);
      this.scrollClearTimer = null;
    }
    if (this.scrollThrottleTimer !== null) {
      window.clearTimeout(this.scrollThrottleTimer);
      this.scrollThrottleTimer = null;
    }
    if (this.targetCheckTimer !== null) {
      window.clearTimeout(this.targetCheckTimer);
      this.targetCheckTimer = null;
    }
    this.lastDodgedElement = null;
    this.setGhost(false);
  }
}
