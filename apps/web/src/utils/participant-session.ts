const RESUME_KEY_PREFIX = 'utest_resume_v1_';
const COMPLETED_KEY_PREFIX = 'utest_completed_v1_';
const RESUME_TTL_MS = 24 * 60 * 60 * 1000;

export interface ParticipantResumeEntry {
  sessionToken: string;
  participantName: string;
  savedAtMs: number;
}

export function saveParticipantResumeSession(
  shortCode: string,
  data: { sessionToken: string; participantName: string },
) {
  if (!shortCode || !data.sessionToken) return;
  try {
    const entry: ParticipantResumeEntry = {
      sessionToken: data.sessionToken,
      participantName: data.participantName,
      savedAtMs: Date.now(),
    };
    localStorage.setItem(`${RESUME_KEY_PREFIX}${shortCode}`, JSON.stringify(entry));
  } catch {
    // ignore storage restrictions
  }
}

export function readParticipantResumeSession(shortCode: string): ParticipantResumeEntry | null {
  if (!shortCode) return null;
  try {
    const raw = localStorage.getItem(`${RESUME_KEY_PREFIX}${shortCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ParticipantResumeEntry>;
    if (
      !parsed.sessionToken ||
      typeof parsed.savedAtMs !== 'number' ||
      Date.now() - parsed.savedAtMs > RESUME_TTL_MS
    ) {
      localStorage.removeItem(`${RESUME_KEY_PREFIX}${shortCode}`);
      return null;
    }
    return {
      sessionToken: parsed.sessionToken,
      participantName: parsed.participantName ?? '',
      savedAtMs: parsed.savedAtMs,
    };
  } catch {
    return null;
  }
}

export function clearParticipantResumeSession(shortCode: string) {
  if (!shortCode) return;
  try {
    localStorage.removeItem(`${RESUME_KEY_PREFIX}${shortCode}`);
  } catch {
    // ignore
  }
}

export function markParticipantStudyCompleted(shortCode: string) {
  if (!shortCode) return;
  try {
    localStorage.setItem(`${COMPLETED_KEY_PREFIX}${shortCode}`, String(Date.now()));
  } catch {
    // ignore storage restrictions
  }
}

export function hasParticipantCompletedStudy(shortCode: string): boolean {
  if (!shortCode) return false;
  try {
    return Boolean(localStorage.getItem(`${COMPLETED_KEY_PREFIX}${shortCode}`));
  } catch {
    return false;
  }
}
