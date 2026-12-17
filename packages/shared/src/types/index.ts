export type StudyStatus = 'draft' | 'active' | 'paused' | 'closed';

export type MissionSuccessType =
  | 'url_exact'
  | 'url_contains'
  | 'url_regex'
  | 'element_click'
  | 'element_visible'
  | 'text_visible'
  | 'click_text'
  | 'manual';

export type CheckpointType =
  | 'url_contains'
  | 'element_click'
  | 'click_text'
  | 'input_filled'
  | 'element_visible'
  | 'text_visible';

export interface MissionCheckpoint {
  id: string;
  label: string;
  type: CheckpointType;
  value: string;
  required?: boolean;
  expectedText?: string;
}

export type PickerPurpose =
  | 'success_target'
  | 'guardrail_selector'
  | 'start_url'
  | 'allowed_urls'
  | 'visual_hint_selector'
  | 'record_flow'
  | 'checkpoint_target';

export interface PickerRichPayload {
  mode?: 'single' | 'multi_selector' | 'multi_url' | 'url' | 'record_flow';
  selectors?: string[];
  urls?: string[];
  matchCount?: number;
  suggestedSuccessType?: MissionSuccessType;
  recordedFlow?: {
    startUrl: string;
    successType: MissionSuccessType;
    successValue: string;
    allowedUrlPatterns: string[];
    suggestedTitle?: string;
    checkpoints?: MissionCheckpoint[];
    checkpointOrder?: 'any' | 'strict';
  };
}

export type SessionStatus = 'in_progress' | 'completed' | 'abandoned';

export type MissionResultStatus = 'in_progress' | 'success' | 'give_up' | 'drop_off';

export type HintSource =
  | 'none'
  | 'manual'
  | 'auto_strict_guard'
  | 'auto_friction'
  | 'auto_off_path';

export type ViewportBucket = 'desktop' | 'tablet' | 'mobile';

export type SurveyQuestionType = 'scale_5' | 'multiple_choice' | 'open_text';

export type SnapshotSource = 'rrweb_dom' | 'manual_upload';

export interface ProfileFieldDef {
  id: string;
  label: string;
  fieldType: 'text' | 'select' | 'number';
  options?: string[];
  required: boolean;
}

export interface MissionGuardrailConfig {
  strictGuardEnabled: boolean;
  strictGuardMode: 'block_list' | 'allow_list';
  blockedSelectors: string[];
  allowedSelectors: string[];
  strictGuardMessage: string;

  smartFrictionEnabled: boolean;
  triggerOnRageClick: boolean;
  deadClickThreshold: number;
  maxClicksBeforeHint: number;
  idleHintSeconds: number;

  offPathGuardEnabled: boolean;
  allowedUrlPatterns: string[];

  visualHintEnabled: boolean;
  visualHintSelector: string;
  autoNavigateStartUrl: boolean;
  showBriefingBeforeStart: boolean;
  checkpoints: MissionCheckpoint[];
  checkpointEnforce: boolean;
  checkpointOrder: 'any' | 'strict';
  showCheckpointsInBar: boolean;
}

export interface SusQuestionItem {
  index: number;
  code: string;
  polarity: 'positive' | 'negative';
  text: string;
}

export interface SusBreakdown {
  rawAnswers: number[];
  convertedScores: number[];
  rawSum: number;
  totalScore: number;
}

export interface SusInterpretation {
  acceptability: 'Not Acceptable' | 'Marginal' | 'Acceptable';
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  adjective:
    | 'Best Imaginable'
    | 'Excellent'
    | 'Good'
    | 'OK'
    | 'Poor'
    | 'Worst Imaginable';
}

export interface AutoIssueFlagInput {
  status: MissionResultStatus;
  usedHint: boolean;
  hintSource: HintSource;
  wrongClickCount: number;
  offPathCount: number;
  rageClickCount: number;
  deadClickCount: number;
  seqScore: number | null;
}

export interface NarrativeTaskStat {
  orderIndex: number;
  title: string;
  totalAttempts: number;
  unassistedSuccessCount: number;
  assistedSuccessCount: number;
  giveUpCount: number;
  dropOffCount: number;
  avgDurationSec: number;
  avgSeqScore: number | null;
  wrongClickTotal: number;
  offPathTotal: number;
  rageClickTotal: number;
  deadClickTotal: number;
  hintUsedCount: number;
}

export interface NarrativeSummaryInput {
  studyTitle: string;
  completedSessionCount: number;
  totalSessionCount: number;
  overallCompletionRate: number;
  avgSusScore: number | null;
  tasks: NarrativeTaskStat[];
}
