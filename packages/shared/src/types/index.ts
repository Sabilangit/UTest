export type StudyStatus = 'draft' | 'active' | 'paused' | 'closed';

export type StudyTargetType = 'web' | 'prototype';

export type PrototypeViewportPreset = 'auto' | 'mobile' | 'desktop';
export type PrototypeScreenKind = 'screen' | 'variant' | 'layer';
export type PrototypeScrollDirection = 'none' | 'vertical' | 'horizontal' | 'both';
export type PrototypeTriggerType =
  | 'on_click'
  | 'on_press'
  | 'on_hover'
  | 'mouse_enter'
  | 'mouse_leave'
  | 'mouse_down'
  | 'mouse_up'
  | 'touch_down'
  | 'touch_up'
  | 'after_timeout'
  | 'on_drag'
  | 'on_key_down';
export type PrototypeActionType =
  | 'navigate'
  | 'overlay'
  | 'swap_overlay'
  | 'back'
  | 'close_overlay'
  | 'scroll_to'
  | 'open_url'
  | 'change_to'
  | 'set_variable'
  | 'set_variable_mode'
  | 'conditional'
  | 'multi_action';
export type PrototypeTransitionType =
  | 'instant'
  | 'dissolve'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'slide_down';
export type PrototypeOverlayPosition =
  | 'center'
  | 'bottom'
  | 'top_left'
  | 'top_center'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_center'
  | 'bottom_right'
  | 'manual';

export type PrototypeVariableValue = string | number | boolean;

export type PrototypeVariableOp =
  | 'ADD'
  | 'SUBTRACT'
  | 'MULTIPLY'
  | 'DIVIDE'
  | 'EQUALS'
  | 'NOT_EQUAL'
  | 'LESS_THAN'
  | 'LESS_THAN_OR_EQUAL'
  | 'GREATER_THAN'
  | 'GREATER_THAN_OR_EQUAL'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'NEGATE'
  | 'STRINGIFY';

export type PrototypeVariableExpr =
  | { kind: 'literal'; value: PrototypeVariableValue }
  | { kind: 'alias'; variableId: string }
  | { kind: 'expr'; op: PrototypeVariableOp; args: PrototypeVariableExpr[] };

export interface PrototypeTriggerConfig {
  timeoutMs?: number;
  delayMs?: number;
  keyCodes?: number[];
  dragDirection?: 'any' | 'left' | 'right' | 'up' | 'down';
}

export interface PrototypeActionStep {
  type:
    | 'navigate'
    | 'overlay'
    | 'swap_overlay'
    | 'back'
    | 'close_overlay'
    | 'scroll_to'
    | 'open_url'
    | 'change_to'
    | 'set_variable'
    | 'set_variable_mode'
    | 'conditional';
  targetScreenId?: string | null;
  targetFigmaNodeId?: string | null;
  targetSectionFigmaNodeId?: string | null;
  transitionType?: PrototypeTransitionType;
  transitionDurationMs?: number;
  overlayPosition?: PrototypeOverlayPosition;
  overlayRelativeX?: number;
  overlayRelativeY?: number;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
  preserveScrollPosition?: boolean;
  resetScrollPosition?: boolean;
  resetInteractiveComponents?: boolean;
  scrollToXPct?: number;
  scrollToYPct?: number;
  url?: string;
  instanceNodeId?: string;
  targetVariantFigmaNodeId?: string | null;
  targetVariantScreenId?: string | null;
  variableId?: string;
  variableValue?: PrototypeVariableExpr | null;
  variableCollectionId?: string;
  variableModeId?: string;
  conditionalBlocks?: {
    condition?: PrototypeVariableExpr | null;
    actions: PrototypeActionStep[];
  }[];
}

export interface PrototypeActionPayload {
  url?: string;
  scrollToXPct?: number;
  scrollToYPct?: number;
  preserveScrollPosition?: boolean;
  resetScrollPosition?: boolean;
  resetInteractiveComponents?: boolean;
  transitionDurationMs?: number;
  overlayRelativeX?: number;
  overlayRelativeY?: number;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
  targetSectionFigmaNodeId?: string | null;
  instanceNodeId?: string;
  targetVariantFigmaNodeId?: string | null;
  targetVariantScreenId?: string | null;
  variableId?: string;
  variableValue?: PrototypeVariableExpr | null;
  variableCollectionId?: string;
  variableModeId?: string;
  visibilityVariableId?: string;
  conditionalBlocks?: {
    condition?: PrototypeVariableExpr | null;
    actions: PrototypeActionStep[];
  }[];
  actions?: PrototypeActionStep[];
}

export interface PrototypeInteractiveInstanceMeta {
  instanceNodeId: string;
  componentSetId?: string;
  initialVariantFigmaNodeId: string;
  initialVariantScreenId?: string | null;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex?: number;
}

export interface PrototypeNestedScrollLayerMeta {
  layerNodeId: string;
  layerFigmaNodeId: string;
  layerScreenId?: string | null;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  contentWidth: number;
  contentHeight: number;
  scrollDirection: PrototypeScrollDirection;
  bgColor?: string;
  zIndex?: number;
}

