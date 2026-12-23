import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearParticipantResumeSession,
  hasParticipantCompletedStudy,
  markParticipantStudyCompleted,
  readParticipantResumeSession,
  saveParticipantResumeSession,
} from '../src/utils/participant-session.js';
import { fmtDec } from '../src/utils/academicReportMeta.js';

class MemoryLocalStorage {
  private store = new Map<string, string>();
  getItem(k: string) {
    return this.store.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.store.set(k, v);
  }
  removeItem(k: string) {
    this.store.delete(k);
  }
  clear() {
    this.store.clear();
  }
}

describe('Participant Session Resume Storage', () => {
  const storage = new MemoryLocalStorage();

  beforeEach(() => {
    storage.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage =
      storage as unknown as Storage;
  });

  it('saves, reads, and clears participant resume tokens cleanly', () => {
    saveParticipantResumeSession('abc123', {
      sessionToken: 'tok-xyz',
      participantName: 'Budi',
    });

    const entry = readParticipantResumeSession('abc123');
    assert.ok(entry);
    assert.equal(entry.sessionToken, 'tok-xyz');
    assert.equal(entry.participantName, 'Budi');

    clearParticipantResumeSession('abc123');
    assert.equal(readParticipantResumeSession('abc123'), null);
  });

  it('purges expired (>24h) or corrupted resume entries safely', () => {
    storage.setItem(
      'utest_resume_v1_old',
      JSON.stringify({
        sessionToken: 'expired-tok',
        participantName: 'Ani',
        savedAtMs: Date.now() - 25 * 60 * 60 * 1000,
      }),
    );
    assert.equal(readParticipantResumeSession('old'), null);
    assert.equal(storage.getItem('utest_resume_v1_old'), null);

    storage.setItem('utest_resume_v1_broken', '{invalid-json');
    assert.equal(readParticipantResumeSession('broken'), null);
  });

  it('tracks per-study completion markers for 1-response-per-device lock', () => {
    assert.equal(hasParticipantCompletedStudy(''), false);
    assert.equal(hasParticipantCompletedStudy('study-a'), false);

    markParticipantStudyCompleted('study-a');
    assert.equal(hasParticipantCompletedStudy('study-a'), true);
    assert.equal(hasParticipantCompletedStudy('study-b'), false);
  });
});

describe('Academic Report Formatting Helpers', () => {
  it('formats Indonesian locale decimals cleanly and falls back to dash on null/NaN', () => {
    assert.equal(fmtDec(82.46, 1), '82,5');
    assert.equal(fmtDec(10, 2), '10,00');
    assert.equal(fmtDec(null), '—');
    assert.equal(fmtDec(Number.NaN), '—');
  });
});
