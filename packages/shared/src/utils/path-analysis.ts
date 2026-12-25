import type { MissionResultStatus } from '../types/index.js';

export type PathOutcome = 'direct_success' | 'indirect_success' | 'failed';

export interface PathStepNode {
  key: string;
  label: string;
  imageUrl?: string | null;
  clickCount: number;
  issueClicks: number;
}

export interface PathParticipantRef {
  sessionId: string;
  participantCode: string;
  status: MissionResultStatus;
  durationSec: number;
  usedHint: boolean;
}

export interface GroupedPathEntry {
  signature: string;
  outcome: PathOutcome;
  steps: PathStepNode[];
  respondentCount: number;
  pct: number;
  avgDurationSec: number;
  hasLoop: boolean;
  participants: PathParticipantRef[];
}

export interface PathSurfaceDropoff {
  key: string;
  label: string;
  imageUrl?: string | null;
  dropOffCount: number;
  issueClickCount: number;
  totalVisits: number;
}

export interface PathTransitionEdge {
  fromKey: string;
  fromLabel: string;
  toKey: string;
  toLabel: string;
  fromDepth: number;
  toDepth: number;
  count: number;
  pct: number;
  issueClicks: number;
}

export interface MissionPathAnalysis {
  missionId: string;
  orderIndex: number;
  title: string;
  totalSessions: number;
  directSuccessCount: number;
  indirectSuccessCount: number;
  failedCount: number;
  directSuccessPct: number;
  indirectSuccessPct: number;
  failedPct: number;
  expectedShortestSteps: number | null;
  paths: GroupedPathEntry[];
  dropoffHotspots: PathSurfaceDropoff[];
  transitions?: PathTransitionEdge[];
}

export interface PathAttemptInput {
  sessionId: string;
  participantCode: string;
  status: MissionResultStatus;
  durationSec: number;
  usedHint: boolean;
  offPathCount: number;
}

