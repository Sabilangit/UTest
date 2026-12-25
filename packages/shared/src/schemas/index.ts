import { z } from 'zod';

export const studyStatusSchema = z.enum(['draft', 'active', 'paused', 'closed']);
export const studyTargetTypeSchema = z.enum(['web', 'prototype']);
export const studyDevicePolicySchema = z.enum(['any', 'prefer_desktop', 'desktop_only', 'mobile_only']);
export const nielsenSeveritySchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export const studyIssueStatusSchema = z.enum(['open', 'resolved', 'wont_fix']);
export const prototypeViewportPresetSchema = z.enum(['auto', 'mobile', 'desktop']);
export const prototypeScreenKindSchema = z.enum(['screen', 'variant', 'layer']);
export const prototypeScrollDirectionSchema = z.enum(['none', 'vertical', 'horizontal', 'both']);
export const prototypeTriggerTypeSchema = z.enum([
  'on_click',
  'on_press',
  'on_hover',
  'mouse_enter',
  'mouse_leave',
  'mouse_down',
  'mouse_up',
  'touch_down',
  'touch_up',
  'after_timeout',
  'on_drag',
  'on_key_down',
]);
export const prototypeActionTypeSchema = z.enum([
  'navigate',
  'overlay',
  'swap_overlay',
  'back',
  'close_overlay',
  'scroll_to',
  'open_url',
  'change_to',
  'set_variable',
  'set_variable_mode',
  'conditional',
  'multi_action',
]);
export const prototypeTransitionTypeSchema = z.enum([
  'instant',
  'dissolve',
  'slide_left',
  'slide_right',
  'slide_up',
  'slide_down',
]);
export const prototypeOverlayPositionSchema = z.enum([
  'center',
  'bottom',
  'top_left',
  'top_center',
  'top_right',
  'bottom_left',
  'bottom_center',
  'bottom_right',
  'manual',
]);

export const prototypeTriggerConfigSchema = z
  .object({
    timeoutMs: z.number().min(0).max(120_000).optional(),
    delayMs: z.number().min(0).max(30_000).optional(),
    keyCodes: z.array(z.number().int().min(0).max(512)).max(16).optional(),
    dragDirection: z.enum(['any', 'left', 'right', 'up', 'down']).optional(),
  })
  .passthrough();

export const prototypeActionPayloadSchema = z.record(z.string(), z.unknown());
export const prototypeScreenMetaSchema = z.record(z.string(), z.unknown());

export const missionSuccessTypeSchema = z.enum([
  'url_exact',
  'url_contains',
  'url_regex',
  'element_click',
  'element_visible',
  'text_visible',
  'click_text',
  'screen_reached',
  'hotspot_click',
  'manual',
]);

export const checkpointTypeSchema = z.enum([
  'url_contains',
  'element_click',
  'click_text',
  'input_filled',
  'element_visible',
  'text_visible',
]);

export const missionCheckpointSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  type: checkpointTypeSchema,
  value: z.string().min(1).max(500),
  required: z.boolean().optional().default(true),
  expectedText: z.string().max(255).optional(),
});

export const pickerPurposeSchema = z.enum([
  'success_target',
  'guardrail_selector',
  'start_url',
  'allowed_urls',
  'visual_hint_selector',
  'record_flow',
  'checkpoint_target',
]);

export const hintSourceSchema = z.enum([
  'none',
  'manual',
  'auto_strict_guard',
  'auto_friction',
  'auto_off_path',
]);

export const viewportBucketSchema = z.enum(['desktop', 'tablet', 'mobile']);

export const surveyQuestionTypeSchema = z.enum(['scale_5', 'multiple_choice', 'open_text']);

export const profileFieldSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(80),
  fieldType: z.enum(['text', 'select', 'number']),
  options: z.array(z.string().min(1).max(120)).optional(),
  required: z.boolean(),
});

