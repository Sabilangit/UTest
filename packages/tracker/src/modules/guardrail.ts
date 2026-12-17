import { normalizeGuardrailConfig, normalizeRouteUrl, normalizeUrl, type HintSource } from '@utest/shared';
import { matchesClickText } from './element-watcher.js';
import { nativeAddListener, nativeRemoveListener } from './native-dom.js';
import type { RunnerMission } from './types.js';

export interface GuardrailCallbacks {
  onStrictGuardBlocked: (el: Element, message: string) => void;
  onAutoHint: (source: HintSource, detail?: string) => void;
  onOffPath: (url: string) => void;
  onBackOnPath: () => void;
  onIdleOffer?: () => void;
}

export class GuardrailEngine {
  private mission: RunnerMission | null = null;
  private callbacks: GuardrailCallbacks;
  private lastToastAt = 0;
  private offPathUrls = new Set<string>();
  private lastValidUrl: string =
    window.location.pathname + window.location.search + window.location.hash;

  private idleTimer: number | null = null;
  private idleOffered = false;
  private idleCheckHintUsed: (() => boolean) | null = null;
  private idleBoundReset: ((ev: Event) => void) | null = null;

  constructor(callbacks: GuardrailCallbacks) {
    this.callbacks = callbacks;
  }

  setMission(mission: RunnerMission | null) {
    this.stopIdleWatch();
    this.mission = mission
      ? { ...mission, guardrailConfig: normalizeGuardrailConfig(mission.guardrailConfig) }
      : null;
    this.offPathUrls.clear();
    this.idleOffered = false;
    this.lastValidUrl = window.location.pathname + window.location.search + window.location.hash;
  }

  getLastValidUrl(): string {
    return this.lastValidUrl;
  }

  startIdleWatch(isHintAlreadyUsed: () => boolean) {
    this.stopIdleWatch();
    if (!this.mission) return;
    const cfg = this.mission.guardrailConfig;
    if (!cfg.smartFrictionEnabled || !cfg.idleHintSeconds || cfg.idleHintSeconds <= 0) {
      return;
    }

    this.idleCheckHintUsed = isHintAlreadyUsed;
    this.idleBoundReset = (ev: Event) => {
      const path = ev.composedPath?.() ?? [];
      if (
        path.some(
          (n) => n instanceof Element && (n.id === 'utest-root' || n.id === 'utest-picker-root'),
        )
      ) {
        return;
      }
      this.resetIdleTimer();
    };

    for (const evt of ['click', 'keydown', 'input', 'scroll'] as const) {
      nativeAddListener(window, evt, this.idleBoundReset, { capture: true, passive: true });
    }
    this.resetIdleTimer();
  }

  resetIdleTimer() {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (!this.mission || this.idleOffered) return;
    const cfg = this.mission.guardrailConfig;
    if (!cfg.smartFrictionEnabled || cfg.idleHintSeconds <= 0) return;

    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (this.idleOffered) return;
      if (this.idleCheckHintUsed?.()) return;
      this.idleOffered = true;
      this.callbacks.onIdleOffer?.();
    }, cfg.idleHintSeconds * 1000);
  }

  stopIdleWatch() {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.idleBoundReset) {
      for (const evt of ['click', 'keydown', 'input', 'scroll'] as const) {
        nativeRemoveListener(window, evt, this.idleBoundReset, true);
      }
      this.idleBoundReset = null;
    }
    this.idleCheckHintUsed = null;
  }

  checkStrictGuard(target: Element): boolean {
    if (!this.mission) return false;
    const cfg = this.mission.guardrailConfig;
    if (!cfg?.strictGuardEnabled) return false;

    let violated = false;
    if (cfg.strictGuardMode === 'block_list') {
      violated = cfg.blockedSelectors.some((sel) => {
        try {
          return Boolean(target.closest(sel));
        } catch {
          return false;
        }
      });
    } else {
      const allowed = [...cfg.allowedSelectors];
      if (this.mission.successType === 'element_click' && this.mission.successValue) {
        allowed.push(this.mission.successValue);
      }
      const matchesClickTextTarget =
        this.mission.successType === 'click_text' &&
        Boolean(this.mission.successValue) &&
        matchesClickText(target, this.mission.successValue);

      if (allowed.length > 0 || matchesClickTextTarget) {
        const matchedSelector = allowed.some((sel) => {
          try {
            return Boolean(target.closest(sel));
          } catch {
            return false;
          }
        });
        violated = !matchedSelector && !matchesClickTextTarget;
      }
    }

    if (violated) {
      const now = Date.now();
      const showToast = now - this.lastToastAt > 1500;
      if (showToast) {
        this.lastToastAt = now;
      }
      this.callbacks.onStrictGuardBlocked(target, showToast ? cfg.strictGuardMessage : '');
      this.callbacks.onAutoHint('auto_strict_guard', target.tagName);
      return true;
    }

    return false;
  }

  checkSmartFriction(state: {
    usedHint: boolean;
    isRageClick: boolean;
    deadClicks: number;
    clickCount: number;
  }) {
    if (!this.mission || state.usedHint) return;
    const cfg = this.mission.guardrailConfig;
    if (!cfg?.smartFrictionEnabled) return;

    const hitRage = cfg.triggerOnRageClick && state.isRageClick;
    const hitDead = state.deadClicks >= cfg.deadClickThreshold;
    const hitMaxClicks =
      cfg.maxClicksBeforeHint > 0 && state.clickCount >= cfg.maxClicksBeforeHint;

    if (hitRage || hitDead || hitMaxClicks) {
      this.callbacks.onAutoHint(
        'auto_friction',
        hitRage ? 'rage_click' : hitDead ? 'dead_click' : 'max_clicks',
      );
    }
  }

  checkOffPath(currentPath: string): boolean {
    if (!this.mission) return false;
    const cfg = this.mission.guardrailConfig;
    if (!cfg?.offPathGuardEnabled || cfg.allowedUrlPatterns.length === 0) {
      this.lastValidUrl = currentPath;
      this.callbacks.onBackOnPath();
      return false;
    }

    const routeWithHash = normalizeRouteUrl(currentPath);
    const pathnameOnly = normalizeUrl(currentPath);
    const allowedPatterns = [...cfg.allowedUrlPatterns];
    if (this.mission.startUrl) allowedPatterns.push(this.mission.startUrl);
    if (
      (this.mission.successType === 'url_contains' ||
        this.mission.successType === 'url_exact') &&
      this.mission.successValue
    ) {
      allowedPatterns.push(this.mission.successValue);
    }

    const isAllowed = allowedPatterns.some((pat) => {
      if (!pat) return false;
      const cleanPat = pat.startsWith('http') ? normalizeRouteUrl(pat) : pat.trim();
      if (!cleanPat) return false;
      if (cleanPat.includes('#')) {
        return routeWithHash === cleanPat || routeWithHash.includes(cleanPat);
      }
      return (
        pathnameOnly === cleanPat ||
        pathnameOnly.includes(cleanPat) ||
        routeWithHash.includes(cleanPat)
      );
    });

    if (isAllowed) {
      this.lastValidUrl = currentPath;
      this.callbacks.onBackOnPath();
      return false;
    }

    if (!this.offPathUrls.has(routeWithHash)) {
      this.offPathUrls.add(routeWithHash);
      this.callbacks.onOffPath(routeWithHash);
      this.callbacks.onAutoHint('auto_off_path', routeWithHash);
    } else {
      this.callbacks.onOffPath(routeWithHash);
    }
    return true;
  }
}