export interface PrototypeFixedLayerMeta {
  layerNodeId: string;
  layerFigmaNodeId: string;
  layerScreenId?: string | null;
  pin: 'top' | 'bottom' | 'floating';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex?: number;
}

export interface PrototypeVariableBindingMeta {
  nodeId: string;
  variableId: string;
  kind:
    | 'text'
    | 'visible_text'
    | 'visible_layer'
    | 'fill_color'
    | 'stroke_color'
    | 'width_px'
    | 'height_px';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  defaultText?: string;
  initialVisible?: boolean;
  layerFigmaNodeId?: string;
  layerScreenId?: string | null;
  fontSizePx?: number;
  fontWeight?: number;
  color?: string;
  colorVariableId?: string;
  bgColor?: string;
  defaultColor?: string;
  borderRadiusPx?: number;
  defaultPx?: number;
  multiline?: boolean;
  textAlign?: 'left' | 'center' | 'right';
}

export interface PrototypeScreenMeta {
  sectionFigmaNodeId?: string;
  viewportHeight?: number;
  overlayPositionType?: PrototypeOverlayPosition;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
  interactiveInstances?: PrototypeInteractiveInstanceMeta[];
  nestedScrollLayers?: PrototypeNestedScrollLayerMeta[];
  fixedLayers?: PrototypeFixedLayerMeta[];
  variableBindings?: PrototypeVariableBindingMeta[];
}

export type FigmaDiagnosticSeverity = 'error' | 'warning' | 'info';

export type FigmaDiagnosticCode =
  | 'render_null'
  | 'download_failed'
  | 'oversize_frame'
  | 'dimension_clamped'
  | 'off_frame_hotspot'
  | 'trigger_unsupported'
  | 'conditional_action'
  | 'action_unsupported'
  | 'broken_destination_in_figma'
  | 'root_frame_hotspot'
  | 'swap_overlay_mapped'
  | 'multi_action_prioritized'
  | 'target_not_imported'
  | 'target_missing_after_sync'
  | 'partial_selection'
  | 'nested_container_skipped'
  | 'hotspot_rejected'
  | 'relinked_hotspots'
  | 'cross_page_pulled'
  | 'interactive_components_imported'
  | 'variables_approximated'
  | 'nested_scroll_imported'
  | 'fixed_layers_imported'
  | 'section_target_mapped'
  | 'scale_retried'
  | 'rest_api_string_vars_redacted';

export interface FigmaImportDiagnostic {
  code: FigmaDiagnosticCode;
  severity: FigmaDiagnosticSeverity;
  count: number;
  message: string;
  frames?: string[];
}

export type PrototypeVariableModesMap = Record<
  string,
  Record<string, Record<string, PrototypeVariableValue>>
>;

export interface PrototypeConfig {
  viewportPreset: PrototypeViewportPreset;
  figmaFileKey: string | null;
  figmaFileName: string | null;
  lastSyncedAt: string | null;
  flowStartFigmaNodeIds?: string[];
  lastImportDiagnostics?: FigmaImportDiagnostic[];
  initialVariables?: Record<string, PrototypeVariableValue>;
  variableModes?: PrototypeVariableModesMap;
}

