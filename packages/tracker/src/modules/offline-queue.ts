export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readBufferedItems<T>(storage: StorageLike | null | undefined, key: string): T[] {
  if (!storage || !key) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeBufferedItems<T>(
  storage: StorageLike | null | undefined,
  key: string,
  items: T[],
  maxItems = 250,
): boolean {
  if (!storage || !key) return false;
  try {
    if (items.length === 0) {
      storage.removeItem(key);
      return true;
    }
    const trimmed = items.length > maxItems ? items.slice(items.length - maxItems) : items;
    storage.setItem(key, JSON.stringify(trimmed));
    return true;
  } catch {
    return false;
  }
}

export function enqueueBufferedItems<T>(
  storage: StorageLike | null | undefined,
  key: string,
  incoming: T[],
  maxItems = 250,
): T[] {
  const existing = readBufferedItems<T>(storage, key);
  const combined = [...existing, ...incoming];
  const trimmed = combined.length > maxItems ? combined.slice(combined.length - maxItems) : combined;
  writeBufferedItems(storage, key, trimmed, maxItems);
  return trimmed;
}

export function clearBufferedItems(storage: StorageLike | null | undefined, key: string): void {
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore storage restriction
  }
}
