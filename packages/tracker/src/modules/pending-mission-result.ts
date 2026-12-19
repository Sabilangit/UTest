export interface PendingMissionResult {
  missionId: string;
  missionIndex: number;
  body: string;
}

export function readPendingMissionResult(storage: Storage, key: string): PendingMissionResult | null {
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null') as Partial<PendingMissionResult> | null;
    return value && typeof value.missionId === 'string' && Number.isInteger(value.missionIndex) &&
      typeof value.body === 'string' ? value as PendingMissionResult : null;
  } catch {
    return null;
  }
}

export function storePendingMissionResult(storage: Storage, key: string, result: PendingMissionResult): boolean {
  try {
    storage.setItem(key, JSON.stringify(result));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingMissionResult(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Storage can be unavailable on the target.
  }
}
