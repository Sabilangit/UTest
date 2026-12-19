import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearPendingMissionResult, readPendingMissionResult, storePendingMissionResult } from './pending-mission-result.js';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('pending mission payload survives reload and clears after acknowledgement', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const result = { missionId: 'mission-1', missionIndex: 2, body: '{"status":"success"}' };
  assert.equal(storePendingMissionResult(storage, 'pending', result), true);
  assert.deepEqual(readPendingMissionResult(storage, 'pending'), result);
  clearPendingMissionResult(storage, 'pending');
  assert.equal(readPendingMissionResult(storage, 'pending'), null);
});