export const guardrailConfigSchema = z.object({
  strictGuardEnabled: z.boolean().default(false),
  strictGuardMode: z.enum(['block_list', 'allow_list']).default('block_list'),
  blockedSelectors: z.array(z.string().min(1).max(255)).default([]),
  allowedSelectors: z.array(z.string().min(1).max(255)).default([]),
  strictGuardMessage: z
    .string()
    .max(255)
    .default('Ups, bukan tombol ini. Coba lihat petunjuk.'),

  smartFrictionEnabled: z.boolean().default(false),
  triggerOnRageClick: z.boolean().default(true),
  deadClickThreshold: z.number().int().min(1).max(20).default(2),
  maxClicksBeforeHint: z.number().int().min(0).max(100).default(0),
  idleHintSeconds: z.number().int().min(0).max(600).default(0),

  offPathGuardEnabled: z.boolean().default(false),
  allowedUrlPatterns: z.array(z.string().min(1).max(255)).default([]),

  visualHintEnabled: z.boolean().default(false),
  visualHintSelector: z.string().max(255).default(''),
  autoNavigateStartUrl: z.boolean().default(true),
  showBriefingBeforeStart: z.boolean().default(true).transform(() => true),
  checkpoints: z.array(missionCheckpointSchema).max(10).default([]),
  checkpointEnforce: z.boolean().default(true),
  checkpointOrder: z.enum(['any', 'strict']).default('any'),
  showCheckpointsInBar: z.boolean().default(false),
});

export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(120),
});

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
});

export const createStudySchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().max(2000).optional().default(''),
    projectName: z.string().max(120).optional().default(''),
    targetType: studyTargetTypeSchema.optional().default('web'),
    baseUrl: z.string().optional().default(''),
    prototypeViewport: prototypeViewportPresetSchema.optional().default('auto'),
    template: z
      .enum(['blank', 'web_sus_3tasks', 'prototype_sus_3tasks'])
      .optional()
      .default('blank'),
    maxRespondents: z.number().int().min(1).max(10000).nullable().optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.targetType === 'web') {
      const check = z.string().url().safeParse(data.baseUrl);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['baseUrl'],
          message: 'URL Web Target wajib valid.',
        });
      }
    }
  });

export const screeningRulesSchema = z.array(z.object({
  fieldId: z.string().min(1).max(64),
  acceptedValues: z.array(z.string().min(1).max(120)).min(1).max(100),
})).max(5).refine(rules => new Set(rules.map(rule => rule.fieldId)).size === rules.length);

export const segmentQuotaSchema = z.object({
  fieldId: z.string().min(1).max(64),
  limits: z.record(z.string().min(1).max(120), z.number().int().min(1).max(10000)),
}).refine(quota => Object.keys(quota.limits).length > 0 && Object.keys(quota.limits).length <= 100);

export const updateStudySchema = z.object({
  screeningRules: screeningRulesSchema.optional(),
  segmentQuota: segmentQuotaSchema.nullable().optional(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  projectName: z.string().max(120).optional(),
  isArchived: z.boolean().optional(),
  baseUrl: z.string().url().optional(),
  maxRespondents: z.number().int().min(1).max(10000).nullable().optional(),
  welcomeTitle: z.string().min(1).max(200).optional(),
  welcomeMessage: z.string().max(2000).optional(),
  collectParticipantName: z.boolean().optional(),
  profileFields: z.array(profileFieldSchema).max(5).optional(),
  thankYouTitle: z.string().min(1).max(200).optional(),
  thankYouMessage: z.string().max(2000).optional(),
  demoAccountEnabled: z.boolean().optional(),
  demoAccountLabel: z.string().max(120).optional(),
  demoAccountEmail: z.string().max(255).optional(),
  demoAccountPassword: z.string().max(255).optional(),
  demoAccountNote: z.string().max(1000).optional(),
  enableClickTracking: z.boolean().optional(),
  enableSessionReplay: z.boolean().optional(),
  enableSus: z.boolean().optional(),
  enableWarmup: z.boolean().optional(),
  oneResponsePerDevice: z.boolean().optional(),
  consentEnabled: z.boolean().optional(),
  consentText: z.string().max(1000).optional(),
  devicePolicy: studyDevicePolicySchema.optional(),
});

export const updateStudyStatusSchema = z.object({
  status: studyStatusSchema,
});

export const createMissionSchema = z.object({
  title: z.string().min(1).max(200),
  contextText: z.string().max(1000).optional().default(''),
  instruction: z.string().min(1).max(2000),
  hintText: z.string().max(1000).optional().default(''),
  guardrailConfig: guardrailConfigSchema.optional(),
  startUrl: z.string().min(1).max(1000),
  successType: missionSuccessTypeSchema.optional().default('url_contains'),
  successValue: z.string().max(1000).optional().default(''),
  postSeqEnabled: z.boolean().optional().default(true),
  postSeqPrompt: z.string().min(1).max(255).optional().default('Seberapa mudah tugas ini?'),
  postTextEnabled: z.boolean().optional().default(true),
  postTextPrompt: z.string().min(1).max(255).optional().default('Ada kendala atau saran?'),
});

export const updateMissionSchema = createMissionSchema.partial();

export const reorderMissionsSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});