export interface PathClickInput {
  sessionId: string;
  stepKey: string;
  timestampMs: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function outcomePriority(o: PathOutcome): number {
  if (o === 'direct_success') return 0;
  if (o === 'indirect_success') return 1;
  return 2;
}

export function buildMissionPathAnalysis(input: {
  missionId: string;
  orderIndex: number;
  title: string;
  startStepKey?: string | null;
  expectedShortestSteps?: number | null;
  resolveStep: (key: string) => { label: string; imageUrl?: string | null };
  attempts: PathAttemptInput[];
  clicks: PathClickInput[];
}): MissionPathAnalysis {
  const {
    missionId,
    orderIndex,
    title,
    startStepKey = null,
    expectedShortestSteps = null,
    resolveStep,
    attempts,
    clicks,
  } = input;

  const clicksBySession = new Map<string, PathClickInput[]>();
  for (const cl of clicks) {
    const arr = clicksBySession.get(cl.sessionId);
    if (arr) arr.push(cl);
    else clicksBySession.set(cl.sessionId, [cl]);
  }

  let directSuccessCount = 0;
  let indirectSuccessCount = 0;
  let failedCount = 0;

  interface Bucket {
    signature: string;
    outcome: PathOutcome;
    stepKeys: string[];
    stepClickTotals: number[];
    stepIssueTotals: number[];
    hasLoop: boolean;
    durationSum: number;
    participants: PathParticipantRef[];
  }

  const buckets = new Map<string, Bucket>();
  const surfaceMap = new Map<
    string,
    { dropOffCount: number; issueClickCount: number; totalVisits: number }
  >();
  const transitionMap = new Map<
    string,
    { fromKey: string; toKey: string; fromDepth: number; toDepth: number; count: number; issueClicks: number }
  >();

  const touchSurface = (key: string) => {
    let entry = surfaceMap.get(key);
    if (!entry) {
      entry = { dropOffCount: 0, issueClickCount: 0, totalVisits: 0 };
      surfaceMap.set(key, entry);
    }
    return entry;
  };

  for (const att of attempts) {
    const sessClicks = (clicksBySession.get(att.sessionId) ?? [])
      .slice()
      .sort((a, b) => a.timestampMs - b.timestampMs);

    const compressed: { key: string; clickCount: number; issueClicks: number }[] = [];
    for (const cl of sessClicks) {
      const isIssue = cl.isWrongClick || cl.isRageClick || cl.isDeadClick;
      const last = compressed[compressed.length - 1];
      if (last && last.key === cl.stepKey) {
        last.clickCount += 1;
        if (isIssue) last.issueClicks += 1;
      } else {
        compressed.push({
          key: cl.stepKey,
          clickCount: 1,
          issueClicks: isIssue ? 1 : 0,
        });
      }
    }

    if (compressed.length === 0 && startStepKey) {
      compressed.push({ key: startStepKey, clickCount: 0, issueClicks: 0 });
    } else if (compressed.length === 0) {
      compressed.push({ key: '__none__', clickCount: 0, issueClicks: 0 });
    }

    const visitedSet = new Set<string>();
    let hasLoop = false;
    for (let i = 0; i < compressed.length; i += 1) {
      const step = compressed[i];
      if (visitedSet.has(step.key)) hasLoop = true;
      visitedSet.add(step.key);
      const surf = touchSurface(step.key);
      surf.totalVisits += 1;
      surf.issueClickCount += step.issueClicks;

      if (i + 1 < compressed.length && i < 6) {
        const nextStep = compressed[i + 1];
        const edgeKey = `${i}:${step.key}=>${i + 1}:${nextStep.key}`;
        const existing = transitionMap.get(edgeKey) ?? {
          fromKey: step.key,
          toKey: nextStep.key,
          fromDepth: i,
          toDepth: i + 1,
          count: 0,
          issueClicks: 0,
        };
        existing.count += 1;
        existing.issueClicks += step.issueClicks;
        transitionMap.set(edgeKey, existing);
      }
    }

    let outcome: PathOutcome;
    if (att.status !== 'success') {
      outcome = 'failed';
      failedCount += 1;
      const lastStep = compressed[compressed.length - 1];
      if (lastStep) {
        touchSurface(lastStep.key).dropOffCount += 1;
      }
    } else {
      const withinShortest =
        expectedShortestSteps === null || compressed.length <= expectedShortestSteps;
      if (!att.usedHint && att.offPathCount === 0 && !hasLoop && withinShortest) {
        outcome = 'direct_success';
        directSuccessCount += 1;
      } else {
        outcome = 'indirect_success';
        indirectSuccessCount += 1;
      }
    }

    const stepKeys = compressed.map((s) => s.key);
    const sig = `${outcome}::${stepKeys.join(' -> ')}`;
    let bucket = buckets.get(sig);
    if (!bucket) {
      bucket = {
        signature: sig,
        outcome,
        stepKeys,
        stepClickTotals: stepKeys.map(() => 0),
        stepIssueTotals: stepKeys.map(() => 0),
        hasLoop,
        durationSum: 0,
        participants: [],
      };
      buckets.set(sig, bucket);
    }
    for (let i = 0; i < compressed.length; i++) {
      bucket.stepClickTotals[i] += compressed[i].clickCount;
      bucket.stepIssueTotals[i] += compressed[i].issueClicks;
    }
    bucket.durationSum += att.durationSec;
    bucket.participants.push({
      sessionId: att.sessionId,
      participantCode: att.participantCode,
      status: att.status,
      durationSec: att.durationSec,
      usedHint: att.usedHint,
    });
  }

  const totalSessions = attempts.length;
  const paths: GroupedPathEntry[] = Array.from(buckets.values())
    .sort((a, b) => {
      if (b.participants.length !== a.participants.length) {
        return b.participants.length - a.participants.length;
      }
      return outcomePriority(a.outcome) - outcomePriority(b.outcome);
    })
    .map((b) => {
      const cnt = b.participants.length;
      return {
        signature: b.signature,
        outcome: b.outcome,
        steps: b.stepKeys.map((key, idx) => {
          const resolved =
            key === '__none__'
              ? { label: 'Tanpa interaksi klik', imageUrl: null }
              : resolveStep(key);
          return {
            key,
            label: resolved.label,
            imageUrl: resolved.imageUrl ?? null,
            clickCount: b.stepClickTotals[idx],
            issueClicks: b.stepIssueTotals[idx],
          };
        }),
        respondentCount: cnt,
        pct: totalSessions > 0 ? round1((cnt / totalSessions) * 100) : 0,
        avgDurationSec: cnt > 0 ? round1(b.durationSum / cnt) : 0,
        hasLoop: b.hasLoop,
        participants: b.participants,
      };
    });

  const dropoffHotspots: PathSurfaceDropoff[] = Array.from(surfaceMap.entries())
    .filter(([key, val]) => key !== '__none__' && (val.dropOffCount > 0 || val.issueClickCount > 0))
    .map(([key, val]) => {
      const resolved = resolveStep(key);
      return {
        key,
        label: resolved.label,
        imageUrl: resolved.imageUrl ?? null,
        dropOffCount: val.dropOffCount,
        issueClickCount: val.issueClickCount,
        totalVisits: val.totalVisits,
      };
    })
    .sort((a, b) => b.dropOffCount - a.dropOffCount || b.issueClickCount - a.issueClickCount)
    .slice(0, 6);

  const transitions: PathTransitionEdge[] = Array.from(transitionMap.values())
    .sort((a, b) => a.fromDepth - b.fromDepth || b.count - a.count)
    .map((e) => {
      const fromRes =
        e.fromKey === '__none__' ? { label: 'Tanpa interaksi klik' } : resolveStep(e.fromKey);
      const toRes =
        e.toKey === '__none__' ? { label: 'Tanpa interaksi klik' } : resolveStep(e.toKey);
      return {
        fromKey: e.fromKey,
        fromLabel: fromRes.label,
        toKey: e.toKey,
        toLabel: toRes.label,
        fromDepth: e.fromDepth,
        toDepth: e.toDepth,
        count: e.count,
        pct: totalSessions > 0 ? round1((e.count / totalSessions) * 100) : 0,
        issueClicks: e.issueClicks,
      };
    });

  return {
    missionId,
    orderIndex,
    title,
    totalSessions,
    directSuccessCount,
    indirectSuccessCount,
    failedCount,
    directSuccessPct: totalSessions > 0 ? round1((directSuccessCount / totalSessions) * 100) : 0,
    indirectSuccessPct: totalSessions > 0 ? round1((indirectSuccessCount / totalSessions) * 100) : 0,
    failedPct: totalSessions > 0 ? round1((failedCount / totalSessions) * 100) : 0,
    expectedShortestSteps,
    paths,
    dropoffHotspots,
    transitions,
  };
}
