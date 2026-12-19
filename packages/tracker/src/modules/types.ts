import type { HintSource, MissionGuardrailConfig, MissionSuccessType } from '@utest/shared';

export interface RunnerMission {
  id: string;
  configVersion?: string;
  orderIndex: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  guardrailConfig: MissionGuardrailConfig;
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  postSeqEnabled: boolean;
  postSeqPrompt: string;
  postTextEnabled: boolean;
  postTextPrompt: string;
}

export interface RunnerDemoAccount {
  enabled: boolean;
  label: string;
  email: string;
  password: string;
  note: string;
}

export interface RunnerConfigResponse {
  isPreview: boolean;
  sessionToken: string;
  status: 'in_progress' | 'completed' | 'abandoned';
  currentMissionIndex: number;
  nextReplayChunkIndex?: number;
  baseUrl?: string;
  enableClickTracking: boolean;
  enableSessionReplay: boolean;
  enableSus: boolean;
  demoAccount: RunnerDemoAccount;
  missions: RunnerMission[];
  returnUrl: string;
  usedHint?: boolean;
  hintSource?: HintSource;
}