export const surveyQuestionItemSchema = z.object({
  id: z.string().uuid().optional(),
  questionType: surveyQuestionTypeSchema,
  prompt: z.string().min(1).max(1000),
  options: z.array(z.string().min(1).max(200)).optional().default([]),
  isRequired: z.boolean().optional().default(true),
});

export const syncSurveyQuestionsSchema = z.object({
  questions: z.array(surveyQuestionItemSchema).max(20),
});

export const createPickerSessionSchema = z.object({
  targetUrl: z.string().optional(),
  purpose: pickerPurposeSchema.optional().default('success_target'),
});

export const pickerSelectSchema = z.object({
  pickerToken: z.string().min(1).max(128),
  selector: z.string().max(255).optional().default(''),
  pageUrl: z.string().min(1).max(512),
  elementTag: z.string().max(32).optional().default(''),
  elementText: z.string().max(120).optional().default(''),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export const startSessionSchema = z.object({
  inviteSource: z.string().max(32).nullish(),
  shortCode: z.string().min(1).max(16),
  participantName: z.string().max(120).optional().default(''),
  participantProfile: z.record(z.string(), z.string()).optional().default({}),
  viewportW: z.number().int().min(100).max(10000).optional().default(1280),
  viewportH: z.number().int().min(100).max(10000).optional().default(720),
  previewToken: z.string().optional(),
  consentAccepted: z.boolean().optional().default(false),
});

export const submitSurveySchema = z.object({
  susAnswers: z.array(z.number().int().min(1).max(5)).length(10).nullable().optional(),
  customAnswers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        answerValue: z.string().max(5000),
      }),
    )
    .optional()
    .default([]),
});

export const missionHintSchema = z.object({
  sessionToken: z.string().min(1).max(64),
  missionId: z.string().uuid(),
  source: hintSourceSchema.refine((v) => v !== 'none', {
    message: 'Hint source cannot be none',
  }),
  timestampMs: z.number().int().nonnegative(),
  triggerDetail: z.string().max(255).optional(),
});

