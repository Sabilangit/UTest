export type ReplayMarkerType =
  | 'task_start'
  | 'hint_opened'
  | 'wrong_click'
  | 'off_path'
  | 'rage_click'
  | 'task_end'
  | 'note';

export interface ReplayMarkerInput {
  type: ReplayMarkerType;
  label: string;
  timestampMs: number;
}

export interface FrictionHighlightSegment {
  index: number;
  startOffsetMs: number;
  endOffsetMs: number;
  focusOffsetMs: number;
  primaryType: 'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened';
  primaryLabel: string;
  markerCount: number;
  types: ('rage_click' | 'wrong_click' | 'off_path' | 'hint_opened')[];
}

const FRICTION_MARKER_TYPES = new Set<ReplayMarkerType>([
  'rage_click',
  'wrong_click',
  'off_path',
  'hint_opened',
]);

const FRICTION_PRIORITY: Record<'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened', number> = {
  rage_click: 4,
  wrong_click: 3,
  off_path: 2,
  hint_opened: 1,
};

export function isFrictionMarkerType(
  type: ReplayMarkerType,
): type is 'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened' {
  return FRICTION_MARKER_TYPES.has(type);
}

/**
 * Builds merged playback highlight windows (default [-3s .. +4s]) around every
 * friction marker (`rage_click`, `wrong_click`, `off_path`, `hint_opened`) so
 * researchers can watch only the problematic moments of a long session replay.
 */
export function buildFrictionHighlightWindows(
  markers: ReplayMarkerInput[],
  firstEventTimestampMs: number,
  totalDurationMs: number,
  options?: { preMs?: number; postMs?: number; mergeGapMs?: number },
): FrictionHighlightSegment[] {
  const preMs = options?.preMs ?? 3000;
  const postMs = options?.postMs ?? 4000;
  const mergeGapMs = options?.mergeGapMs ?? 1500;
  const maxDur = Math.max(1000, totalDurationMs);

  const frictionMarkers = markers
    .filter((m): m is ReplayMarkerInput & { type: 'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened' } =>
      isFrictionMarkerType(m.type),
    )
    .map((m) => ({
      ...m,
      offsetMs: Math.max(0, Math.min(maxDur, m.timestampMs - firstEventTimestampMs)),
    }))
    .sort((a, b) => a.offsetMs - b.offsetMs);

  if (frictionMarkers.length === 0) return [];

  const merged: {
    startOffsetMs: number;
    endOffsetMs: number;
    focusOffsetMs: number;
    primaryType: 'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened';
    primaryLabel: string;
    markerCount: number;
    typesSet: Set<'rage_click' | 'wrong_click' | 'off_path' | 'hint_opened'>;
  }[] = [];

  for (const m of frictionMarkers) {
    const startOffsetMs = Math.max(0, m.offsetMs - preMs);
    const endOffsetMs = Math.min(maxDur, m.offsetMs + postMs);
    const prev = merged[merged.length - 1];

    if (prev && startOffsetMs <= prev.endOffsetMs + mergeGapMs) {
      prev.endOffsetMs = Math.max(prev.endOffsetMs, endOffsetMs);
      prev.markerCount += 1;
      prev.typesSet.add(m.type);
      if (FRICTION_PRIORITY[m.type] > FRICTION_PRIORITY[prev.primaryType]) {
        prev.primaryType = m.type;
        prev.primaryLabel = m.label;
        prev.focusOffsetMs = m.offsetMs;
      }
    } else {
      merged.push({
        startOffsetMs,
        endOffsetMs,
        focusOffsetMs: m.offsetMs,
        primaryType: m.type,
        primaryLabel: m.label,
        markerCount: 1,
        typesSet: new Set([m.type]),
      });
    }
  }

  return merged.map((seg, idx) => ({
    index: idx,
    startOffsetMs: Math.round(seg.startOffsetMs),
    endOffsetMs: Math.round(seg.endOffsetMs),
    focusOffsetMs: Math.round(seg.focusOffsetMs),
    primaryType: seg.primaryType,
    primaryLabel: seg.primaryLabel,
    markerCount: seg.markerCount,
    types: Array.from(seg.typesSet),
  }));
}
