import { sql } from 'drizzle-orm';
import {
  pgTable,
  primaryKey,
  pgEnum,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  smallint,
  real,
  bigint,
  bigserial,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  customType,
} from 'drizzle-orm/pg-core';
import {
  DEFAULT_CONSENT_TEXT,
  DEFAULT_GUARDRAIL_CONFIG,
  type MissionGuardrailConfig,
  type MissionTrace,
  type InviteSource,
  type ScreeningRule,
  type SegmentQuota,
  type ProfileFieldDef,
  type PrototypeActionPayload,
  type PrototypeConfig,
  type PrototypeScreenMeta,
  type PrototypeTriggerConfig,
  type PersistedReportMeta,
} from '@utest/shared';

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// ============================================================
// ENUMS
// ============================================================

export const studyStatusEnum = pgEnum('study_status', [
  'draft',
  'active',
  'paused',
  'closed',
]);

export const studyTargetTypeEnum = pgEnum('study_target_type', ['web', 'prototype']);

export const missionSuccessTypeEnum = pgEnum('mission_success_type', [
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

export const sessionStatusEnum = pgEnum('session_status', [
  'in_progress',
  'completed',
  'abandoned',
]);

export const missionResultStatusEnum = pgEnum('mission_result_status', [
  'in_progress',
  'success',
  'give_up',
  'drop_off',
]);

export const hintSourceEnum = pgEnum('hint_source', [
  'none',
  'manual',
  'auto_strict_guard',
  'auto_friction',
  'auto_off_path',
]);

export const viewportBucketEnum = pgEnum('viewport_bucket', [
  'desktop',
  'tablet',
  'mobile',
]);

export const surveyQuestionTypeEnum = pgEnum('survey_question_type', [
  'scale_5',
  'multiple_choice',
  'open_text',
]);

export const snapshotSourceEnum = pgEnum('snapshot_source', [
  'rrweb_dom',
  'manual_upload',
]);

// ============================================================
// 1. USERS
// ============================================================

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_email_uidx').on(table.email)],
);

// ============================================================
// 2. STUDIES
// ============================================================

export const studies = pgTable(
  'studies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    shortCode: varchar('short_code', { length: 16 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').default('').notNull(),
    projectName: varchar('project_name', { length: 120 }).default('').notNull(),
    isArchived: boolean('is_archived').default(false).notNull(),

    baseUrl: text('base_url').notNull(),
    targetOrigin: varchar('target_origin', { length: 255 }).notNull(),
    targetType: studyTargetTypeEnum('target_type').default('web').notNull(),
    prototypeConfig: jsonb('prototype_config').$type<PrototypeConfig | null>().default(null),
    status: studyStatusEnum('status').default('draft').notNull(),

    maxRespondents: integer('max_respondents'),

    welcomeTitle: varchar('welcome_title', { length: 200 })
      .default('Selamat datang')
      .notNull(),
    welcomeMessage: text('welcome_message')
      .default('Selesaikan beberapa tugas singkat lalu isi kuesioner SUS di akhir.')
      .notNull(),
    collectParticipantName: boolean('collect_participant_name').default(true).notNull(),
    segmentQuota: jsonb('segment_quota').$type<SegmentQuota>(),
    screeningRules: jsonb('screening_rules').$type<ScreeningRule[]>().default([]).notNull(),
    profileFields: jsonb('profile_fields').$type<ProfileFieldDef[]>().default([]).notNull(),
    thankYouTitle: varchar('thank_you_title', { length: 200 })
      .default('Terima kasih!')
      .notNull(),
    thankYouMessage: text('thank_you_message')
      .default('Jawaban Anda telah tersimpan.')
      .notNull(),

    demoAccountEnabled: boolean('demo_account_enabled').default(false).notNull(),
    demoAccountLabel: varchar('demo_account_label', { length: 120 }).default('Akun Demo').notNull(),
    demoAccountEmail: varchar('demo_account_email', { length: 255 }).default('').notNull(),
    demoAccountPassword: varchar('demo_account_password', { length: 255 }).default('').notNull(),
    demoAccountNote: text('demo_account_note').default('').notNull(),

    enableClickTracking: boolean('enable_click_tracking').default(true).notNull(),
    enableSessionReplay: boolean('enable_session_replay').default(true).notNull(),
    enableSus: boolean('enable_sus').default(true).notNull(),
    enableWarmup: boolean('enable_warmup').default(false).notNull(),
    oneResponsePerDevice: boolean('one_response_per_device').default(false).notNull(),
    consentEnabled: boolean('consent_enabled').default(false).notNull(),
    consentText: text('consent_text').default(DEFAULT_CONSENT_TEXT).notNull(),
    devicePolicy: varchar('device_policy', { length: 24 }).default('any').notNull(),

    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    previewRunAt: timestamp('preview_run_at', { withTimezone: true }),

    reportMeta: jsonb('report_meta').$type<PersistedReportMeta | null>().default(null),
    reportShareToken: varchar('report_share_token', { length: 64 }),
    reportShareEnabled: boolean('report_share_enabled').default(false).notNull(),
    reportSharePinHash: text('report_share_pin_hash'),
    reportShareConfig: jsonb('report_share_config')
      .$type<{
        anonymizeParticipants: boolean;
        defaultFormat: 'executive' | 'academic' | 'summary';
      } | null>()
      .default(null),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('studies_short_code_uidx').on(table.shortCode),
    uniqueIndex('studies_report_share_token_uidx').on(table.reportShareToken),
    index('studies_user_id_idx').on(table.userId),
    index('studies_user_updated_idx').on(table.userId, table.updatedAt.desc()),
    index('studies_target_origin_idx').on(table.targetOrigin),
  ],
);

