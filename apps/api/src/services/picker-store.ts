import crypto from 'node:crypto';

export interface PickerSessionEntry {
  token: string;
  studyId: string;
  userId: string;
  purpose: 'success_target' | 'guardrail_selector';
  status: 'pending' | 'picked';
  selector?: string;
  pageUrl?: string;
  elementTag?: string;
  elementText?: string;
  expiresAt: number;
}

const TTL_MS = 10 * 60 * 1000; // 10 minutes
const store = new Map<string, PickerSessionEntry>();

function pruneExpired() {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
}

export function createPickerSession(
  studyId: string,
  userId: string,
  purpose: 'success_target' | 'guardrail_selector' = 'success_target',
): PickerSessionEntry {
  pruneExpired();
  const token = crypto.randomBytes(24).toString('hex');
  const entry: PickerSessionEntry = {
    token,
    studyId,
    userId,
    purpose,
    status: 'pending',
    expiresAt: Date.now() + TTL_MS,
  };
  store.set(token, entry);
  return entry;
}

export function getPickerSession(token: string): PickerSessionEntry | null {
  pruneExpired();
  const entry = store.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(token);
    return null;
  }
  return entry;
}

export function completePickerSession(
  token: string,
  data: {
    selector: string;
    pageUrl: string;
    elementTag: string;
    elementText: string;
  },
): PickerSessionEntry | null {
  const entry = getPickerSession(token);
  if (!entry) return null;
  entry.status = 'picked';
  entry.selector = data.selector;
  entry.pageUrl = data.pageUrl;
  entry.elementTag = data.elementTag;
  entry.elementText = data.elementText;
  store.set(token, entry);
  return entry;
}