const traceTimestampSchema = z.number().int().min(1).max(8_640_000_000_000_000);
export const missionTraceFields = z.object({
  missionId: z.string().uuid(),
  configVersion: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int().min(1).max(2_147_483_647),
  runnerReadyAtMs: traceTimestampSchema,
  previewPath: z.string().max(512).regex(/^\/[^?#]*$/).optional(),
  reached: z.array(z.object({
    checkpointId: z.string().min(1).max(64),
    timestampMs: traceTimestampSchema,
  }).strict()).max(10),
  outcome: z.enum(['success', 'give_up']).optional(),
  endedAtMs: traceTimestampSchema.optional(),
}).strict();

export const missionTraceSchema = missionTraceFields.refine(
  trace => Boolean(trace.outcome) === Boolean(trace.endedAtMs) &&
    trace.reached.every(step => step.timestampMs >= trace.runnerReadyAtMs &&
      (trace.endedAtMs === undefined || step.timestampMs <= trace.endedAtMs)) &&
    (trace.endedAtMs === undefined || trace.endedAtMs >= trace.runnerReadyAtMs) &&
    new Set(trace.reached.map(step => step.checkpointId)).size === trace.reached.length,
  'Jejak langkah tidak valid.',
);
export type MissionTrace = z.infer<typeof missionTraceSchema>;

export const traceRequestSchema = z.object({
  sessionToken: z.string().min(1).max(64),
  trace: missionTraceSchema,
}).strict();

export const missionStateSchema = z.object({
  trace: missionTraceSchema.optional().catch(undefined),
  sessionToken: z.string().min(1).max(64),
  missionId: z.string().uuid(),
  status: z.enum(['success', 'give_up']),
  startedAtMs: z.number().int().positive().optional(),
  durationMs: z.number().int().nonnegative(),
  clickCount: z.number().int().nonnegative(),
  wrongClickCount: z.number().int().nonnegative().optional().default(0),
  offPathCount: z.number().int().nonnegative().optional().default(0),
  rageClickCount: z.number().int().nonnegative().optional().default(0),
  deadClickCount: z.number().int().nonnegative().optional().default(0),
  usedHint: z.boolean().optional().default(false),
  hintSource: hintSourceSchema.optional().default('none'),
  hintUsedAtMs: z.number().int().nonnegative().nullable().optional().default(null),
  seqScore: z.number().int().min(1).max(7).nullable().optional().default(null),
  feedbackText: z.string().max(2000).nullable().optional().default(null),
  feedbackTags: z.array(z.string().trim().min(1).max(60)).max(8).optional().default([]),
});

export const ingestClickItemSchema = z.object({
  missionId: z.string().uuid().nullable().optional(),
  pageUrl: z.string().min(1).max(512),
  viewportBucket: viewportBucketSchema,
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  pageX: z.number().int(),
  pageY: z.number().int(),
  docW: z.number().int().positive(),
  docH: z.number().int().positive(),
  isWrongClick: z.boolean().optional().default(false),
  isRageClick: z.boolean().optional().default(false),
  isDeadClick: z.boolean().optional().default(false),
  cssSelector: z.string().max(255).optional().default(''),
  elementTag: z.string().max(32).optional().default(''),
  elementText: z.string().max(120).optional().default(''),
  timestampMs: z.number().int().nonnegative(),
});

export const ingestClicksSchema = z.object({
  sessionToken: z.string().min(1).max(64),
  events: z.array(ingestClickItemSchema).min(1).max(100),
});

export const ingestReplaySchema = z.object({
  sessionToken: z.string().min(1).max(64),
  chunkIndex: z.number().int().nonnegative(),
  payloadGzipBase64: z.string().min(1),
  eventCount: z.number().int().positive(),
  hasFullSnapshot: z.boolean().optional().default(false),
  firstTimestampMs: z.number().int().nonnegative(),
  lastTimestampMs: z.number().int().nonnegative(),
});

export const updateQualitativeSchema = z.object({
  usabilityIssue: z.string().max(255).optional(),
  researcherNote: z.string().max(5000).optional(),
});

export const figmaDiagnosticSeveritySchema = z.enum(['error', 'warning', 'info']);

export const figmaDiagnosticCodeSchema = z.enum([
  'render_null',
  'download_failed',
  'oversize_frame',
  'dimension_clamped',
  'off_frame_hotspot',
  'trigger_unsupported',
  'conditional_action',
  'action_unsupported',
  'broken_destination_in_figma',
  'root_frame_hotspot',
  'swap_overlay_mapped',
  'multi_action_prioritized',
  'target_not_imported',
  'target_missing_after_sync',
  'partial_selection',
  'nested_container_skipped',
  'hotspot_rejected',
  'relinked_hotspots',
  'cross_page_pulled',
  'interactive_components_imported',
  'variables_approximated',
  'nested_scroll_imported',
  'fixed_layers_imported',
  'section_target_mapped',
  'scale_retried',
  'rest_api_string_vars_redacted',
]);

export const figmaImportDiagnosticSchema = z.object({
  code: figmaDiagnosticCodeSchema,
  severity: figmaDiagnosticSeveritySchema,
  count: z.number().int().min(0).max(100000),
  message: z.string().min(1).max(600),
  frames: z.array(z.string().max(240)).max(25).optional(),
});

export const prototypeVariableValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export const prototypeVariableModesSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), prototypeVariableValueSchema)),
);