// ============================================================
// 3. MISSIONS (Tasks + Konteks Awal + Hint + 3-Mode Guardrail)
// ============================================================

export const missions = pgTable(
  'missions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    orderIndex: integer('order_index').notNull(),
    title: varchar('title', { length: 200 }).notNull(),

    contextText: text('context_text').default('').notNull(),
    instruction: text('instruction').notNull(),
    hintText: text('hint_text').default('').notNull(),

    guardrailConfig: jsonb('guardrail_config')
      .$type<MissionGuardrailConfig>()
      .default(DEFAULT_GUARDRAIL_CONFIG)
      .notNull(),

    startUrl: text('start_url').notNull(),
    successType: missionSuccessTypeEnum('success_type').default('url_contains').notNull(),
    successValue: text('success_value').default('').notNull(),

    postSeqEnabled: boolean('post_seq_enabled').default(true).notNull(),
    postSeqPrompt: varchar('post_seq_prompt', { length: 255 })
      .default('Seberapa mudah tugas ini?')
      .notNull(),
    postTextEnabled: boolean('post_text_enabled').default(true).notNull(),
    postTextPrompt: varchar('post_text_prompt', { length: 255 })
      .default('Ada kendala atau saran?')
      .notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('missions_study_order_idx').on(table.studyId, table.orderIndex)],
);

// ============================================================
// 4. SURVEY QUESTIONS (Post-Study Custom Questions)
// ============================================================

export const surveyQuestions = pgTable(
  'survey_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    orderIndex: integer('order_index').notNull(),
    questionType: surveyQuestionTypeEnum('question_type').notNull(),
    prompt: text('prompt').notNull(),
    options: jsonb('options').$type<string[]>().default([]).notNull(),
    isRequired: boolean('is_required').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('survey_questions_study_order_idx').on(table.studyId, table.orderIndex)],
);

