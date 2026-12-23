import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearBufferedItems,
  enqueueBufferedItems,
  readBufferedItems,
  writeBufferedItems,
  type StorageLike,
} from './offline-queue.js';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

describe('offline-queue resilient storage buffer', () => {
  it('enqueues, caps max items, reads, and clears cleanly', () => {
    const store = new MemoryStorage();
    enqueueBufferedItems(store, 'q1', [{ id: 1 }, { id: 2 }], 3);
    enqueueBufferedItems(store, 'q1', [{ id: 3 }, { id: 4 }], 3);

    const items = readBufferedItems<{ id: number }>(store, 'q1');
    assert.deepEqual(items, [{ id: 2 }, { id: 3 }, { id: 4 }]);

    clearBufferedItems(store, 'q1');
    assert.deepEqual(readBufferedItems(store, 'q1'), []);
  });

  it('handles corrupted JSON and empty writes safely without throwing', () => {
    const store = new MemoryStorage();
    store.setItem('broken', '{bad');
    assert.deepEqual(readBufferedItems(store, 'broken'), []);
    assert.equal(writeBufferedItems(store, 'broken', []), true);
    assert.equal(store.getItem('broken'), null);
  });
});
