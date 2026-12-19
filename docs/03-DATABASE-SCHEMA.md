# `03-DATABASE-SCHEMA.md` — Database Schema & Data Access: UTest

## 1. Konvensi Desain Database

* **Engine & ORM:** PostgreSQL 16+ dengan **Drizzle ORM** (`drizzle-orm` v0.38+) dan driver `pg` (`node-postgres`).
* **Primary Key:** `UUID` untuk entitas utama; `BIGSERIAL` untuk tabel bervolume tinggi (`click_events`, `replay_chunks`).
* **Binary Storage (`bytea`):** `customType` Drizzle untuk *chunk* `rrweb` terkompresi (`gzip`) dan *snapshot* halaman.
* **Timezone:** Seluruh kolom waktu menggunakan `timestamp({ withTimezone: true })` (UTC).
* **Cascade Delete:** Menghapus `study` atau satu `session` otomatis membersihkan seluruh tabel turunan terkait.

---

## 2. Peta Relasi Entitas (ERD Summary — 10 Tabel)

| Tabel Induk | Tabel Anak | Kardinalitas | `ON DELETE` | Peran |
| :--- | :--- | :--- | :--- | :--- |
| `users` | `studies` | 1 : N | `CASCADE` | Isolasi multi-user (`maxRespondents`, `previewRunAt`, `profileFields`, `demoAccount*`) |
| `studies` | `missions` | 1 : N | `CASCADE` | Daftar task berurutan + **`contextText`** (Konteks Awal) + `hintText` + `guardrailConfig` (3 mode) |
| `studies` | `survey_questions` | 1 : N | `CASCADE` | Pertanyaan kustom akhir (non-SUS) |
| `studies` | `sessions` | 1 : N | `CASCADE` | Sesi responden (`R1..Rn`, profil pre-test, SUS) & sesi `isPreview` |
| `studies` | `page_snapshots` | 1 : N | `CASCADE` | Latar DOM snapshot / gambar heatmap |
| `studies` | `click_events` | 1 : N | `CASCADE` | Log klik beserta flag `isWrongClick`, `isRageClick`, & `isDeadClick` |
| `sessions` | `mission_results` | 1 : N | `CASCADE` | Metrik kuantitatif (`wrongClickCount`, `offPathCount`, `rageClickCount`, `deadClickCount`), `usedHint` + `hintSource`, & catatan kualitatif |
| `missions` | `mission_results` | 1 : N | `CASCADE` | Menghubungkan hasil responden ke definisi task |
| `sessions` | `click_events` | 1 : N | `CASCADE` | Klik yang dilakukan selama sesi berjalan |
| `missions` | `click_events` | 1 : N | `SET NULL` | Mengelompokkan klik berdasarkan task aktif |
| `sessions` | `replay_chunks` | 1 : N | `CASCADE` | Potongan event `rrweb` terkompresi gzip |
| `sessions` | `survey_answers` | 1 : N | `CASCADE` | Jawaban pertanyaan kustom per responden |
| `survey_questions` | `survey_answers` | 1 : N | `CASCADE` | Menghubungkan jawaban ke butir pertanyaan |

---

## 3. Definisi Enum

| Nama Enum PostgreSQL | Nilai Valid | Keterangan |
| :--- | :--- | :--- |
| `study_status` | `draft`, `active`, `paused`, `closed` | Tautan publik hanya berjalan pada status `active`. |
| `mission_success_type` | `url_exact`, `url_contains`, `url_regex`, `element_click`, `element_visible`, `manual` | Aturan deteksi penyelesaian task di `runner.js`. |
| `session_status` | `in_progress`, `completed`, `abandoned` | Status siklus hidup responden. |
| `mission_result_status` | `in_progress`, `success`, `give_up`, `drop_off` | Status akhir tiap task per responden. |
| `hint_source` | `none`, `manual`, `auto_strict_guard`, `auto_friction`, `auto_off_path` | Membedakan sumber terbukanya petunjuk (manual vs otomatis oleh Guardrail). |
| `viewport_bucket` | `desktop`, `tablet`, `mobile` | mobile <= 767px, tablet 768–1023px, desktop >= 1024px. |
| `survey_question_type` | `scale_5`, `multiple_choice`, `open_text` | Tipe pertanyaan kustom pasca-studi. |
| `snapshot_source` | `rrweb_dom`, `manual_upload` | Sumber latar visual heatmap. |

---

## 4. Definisi Skema Drizzle (`apps/api/src/db/schema.ts`)