// ============================================================
// 5. SESSIONS (Participant Runs & Preview Runs)
// ============================================================

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),

    isPreview: boolean('is_preview').default(false).notNull(),
    excludedFromStats: boolean('excluded_from_stats').default(false).notNull(),
    previewMissionVersions: jsonb('preview_mission_versions').$type<Record<string, string>>(),

    inviteSource: varchar('invite_source', { length: 16 }).$type<InviteSource>(),
    quotaSegment: varchar('quota_segment', { length: 120 }),
    participantSeq: integer('participant_seq'),
    participantName: varchar('participant_name', { length: 120 }).default('').notNull(),
    participantProfile: jsonb('participant_profile').$type<Record<string, string>>().default({}).notNull(),

    sessionToken: varchar('session_token', { length: 64 }).notNull(),
    status: sessionStatusEnum('status').default('in_progress').notNull(),
    currentMissionIndex: integer('current_mission_index').default(0).notNull(),

    viewportW: integer('viewport_w').default(1280).notNull(),
    viewportH: integer('viewport_h').default(720).notNull(),
    viewportBucket: viewportBucketEnum('viewport_bucket').default('desktop').notNull(),
    userAgent: text('user_agent').default('').notNull(),

    replayBytesTotal: integer('replay_bytes_total').default(0).notNull(),

    susAnswers: jsonb('sus_answers').$type<number[] | null>().default(null),
    susScore: real('sus_score'),

    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    consentAcceptedAt: timestamp('consent_accepted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('sessions_token_uidx').on(table.sessionToken),
    uniqueIndex('sessions_study_seq_uidx').on(table.studyId, table.participantSeq),
    index('sessions_study_preview_status_idx').on(table.studyId, table.isPreview, table.status),
    index('sessions_study_activity_idx').on(table.studyId, table.lastActivityAt),
    index('sessions_study_segment_status_idx')
      .on(table.studyId, table.quotaSegment, table.status)
      .where(sql`${table.isPreview} = false`),
    index('sessions_active_expiry_idx')
      .on(table.studyId, table.lastActivityAt)
      .where(sql`${table.isPreview} = false AND ${table.status} = 'in_progress'`),
    index('sessions_preview_started_idx')
      .on(table.studyId, table.startedAt.desc(), table.id.desc())
      .where(sql`${table.isPreview} = true`),
  ],
);

// ============================================================
// 6. MISSION RESULTS (Kuantitatif, Guardrail, Kualitatif, & Task Issue)
// ============================================================

export const missionResults = pgTable(
  'mission_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    missionId: uuid('mission_id')
      .notNull()
      .references(() => missions.id, { onDelete: 'cascade' }),
    status: missionResultStatusEnum('status').default('in_progress').notNull(),

    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    clickCount: integer('click_count').default(0).notNull(),
    wrongClickCount: integer('wrong_click_count').default(0).notNull(),
    offPathCount: integer('off_path_count').default(0).notNull(),
    rageClickCount: integer('rage_click_count').default(0).notNull(),
    deadClickCount: integer('dead_click_count').default(0).notNull(),

    usedHint: boolean('used_hint').default(false).notNull(),
    hintSource: hintSourceEnum('hint_source').default('none').notNull(),
    hintUsedAt: timestamp('hint_used_at', { withTimezone: true }),

    seqScore: smallint('seq_score'),
    feedbackText: text('feedback_text'),
    feedbackTags: jsonb('feedback_tags').$type<string[]>().default([]).notNull(),

    usabilityIssue: varchar('usability_issue', { length: 255 }).default('').notNull(),
    researcherNote: text('researcher_note').default('').notNull(),
  },
  (table) => [
    uniqueIndex('mission_results_session_mission_uidx').on(table.sessionId, table.missionId),
    index('mission_results_mission_status_idx').on(table.missionId, table.status),
    index('mission_results_mission_ended_idx')
      .on(table.missionId, table.endedAt)
      .where(sql`${table.status} <> 'in_progress'`),
  ],
);

// ============================================================
// 7. CLICK EVENTS (Heatmap + Wrong/Rage/Dead Click Tracking)
// ============================================================

export const clickEvents = pgTable(
  'click_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    missionId: uuid('mission_id').references(() => missions.id, { onDelete: 'set null' }),

    pageUrl: varchar('page_url', { length: 512 }).notNull(),
    viewportBucket: viewportBucketEnum('viewport_bucket').notNull(),

    xPct: real('x_pct').notNull(),
    yPct: real('y_pct').notNull(),
    pageX: integer('page_x').notNull(),
    pageY: integer('page_y').notNull(),
    docW: integer('doc_w').notNull(),
    docH: integer('doc_h').notNull(),

    isWrongClick: boolean('is_wrong_click').default(false).notNull(),
    isRageClick: boolean('is_rage_click').default(false).notNull(),
    isDeadClick: boolean('is_dead_click').default(false).notNull(),

    cssSelector: varchar('css_selector', { length: 255 }).default('').notNull(),
    elementTag: varchar('element_tag', { length: 32 }).default('').notNull(),
    elementText: varchar('element_text', { length: 120 }).default('').notNull(),
    timestampMs: bigint('timestamp_ms', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('click_events_heatmap_idx').on(table.studyId, table.pageUrl, table.viewportBucket),
    index('click_events_mission_url_idx').on(table.missionId, table.pageUrl),
    index('click_events_session_idx').on(table.sessionId),
    index('click_events_session_friction_ts_idx')
      .on(table.sessionId, table.timestampMs)
      .where(sql`${table.isWrongClick} = true OR ${table.isRageClick} = true`),
  ],
);

