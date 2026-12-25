import type {
  InviteSource,
  MissionResultStatus,
  ProfileFieldDef,
  ViewportBucket,
} from '../types/index.js';
import { hasAttemptError } from './metrics.js';
import { computeTwoProportionSignificance } from './statistics.js';
import { getSusInterpretation } from './sus.js';

export interface CrossTabSessionInput {
  id: string;
  viewportBucket: ViewportBucket;
  inviteSource?: InviteSource | 'unknown' | null;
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

export interface CrossTabMissionMeta {
  missionId: string;
  orderIndex: number;
  title: string;
}

export interface SegmentTaskMetric {
  missionId: string;
  orderIndex: number;
  title: string;
  attempts: number;
  successCount: number;
  successRatePct: number;
  avgDurationSec: number;
}

export interface SegmentCrossTabRow {
  segmentKey: string;
  segmentLabel: string;
  filterParam: {
    viewport?: ViewportBucket;
    inviteSource?: InviteSource | 'unknown';
    profileFieldId?: string;
    profileValue?: string;
  };
  respondentCount: number;
  completedCount: number;
  completionRatePct: number;
  totalOpportunities: number;
  totalSuccesses: number;
  learnabilityPct: number;
  unassistedLearnabilityPct: number;
  efficiencyAvgSec: number;
  errorRatePct: number;
  susCount: number;
  avgSusScore: number | null;
  susGrade: string;
  susAcceptability: string;
  taskBreakdown?: SegmentTaskMetric[];
  isTotal?: boolean;
}

export interface SegmentCrossTabSignificance {
  bestLabel: string;
  worstLabel: string;
  gapPct: number;
  pValue: number | null;
  significant: boolean;
  label: string;
}

export interface SegmentCrossTabGroup {
  dimensionId: string; // 'viewport', 'invite_source', or profileField.id
  dimensionLabel: string;
  kind: 'viewport' | 'invite_source' | 'profile';
  rows: SegmentCrossTabRow[];
  significance?: SegmentCrossTabSignificance | null;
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
  missions?: CrossTabMissionMeta[],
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
  const byMission = new Map<string, CrossTabAttemptInput[]>();
  for (const a of bucketAttempts) {
    const arr = byMission.get(a.missionId) ?? [];
    arr.push(a);
    byMission.set(a.missionId, arr);
  }
  const missionAvgs: number[] = [];
  for (const arr of byMission.values()) {
    if (arr.length > 0) {
      missionAvgs.push(round2(arr.reduce((acc, v) => acc + v.durationSec, 0) / arr.length));
    }
  }
  const efficiencyAvgSec =
    missionAvgs.length > 0
      ? round2(missionAvgs.reduce((acc, v) => acc + v, 0) / missionAvgs.length)
      : 0;

  const taskBreakdown: SegmentTaskMetric[] | undefined = missions?.length
    ? missions.map((m) => {
        const list = byMission.get(m.missionId) ?? [];
        const succ = list.filter((a) => a.status === 'success').length;
        const avgDur =
          list.length > 0
            ? round1(list.reduce((acc, v) => acc + v.durationSec, 0) / list.length)
            : 0;
        return {
          missionId: m.missionId,
          orderIndex: m.orderIndex,
          title: m.title,
          attempts: list.length,
          successCount: succ,
          successRatePct: list.length > 0 ? round1((succ / list.length) * 100) : 0,
          avgDurationSec: avgDur,
        };
      })
    : undefined;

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
    totalOpportunities,
    totalSuccesses: successes,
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
    taskBreakdown,
    isTotal,
  };
}

