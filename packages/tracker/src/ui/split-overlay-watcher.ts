import type { RectBox, ViewportSize } from '@utest/shared';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';

export interface OverlayStyleSnapshot {
  position: string;
  zIndex: number;
  display: string;
  visibility: string;
  opacity: number;
  pointerEvents: string;
  isTopLayer: boolean;
  isDialogSemantics: boolean;
}

export interface OverlayCollisionDecision {
  shouldAutoFloat: boolean;
  nextLastCollidingAt: number;
}

export const OVERLAY_EXIT_GRACE_MS = 320;
const MIN_OVERLAY_DIM_PX = 40;
const ENTER_HYSTERESIS_PX = 8;
const EXIT_HYSTERESIS_PX = 8;

const DIALOG_OR_PORTAL_SELECTOR = [
  'dialog[open]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[data-radix-popper-content-wrapper]',
  '[data-floating-ui-portal]',
].join(', ');

export function isPersistentEdgeChrome(rect: RectBox, viewport: ViewportSize): boolean {
  const isWide = rect.width >= viewport.width * 0.72;
  if (!isWide) return false;
  const isThinTopBar = rect.top <= 12 && rect.height <= 104;
  const isThinBottomBar = rect.bottom >= viewport.height - 12 && rect.height <= 96;
  return isThinTopBar || isThinBottomBar;
}

export function isFullViewportBox(rect: RectBox, viewport: ViewportSize): boolean {
  return (
    rect.left <= 6 &&
    rect.top <= 6 &&
    rect.width >= viewport.width - 12 &&
    rect.height >= viewport.height - 12
  );
}

export function isOverlayStyleVisible(style: OverlayStyleSnapshot): boolean {
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
    return false;
  }
  if (style.opacity <= 0.05) return false;
  if (style.pointerEvents === 'none' && !style.isTopLayer && !style.isDialogSemantics) {
    return false;
  }
  return true;
}

export function isOutOfFlowOverlayStyle(style: OverlayStyleSnapshot): boolean {
  if (style.isTopLayer) return true;
  if (style.position === 'fixed') return true;
  if (style.isDialogSemantics && (style.position === 'absolute' || style.position === 'sticky')) {
    return true;
  }
  if (style.position === 'absolute' && style.zIndex >= 10) {
    return true;
  }
  return false;
}

export function doesOverlayCollideWithLeftRail(
  rect: RectBox,
  railWidth: number,
  viewport: ViewportSize,
  currentlyAutoFloated: boolean,
): boolean {
  if (railWidth <= 0) return false;
  if (rect.width < MIN_OVERLAY_DIM_PX || rect.height < MIN_OVERLAY_DIM_PX) return false;
  if (rect.bottom <= 8 || rect.top >= viewport.height - 8) return false;
  if (rect.right <= 8 || rect.left >= viewport.width - 8) return false;

  if (currentlyAutoFloated) {
    return rect.left < railWidth + EXIT_HYSTERESIS_PX && rect.right > 4;
  }
  return rect.left < railWidth - ENTER_HYSTERESIS_PX && rect.right > 12;
}

export function evaluateOverlayAutoFloat(
  hasCollision: boolean,
  currentlyAutoFloated: boolean,
  nowMs: number,
  lastCollidingAt: number,
  graceMs = OVERLAY_EXIT_GRACE_MS,
): OverlayCollisionDecision {
  if (hasCollision) {
    return { shouldAutoFloat: true, nextLastCollidingAt: nowMs };
  }
  if (currentlyAutoFloated && nowMs - lastCollidingAt < graceMs) {
    return { shouldAutoFloat: true, nextLastCollidingAt: lastCollidingAt };
  }
  return { shouldAutoFloat: false, nextLastCollidingAt: lastCollidingAt };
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

function isUtestElement(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('#utest-root, #utest-picker-root'));
}

function hasDialogSemantics(el: Element): boolean {
  if (el.tagName === 'DIALOG' && el.hasAttribute('open')) return true;
  const role = el.getAttribute('role');
  if (role === 'dialog' || role === 'alertdialog') return true;
  if (el.getAttribute('aria-modal') === 'true') return true;
  return false;
}