export const prototypeConfigSchema = z.object({
  viewportPreset: prototypeViewportPresetSchema.default('auto'),
  figmaFileKey: z.string().max(120).nullable().optional(),
  figmaFileName: z.string().max(200).nullable().optional(),
  lastSyncedAt: z.string().nullable().optional(),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  lastImportDiagnostics: z.array(figmaImportDiagnosticSchema).max(30).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
});

export const updateScreenSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  scrollDirection: prototypeScrollDirectionSchema.optional(),
  fixedTopPx: z.number().int().min(0).max(500).optional(),
  fixedBottomPx: z.number().int().min(0).max(500).optional(),
});

export const reorderScreensSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});

export const createHotspotSchema = z.object({
  screenId: z.string().uuid(),
  figmaNodeId: z.string().max(120).optional().default(''),
  label: z.string().max(160).optional().default(''),
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  wPct: z.number().min(0.5).max(100),
  hPct: z.number().min(0.5).max(100),
  zIndex: z.number().int().min(0).max(100_000).optional().default(0),
  triggerType: prototypeTriggerTypeSchema.optional().default('on_click'),
  triggerConfig: prototypeTriggerConfigSchema.optional().default({}),
  actionType: prototypeActionTypeSchema.optional().default('navigate'),
  actionPayload: prototypeActionPayloadSchema.optional().default({}),
  targetScreenId: z.string().uuid().nullable().optional().default(null),
  transitionType: prototypeTransitionTypeSchema.optional().default('instant'),
  overlayPosition: prototypeOverlayPositionSchema.optional().default('center'),
});

export const updateHotspotSchema = createHotspotSchema.omit({ screenId: true }).partial();

export const figmaRestImportSchema = z.object({
  figmaUrl: z.string().url().max(1000),
  accessToken: z.string().min(8).max(255),
});

export const prototypeSyncModeSchema = z.enum(['replace', 'merge']);

export const figmaImportInitSchema = z.object({
  replaceExisting: z.boolean().optional().default(true),
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  figmaFileKey: z.string().min(1).max(120),
  figmaFileName: z.string().max(200).nullable().optional().default(null),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
});

export const figmaRenderUrlsSchema = z.object({
  fileKey: z.string().regex(/^[A-Za-z0-9]+$/).max(120),
  accessToken: z.string().min(8).max(255),
  nodeIds: z.array(z.string().min(1).max(120)).min(1).max(25),
  format: z.enum(['jpg', 'png']).optional().default('jpg'),
  scale: z.number().min(0.5).max(2).optional().default(1),
});

export const figmaPageFramesSchema = z.object({
  fileKey: z.string().regex(/^[A-Za-z0-9]+$/).max(120),
  accessToken: z.string().min(8).max(255),
  pageId: z.string().min(1).max(120),
  preferredNodeId: z.string().max(120).nullable().optional().default(null),
});

export const figmaHotspotsChunkSchema = z.object({
  fileKey: z.string().regex(/^[A-Za-z0-9]+$/).max(120),
  accessToken: z.string().min(8).max(255),
  pageId: z.string().min(1).max(120).optional(),
  allPageIds: z.array(z.string().min(1).max(120)).max(80).optional(),
  nodeIds: z.array(z.string().min(1).max(120)).min(1).max(500),
});

export const figmaImportBatchFrameSchema = z.object({
  figmaNodeId: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  orderIndex: z.number().int().min(1).max(5000),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(16000),
  scrollDirection: prototypeScrollDirectionSchema.optional().default('none'),
  fixedTopPx: z.number().int().min(0).max(500).optional().default(0),
  fixedBottomPx: z.number().int().min(0).max(500).optional().default(0),
  screenKind: prototypeScreenKindSchema.optional().default('screen'),
  screenMeta: prototypeScreenMetaSchema.optional().default({}),
  imageUrl: z.string().url().max(4000),
});

export const figmaImportBatchSchema = z.object({
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  frames: z.array(figmaImportBatchFrameSchema).min(1).max(8),
});