function computeGroupSignificance(rows: SegmentCrossTabRow[]): SegmentCrossTabSignificance | null {
  const comparable = rows.filter((r) => !r.isTotal && r.totalOpportunities >= 2);
  if (comparable.length < 2) return null;
  const sorted = comparable.slice().sort((a, b) => b.learnabilityPct - a.learnabilityPct);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const gapPct = round1(best.learnabilityPct - worst.learnabilityPct);
  if (gapPct <= 0) return null;
  const test = computeTwoProportionSignificance(
    worst.totalSuccesses,
    worst.totalOpportunities,
    best.totalSuccesses,
    best.totalOpportunities,
  );
  return {
    bestLabel: best.segmentLabel,
    worstLabel: worst.segmentLabel,
    gapPct,
    pValue: test.pValue,
    significant: test.significant,
    label: test.label,
  };
}

const VIEWPORT_LABELS: Record<ViewportBucket, string> = {
  desktop: 'Desktop',
  mobile: 'Mobile',
  tablet: 'Tablet',
};

const INVITE_SOURCE_LABELS: Record<InviteSource | 'unknown', string> = {
  direct: 'Tautan Langsung',
  whatsapp: 'WhatsApp',
  qr: 'QR Code',
  unknown: 'Tidak Diketahui',
};

/**
 * Computes side-by-side Cross-Tab comparison tables across device viewports, invite sources, and profile fields.
 * Includes optional per-task breakdown and statistical significance testing between top & bottom segments.
 */
export function computeSegmentCrossTabs(input: {
  sessions: CrossTabSessionInput[];
  attempts: CrossTabAttemptInput[];
  profileFields: ProfileFieldDef[];
  missions?: CrossTabMissionMeta[];
}): SegmentCrossTabGroup[] {
  if (input.sessions.length === 0) return [];

  const attemptsBySession = new Map<string, CrossTabAttemptInput[]>();
  for (const a of input.attempts) {
    const arr = attemptsBySession.get(a.sessionId) ?? [];
    arr.push(a);
    attemptsBySession.set(a.sessionId, arr);
  }

  const groups: SegmentCrossTabGroup[] = [];
  const totalRow = summarizeBucket(
    '__total__',
    'Semua Responden',
    {},
    input.sessions,
    attemptsBySession,
    input.missions,
    true,
  );

  // 1. Viewport dimension
  const viewportBuckets: ViewportBucket[] = ['desktop', 'mobile', 'tablet'];
  const vpRows: SegmentCrossTabRow[] = [];
  for (const vp of viewportBuckets) {
    const matched = input.sessions.filter((s) => s.viewportBucket === vp);
    if (matched.length > 0) {
      vpRows.push(
        summarizeBucket(
          vp,
          VIEWPORT_LABELS[vp],
          { viewport: vp },
          matched,
          attemptsBySession,
          input.missions,
        ),
      );
    }
  }
  if (vpRows.length >= 2) {
    groups.push({
      dimensionId: 'viewport',
      dimensionLabel: 'Perangkat',
      kind: 'viewport',
      rows: [...vpRows, totalRow],
      significance: computeGroupSignificance(vpRows),
    });
  }

  // 2. Invite source dimension
  const inviteKeys: (InviteSource | 'unknown')[] = ['direct', 'whatsapp', 'qr', 'unknown'];
  const inviteRows: SegmentCrossTabRow[] = [];
  for (const src of inviteKeys) {
    const matched = input.sessions.filter((s) => (s.inviteSource ?? 'unknown') === src);
    if (matched.length > 0) {
      inviteRows.push(
        summarizeBucket(
          src,
          INVITE_SOURCE_LABELS[src],
          { inviteSource: src },
          matched,
          attemptsBySession,
          input.missions,
        ),
      );
    }
  }
  if (inviteRows.length >= 2) {
    groups.push({
      dimensionId: 'invite_source',
      dimensionLabel: 'Sumber Undangan',
      kind: 'invite_source',
      rows: [...inviteRows, totalRow],
      significance: computeGroupSignificance(inviteRows),
    });
  }

  // 3. Profile field dimensions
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
          input.missions,
        ),
      );
      groups.push({
        dimensionId: pf.id,
        dimensionLabel: pf.label,
        kind: 'profile',
        rows: [...rows, totalRow],
        significance: computeGroupSignificance(rows),
      });
    }
  }

  return groups;
}
