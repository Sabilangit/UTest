import type { MissionTrace } from '@utest/shared';
import type { RunnerMission } from './types.js';

export class MissionTraceReporter {
  private trace: MissionTrace;
  private readonly key: string;
  private readonly endpoint: string;
  private dirty = false;

  constructor(
    private readonly token: string,
    apiOrigin: string,
    mission: RunnerMission,
    private readonly send: (url: string, init: RequestInit) => Promise<Response>,
    private readonly preview: boolean,
  ) {
    this.key = `__utest_trace_${token}_${mission.id}`;
    this.endpoint = `${apiOrigin}/api/public/sessions/mission-trace`;
    this.trace = {
      missionId: mission.id, configVersion: mission.configVersion!, revision: 0,
      runnerReadyAtMs: Date.now(), reached: [],
    };
    try {
      const previous = JSON.parse(sessionStorage.getItem(this.key) ?? 'null') as MissionTrace | null;
      if (previous?.configVersion === this.trace.configVersion) this.trace = previous;
    } catch {
      // Storage can be unavailable on the target.
    }
  }

  private update(send = true) {
    this.trace.revision += 1;
    if (this.preview) this.trace.previewPath = location.pathname.slice(0, 512);
    try {
      sessionStorage.setItem(this.key, JSON.stringify(this.trace));
    } catch {
      // Keep the in-memory snapshot when storage is unavailable.
    }
    this.dirty = true;
    if (send) void this.flush();
  }

  ready() {
    this.update();
  }

  reached(ids: string[]) {
    if (this.trace.outcome) return;
    const timestampMs = Math.max(Date.now(), this.trace.runnerReadyAtMs);
    for (const checkpointId of ids) {
      if (!this.trace.reached.some(step => step.checkpointId === checkpointId)) {
        this.trace.reached.push({ checkpointId, timestampMs });
      }
    }
    this.update();
  }

  complete(outcome: NonNullable<MissionTrace['outcome']>): MissionTrace {
    this.trace.outcome = outcome;
    this.trace.endedAtMs = Math.max(Date.now(), this.trace.runnerReadyAtMs, ...this.trace.reached.map(step => step.timestampMs));
    this.update(this.preview);
    return this.trace;
  }

  reset() {
    this.trace.reached = [];
    delete this.trace.outcome;
    delete this.trace.endedAtMs;
    this.update();
  }

  async flush(beacon = false) {
    if (!this.dirty || (!this.preview && this.trace.outcome)) return;
    const revision = this.trace.revision;
    const body = JSON.stringify({ sessionToken: this.token, trace: this.trace });
    if (beacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(this.endpoint, new Blob([body], { type: 'text/plain' }));
      return;
    }
    try {
      const response = await this.send(this.endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
      });
      if (response.ok && revision === this.trace.revision) this.dirty = false;
    } catch {
      // Retry on the next update, reconnection or pagehide.
    }
  }
}