function isElementTopLayer(el: Element): boolean {
  try {
    if (el.tagName === 'DIALOG' && el.matches(':modal')) return true;
    if (el.matches(':popover-open')) return true;
  } catch {
    // ignore unsupported pseudo-class
  }
  return false;
}

function readStyleSnapshot(el: Element): OverlayStyleSnapshot {
  const cs = window.getComputedStyle(el);
  const parsedZ = Number.parseInt(cs.zIndex, 10);
  const parsedOpacity = Number.parseFloat(cs.opacity);
  return {
    position: cs.position,
    zIndex: Number.isFinite(parsedZ) ? parsedZ : 0,
    display: cs.display,
    visibility: cs.visibility,
    opacity: Number.isFinite(parsedOpacity) ? parsedOpacity : 1,
    pointerEvents: cs.pointerEvents,
    isTopLayer: isElementTopLayer(el),
    isDialogSemantics: hasDialogSemantics(el),
  };
}

function isBackdropContainer(el: Element, rect: RectBox, viewport: ViewportSize): boolean {
  if (!isFullViewportBox(rect, viewport)) return false;
  return el.childElementCount > 0;
}

function findVisibleContentBoxInBackdrop(
  backdrop: Element,
  railWidth: number,
  viewport: ViewportSize,
  currentlyAutoFloated: boolean,
): RectBox | null {
  const queue: Element[] = Array.from(backdrop.children);
  let inspected = 0;

  while (queue.length > 0 && inspected < 40) {
    const child = queue.shift()!;
    inspected += 1;
    if (isUtestElement(child)) continue;

    const st = readStyleSnapshot(child);
    if (!isOverlayStyleVisible(st)) continue;

    const rect = toRectBox(child.getBoundingClientRect());
    if (rect.width < MIN_OVERLAY_DIM_PX || rect.height < MIN_OVERLAY_DIM_PX) continue;

    if (isFullViewportBox(rect, viewport)) {
      if (child.childElementCount > 0) {
        queue.push(...Array.from(child.children));
        continue;
      }
      // Leaf full-screen opaque surface (e.g. lightbox/takeover)
      if (doesOverlayCollideWithLeftRail(rect, railWidth, viewport, currentlyAutoFloated)) {
        return rect;
      }
      continue;
    }

    if (doesOverlayCollideWithLeftRail(rect, railWidth, viewport, currentlyAutoFloated)) {
      return rect;
    }
  }

  return null;
}

export interface SplitOverlayWatcherCallbacks {
  isEnabled: () => boolean;
  isAutoFloated: () => boolean;
  getVirtualRailWidthPx: () => number;
  onCollisionChange: (colliding: boolean, obstacleRect: RectBox | null) => void;
}

/**
 * Watches for target-website floating panels, drawers, modals, or popovers
 * that overlap the left split-screen rail zone [0, railWidth].
 *
 * When a collision is detected, notifies MissionBarUI to auto-float into a
 * compact strip; once the target overlay closes or leaves the left rail zone,
 * notifies MissionBarUI to smoothly dock back to split-screen left.
 */
export class SplitOverlayWatcher {
  private callbacks: SplitOverlayWatcherCallbacks;
  private observer: MutationObserver | null = null;
  private trackedOverlays = new Set<Element>();
  private ignoredOverlays = new WeakSet<Element>();
  private baselineFullShells = new WeakSet<Element>();
  private lastCollidingAt = 0;
  private evalThrottleTimer: number | null = null;
  private graceExitTimer: number | null = null;
  private activePollTimer: number | null = null;
  private clickFollowupTimers: number[] = [];
  private baselineTimer: number | null = null;
  private started = false;
  private paused = false;

  private boundInteraction: ((ev: Event) => void) | null = null;
  private boundKeyDown: ((ev: KeyboardEvent) => void) | null = null;
  private boundToggle: ((ev: Event) => void) | null = null;
  private boundResize: (() => void) | null = null;

  constructor(callbacks: SplitOverlayWatcherCallbacks) {
    this.callbacks = callbacks;
  }