// ============================================================
// 8. REPLAY CHUNKS (Compressed rrweb Payloads)
// ============================================================

export const replayChunks = pgTable(
  'replay_chunks',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    payloadGzip: bytea('payload_gzip').notNull(),
    byteSize: integer('byte_size').notNull(),
    eventCount: integer('event_count').notNull(),
    hasFullSnapshot: boolean('has_full_snapshot').default(false).notNull(),
    firstTimestampMs: bigint('first_timestamp_ms', { mode: 'number' }).notNull(),
    lastTimestampMs: bigint('last_timestamp_ms', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('replay_chunks_session_idx_uidx').on(table.sessionId, table.chunkIndex),
    index('replay_chunks_session_ts_idx').on(
      table.sessionId,
      table.lastTimestampMs,
      table.firstTimestampMs,
    ),
  ],
);

// ============================================================
// 9. PAGE SNAPSHOTS (Latar Visual Heatmap)
// ============================================================

export const pageSnapshots = pgTable(
  'page_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    normalizedUrl: varchar('normalized_url', { length: 512 }).notNull(),
    viewportBucket: viewportBucketEnum('viewport_bucket').notNull(),
    source: snapshotSourceEnum('source').notNull(),

    payloadBytes: bytea('payload_bytes').notNull(),
    mimeType: varchar('mime_type', { length: 64 }).notNull(),
    docW: integer('doc_w').notNull(),
    docH: integer('doc_h').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('page_snapshots_unique_view_uidx').on(
      table.studyId,
      table.normalizedUrl,
      table.viewportBucket,
    ),
  ],
);

// ============================================================
// 10. SURVEY ANSWERS (Jawaban Kuesioner Akhir Kustom)
// ============================================================

export const surveyAnswers = pgTable(
  'survey_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => surveyQuestions.id, { onDelete: 'cascade' }),
    answerValue: text('answer_value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('survey_answers_session_question_uidx').on(table.sessionId, table.questionId),
    index('survey_answers_question_idx').on(table.questionId),
  ],
);

// ============================================================
// 11. PROTOTYPE SCREENS & HOTSPOTS (Figma / Prototype Mode)
// ============================================================

export const prototypeScreens = pgTable(
  'prototype_screens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    figmaNodeId: varchar('figma_node_id', { length: 120 }).default('').notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    orderIndex: integer('order_index').notNull(),
    width: integer('width').default(390).notNull(),
    height: integer('height').default(844).notNull(),
    scrollDirection: varchar('scroll_direction', { length: 16 }).default('none').notNull(),
    fixedTopPx: integer('fixed_top_px').default(0).notNull(),
    fixedBottomPx: integer('fixed_bottom_px').default(0).notNull(),
    screenKind: varchar('screen_kind', { length: 24 }).default('screen').notNull(),
    screenMeta: jsonb('screen_meta').$type<PrototypeScreenMeta>().default({}).notNull(),
    imageBytes: bytea('image_bytes').notNull(),
    mimeType: varchar('mime_type', { length: 64 }).default('image/png').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('prototype_screens_study_order_idx').on(table.studyId, table.orderIndex),
    uniqueIndex('prototype_screens_study_figma_node_uidx')
      .on(table.studyId, table.figmaNodeId)
      .where(sql`${table.figmaNodeId} <> ''`),
  ],
);

