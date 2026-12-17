import { nativeAddListener, nativeFetch, nativeRemoveListener } from './native-dom.js';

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

export class BeaconQueue {
  private queue: ClickEventPayload[] = [];
  private timer: number | null = null;
  private apiOrigin: string;
  private sessionToken: string;
  private isPreview: boolean;
  private boundVis = () => {
    if (document.visibilityState === 'hidden') {
      this.flush(true);
    }
  };
  private boundHide = () => this.flush(true);

  constructor(apiOrigin: string, sessionToken: string, isPreview: boolean) {
    this.apiOrigin = apiOrigin;
    this.sessionToken = sessionToken;
    this.isPreview = isPreview;
  }

  start() {
    this.timer = window.setInterval(() => this.flush(false), 3000);
    nativeAddListener(window, 'visibilitychange', this.boundVis);
    nativeAddListener(window, 'pagehide', this.boundHide);
  }

  push(ev: ClickEventPayload) {
    if (this.isPreview) return;
    this.queue.push(ev);
    if (this.queue.length >= 20) {
      this.flush(false);
    }
  }

  flush(useBeacon: boolean) {
    if (this.isPreview || this.queue.length === 0) return;
    const batch = this.queue.splice(0, 100);
    const body = JSON.stringify({
      sessionToken: this.sessionToken,
      events: batch,
    });
    const url = `${this.apiOrigin}/api/public/ingest/clicks`;

    if (useBeacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
      return;
    }

    nativeFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  }

  stop() {
    this.flush(true);
    nativeRemoveListener(window, 'visibilitychange', this.boundVis);
    nativeRemoveListener(window, 'pagehide', this.boundHide);
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
