import { BeaconQueue } from './beacon-queue.js';
import { GuardrailEngine } from './guardrail.js';
import { nativeAddListener, nativeRemoveListener } from './native-dom.js';
import { generateStableSelector } from './selector-gen.js';

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, summary, details, [role="button"], [role="link"], [contenteditable="true"]';

export interface ClickStatsCallbacks {
  getActiveMissionId: () => string | null;
  isTrackingActive?: () => boolean;
  getRailOffsetPx?: () => number;
  getTopOffsetPx?: () => number;
  onValidClick: (info: {
    target: Element;
    selector: string;
    isWrong: boolean;
    isRage: boolean;
    isDead: boolean;
  }) => void;
}

export class ClickTracker {
  private beacon: BeaconQueue;
  private guardrail: GuardrailEngine;
  private callbacks: ClickStatsCallbacks;
  private enabled: boolean;
  private recentClicks: { x: number; y: number; t: number }[] = [];
  private lastRageAt = 0;
  private boundHandler: (e: MouseEvent) => void;

  constructor(
    beacon: BeaconQueue,
    guardrail: GuardrailEngine,
    callbacks: ClickStatsCallbacks,
    enabled: boolean,
  ) {
    this.beacon = beacon;
    this.guardrail = guardrail;
    this.callbacks = callbacks;
    this.enabled = enabled;
    this.boundHandler = this.handleClick.bind(this);
  }

  start() {
    nativeRemoveListener(window, 'click', this.boundHandler as EventListener, true);
    nativeAddListener(window, 'click', this.boundHandler as EventListener, true);
  }

  ensureStarted() {
    this.start();
  }

  stop() {
    nativeRemoveListener(window, 'click', this.boundHandler as EventListener, true);
  }

  private getViewportBucket(): 'desktop' | 'tablet' | 'mobile' {
    const railOffset = this.callbacks.getRailOffsetPx?.() ?? 0;
    const w = Math.max(1, window.innerWidth - railOffset);
    if (w <= 767) return 'mobile';
    if (w <= 1023) return 'tablet';
    return 'desktop';
  }

  private isDeadClickTarget(el: Element): boolean {
    const tag = el.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body') return false;
    if (el.closest(INTERACTIVE_SELECTOR)) return false;
    const style = window.getComputedStyle(el);
    if (style.cursor === 'pointer') return false;
    return true;
  }

  private handleClick(e: MouseEvent) {
    if (this.callbacks.isTrackingActive && !this.callbacks.isTrackingActive()) {
      return;
    }

    const path = e.composedPath();
    if (
      path.some(
        (node) =>
          node instanceof Element &&
          (node.id === 'utest-root' || node.id === 'utest-picker-root'),
      )
    ) {
      return;
    }

    const target = e.target as Element | null;
    if (!target) return;

    const isWrong = this.guardrail.checkStrictGuard(target);
    if (isWrong) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }

    const now = Date.now();
    this.recentClicks = this.recentClicks.filter((c) => now - c.t <= 1000);
    this.recentClicks.push({ x: e.clientX, y: e.clientY, t: now });

    let isRage = false;
    if (this.recentClicks.length >= 3 && now - this.lastRageAt > 1500) {
      const first = this.recentClicks[0];
      const allClose = this.recentClicks.every(
        (c) => Math.hypot(c.x - first.x, c.y - first.y) <= 30,
      );
      if (allClose) {
        isRage = true;
        this.lastRageAt = now;
        this.recentClicks = [];
      }
    }

    const isDead = !isWrong && this.isDeadClickTarget(target);
    const selector = generateStableSelector(target);

    this.callbacks.onValidClick({
      target,
      selector,
      isWrong,
      isRage,
      isDead,
    });

    if (!this.enabled) return;

    const railOffset = this.callbacks.getRailOffsetPx?.() ?? 0;
    const topOffset = this.callbacks.getTopOffsetPx?.() ?? 0;
    const effectiveVw = Math.max(1, window.innerWidth - railOffset);
    const docW = Math.max(document.documentElement.scrollWidth, effectiveVw, 1);
    const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight - topOffset, 1);
    const pageX = Math.max(0, Math.round(e.pageX - railOffset));
    const pageY = Math.max(0, Math.round(e.pageY - topOffset));
    const xPct = Math.min(100, Math.max(0, Math.round((pageX / docW) * 10000) / 100));
    const yPct = Math.min(100, Math.max(0, Math.round((pageY / docH) * 10000) / 100));

    this.beacon.push({
      missionId: this.callbacks.getActiveMissionId(),
      pageUrl: window.location.pathname,
      viewportBucket: this.getViewportBucket(),
      xPct,
      yPct,
      pageX,
      pageY,
      docW,
      docH,
      isWrongClick: isWrong,
      isRageClick: isRage,
      isDeadClick: isDead,
      cssSelector: selector.slice(0, 255),
      elementTag: target.tagName.slice(0, 32),
      elementText: (target.textContent || '').trim().slice(0, 120),
      timestampMs: now,
    });
  }
}
