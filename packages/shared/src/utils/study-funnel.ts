import type { MissionResultStatus } from '../types/index.js';

export type StudyFunnelStageKind =
  | 'session_started'
  | 'mission'
  | 'post_survey'
  | 'completed';

export interface StudyFunnelStage {
  id: string;
  kind: StudyFunnelStageKind;
  label: string;
  shortLabel: string;
  subtitle?: string;
  missionId?: string;
  taskOrderIndex?: number;
  count: number;
  pctOfStart: number;
  stepRetentionPct: number;
  droppedFromPrev: number;
  dropPctFromPrev: number;
  successCount?: number;
  giveUpCount?: number;
  dropOffCount?: number;
}

export interface StudyDropoffFunnel {
  totalStarted: number;
  totalCompleted: number;
  overallRetentionPct: number;
  screeningEnabled: boolean;
  biggestDropStageId: string | null;
  biggestDropCount: number;
  stages: StudyFunnelStage[];
}

export interface StudyFunnelInput {
  totalSessions: number;
  completedSessions: number;
  screeningEnabled: boolean;
  enableSus: boolean;
  hasCustomSurvey: boolean;
  missions: {
    missionId: string;
    orderIndex: number;
    title: string;
  }[];
  attempts: {
    sessionId: string;
    missionId: string;
    status: MissionResultStatus;
  }[];
  surveyRespondedSessionCount: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Builds an end-to-end participant journey drop-off funnel across the full study:
 * Mulai Sesi (Lolos Screening) -> Task 1..N -> Post-Survey/SUS -> Selesai (Thank You).
 */
export function buildStudyDropoffFunnel(input: StudyFunnelInput): StudyDropoffFunnel {
  const totalStarted = Math.max(0, input.totalSessions);
  const totalCompleted = Math.max(0, Math.min(totalStarted, input.completedSessions));

  const rawStages: {
    id: string;
    kind: StudyFunnelStageKind;
    label: string;
    shortLabel: string;
    subtitle?: string;
    missionId?: string;
    taskOrderIndex?: number;
    count: number;
    successCount?: number;
    giveUpCount?: number;
    dropOffCount?: number;
  }[] = [
    {
      id: 'session_started',
      kind: 'session_started',
      label: input.screeningEnabled ? 'Mulai Sesi (Lolos Screening)' : 'Mulai Sesi',
      shortLabel: 'Mulai',
      subtitle: input.screeningEnabled ? 'Peserta lolos penyaring & memulai tes' : 'Peserta masuk dari halaman Welcome',
      count: totalStarted,
    },
  ];

  const sortedMissions = [...input.missions].sort((a, b) => a.orderIndex - b.orderIndex);
  for (const mission of sortedMissions) {
    const missionAttempts = input.attempts.filter((a) => a.missionId === mission.missionId);
    const distinctReached = new Set(missionAttempts.map((a) => a.sessionId)).size;
    const distinctSuccess = new Set(
      missionAttempts.filter((a) => a.status === 'success').map((a) => a.sessionId),
    ).size;
    const distinctGiveUp = new Set(
      missionAttempts.filter((a) => a.status === 'give_up').map((a) => a.sessionId),
    ).size;
    const distinctDropOff = new Set(
      missionAttempts.filter((a) => a.status === 'drop_off' || a.status === 'in_progress').map((a) => a.sessionId),
    ).size;

    const reachedCount = Math.min(totalStarted, distinctReached);
    rawStages.push({
      id: `mission_${mission.missionId}`,
      kind: 'mission',
      label: `Task ${mission.orderIndex}: ${mission.title}`,
      shortLabel: `Task ${mission.orderIndex}`,
      subtitle: `${distinctSuccess} sukses · ${distinctGiveUp} lewati · ${distinctDropOff} drop-off`,
      missionId: mission.missionId,
      taskOrderIndex: mission.orderIndex,
      count: reachedCount,
      successCount: distinctSuccess,
      giveUpCount: distinctGiveUp,
      dropOffCount: distinctDropOff,
    });
  }

  const hasPostSurvey = input.enableSus || input.hasCustomSurvey;
  if (hasPostSurvey) {
    const surveyCount = Math.max(
      totalCompleted,
      Math.min(totalStarted, Math.max(0, input.surveyRespondedSessionCount)),
    );
    rawStages.push({
      id: 'post_survey',
      kind: 'post_survey',
      label: input.enableSus && input.hasCustomSurvey
        ? 'Kuesioner SUS & Survei'
        : input.enableSus
          ? 'Kuesioner SUS'
          : 'Survei Penutup',
      shortLabel: input.enableSus ? 'SUS' : 'Survei',
      subtitle: 'Responden mengisi evaluasi akhir',
      count: Math.min(totalStarted, surveyCount),
    });
  }

  rawStages.push({
    id: 'completed',
    kind: 'completed',
    label: 'Selesai (Thank You)',
    shortLabel: 'Selesai',
    subtitle: 'Menyelesaikan seluruh alur studi',
    count: totalCompleted,
  });

  const stages: StudyFunnelStage[] = [];
  let biggestDropStageId: string | null = null;
  let biggestDropCount = 0;

  for (let i = 0; i < rawStages.length; i += 1) {
    const cur = rawStages[i];
    const prev = i > 0 ? rawStages[i - 1] : null;
    const droppedFromPrev = prev ? Math.max(0, prev.count - cur.count) : 0;
    const stepRetentionPct = prev
      ? prev.count > 0
        ? round1((cur.count / prev.count) * 100)
        : 0
      : totalStarted > 0
        ? 100
        : 0;
    const dropPctFromPrev = prev && prev.count > 0 ? round1((droppedFromPrev / prev.count) * 100) : 0;
    const pctOfStart = totalStarted > 0 ? round1((cur.count / totalStarted) * 100) : 0;

    if (prev && droppedFromPrev > biggestDropCount) {
      biggestDropCount = droppedFromPrev;
      biggestDropStageId = cur.id;
    }

    stages.push({
      ...cur,
      pctOfStart,
      stepRetentionPct,
      droppedFromPrev,
      dropPctFromPrev,
    });
  }

  return {
    totalStarted,
    totalCompleted,
    overallRetentionPct: totalStarted > 0 ? round1((totalCompleted / totalStarted) * 100) : 0,
    screeningEnabled: input.screeningEnabled,
    biggestDropStageId,
    biggestDropCount,
    stages,
  };
}