export const prototypeSyncInitSchema = z.object({
  replaceExisting: z.boolean().optional().default(true),
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  figmaFileKey: z.string().max(120).nullable().optional().default(null),
  figmaFileName: z.string().max(200).nullable().optional().default(null),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
});

export const prototypeSyncScreenSchema = z.object({
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  figmaNodeId: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  orderIndex: z.number().int().min(1).max(5000),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(16000),
  scrollDirection: prototypeScrollDirectionSchema.optional().default('none'),
  fixedTopPx: z.number().int().min(0).max(500).optional().default(0),
  fixedBottomPx: z.number().int().min(0).max(500).optional().default(0),
  screenKind: prototypeScreenKindSchema.optional().default('screen'),
  screenMeta: prototypeScreenMetaSchema.optional().default({}),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).default('image/jpeg'),
  imageBase64: z.string().min(1),
});

export const prototypeSyncHotspotItemSchema = z.object({
  screenFigmaNodeId: z.string().min(1).max(120),
  figmaNodeId: z.string().max(120).optional().default(''),
  label: z.string().max(160).optional().default(''),
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  wPct: z.number().min(0.5).max(100),
  hPct: z.number().min(0.5).max(100),
  zIndex: z.number().int().min(0).max(100_000).optional().default(0),
  triggerType: prototypeTriggerTypeSchema.optional().default('on_click'),
  triggerConfig: prototypeTriggerConfigSchema.optional().default({}),
  actionType: prototypeActionTypeSchema.optional().default('navigate'),
  actionPayload: prototypeActionPayloadSchema.optional().default({}),
  targetFigmaNodeId: z.string().max(120).nullable().optional().default(null),
  transitionType: prototypeTransitionTypeSchema.optional().default('instant'),
  overlayPosition: prototypeOverlayPositionSchema.optional().default('center'),
});

export const prototypeSyncHotspotsSchema = z.object({
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  replaceHotspotScreenNodeIds: z.array(z.string().max(120)).max(5000).optional(),
  hotspots: z.array(prototypeSyncHotspotItemSchema).max(5000),
  finish: z.boolean().optional().default(true),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
  diagnostics: z.array(figmaImportDiagnosticSchema).max(30).optional(),
});

export const prototypeSyncHotspotsEnvelopeSchema = z.object({
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  replaceHotspotScreenNodeIds: z.array(z.string().max(120)).max(5000).optional(),
  hotspots: z.array(z.unknown()).max(5000),
  finish: z.boolean().optional().default(true),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
  diagnostics: z.array(figmaImportDiagnosticSchema).max(30).optional(),
});

export const figmaImportFinalizeSchema = z.object({
  figmaFileKey: z.string().min(1).max(120),
  figmaFileName: z.string().max(200).nullable().optional().default(null),
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  replaceHotspotScreenNodeIds: z.array(z.string().max(120)).max(5000).optional(),
  hotspots: z.array(prototypeSyncHotspotItemSchema).max(5000),
  finish: z.boolean().optional().default(true),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
  diagnostics: z.array(figmaImportDiagnosticSchema).max(30).optional(),
});

export const figmaImportFinalizeEnvelopeSchema = z.object({
  figmaFileKey: z.string().min(1).max(120),
  figmaFileName: z.string().max(200).nullable().optional().default(null),
  syncMode: prototypeSyncModeSchema.optional().default('replace'),
  replaceHotspotScreenNodeIds: z.array(z.string().max(120)).max(5000).optional(),
  hotspots: z.array(z.unknown()).max(5000),
  finish: z.boolean().optional().default(true),
  flowStartFigmaNodeIds: z.array(z.string().max(120)).max(100).optional(),
  initialVariables: z.record(z.string(), prototypeVariableValueSchema).optional(),
  variableModes: prototypeVariableModesSchema.optional(),
  diagnostics: z.array(figmaImportDiagnosticSchema).max(30).optional(),
});

export const bulkDeleteSessionsSchema = z
  .object({
    sessionIds: z.array(z.string().uuid()).min(1).max(500).optional(),
    deleteAll: z.boolean().optional(),
  })
  .refine(
    (d) => d.deleteAll === true || (Array.isArray(d.sessionIds) && d.sessionIds.length > 0),
    { message: 'Pilih minimal 1 sesi atau aktifkan hapus semua.' },
  );