```ts
import {
  pgTable,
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

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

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

  offPathGuardEnabled: boolean;
  allowedUrlPatterns: string[];
}

export const DEFAULT_GUARDRAIL_CONFIG: MissionGuardrailConfig = {
  strictGuardEnabled: false,
  strictGuardMode: 'block_list',
  blockedSelectors: [],
  allowedSelectors: [],
  strictGuardMessage: 'Ups, bukan tombol ini. Coba lihat petunjuk.',
  smartFrictionEnabled: false,
  triggerOnRageClick: true,
  deadClickThreshold: 2,
  maxClicksBeforeHint: 0,
  offPathGuardEnabled: false,
  allowedUrlPatterns: [],
};

// ============================================================
// ENUMS
// ============================================================

export const studyStatusEnum = pgEnum('study_status', [
  'draft',
  'active',
  'paused',
  'closed',
]);

export const missionSuccessTypeEnum = pgEnum('mission_success_type', [
  'url_exact',
  'url_contains',
  'url_regex',
  'element_click',
  'element_visible',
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

    baseUrl: text('base_url').notNull(),
    targetOrigin: varchar('target_origin', { length: 255 }).notNull(),
    status: studyStatusEnum('status').default('draft').notNull(),

    maxRespondents: integer('max_respondents'),

    welcomeTitle: varchar('welcome_title', { length: 200 })
      .default('Selamat datang')
      .notNull(),
    welcomeMessage: text('welcome_message')
      .default('Selesaikan beberapa tugas singkat lalu isi kuesioner SUS di akhir.')
      .notNull(),
    collectParticipantName: boolean('collect_participant_name').default(true).notNull(),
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

    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    previewRunAt: timestamp('preview_run_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('studies_short_code_uidx').on(table.shortCode),
    index('studies_user_id_idx').on(table.userId),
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
  },
  (table) => [
    uniqueIndex('sessions_token_uidx').on(table.sessionToken),
    uniqueIndex('sessions_study_seq_uidx').on(table.studyId, table.participantSeq),
    index('sessions_study_preview_status_idx').on(table.studyId, table.isPreview, table.status),
    index('sessions_study_activity_idx').on(table.studyId, table.lastActivityAt),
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

    usabilityIssue: varchar('usability_issue', { length: 255 }).default('').notNull(),
    researcherNote: text('researcher_note').default('').notNull(),
  },
  (table) => [
    uniqueIndex('mission_results_session_mission_uidx').on(table.sessionId, table.missionId),
    index('mission_results_mission_status_idx').on(table.missionId, table.status),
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
  (table) => [uniqueIndex('replay_chunks_session_idx_uidx').on(table.sessionId, table.chunkIndex)],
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
  ],
);
```

---

## 5. Aturan Akses Data, Multi-Tenancy, & Konsistensi

1. **Tenant Isolation Wajib:** Semua endpoint `/api/studies/*` wajib memverifikasi `studies.userId === user.id`.
2. **Isolasi Data Preview:** Semua query Analytics, Report Tables, hitungan `maxRespondents`, Heatmap, Sessions list, CSV, dan Excel wajib menyertakan filter `eq(sessions.isPreview, false)`.
3. **Auto-Close Kuota Responden:** Saat sesi non-preview selesai (`status = 'completed'`), cek `studies.maxRespondents`. Jika tercapai, update `studies.status = 'closed'`.
4. **Idempotensi Pencatatan Petunjuk (`usedHint` & `hintSource`):** Simpan sumber dan waktu **pertama kali** petunjuk terbuka (`used_hint = true`, `hint_used_at = COALESCE(hint_used_at, $ts)`, `hint_source = CASE WHEN hint_source = 'none' THEN $source ELSE hint_source END`).
5. **Penomoran `participantSeq`:** Hanya diberikan untuk `isPreview === false` dengan `COALESCE(MAX(participant_seq), 0) + 1` dalam transaksi singkat dengan retry pada konflik unik.

## Jejak checkpoint (0004)

`sessions.preview_mission_versions` menyimpan versi konfigurasi tiap tugas yang ditargetkan saat preview dibuat. `mission_traces` menyimpan snapshot progres JSONB, berkunci `(session_id, mission_id)`. Kedua foreign key menghapus jejak saat sesi atau tugas dihapus.

## Hubungan uji ulang (0005)

`study_retests` menyimpan studi tujuan, referensi studi awal, isu, pasangan tugas, versi skenario dan cutoff putaran awal. Pasangan `(source_study_id, request_id)` unik. Relasi hilang bersama tujuan dan referensi sumber yang dihapus berubah menjadi null.

## Penyaring dan undangan (0006)

`studies.screening_rules` menyimpan aturan profil dalam JSONB. `sessions.invite_source` mencatat `direct`, `whatsapp` atau `qr`. Sesi sebelum migrasi dan preview memakai nilai null.

## Reservasi segmen (0007)

`studies.segment_quota` menyimpan field profil dan batas tiap opsi. `sessions.quota_segment` menyimpan opsi saat peserta diterima. Sesi aktif dan selesai memakai slot. Sesi yang ditinggalkan dan preview dikecualikan.
