import type {
  MissionResultStatus,
  ProfileFieldDef,
  ViewportBucket,
} from '../types/index.js';
import { hasAttemptError } from './metrics.js';
import { getSusInterpretation } from './sus.js';

export interface CrossTabSessionInput {
  id: string;
  viewportBucket: ViewportBucket;
  status: string;
  participantProfile: Record<string, string>;
  susScore: number | null;
}

export interface CrossTabAttemptInput {
  sessionId: string;
  missionId: string;
  status: string;
  durationSec: number;
  usedHint: boolean;
  wrongClickCount: number;
  offPathCount: number;
  rageClickCount: number;
  deadClickCount: number;
}

export interface SegmentCrossTabRow {
  segmentKey: string;
  segmentLabel: string;
  filterParam: { viewport?: ViewportBucket; profileFieldId?: string; profileValue?: string };
  respondentCount: number;
  completedCount: number;
  completionRatePct: number;
  learnabilityPct: number;
  unassistedLearnabilityPct: number;
  efficiencyAvgSec: number;
  errorRatePct: number;
  susCount: number;
  avgSusScore: number | null;
  susGrade: string;
  susAcceptability: string;
  isTotal?: boolean;
}

export interface SegmentCrossTabGroup {
  dimensionId: string; // 'viewport' or profileField.id
  dimensionLabel: string;
  kind: 'viewport' | 'profile';
  rows: SegmentCrossTabRow[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function summarizeBucket(
  segmentKey: string,
  segmentLabel: string,
  filterParam: SegmentCrossTabRow['filterParam'],
  bucketSessions: CrossTabSessionInput[],
  attemptsBySession: Map<string, CrossTabAttemptInput[]>,
  isTotal = false,
): SegmentCrossTabRow {
  const respondentCount = bucketSessions.length;
  const completedCount = bucketSessions.filter((s) => s.status === 'completed').length;
  const completionRatePct =
    respondentCount > 0 ? round1((completedCount / respondentCount) * 100) : 0;

  const bucketAttempts: CrossTabAttemptInput[] = [];
  for (const s of bucketSessions) {
    const list = attemptsBySession.get(s.id);
    if (list) bucketAttempts.push(...list);
  }

  const totalOpportunities = bucketAttempts.length;
  const unassisted = bucketAttempts.filter((a) => a.status === 'success' && !a.usedHint).length;
  const assisted = bucketAttempts.filter((a) => a.status === 'success' && a.usedHint).length;
  const successes = unassisted + assisted;
  const errors = bucketAttempts.filter((a) =>
    hasAttemptError({
      status: a.status as MissionResultStatus,
      wrongClickCount: a.wrongClickCount,
      offPathCount: a.offPathCount,
      rageClickCount: a.rageClickCount,
      deadClickCount: a.deadClickCount,
    }),
  ).length;

  // Efficiency = average of per-mission mean durations within this segment (consistent with computeUsabilityMetrics)
  const byMission = new Map<string, number[]>();
  for (const a of bucketAttempts) {
    const arr = byMission.get(a.missionId) ?? [];
    arr.push(a.durationSec);
    byMission.set(a.missionId, arr);
  }
  const missionAvgs: number[] = [];
  for (const durs of byMission.values()) {
    if (durs.length > 0) {
      missionAvgs.push(round2(durs.reduce((acc, v) => acc + v, 0) / durs.length));
    }
  }
  const efficiencyAvgSec =
    missionAvgs.length > 0
      ? round2(missionAvgs.reduce((acc, v) => acc + v, 0) / missionAvgs.length)
      : 0;

  const susScores = bucketSessions
    .map((s) => s.susScore)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const susCount = susScores.length;
  const avgSusScore =
    susCount > 0 ? round1(susScores.reduce((a, b) => a + b, 0) / susCount) : null;
  const interp = avgSusScore !== null ? getSusInterpretation(avgSusScore) : null;

  return {
    segmentKey,
    segmentLabel,
    filterParam,
    respondentCount,
    completedCount,
    completionRatePct,
    learnabilityPct:
      totalOpportunities > 0 ? round2((successes / totalOpportunities) * 100) : 0,
    unassistedLearnabilityPct:
      totalOpportunities > 0 ? round2((unassisted / totalOpportunities) * 100) : 0,
    efficiencyAvgSec,
    errorRatePct: totalOpportunities > 0 ? round2((errors / totalOpportunities) * 100) : 0,
    susCount,
    avgSusScore,
    susGrade: interp?.grade ?? '-',
    susAcceptability: interp?.acceptability ?? '-',
    isTotal,
  };
}

const VIEWPORT_LABELS: Record<ViewportBucket, string> = {
  desktop: 'Desktop',
  mobile: 'Mobile',
  tablet: 'Tablet',
};

/**
 * Computes side-by-side Cross-Tab comparison tables across device viewports and profile fields.
 * Only includes dimensions that have at least 2 populated segments (or 1+ for viewport if needed).
 */
export function computeSegmentCrossTabs(input: {
  sessions: CrossTabSessionInput[];
  attempts: CrossTabAttemptInput[];
  profileFields: ProfileFieldDef[];
}): SegmentCrossTabGroup[] {
  if (input.sessions.length === 0) return [];

  const attemptsBySession = new Map<string, CrossTabAttemptInput[]>();
  for (const a of input.attempts) {
    const arr = attemptsBySession.get(a.sessionId) ?? [];
    arr.push(a);
    attemptsBySession.set(a.sessionId, arr);
  }

  const groups: SegmentCrossTabGroup[] = [];
  const totalRow = summarizeBucket('__total__', 'Semua Responden', {}, input.sessions, attemptsBySession, true);

  // 1. Viewport dimension
  const viewportBuckets: ViewportBucket[] = ['desktop', 'mobile', 'tablet'];
  const vpRows: SegmentCrossTabRow[] = [];
  for (const vp of viewportBuckets) {
    const matched = input.sessions.filter((s) => s.viewportBucket === vp);
    if (matched.length > 0) {
      vpRows.push(
        summarizeBucket(vp, VIEWPORT_LABELS[vp], { viewport: vp }, matched, attemptsBySession),
      );
    }
  }
  if (vpRows.length >= 2) {
    groups.push({
      dimensionId: 'viewport',
      dimensionLabel: 'Perangkat',
      kind: 'viewport',
      rows: [...vpRows, totalRow],
    });
  }

  // 2. Profile field dimensions
  for (const pf of input.profileFields) {
    const byVal = new Map<string, CrossTabSessionInput[]>();
    for (const s of input.sessions) {
      const val = (s.participantProfile?.[pf.id] ?? '').trim();
      if (!val) continue;
      const list = byVal.get(val) ?? [];
      list.push(s);
      byVal.set(val, list);
    }
    const keys = Array.from(byVal.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    if (keys.length >= 2) {
      const rows = keys.map((val) =>
        summarizeBucket(
          val,
          val,
          { profileFieldId: pf.id, profileValue: val },
          byVal.get(val)!,
          attemptsBySession,
        ),
      );
      groups.push({
        dimensionId: pf.id,
        dimensionLabel: pf.label,
        kind: 'profile',
        rows: [...rows, totalRow],
      });
    }
  }

  return groups;
}
