import { nativeAddListener, nativeFetch, nativeRemoveListener } from './native-dom.js';
import {
  clearBufferedItems,
  readBufferedItems,
  writeBufferedItems,
  type StorageLike,
} from './offline-queue.js';

export interface ClickEventPayload {
  missionId: string | null;
  pageUrl: string;
  viewportBucket: 'desktop' | 'tablet' | 'mobile';
  xPct: number;
  yPct: number;
  pageX: number;
  pageY: number;
  docW: number;
  docH: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
  cssSelector: string;
  elementTag: string;
  elementText: string;
  timestampMs: number;
}

const MAX_OFFLINE_CLICKS = 250;

function getSafeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export class BeaconQueue {
  private queue: ClickEventPayload[] = [];
  private timer: number | null = null;
  private apiOrigin: string;
  private sessionToken: string;
  private isPreview: boolean;
  private storageKey: string;
  private flushing = false;

  private boundVis = () => {
    if (document.visibilityState === 'hidden') {
      this.flush(true);
    }
  };
  private boundHide = () => this.flush(true);
  private boundOnline = () => this.flush(false);

  constructor(apiOrigin: string, sessionToken: string, isPreview: boolean) {
    this.apiOrigin = apiOrigin;
    this.sessionToken = sessionToken;
    this.isPreview = isPreview;
    this.storageKey = `__utest_clickq_${sessionToken.slice(0, 12)}`;
  }

  private persistQueue() {
    if (this.isPreview) return;
    writeBufferedItems(getSafeLocalStorage(), this.storageKey, this.queue, MAX_OFFLINE_CLICKS);
  }

  start() {
    if (!this.isPreview) {
      const recovered = readBufferedItems<ClickEventPayload>(getSafeLocalStorage(), this.storageKey);
      if (recovered.length > 0) {
        this.queue = [...recovered, ...this.queue].slice(-MAX_OFFLINE_CLICKS);
      }
    }
    this.timer = window.setInterval(() => this.flush(false), 3000);
    nativeAddListener(window, 'visibilitychange', this.boundVis);
    nativeAddListener(window, 'pagehide', this.boundHide);
    nativeAddListener(window, 'online', this.boundOnline);
    if (this.queue.length > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      this.flush(false);
    }
  }

  push(ev: ClickEventPayload) {
    if (this.isPreview) return;
    this.queue.push(ev);
    if (this.queue.length > MAX_OFFLINE_CLICKS) {
      this.queue.splice(0, this.queue.length - MAX_OFFLINE_CLICKS);
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.persistQueue();
      return;
    }
    if (this.queue.length >= 20) {
      this.flush(false);
    }
  }

  flush(useBeacon: boolean) {
    if (this.isPreview || this.queue.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.persistQueue();
      return;
    }
    if (!useBeacon && this.flushing) return;

    const batch = this.queue.splice(0, 100);
    const body = JSON.stringify({
      sessionToken: this.sessionToken,
      events: batch,
    });
    const url = `${this.apiOrigin}/api/public/ingest/clicks`;

    if (useBeacon && typeof navigator.sendBeacon === 'function') {
      const queuedByBrowser = navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
      if (!queuedByBrowser) {
        this.queue.unshift(...batch);
        this.persistQueue();
      } else {
        this.persistQueue();
      }
      return;
    }

    this.flushing = true;
    nativeFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    })
      .then((res) => {
        if (!res.ok && res.status >= 500) {
          this.queue.unshift(...batch);
          this.persistQueue();
        } else if (this.queue.length === 0) {
          clearBufferedItems(getSafeLocalStorage(), this.storageKey);
        } else {
          this.persistQueue();
        }
      })
      .catch(() => {
        // Offline or transient mobile network error: preserve clicks in localStorage for auto-retry
        this.queue.unshift(...batch);
        this.persistQueue();
      })
      .finally(() => {
        this.flushing = false;
      });
  }

  stop() {
    this.flush(true);
    nativeRemoveListener(window, 'visibilitychange', this.boundVis);
    nativeRemoveListener(window, 'pagehide', this.boundHide);
    nativeRemoveListener(window, 'online', this.boundOnline);
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