export const prototypeHotspots = pgTable(
  'prototype_hotspots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    screenId: uuid('screen_id')
      .notNull()
      .references(() => prototypeScreens.id, { onDelete: 'cascade' }),
    figmaNodeId: varchar('figma_node_id', { length: 120 }).default('').notNull(),
    label: varchar('label', { length: 160 }).default('').notNull(),
    xPct: real('x_pct').notNull(),
    yPct: real('y_pct').notNull(),
    wPct: real('w_pct').notNull(),
    hPct: real('h_pct').notNull(),
    zIndex: integer('z_index').default(0).notNull(),
    triggerType: varchar('trigger_type', { length: 32 }).default('on_click').notNull(),
    triggerConfig: jsonb('trigger_config').$type<PrototypeTriggerConfig>().default({}).notNull(),
    actionType: varchar('action_type', { length: 24 }).default('navigate').notNull(),
    actionPayload: jsonb('action_payload').$type<PrototypeActionPayload>().default({}).notNull(),
    targetScreenId: uuid('target_screen_id').references(() => prototypeScreens.id, {
      onDelete: 'set null',
    }),
    targetFigmaNodeId: varchar('target_figma_node_id', { length: 120 }).default('').notNull(),
    transitionType: varchar('transition_type', { length: 24 }).default('instant').notNull(),
    overlayPosition: varchar('overlay_position', { length: 24 }).default('center').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('prototype_hotspots_study_screen_idx').on(table.studyId, table.screenId),
    index('prototype_hotspots_screen_idx').on(table.screenId),
    index('prototype_hotspots_screen_z_idx').on(table.screenId, table.zIndex),
    index('prototype_hotspots_target_screen_idx')
      .on(table.targetScreenId)
      .where(sql`${table.targetScreenId} IS NOT NULL`),
    index('prototype_hotspots_study_target_figma_idx')
      .on(table.studyId, table.targetFigmaNodeId)
      .where(sql`${table.targetScreenId} IS NULL AND ${table.targetFigmaNodeId} <> ''`),
  ],
);

// ============================================================
// 12. STUDY ISSUES & TIMESTAMPED REPLAY NOTES (Synthesis Board)
// ============================================================

export const studyIssues = pgTable(
  'study_issues',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    missionId: uuid('mission_id').references(() => missions.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').default('').notNull(),
    severity: smallint('severity').default(2).notNull(),
    status: varchar('status', { length: 24 }).default('open').notNull(),
    tag: varchar('tag', { length: 64 }).default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('study_issues_study_severity_idx').on(table.studyId, table.severity),
    index('study_issues_study_severity_created_idx').on(
      table.studyId,
      table.severity.desc(),
      table.createdAt.desc(),
    ),
  ],
);

export const replayNotes = pgTable(
  'replay_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studyId: uuid('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    missionId: uuid('mission_id').references(() => missions.id, { onDelete: 'set null' }),
    issueId: uuid('issue_id').references(() => studyIssues.id, { onDelete: 'set null' }),
    timestampMs: bigint('timestamp_ms', { mode: 'number' }).notNull(),
    note: text('note').notNull(),
    tag: varchar('tag', { length: 64 }).default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('replay_notes_session_ts_idx').on(table.sessionId, table.timestampMs),
    index('replay_notes_study_issue_idx').on(table.studyId, table.issueId),
    index('replay_notes_study_ts_idx').on(table.studyId, table.timestampMs),
    index('replay_notes_issue_idx')
      .on(table.issueId)
      .where(sql`${table.issueId} IS NOT NULL`),
  ],
);

export const missionTraces = pgTable('mission_traces', {
  sessionId: uuid('session_id').notNull().references(() => sessions.id, { onDelete: 'cascade' }),
  missionId: uuid('mission_id').notNull().references(() => missions.id, { onDelete: 'cascade' }),
  trace: jsonb('trace').$type<MissionTrace>().notNull(),
}, table => [
  primaryKey({ columns: [table.sessionId, table.missionId] }),
  index('mission_traces_mission_idx').on(table.missionId),
]);

export const studyRetests = pgTable('study_retests', {
  targetStudyId: uuid('target_study_id').primaryKey().references(() => studies.id, { onDelete: 'cascade' }),
  sourceStudyId: uuid('source_study_id').references(() => studies.id, { onDelete: 'set null' }),
  issueId: uuid('issue_id').references(() => studyIssues.id, { onDelete: 'set null' }),
  sourceMissionId: uuid('source_mission_id').references(() => missions.id, { onDelete: 'set null' }),
  targetMissionId: uuid('target_mission_id').references(() => missions.id, { onDelete: 'set null' }),
  requestId: uuid('request_id').notNull(),
  sourceConfigVersion: varchar('source_config_version', { length: 64 }).notNull(),
  beforeCutoff: timestamp('before_cutoff', { withTimezone: true }).notNull(),
}, table => [
  uniqueIndex('study_retests_source_study_id_request_id_key').on(table.sourceStudyId, table.requestId),
  index('study_retests_issue_idx').on(table.issueId),
  index('study_retests_source_cutoff_idx').on(table.sourceStudyId, table.beforeCutoff.desc()),
]);
