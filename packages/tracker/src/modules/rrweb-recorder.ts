import { record } from 'rrweb';
import { gzip, gzipSync } from 'fflate';
import { nativeFetch } from './native-dom.js';

const MAX_REPLAY_BYTES = 5 * 1024 * 1024;
const MAX_DURATION_MS = 30 * 60 * 1000;

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(parts.join(''));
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
  private chunkKey: string;

  constructor(
    apiOrigin: string,
    sessionToken: string,
    isPreview: boolean,
    initialChunkIndex = 0,
  ) {
    this.apiOrigin = apiOrigin;
    this.sessionToken = sessionToken;
    this.isPreview = isPreview;
    this.chunkKey = `__utest_rchunk_${sessionToken.slice(0, 12)}`;
    let storedChunk = 0;
    try {
      const raw = sessionStorage.getItem(this.chunkKey);
      if (raw) storedChunk = Math.max(0, Number(raw) || 0);
    } catch {
      // ignore storage failure
    }
    this.chunkIndex = Math.max(0, initialChunkIndex, storedChunk);
  }

  private persistNextChunkIndex() {
    try {
      sessionStorage.setItem(this.chunkKey, String(this.chunkIndex));
    } catch {
      // ignore storage failure
    }
  }

  private dispatchChunk(
    gz: Uint8Array,
    seqIdx: number,
    eventCount: number,
    hasFull: boolean,
    firstTs: number,
    lastTs: number,
  ) {
    this.totalBytes += gz.length;
    if (this.totalBytes > MAX_REPLAY_BYTES) {
      this.stop();
      return;
    }

    const payload = {
      sessionToken: this.sessionToken,
      chunkIndex: seqIdx,
      payloadGzipBase64: uint8ToBase64(gz),
      eventCount,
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
          this.flush(false);
        }
      },
      blockSelector: '#utest-root',
      maskInputOptions: { password: true },
      maskTextSelector: '[data-utest-mask]',
      sampling: {
        mousemove: 50,
        mouseInteraction: true,
        scroll: 150,
        media: 800,
        input: 'last',
      },
      slimDOMOptions: {
        script: true,
        comment: true,
        headFavicon: true,
        headWhitespace: true,
      },
    });

    this.timer = window.setInterval(() => this.flush(false), 5000);
  }

  flush(sync = false) {
    if (this.isPreview || this.events.length === 0) return;
    const batch = this.events.splice(0, this.events.length);
    const hasFull = this.hasFullSnapshot;
    this.hasFullSnapshot = false;

    const seqIdx = this.chunkIndex++;
    this.persistNextChunkIndex();

    const firstTs = (batch[0] as { timestamp?: number })?.timestamp ?? Date.now();
    const lastTs = (batch[batch.length - 1] as { timestamp?: number })?.timestamp ?? firstTs;
    const jsonBytes = new TextEncoder().encode(JSON.stringify(batch));

    if (sync) {
      const gz = gzipSync(jsonBytes, { level: 5 });
      this.dispatchChunk(gz, seqIdx, batch.length, hasFull, firstTs, lastTs);
    } else {
      gzip(jsonBytes, { level: 5 }, (err, gz) => {
        if (err || !gz) return;
        this.dispatchChunk(gz, seqIdx, batch.length, hasFull, firstTs, lastTs);
      });
    }
  }

  stop() {
    this.flush(true);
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
