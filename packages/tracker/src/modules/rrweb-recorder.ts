import { record } from 'rrweb';
import { gzip, gzipSync } from 'fflate';
import { nativeAddListener, nativeFetch, nativeRemoveListener } from './native-dom.js';
import {
  clearBufferedItems,
  readBufferedItems,
  writeBufferedItems,
  type StorageLike,
} from './offline-queue.js';

const MAX_REPLAY_BYTES = 5 * 1024 * 1024;
const MAX_DURATION_MS = 30 * 60 * 1000;
const MAX_OFFLINE_REPLAY_CHUNKS = 4;
const MAX_OFFLINE_REPLAY_CHARS = 320_000;

interface ReplayChunkPayload {
  sessionToken: string;
  chunkIndex: number;
  payloadGzipBase64: string;
  eventCount: number;
  hasFullSnapshot: boolean;
  firstTimestampMs: number;
  lastTimestampMs: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(parts.join(''));
}

function getSafeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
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
  private bytesKey: string;
  private offlineQueueKey: string;
  private retryingOffline = false;
  private boundOnline = () => void this.retryOfflineChunks();

  constructor(
    apiOrigin: string,
    sessionToken: string,
    isPreview: boolean,
    initialChunkIndex = 0,
  ) {
    this.apiOrigin = apiOrigin;
    this.sessionToken = sessionToken;
    this.isPreview = isPreview;
    const prefix = sessionToken.slice(0, 12);
    this.chunkKey = `__utest_rchunk_${prefix}`;
    this.bytesKey = `__utest_rbytes_${prefix}`;
    this.offlineQueueKey = `__utest_rqueue_${prefix}`;

    let storedChunk = 0;
    let storedBytes = 0;
    try {
      const rawChunk = sessionStorage.getItem(this.chunkKey);
      if (rawChunk) storedChunk = Math.max(0, Number(rawChunk) || 0);
      const rawBytes = sessionStorage.getItem(this.bytesKey);
      if (rawBytes) storedBytes = Math.max(0, Number(rawBytes) || 0);
    } catch {
      // ignore storage failure
    }
    this.chunkIndex = Math.max(0, initialChunkIndex, storedChunk);
    this.totalBytes = storedBytes;
  }

  private persistProgress() {
    try {
      sessionStorage.setItem(this.chunkKey, String(this.chunkIndex));
      sessionStorage.setItem(this.bytesKey, String(this.totalBytes));
    } catch {
      // ignore storage failure
    }
  }

  private bufferOfflineChunk(payload: ReplayChunkPayload) {
    const store = getSafeLocalStorage();
    if (!store) return;
    const existing = readBufferedItems<ReplayChunkPayload>(store, this.offlineQueueKey);
    const next = [...existing, payload].slice(-MAX_OFFLINE_REPLAY_CHUNKS);
    const totalChars = next.reduce((acc, item) => acc + item.payloadGzipBase64.length, 0);
    if (totalChars <= MAX_OFFLINE_REPLAY_CHARS) {
      writeBufferedItems(store, this.offlineQueueKey, next, MAX_OFFLINE_REPLAY_CHUNKS);
    }
  }

  private async retryOfflineChunks() {
    if (this.isPreview || this.retryingOffline) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const store = getSafeLocalStorage();
    const pending = readBufferedItems<ReplayChunkPayload>(store, this.offlineQueueKey);
    if (pending.length === 0) return;

    this.retryingOffline = true;
    const remaining: ReplayChunkPayload[] = [];
    try {
      for (const payload of pending) {
        try {
          const res = await nativeFetch(`${this.apiOrigin}/api/public/ingest/replay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            keepalive: true,
          });
          if (!res.ok && res.status >= 500) {
            remaining.push(payload);
          }
        } catch {
          remaining.push(payload);
        }
      }
      if (remaining.length === 0) {
        clearBufferedItems(store, this.offlineQueueKey);
      } else {
        writeBufferedItems(store, this.offlineQueueKey, remaining, MAX_OFFLINE_REPLAY_CHUNKS);
      }
    } finally {
      this.retryingOffline = false;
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
    this.persistProgress();
    if (this.totalBytes > MAX_REPLAY_BYTES) {
      this.stop();
      return;
    }

    const payload: ReplayChunkPayload = {
      sessionToken: this.sessionToken,
      chunkIndex: seqIdx,
      payloadGzipBase64: uint8ToBase64(gz),
      eventCount,
      hasFullSnapshot: hasFull,
      firstTimestampMs: firstTs,
      lastTimestampMs: lastTs,
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.bufferOfflineChunk(payload);
      return;
    }

    nativeFetch(`${this.apiOrigin}/api/public/ingest/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then((res) => {
        if (res.status === 400) {
          // Server replay quota reached
          this.totalBytes = MAX_REPLAY_BYTES;
          this.persistProgress();
          this.stop();
        } else if (!res.ok && res.status >= 500) {
          this.bufferOfflineChunk(payload);
        }
      })
      .catch(() => {
        this.bufferOfflineChunk(payload);
      });
  }

  start() {
    if (this.isPreview) return;
    if (this.totalBytes >= MAX_REPLAY_BYTES) return;
    this.startedAt = Date.now();
    nativeAddListener(window, 'online', this.boundOnline);
    void this.retryOfflineChunks();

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
        if (this.events.length >= 60) {
          this.flush(false);
        }
      },
      blockSelector: '#utest-root',
      maskInputOptions: { password: true },
      maskTextSelector: '[data-utest-mask]',
      // Smart sampling: reduces replay bytes ~40-50% while preserving crisp clicks, inputs & navigation
      sampling: {
        mousemove: 120,
        mouseInteraction: {
          MouseUp: false,
          MouseDown: false,
          ContextMenu: true,
          Focus: false,
          Blur: false,
          TouchStart: false,
          TouchEnd: false,
          Click: true,
          DblClick: true,
        },
        scroll: 250,
        media: 1000,
        input: 'last',
      },
      slimDOMOptions: {
        script: true,
        comment: true,
        headFavicon: true,
        headWhitespace: true,
        headMetaDescKeywords: true,
        headMetaSocial: true,
        headMetaRobots: true,
        headMetaHttpEquiv: true,
        headMetaAuthorship: true,
        headMetaVerification: true,
      },
    });

    this.timer = window.setInterval(() => this.flush(false), 6000);
  }

  flush(sync = false) {
    if (this.isPreview || this.events.length === 0) return;
    const batch = this.events.splice(0, this.events.length);
    const hasFull = this.hasFullSnapshot;
    this.hasFullSnapshot = false;

    const seqIdx = this.chunkIndex++;
    this.persistProgress();

    const firstTs = (batch[0] as { timestamp?: number })?.timestamp ?? Date.now();
    const lastTs = (batch[batch.length - 1] as { timestamp?: number })?.timestamp ?? firstTs;
    const jsonBytes = new TextEncoder().encode(JSON.stringify(batch));

    if (sync) {
      const gz = gzipSync(jsonBytes, { level: 6 });
      this.dispatchChunk(gz, seqIdx, batch.length, hasFull, firstTs, lastTs);
    } else {
      gzip(jsonBytes, { level: 6 }, (err, gz) => {
        if (err || !gz) return;
        this.dispatchChunk(gz, seqIdx, batch.length, hasFull, firstTs, lastTs);
      });
    }
  }

  stop() {
    this.flush(true);
    nativeRemoveListener(window, 'online', this.boundOnline);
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
