import type { HintSource } from '@utest/shared';
import type { RunnerMission } from './types.js';

export interface GuardrailCallbacks {
  onStrictGuardBlocked: (el: Element, message: string) => void;
  onAutoHint: (source: HintSource, detail?: string) => void;
  onOffPath: (url: string) => void;
  onBackOnPath: () => void;
}

export class GuardrailEngine {
  private mission: RunnerMission | null = null;
  private callbacks: GuardrailCallbacks;
  private lastToastAt = 0;
  private offPathUrls = new Set<string>();
  private lastValidUrl: string = window.location.pathname + window.location.search;

  constructor(callbacks: GuardrailCallbacks) {
    this.callbacks = callbacks;
  }

  setMission(mission: RunnerMission | null) {
    this.mission = mission;
    this.offPathUrls.clear();
    this.lastValidUrl = window.location.pathname + window.location.search;
  }

  getLastValidUrl(): string {
    return this.lastValidUrl;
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
      if (allowed.length > 0) {
        violated = !allowed.some((sel) => {
          try {
            return Boolean(target.closest(sel));
          } catch {
            return false;
          }
        });
      }
    }

    if (violated) {
      const now = Date.now();
      const showToast = now - this.lastToastAt > 1500;
      if (showToast) {
        this.lastToastAt = now;
      }
      this.callbacks.onStrictGuardBlocked(
        target,
        showToast ? cfg.strictGuardMessage : '',
      );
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

    const pathname = currentPath.split('?')[0] || '/';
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
      const cleanPat = pat.startsWith('http')
        ? (() => {
            try {
              return new URL(pat).pathname;
            } catch {
              return pat;
            }
          })()
        : pat;
      return pathname === cleanPat || pathname.includes(cleanPat);
    });

    if (isAllowed) {
      this.lastValidUrl = currentPath;
      this.callbacks.onBackOnPath();
      return false;
    }

    if (!this.offPathUrls.has(pathname)) {
      this.offPathUrls.add(pathname);
      this.callbacks.onOffPath(pathname);
      this.callbacks.onAutoHint('auto_off_path', pathname);
    } else {
      this.callbacks.onOffPath(pathname);
    }
    return true;
  }
}