export const createStudyIssueSchema = z.object({
  missionId: z.string().uuid().nullable().optional().default(null),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  recommendation: z.string().trim().max(2000).optional().default(''),
  severity: nielsenSeveritySchema.optional().default(2),
  status: studyIssueStatusSchema.optional().default('open'),
  tag: z.string().trim().max(64).optional().default(''),
});

export const updateStudyIssueSchema = z.object({
  missionId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  recommendation: z.string().trim().max(2000).optional(),
  severity: nielsenSeveritySchema.optional(),
  status: studyIssueStatusSchema.optional(),
  tag: z.string().trim().max(64).optional(),
});

export const createReplayNoteSchema = z.object({
  missionId: z.string().uuid().nullable().optional().default(null),
  issueId: z.string().uuid().nullable().optional().default(null),
  timestampMs: z.number().int().nonnegative(),
  note: z.string().trim().min(1).max(2000),
  tag: z.string().trim().max(64).optional().default(''),
  newIssueTitle: z.string().trim().min(1).max(200).optional(),
  newIssueSeverity: nielsenSeveritySchema.optional(),
  newIssueTag: z.string().trim().max(64).optional(),
});

export const updateReplayNoteSchema = z.object({
  missionId: z.string().uuid().nullable().optional(),
  issueId: z.string().uuid().nullable().optional(),
  note: z.string().trim().min(1).max(2000).optional(),
  tag: z.string().trim().max(64).optional(),
});

export const participantPinNoteSchema = z.object({
  sessionToken: z.string().min(1).max(64),
  missionId: z.string().uuid().nullable().optional().default(null),
  note: z.string().trim().min(1).max(500),
  chip: z.string().trim().max(48).optional().default(''),
  pageUrl: z.string().trim().max(512).optional().default(''),
  timestampMs: z.number().int().nonnegative(),
});

export const excludeSessionSchema = z.object({
  excluded: z.boolean(),
});

export const bulkExcludeSessionsSchema = z.object({
  sessionIds: z.array(z.string().uuid()).min(1).max(500),
  excluded: z.boolean(),
});

export const reportMarginPresetSchema = z.enum(['standard', 'kampus_4433']);
export const reportDefaultFormatSchema = z.enum(['executive', 'academic', 'summary']);

export const persistedReportMetaSchema = z.object({
  reportTitle: z.string().max(400).optional().default(''),
  groupName: z.string().max(200).optional().default(''),
  authorsText: z.string().max(2000).optional().default(''),
  supervisorLabel: z.string().max(120).optional().default('Dosen Pengampu:'),
  supervisorName: z.string().max(200).optional().default(''),
  institutionLines: z.string().max(600).optional().default(''),
  reportDate: z.string().max(120).optional().default(''),
  logoDataUrl: z.string().max(1_500_000).optional().default(''),
  backgroundText: z.string().max(8000).optional().default(''),
  introductionText: z.string().max(8000).optional().default(''),
  conclusionText: z.string().max(8000).optional().default(''),
  taskObjectives: z.record(z.string(), z.string().max(600)).optional().default({}),
  marginPreset: reportMarginPresetSchema.optional().default('standard'),
  includeReferences: z.boolean().optional().default(true),
  includeStatistics: z.boolean().optional().default(true),
  includeHeatmapThumbnails: z.boolean().optional().default(true),
});

export type PersistedReportMeta = z.infer<typeof persistedReportMetaSchema>;

export const updateReportShareSchema = z.object({
  enabled: z.boolean(),
  pin: z.string().trim().min(4).max(24).nullable().optional(),
  clearPin: z.boolean().optional(),
  anonymizeParticipants: z.boolean().optional().default(true),
  defaultFormat: reportDefaultFormatSchema.optional().default('executive'),
  expiresAt: z.string().datetime().nullable().optional(),
  allowInteractiveExplore: z.boolean().optional().default(true),
  regenerateToken: z.boolean().optional(),
});

export const verifyReportSharePinSchema = z.object({
  pin: z.string().trim().min(1).max(32),
});