  start() {
    if (this.started || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.started = true;

    this.captureBaselineShells();
    this.baselineTimer = window.setTimeout(() => {
      this.baselineTimer = null;
      this.captureBaselineShells();
      this.scheduleEvaluate(0);
    }, 450);

    this.observer = new MutationObserver((mutations) => {
      if (this.paused) return;
      let relevant = false;
      for (const m of mutations) {
        const target = m.target as Element | null;
        if (target === document.documentElement && m.type === 'attributes') {
          // Ignore MissionBarUI's own syncPageOffset / restorePageOffset writes on <html>
          continue;
        }
        if (target && isUtestElement(target)) continue;
        if (m.type === 'childList') {
          const hasNonUtestNode =
            Array.from(m.addedNodes).some((n) => !(n instanceof Element) || !isUtestElement(n)) ||
            Array.from(m.removedNodes).some((n) => !(n instanceof Element) || !isUtestElement(n));
          if (hasNonUtestNode) {
            relevant = true;
            break;
          }
        } else if (m.type === 'attributes') {
          relevant = true;
          break;
        }
      }
      if (relevant) {
        this.scheduleEvaluate(110);
      }
    });

    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'open', 'hidden', 'aria-hidden', 'aria-modal', 'data-state', 'data-open'],
    });

    this.boundInteraction = (ev: Event) => {
      if (this.paused) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if (
        path.some(
          (node) =>
            node instanceof Element &&
            (node.id === 'utest-root' || node.id === 'utest-picker-root'),
        )
      ) {
        return;
      }
      // Re-probe right after clicks and after common 250-300ms CSS drawer transitions
      this.scheduleInteractionFollowups();
    };

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (this.paused) return;
      if (ev.key === 'Escape') {
        this.scheduleInteractionFollowups();
      }
    };

    this.boundToggle = (ev: Event) => {
      if (this.paused) return;
      const target = ev.target as Element | null;
      if (target && isUtestElement(target)) return;
      this.scheduleEvaluate(40);
    };

    this.boundResize = () => {
      if (this.paused) return;
      this.scheduleEvaluate(120);
    };

    nativeAddListener(window, 'click', this.boundInteraction, true);
    nativeAddListener(window, 'keydown', this.boundKeyDown as EventListener, true);
    nativeAddListener(document, 'toggle', this.boundToggle, true);
    nativeAddListener(document, 'close', this.boundToggle, true);
    nativeAddListener(window, 'resize', this.boundResize);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused && this.started) {
      this.scheduleEvaluate(60);
    }
  }

  ignoreCurrentOverlays() {
    for (const el of this.trackedOverlays) {
      this.ignoredOverlays.add(el);
    }
    this.trackedOverlays.clear();
    this.stopActivePolling();
  }

  reset() {
    this.trackedOverlays.clear();
    this.ignoredOverlays = new WeakSet<Element>();
    this.lastCollidingAt = 0;
    this.clearTimers();
    this.captureBaselineShells();
    if (this.started && !this.paused) {
      this.scheduleEvaluate(120);
    }
  }

  triggerCheck(delayMs = 120) {
    if (!this.started || this.paused) return;
    this.scheduleEvaluate(delayMs);
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    this.clearTimers();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.boundInteraction) {
      nativeRemoveListener(window, 'click', this.boundInteraction, true);
      this.boundInteraction = null;
    }
    if (this.boundKeyDown) {
      nativeRemoveListener(window, 'keydown', this.boundKeyDown as EventListener, true);
      this.boundKeyDown = null;
    }
    if (this.boundToggle) {
      nativeRemoveListener(document, 'toggle', this.boundToggle, true);
      nativeRemoveListener(document, 'close', this.boundToggle, true);
      this.boundToggle = null;
    }
    if (this.boundResize) {
      nativeRemoveListener(window, 'resize', this.boundResize);
      this.boundResize = null;
    }
    this.trackedOverlays.clear();
  }

  private clearTimers() {
    if (this.evalThrottleTimer !== null) {
      window.clearTimeout(this.evalThrottleTimer);
      this.evalThrottleTimer = null;
    }
    if (this.graceExitTimer !== null) {
      window.clearTimeout(this.graceExitTimer);
      this.graceExitTimer = null;
    }
    if (this.baselineTimer !== null) {
      window.clearTimeout(this.baselineTimer);
      this.baselineTimer = null;
    }
    for (const id of this.clickFollowupTimers) {
      window.clearTimeout(id);
    }
    this.clickFollowupTimers = [];
    this.stopActivePolling();
  }

  private stopActivePolling() {
    if (this.activePollTimer !== null) {
      window.clearInterval(this.activePollTimer);
      this.activePollTimer = null;
    }
  }

  private ensureActivePolling() {
    if (this.activePollTimer !== null) return;
    this.activePollTimer = window.setInterval(() => {
      if (!this.started || this.paused) return;
      if (!this.callbacks.isAutoFloated()) {
        this.stopActivePolling();
        return;
      }
      this.evaluateNow();
    }, 350);
  }

  private scheduleInteractionFollowups() {
    for (const id of this.clickFollowupTimers) {
      window.clearTimeout(id);
    }
    this.clickFollowupTimers = [
      window.setTimeout(() => this.evaluateNow(), 80),
      window.setTimeout(() => this.evaluateNow(), 340),
    ];
  }

  private scheduleEvaluate(delayMs: number) {
    if (this.evalThrottleTimer !== null) return;
    this.evalThrottleTimer = window.setTimeout(() => {
      this.evalThrottleTimer = null;
      this.evaluateNow();
    }, delayMs);
  }

  private captureBaselineShells() {
    if (typeof document === 'undefined' || !document.body) return;
    const viewport: ViewportSize = { width: window.innerWidth, height: window.innerHeight };
    for (const child of Array.from(document.body.children)) {
      if (isUtestElement(child)) continue;
      const st = readStyleSnapshot(child);
      if (st.isTopLayer || st.isDialogSemantics) continue;
      if (st.position !== 'fixed') continue;
      const rect = toRectBox(child.getBoundingClientRect());
      if (isFullViewportBox(rect, viewport)) {
        this.baselineFullShells.add(child);
      }
    }
  }

  private resolveOverlayRoot(el: Element): Element | null {
    let cur: Element | null = el;
    let depth = 0;
    let fixedOrDialogRoot: Element | null = null;

    while (cur && cur !== document.body && cur !== document.documentElement && depth < 14) {
      if (isUtestElement(cur)) return null;
      const st = readStyleSnapshot(cur);
      if (st.isTopLayer || st.isDialogSemantics || st.position === 'fixed') {
        fixedOrDialogRoot = cur;
        if (st.isTopLayer || st.position === 'fixed') break;
      } else if (
        st.position === 'absolute' &&
        st.zIndex >= 10 &&
        (cur.parentElement === document.body ||
          cur.hasAttribute('data-radix-popper-content-wrapper') ||
          cur.hasAttribute('data-floating-ui-portal'))
      ) {
        fixedOrDialogRoot = cur;
      }
      cur = cur.parentElement;
      depth += 1;
    }

    return fixedOrDialogRoot;
  }

  private inspectCandidate(
    el: Element,
    railWidth: number,
    viewport: ViewportSize,
    currentlyAutoFloated: boolean,
  ): RectBox | null {
    if (!el.isConnected || isUtestElement(el)) return null;
    if (this.ignoredOverlays.has(el) || this.baselineFullShells.has(el)) return null;
    if (el === document.body || el === document.documentElement) return null;

    const st = readStyleSnapshot(el);
    if (!isOverlayStyleVisible(st)) return null;
    if (!isOutOfFlowOverlayStyle(st)) return null;

    const rect = toRectBox(el.getBoundingClientRect());
    if (!st.isTopLayer && !st.isDialogSemantics && isPersistentEdgeChrome(rect, viewport)) {
      return null;
    }

    if (isBackdropContainer(el, rect, viewport)) {
      return findVisibleContentBoxInBackdrop(el, railWidth, viewport, currentlyAutoFloated);
    }

    if (!doesOverlayCollideWithLeftRail(rect, railWidth, viewport, currentlyAutoFloated)) {
      return null;
    }

    return rect;
  }

  private collectCandidateOverlays(railWidth: number, viewport: ViewportSize): Set<Element> {
    const candidates = new Set<Element>();

    for (const el of this.trackedOverlays) {
      if (el.isConnected) {
        candidates.add(el);
      }
    }

    // 1. Semantic dialogs, native top-layer <dialog>/[popover], and common portal wrappers
    try {
      document.querySelectorAll(DIALOG_OR_PORTAL_SELECTOR).forEach((el) => {
        if (!isUtestElement(el)) candidates.add(el);
      });
    } catch {
      // ignore selector errors
    }

    try {
      document.querySelectorAll(':popover-open').forEach((el) => {
        if (!isUtestElement(el)) candidates.add(el);
      });
    } catch {
      // ignore browsers without :popover-open support
    }

    // 2. Direct children of <body> (most React/Vue/Tailwind/Bootstrap drawers & modals)
    if (document.body) {
      for (const child of Array.from(document.body.children)) {
        if (!isUtestElement(child)) {
          candidates.add(child);
        }
      }
    }

    // 3. Spatial probes in the left-rail zone [0, railWidth] (catches nested CSS drawers/floating tabs)
    if (typeof document.elementsFromPoint === 'function' && railWidth > 40) {
      const xs = [
        Math.min(28, railWidth * 0.15),
        Math.round(railWidth * 0.5),
        Math.max(36, railWidth - 24),
      ];
      const ys = [
        Math.min(viewport.height - 40, Math.max(115, Math.round(viewport.height * 0.25))),
        Math.round(viewport.height * 0.5),
        Math.max(140, Math.round(viewport.height * 0.76)),
      ];

      for (const x of xs) {
        if (x < 0 || x >= viewport.width) continue;
        for (const y of ys) {
          if (y < 0 || y >= viewport.height) continue;
          const stack = document.elementsFromPoint(x, y);
          for (const hit of stack) {
            if (hit === document.body || hit === document.documentElement) break;
            if (isUtestElement(hit)) continue;
            const root = this.resolveOverlayRoot(hit);
            if (root) {
              candidates.add(root);
              break;
            }
          }
        }
      }
    }

    return candidates;
  }

  private evaluateNow() {
    if (!this.started || this.paused) return;
    if (!this.callbacks.isEnabled()) {
      this.stopActivePolling();
      return;
    }

    const railWidth = this.callbacks.getVirtualRailWidthPx();
    const viewport: ViewportSize = { width: window.innerWidth, height: window.innerHeight };
    const currentlyAutoFloated = this.callbacks.isAutoFloated();
    const candidates = this.collectCandidateOverlays(railWidth, viewport);

    const nextTracked = new Set<Element>();
    let firstCollidingRect: RectBox | null = null;

    for (const candidate of candidates) {
      const hitRect = this.inspectCandidate(candidate, railWidth, viewport, currentlyAutoFloated);
      if (hitRect) {
        nextTracked.add(candidate);
        if (!firstCollidingRect) {
          firstCollidingRect = hitRect;
        }
      }
    }

    this.trackedOverlays = nextTracked;
    const now = Date.now();
    const decision = evaluateOverlayAutoFloat(
      nextTracked.size > 0,
      currentlyAutoFloated,
      now,
      this.lastCollidingAt,
    );
    this.lastCollidingAt = decision.nextLastCollidingAt;

    if (decision.shouldAutoFloat) {
      if (this.graceExitTimer !== null) {
        window.clearTimeout(this.graceExitTimer);
        this.graceExitTimer = null;
      }
      this.ensureActivePolling();
      if (!currentlyAutoFloated) {
        this.callbacks.onCollisionChange(true, firstCollidingRect);
      } else if (nextTracked.size === 0) {
        // Inside exit grace window: schedule exact follow-up when grace expires
        const remaining = Math.max(40, OVERLAY_EXIT_GRACE_MS - (now - this.lastCollidingAt) + 20);
        this.graceExitTimer = window.setTimeout(() => {
          this.graceExitTimer = null;
          this.evaluateNow();
        }, remaining);
      }
      return;
    }

    this.stopActivePolling();
    if (currentlyAutoFloated) {
      this.callbacks.onCollisionChange(false, null);
    }
  }
}
