import { record } from 'rrweb';
import { gzipSync } from 'fflate';
import { nativeFetch } from './native-dom.js';

const MAX_REPLAY_BYTES = 5 * 1024 * 1024;
const MAX_DURATION_MS = 30 * 60 * 1000;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export class ReplayRecorder {
  private apiOrigin: string;
  private sessionToken: string;
  private isPreview: boolean;
  private stopFn: (() => void) | undefined;
  private events: unknown[] = [];
  private chunkIndex = 0;
  private totalBytes = 0;
  private startedAt = 0;
  private timer: number | null = null;
  private hasFullSnapshot = false;

  constructor(
    apiOrigin: string,
    sessionToken: string,
    isPreview: boolean,
    initialChunkIndex = 0,
  ) {
    this.apiOrigin = apiOrigin;
    this.sessionToken = sessionToken;
    this.isPreview = isPreview;
    this.chunkIndex = Math.max(0, initialChunkIndex);
  }

  start() {
    if (this.isPreview) return;
    this.startedAt = Date.now();

    this.stopFn = record({
      emit: (event) => {
        if (Date.now() - this.startedAt > MAX_DURATION_MS || this.totalBytes >= MAX_REPLAY_BYTES) {
          this.stop();
          return;
        }
        if ((event as { type?: number }).type === 2) {
          this.hasFullSnapshot = true;
        }
        this.events.push(event);
        if (this.events.length >= 50) {
          this.flush();
        }
      },
      blockSelector: '#utest-root',
      maskInputOptions: { password: true },
      maskTextSelector: '[data-utest-mask]',
    });

    this.timer = window.setInterval(() => this.flush(), 5000);
  }

  flush() {
    if (this.isPreview || this.events.length === 0) return;
    const batch = this.events.splice(0, this.events.length);
    const hasFull = this.hasFullSnapshot;
    this.hasFullSnapshot = false;

    const firstTs = (batch[0] as { timestamp?: number })?.timestamp ?? Date.now();
    const lastTs = (batch[batch.length - 1] as { timestamp?: number })?.timestamp ?? firstTs;

    const jsonBytes = new TextEncoder().encode(JSON.stringify(batch));
    const gz = gzipSync(jsonBytes);
    this.totalBytes += gz.length;

    if (this.totalBytes > MAX_REPLAY_BYTES) {
      this.stop();
      return;
    }

    const payload = {
      sessionToken: this.sessionToken,
      chunkIndex: this.chunkIndex++,
      payloadGzipBase64: uint8ToBase64(gz),
      eventCount: batch.length,
      hasFullSnapshot: hasFull,
      firstTimestampMs: firstTs,
      lastTimestampMs: lastTs,
    };

    nativeFetch(`${this.apiOrigin}/api/public/ingest/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  }

  stop() {
    this.flush();
    if (this.stopFn) {
      this.stopFn();
      this.stopFn = undefined;
    }
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