export interface PrototypeScreenDto {
  id: string;
  studyId: string;
  figmaNodeId: string;
  name: string;
  orderIndex: number;
  width: number;
  height: number;
  scrollDirection: PrototypeScrollDirection;
  fixedTopPx: number;
  fixedBottomPx: number;
  screenKind: PrototypeScreenKind;
  screenMeta: PrototypeScreenMeta;
  mimeType: string;
  imageUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrototypeHotspotDto {
  id: string;
  studyId: string;
  screenId: string;
  figmaNodeId: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex: number;
  triggerType: PrototypeTriggerType;
  triggerConfig: PrototypeTriggerConfig;
  actionType: PrototypeActionType;
  actionPayload: PrototypeActionPayload;
  targetScreenId: string | null;
  targetFigmaNodeId?: string;
  transitionType: PrototypeTransitionType;
  overlayPosition: PrototypeOverlayPosition;
}

export interface FigmaPlanFrame {
  figmaNodeId: string;
  name: string;
  width: number;
  height: number;
  scrollDirection: PrototypeScrollDirection;
  screenKind?: PrototypeScreenKind;
  screenMeta?: PrototypeScreenMeta;
  pageId?: string;
  pageName?: string;
  inActiveFlow?: boolean;
}

export interface FigmaPlanHotspot {
  screenFigmaNodeId: string;
  figmaNodeId: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex?: number;
  triggerType?: PrototypeTriggerType;
  triggerConfig?: PrototypeTriggerConfig;
  actionType: PrototypeActionType;
  actionPayload?: PrototypeActionPayload;
  targetFigmaNodeId: string | null;
  transitionType: PrototypeTransitionType;
  overlayPosition: PrototypeOverlayPosition;
}

export interface FigmaPlanPage {
  id: string;
  name: string;
}

export interface FigmaPageFramesResult {
  pageId: string;
  frames: FigmaPlanFrame[];
  flowStartFigmaNodeIds?: string[];
  diagnostics?: FigmaImportDiagnostic[];
}

export interface FigmaImportPlan {
  fileKey: string;
  fileName: string | null;
  defaultPageId: string;
  preferredStartNodeId?: string | null;
  pages: FigmaPlanPage[];
  initialPageFrames: FigmaPlanFrame[];
  flowStartFigmaNodeIds?: string[];
  diagnostics?: FigmaImportDiagnostic[];
}

export type MissionSuccessType =
  | 'url_exact'
  | 'url_contains'
  | 'url_regex'
  | 'element_click'
  | 'element_visible'
  | 'text_visible'
  | 'click_text'
  | 'screen_reached'
  | 'hotspot_click'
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

export type StudyDevicePolicy = 'any' | 'prefer_desktop' | 'desktop_only' | 'mobile_only';

export type NielsenSeverity = 0 | 1 | 2 | 3 | 4;

export type StudyIssueStatus = 'open' | 'resolved' | 'wont_fix';

export interface ReplayNoteDto {
  id: string;
  studyId: string;
  sessionId: string;
  participantCode: string;
  missionId: string | null;
  missionOrderIndex: number | null;
  missionTitle: string | null;
  issueId: string | null;
  issueTitle: string | null;
  issueSeverity: NielsenSeverity | null;
  timestampMs: number;
  offsetMs: number;
  note: string;
  tag: string;
  createdAt: string;
}

export interface StudyIssueEvidenceDto {
  noteId: string;
  sessionId: string;
  participantCode: string;
  missionOrderIndex: number | null;
  timestampMs: number;
  offsetMs: number;
  note: string;
  tag: string;
}

export interface StudyIssueDto {
  id: string;
  studyId: string;
  missionId: string | null;
  missionOrderIndex: number | null;
  missionTitle: string | null;
  title: string;
  description: string;
  recommendation?: string;
  severity: NielsenSeverity;
  status: StudyIssueStatus;
  tag: string;
  evidenceCount: number;
  affectedRespondentCount?: number;
  totalRespondents?: number;
  affectedPct?: number;
  affectedParticipantCodes?: string[];
  evidence: StudyIssueEvidenceDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ReportShareConfig {
  anonymizeParticipants: boolean;
  defaultFormat: 'executive' | 'academic' | 'summary';
  expiresAt?: string | null;
  viewCount?: number;
  lastViewedAt?: string | null;
  allowInteractiveExplore?: boolean;
}

export interface ResponseTimelinePoint {
  date: string;
  started: number;
  completed: number;
}

export interface UnclusteredFindingDto {
  resultId: string;
  sessionId: string;
  participantCode: string;
  missionId: string;
  missionOrderIndex: number;
  missionTitle: string;
  usabilityIssue: string;
  researcherNote: string;
}

export interface ScreeningRule {
  fieldId: string;
  acceptedValues: string[];
}

export const INVITE_SOURCES = ['direct', 'whatsapp', 'qr'] as const;
export type InviteSource = (typeof INVITE_SOURCES)[number];

export interface SegmentQuota {
  fieldId: string;
  limits: Record<string, number>;
}

export interface TaskScenarioRow {
  missionId: string;
  orderIndex: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  checkpointCount: number;
  objectiveText: string;
}

export interface UsabilityMetricTaskInput {
  orderIndex: number;
  title: string;
  totalAttempts: number;
  unassistedSuccessCount: number;
  assistedSuccessCount: number;
  giveUpCount: number;
  dropOffCount: number;
  avgDurationSec: number;
  errorAttemptCount: number;
  wrongClickTotal: number;
  offPathTotal: number;
  rageClickTotal: number;
  deadClickTotal: number;
}

export interface UsabilityMetricTaskRow {
  orderIndex: number;
  title: string;
  totalAttempts: number;
  successCount: number;
  unassistedSuccessCount: number;
  assistedSuccessCount: number;
  successRatePct: number;
  avgDurationSec: number;
  errorAttemptCount: number;
  errorRatePct: number;
  failureCount: number;
  wrongClickTotal: number;
  offPathTotal: number;
  rageClickTotal: number;
  deadClickTotal: number;
}

export interface UsabilityMetricsSummary {
  taskCount: number;
  totalOpportunities: number;
  totalSuccesses: number;
  totalUnassistedSuccesses: number;
  totalAssistedSuccesses: number;
  learnabilityPct: number;
  unassistedLearnabilityPct: number;
  efficiencyAvgSec: number;
  efficiencySumOfTaskAvgsSec: number;
  attemptedTaskCount: number;
  totalErrorAttempts: number;
  errorRatePct: number;
  totalFailures: number;
  totalWrongClicks: number;
  totalOffPath: number;
  totalRageClicks: number;
  totalDeadClicks: number;
  perTask: UsabilityMetricTaskRow[];
}
