import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSusBreakdown,
  computeSusItemDiagnostics,
  getSusInterpretation,
  computeUsabilityMetrics,
  formatMissionObjective,
  hasAttemptError,
  buildAcademicDefaultSections,
  SUS_ACCEPTABILITY_RANGES,
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  buildAutoIssueFlags,
  generateNarrativeSummary,
  normalizeUrl,
  normalizeRouteUrl,
  splitTargetAlternatives,
  detectStartSuccessConflict,
  validateMissionConfig,
  parseCopyableTokens,
  parseThankYouMessage,
  formatThankYouMessage,
  isSusStraightLining,
  normalizeGuardrailConfig,
  guardrailConfigSchema,
  getViewportBucket,
  bulkDeleteSessionsSchema,
  getNielsenSeverityMeta,
  createStudyIssueSchema,
  createReplayNoteSchema,
  missionStateSchema,
  updateStudySchema,
  DEFAULT_COMBINED_TABLE_OPTIONS,
  createCombinedOptionsFromPreset,
  mergeReportBundles,
  evaluateSessionQuality,
  computeNumericMedian,
  computeSegmentCrossTabs,
  excludeSessionSchema,
  type MergeableReportBundle,
} from '../index.js';

describe('SUS Calculator & Interpretation', () => {
  it('calculates SUS breakdown correctly for alternating 5 and 1 (max score 100)', () => {
    const breakdown = calculateSusBreakdown([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]);
    assert.equal(breakdown.rawSum, 40);
    assert.equal(breakdown.totalScore, 100);
    assert.deepEqual(breakdown.convertedScores, [4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
  });

  it('calculates SUS breakdown correctly for all 3s (neutral score 50)', () => {
    const breakdown = calculateSusBreakdown([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);
    assert.equal(breakdown.rawSum, 20);
    assert.equal(breakdown.totalScore, 50);
  });

  it('interprets SUS scores according to Bangor et al.', () => {
    assert.deepEqual(getSusInterpretation(85), {
      acceptability: 'Acceptable',
      grade: 'A',
      adjective: 'Best Imaginable',
    });
    assert.deepEqual(getSusInterpretation(68), {
      acceptability: 'Marginal',
      grade: 'B',
      adjective: 'Good',
    });
    assert.deepEqual(getSusInterpretation(45), {
      acceptability: 'Not Acceptable',
      grade: 'D',
      adjective: 'OK',
    });
  });
});

describe('buildAutoIssueFlags', () => {
  it('generates expected flags for hint sources, friction, and low SEQ', () => {
    const flags = buildAutoIssueFlags({
      status: 'success',
      usedHint: true,
      hintSource: 'auto_strict_guard',
      wrongClickCount: 2,
      offPathCount: 1,
      rageClickCount: 1,
      deadClickCount: 2,
      seqScore: 2,
    });

    assert.deepEqual(flags, [
      'Auto-Hint: Salah Klik',
      'Salah Klik (2x)',
      'Nyasar Halaman (1x)',
      'Rage Click (1x)',
      'Dead Click (2x)',
      'Skor Kemudahan Rendah',
    ]);
  });

  it('ignores single dead click (< 2) and clean unassisted success', () => {
    const flags = buildAutoIssueFlags({
      status: 'success',
      usedHint: false,
      hintSource: 'none',
      wrongClickCount: 0,
      offPathCount: 0,
      rageClickCount: 0,
      deadClickCount: 1,
      seqScore: 6,
    });
    assert.deepEqual(flags, []);
  });
});

describe('generateNarrativeSummary', () => {
  it('produces deterministic 3-paragraph Indonesian summary', () => {
    const text = generateNarrativeSummary({
      studyTitle: 'Uji Usability Toko Online Demo',
      completedSessionCount: 4,
      totalSessionCount: 5,
      overallCompletionRate: 80,
      avgSusScore: 76.5,
      tasks: [
        {
          orderIndex: 1,
          title: 'Masuk ke Akun',
          totalAttempts: 5,
          unassistedSuccessCount: 5,
          assistedSuccessCount: 0,
          giveUpCount: 0,
          dropOffCount: 0,
          avgDurationSec: 12.4,
          avgSeqScore: 6.4,
          wrongClickTotal: 0,
          offPathTotal: 0,
          rageClickTotal: 0,
          deadClickTotal: 0,
          hintUsedCount: 0,
        },
        {
          orderIndex: 2,
          title: 'Tambah Produk ke Keranjang',
          totalAttempts: 5,
          unassistedSuccessCount: 2,
          assistedSuccessCount: 2,
          giveUpCount: 1,
          dropOffCount: 0,
          avgDurationSec: 34.8,
          avgSeqScore: 3.8,
          wrongClickTotal: 3,
          offPathTotal: 1,
          rageClickTotal: 2,
          deadClickTotal: 4,
          hintUsedCount: 2,
        },
      ],
    });

    assert.match(text, /Dari 5 responden \(4 selesai penuh\)/);
    assert.match(text, /Rata-rata skor SUS tercatat sebesar 76\.5 \(Acceptable, Grade B — Excellent\)/);
    assert.match(text, /Task 1 \("Masuk ke Akun"\)/);
    assert.match(text, /Task 2 \("Tambah Produk ke Keranjang"\)/);
    assert.match(text, /Prioritas perbaikan awal:/);
  });
});

describe('URL & Viewport helpers', () => {
  it('normalizes URLs cleanly', () => {
    assert.equal(normalizeUrl('https://example.com/products/?utm=1#top'), '/products');
    assert.equal(normalizeUrl('/checkout/'), '/checkout');
    assert.equal(normalizeUrl('/'), '/');
  });

  it('normalizes route URLs while preserving hash fragments', () => {
    assert.equal(normalizeRouteUrl('/proyek/#kontribusi'), '/proyek#kontribusi');
    assert.equal(
      normalizeRouteUrl('https://kontribusiq.id/proyek/?ref=1#kontribusi'),
      '/proyek#kontribusi',
    );
    assert.equal(normalizeRouteUrl('/proyek/#'), '/proyek');
    assert.equal(normalizeRouteUrl('/'), '/');
  });

  it('handles hash fragments accurately in start/success conflict detection', () => {
    assert.equal(detectStartSuccessConflict('/proyek', 'url_exact', '/proyek#kontribusi'), null);
    assert.equal(detectStartSuccessConflict('/proyek#a', 'url_exact', '/proyek#b'), null);
    assert.ok(
      detectStartSuccessConflict('/proyek/#kontribusi', 'url_exact', '/proyek#kontribusi'),
    );
    assert.equal(detectStartSuccessConflict('/proyek', 'url_contains', '#kontribusi'), null);
    assert.deepEqual(splitTargetAlternatives('Simpan | Simpan Perubahan | '), [
      'Simpan',
      'Simpan Perubahan',
    ]);
    assert.ok(detectStartSuccessConflict('/a', 'url_exact', '/b | /a'));
    assert.equal(detectStartSuccessConflict('/c', 'url_exact', '/b | /a'), null);
  });

  it('validates mission configuration errors and warnings', () => {
    const emptyCpIssues = validateMissionConfig({
      startUrl: '/proyek',
      successType: 'element_click',
      successValue: '#submit',
      guardrailConfig: {
        checkpointEnforce: true,
        checkpoints: [
          { id: '1', label: 'Langkah 1', type: 'url_contains', value: '   ', required: true },
        ],
      },
    });
    assert.ok(emptyCpIssues.some((i) => i.severity === 'error'));

    const invalidRegexIssues = validateMissionConfig({
      startUrl: '/proyek',
      successType: 'url_regex',
      successValue: '[invalid(',
    });
    assert.ok(invalidRegexIssues.some((i) => i.severity === 'error'));

    const warnIssues = validateMissionConfig({
      startUrl: '/proyek',
      successType: 'element_click',
      successValue: '#save',
      guardrailConfig: {
        strictGuardEnabled: true,
        strictGuardMode: 'block_list',
        blockedSelectors: [],
        offPathGuardEnabled: true,
        allowedUrlPatterns: [],
      },
    });
    assert.equal(warnIssues.filter((i) => i.severity === 'warning').length, 2);

    const cleanIssues = validateMissionConfig({
      startUrl: '/proyek',
      successType: 'element_click',
      successValue: '#save',
      guardrailConfig: {
        checkpointEnforce: true,
        checkpoints: [
          { id: '1', label: 'Tab 1', type: 'url_contains', value: '#tab1', required: true },
        ],
      },
    });
    assert.deepEqual(cleanIssues, []);
  });

  it('classifies viewport buckets accurately', () => {
    assert.equal(getViewportBucket(375), 'mobile');
    assert.equal(getViewportBucket(768), 'tablet');
    assert.equal(getViewportBucket(1280), 'desktop');
  });

  it('detects startUrl vs successValue conflicts', () => {
    assert.ok(detectStartSuccessConflict('/', 'url_contains', '/'));
    assert.ok(detectStartSuccessConflict('/checkout/', 'url_exact', '/checkout'));
    assert.equal(detectStartSuccessConflict('/login', 'url_contains', '/products'), null);
    assert.ok(detectStartSuccessConflict('/products', 'url_regex', '^/prod'));
    assert.equal(detectStartSuccessConflict('/login', 'element_click', '.btn'), null);
  });
});

describe('Copyable tokens & guardrail normalization', () => {
  it('parses inline backtick spans into copyable tokens', () => {
    assert.deepEqual(parseCopyableTokens('Masukkan kode `HEMAT20` lalu klik `Bayar`.'), [
      { type: 'text', value: 'Masukkan kode ' },
      { type: 'copy', value: 'HEMAT20' },
      { type: 'text', value: ' lalu klik ' },
      { type: 'copy', value: 'Bayar' },
      { type: 'text', value: '.' },
    ]);
    assert.deepEqual(parseCopyableTokens('Teks biasa tanpa backtick'), [
      { type: 'text', value: 'Teks biasa tanpa backtick' },
    ]);
  });

  it('normalizes legacy guardrail configs safely', () => {
    const normalized = normalizeGuardrailConfig({
      smartFrictionEnabled: true,
      deadClickThreshold: 3,
      showBriefingBeforeStart: false,
    });
    assert.equal(normalized.smartFrictionEnabled, true);
    assert.equal(normalized.deadClickThreshold, 3);
    assert.equal(normalized.idleHintSeconds, 0);
    assert.equal(normalized.autoNavigateStartUrl, true);
    assert.equal(normalized.showBriefingBeforeStart, true);
    assert.deepEqual(normalized.checkpoints, []);
    assert.equal(normalized.checkpointEnforce, true);
    assert.equal(normalized.checkpointOrder, 'any');
    assert.equal(normalized.showCheckpointsInBar, false);

    const parsed = guardrailConfigSchema.parse({ showBriefingBeforeStart: false });
    assert.equal(parsed.showBriefingBeforeStart, true);
  });
});

describe('bulkDeleteSessionsSchema', () => {
  it('accepts valid sessionIds array or deleteAll: true', () => {
    const withIds = bulkDeleteSessionsSchema.safeParse({
      sessionIds: ['11111111-1111-4111-8111-111111111111'],
    });
    assert.equal(withIds.success, true);

    const withAll = bulkDeleteSessionsSchema.safeParse({ deleteAll: true });
    assert.equal(withAll.success, true);
  });

  it('rejects empty payload, empty sessionIds, deleteAll: false, and invalid UUIDs', () => {
    assert.equal(bulkDeleteSessionsSchema.safeParse({}).success, false);
    assert.equal(bulkDeleteSessionsSchema.safeParse({ sessionIds: [] }).success, false);
    assert.equal(bulkDeleteSessionsSchema.safeParse({ deleteAll: false }).success, false);
    assert.equal(
      bulkDeleteSessionsSchema.safeParse({ sessionIds: ['not-a-uuid'] }).success,
      false,
    );
  });
});

describe('SUS Diagnostics, ThankYou CTA & Straight-Lining', () => {
  it('computes per-item SUS diagnostics and flags up to 2 weakest items below 3.0', () => {
    const rows = [
      [4, 1, 4, 1, 3, 2, 4, 1, 4, 3],
      [4, 1, 3, 1, 3, 2, 3, 1, 3, 3],
    ];
    const diag = computeSusItemDiagnostics(rows);
    assert.equal(diag.length, 10);
    assert.equal(diag[0].code, 'Q1');
    assert.equal(diag[0].avgConverted, 4);
    assert.equal(diag[0].scorePct, 100);
    assert.equal(diag[0].isWeakest, false);
    const flagged = diag.filter((d) => d.isWeakest).map((d) => d.code);
    assert.deepEqual(flagged, ['Q2', 'Q4']);
  });

  it('parses and formats ThankYou CTA markdown link safely while rejecting non-http(s)', () => {
    const formatted = formatThankYouMessage(
      'Terima kasih sudah membantu!',
      'Klaim Voucher',
      'https://example.com/reward?id=1',
    );
    assert.equal(
      formatted,
      'Terima kasih sudah membantu!\n\n[Klaim Voucher](https://example.com/reward?id=1)',
    );
    assert.deepEqual(parseThankYouMessage(formatted), {
      body: 'Terima kasih sudah membantu!',
      ctaLabel: 'Klaim Voucher',
      ctaUrl: 'https://example.com/reward?id=1',
    });

    const unsafe = formatThankYouMessage('Halo', 'Klik', 'javascript:alert(1)');
    assert.equal(unsafe, 'Halo');
    assert.deepEqual(parseThankYouMessage('Halo\n\n[Klik](javascript:alert(1))'), {
      body: 'Halo\n\n[Klik](javascript:alert(1))',
      ctaLabel: null,
      ctaUrl: null,
    });
  });

  it('detects SUS straight-lining only when all 10 answers are equal and filled', () => {
    assert.equal(isSusStraightLining([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]), true);
    assert.equal(isSusStraightLining([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), true);
    assert.equal(isSusStraightLining([5, 5, 5, 5, 5, 5, 5, 5, 5, 4]), false);
    assert.equal(isSusStraightLining([5, 5, 5, 5, 5, 5, 5, 5, 5, null]), false);
  });
});

describe('Research & UX Upgrade Schemas & Severity Helpers', () => {
  it('resolves Nielsen severity metadata with safe fallback', () => {
    assert.equal(getNielsenSeverityMeta(4).code, 'S4');
    assert.equal(getNielsenSeverityMeta(4).shortLabel, 'Katastrofik');
    assert.equal(getNielsenSeverityMeta(0).code, 'S0');
    assert.equal(getNielsenSeverityMeta(99).code, 'S2');
  });

  it('validates study consent/device policy and mission feedbackTags', () => {
    const studyRes = updateStudySchema.safeParse({
      consentEnabled: true,
      consentText: 'Setuju direkam',
      devicePolicy: 'desktop_only',
    });
    assert.equal(studyRes.success, true);

    const invalidPolicy = updateStudySchema.safeParse({ devicePolicy: 'tv_only' });
    assert.equal(invalidPolicy.success, false);

    const mState = missionStateSchema.safeParse({
      sessionToken: 'abc123',
      missionId: '11111111-1111-4111-8111-111111111111',
      status: 'success',
      durationMs: 4500,
      clickCount: 3,
      feedbackTags: ['Tombol sulit ditemukan', 'Teks membingungkan'],
    });
    assert.equal(mState.success, true);
    if (mState.success) {
      assert.deepEqual(mState.data.feedbackTags, [
        'Tombol sulit ditemukan',
        'Teks membingungkan',
      ]);
    }
  });

  it('validates issue synthesis and timestamped replay note schemas', () => {
    const issue = createStudyIssueSchema.safeParse({
      title: 'Tombol Simpan tidak terlihat',
      severity: 3,
      tag: 'Tombol/CTA',
    });
    assert.equal(issue.success, true);

    const invalidSeverity = createStudyIssueSchema.safeParse({
      title: 'Test',
      severity: 5,
    });
    assert.equal(invalidSeverity.success, false);

    const note = createReplayNoteSchema.safeParse({
      timestampMs: 1700000000000,
      note: 'Ragu saat mencari tombol simpan',
      newIssueTitle: 'Tombol Simpan kurang kontras',
      newIssueSeverity: 3,
    });
    assert.equal(note.success, true);
  });
});

describe('Academic Usability Metrics & SUS Reference Ranges', () => {
  it('computes learnability, efficiency, and error rate deterministically', () => {
    const metrics = computeUsabilityMetrics([
      {
        orderIndex: 1,
        title: 'Onboarding',
        totalAttempts: 10,
        unassistedSuccessCount: 9,
        assistedSuccessCount: 1,
        giveUpCount: 0,
        dropOffCount: 0,
        avgDurationSec: 20,
        errorAttemptCount: 1,
        wrongClickTotal: 1,
        offPathTotal: 0,
        rageClickTotal: 0,
        deadClickTotal: 0,
      },
      {
        orderIndex: 2,
        title: 'Checkout',
        totalAttempts: 10,
        unassistedSuccessCount: 6,
        assistedSuccessCount: 2,
        giveUpCount: 1,
        dropOffCount: 1,
        avgDurationSec: 40,
        errorAttemptCount: 3,
        wrongClickTotal: 2,
        offPathTotal: 1,
        rageClickTotal: 1,
        deadClickTotal: 2,
      },
    ]);

    assert.equal(metrics.totalOpportunities, 20);
    assert.equal(metrics.totalSuccesses, 18);
    assert.equal(metrics.learnabilityPct, 90);
    assert.equal(metrics.unassistedLearnabilityPct, 75);
    assert.equal(metrics.efficiencyAvgSec, 30);
    assert.equal(metrics.totalErrorAttempts, 4);
    assert.equal(metrics.errorRatePct, 20);
  });

  it('flags attempt errors consistently and generates task objective & academic sections', () => {
    assert.equal(
      hasAttemptError({
        status: 'success',
        wrongClickCount: 0,
        offPathCount: 0,
        rageClickCount: 0,
        deadClickCount: 1,
      }),
      false,
    );
    assert.equal(
      hasAttemptError({
        status: 'success',
        wrongClickCount: 1,
        offPathCount: 0,
        rageClickCount: 0,
        deadClickCount: 0,
      }),
      true,
    );
    assert.equal(
      hasAttemptError({
        status: 'give_up',
        wrongClickCount: 0,
        offPathCount: 0,
        rageClickCount: 0,
        deadClickCount: 0,
      }),
      true,
    );

    const objective = formatMissionObjective({
      startUrl: '/login',
      successType: 'url_contains',
      successValue: '/dashboard',
      checkpointCount: 2,
    });
    assert.match(objective, /\/login/);
    assert.match(objective, /\/dashboard/);
    assert.match(objective, /2 checkpoint wajib/);

    assert.equal(SUS_LIKERT_SCALE.length, 5);
    assert.equal(SUS_ACCEPTABILITY_RANGES[1].max, 70);
    assert.equal(SUS_GRADE_RANGES[0].grade, 'A');

    const sections = buildAcademicDefaultSections({
      studyTitle: 'Demo App',
      taskCount: 2,
      participantCount: 10,
      avgSusScore: 71.8,
      issueCount: 1,
      topIssueTitle: 'Tombol tersembunyi',
    });
    assert.match(sections.background, /Demo App/);
    assert.match(sections.background, /UTest/);
    assert.match(sections.background, /Sabil Ahmad/);
    assert.match(sections.conclusion, /71,8/);
    assert.match(sections.conclusion, /Acceptable/);
    assert.match(sections.conclusion, /Tombol tersembunyi/);
  });
});

function makeMockBundle(opts: {
  id: string;
  title: string;
  profileFields: { id: string; label: string }[];
  sessions: { id: string; code: string; name: string; profile: Record<string, string> }[];
  tasks: {
    orderIndex: number;
    title: string;
    rows: { sessionId: string; code: string; durationSec: number; clicks: number; status: 'success' | 'give_up'; usedHint?: boolean; wrong?: number }[];
  }[];
  sus?: { sessionId: string; code: string; answers: number[] }[];
  issues?: { id: string; title: string; severity: 0 | 1 | 2 | 3 | 4; evidence: { sessionId: string; code: string; offsetMs: number }[] }[];
}): MergeableReportBundle {
  const susRaw = opts.sus ?? [];
  const susCalc = susRaw
    .filter((r) => r.answers.length === 10 && r.answers.every((n) => n >= 1 && n <= 5))
    .map((r) => {
      const bd = calculateSusBreakdown(r.answers);
      const interp = getSusInterpretation(bd.totalScore);
      return {
        sessionId: r.sessionId,
        participantCode: r.code,
        convertedScores: bd.convertedScores,
        rawSum: bd.rawSum,
        totalScore: bd.totalScore,
        grade: interp.grade,
        adjective: interp.adjective,
        acceptability: interp.acceptability,
      };
    });
  const avgSus =
    susCalc.length > 0
      ? Math.round((susCalc.reduce((a, b) => a + b.totalScore, 0) / susCalc.length) * 10) / 10
      : null;

  return {
    study: {
      id: opts.id,
      title: opts.title,
      baseUrl: 'https://example.test',
      targetType: 'web',
      profileFields: opts.profileFields.map((f) => ({
        id: f.id,
        label: f.label,
        fieldType: 'text',
        required: false,
      })),
    },
    analytics: {
      totalSessions: opts.sessions.length,
      completedCount: opts.sessions.length,
      overallCompletionRate: 100,
      avgTaskDurationSec: 0,
      avgSusScore: avgSus,
      susInterpretation: avgSus !== null ? getSusInterpretation(avgSus) : null,
    },
    tables: {
      profiles: opts.sessions.map((s) => ({
        sessionId: s.id,
        participantCode: s.code,
        participantName: s.name,
        viewportBucket: 'desktop',
        status: 'completed',
        profile: s.profile,
      })),
      tasks: opts.tasks.map((t) => ({
        missionId: `${opts.id}-m${t.orderIndex}`,
        orderIndex: t.orderIndex,
        title: t.title,
        issueSummary: {
          unassistedSuccessCount: t.rows.filter((r) => r.status === 'success' && !r.usedHint).length,
          manualHintCount: 0,
          autoHintCount: 0,
          wrongOrOffPathCount: 0,
          rageOrDeadCount: 0,
          failedCount: t.rows.filter((r) => r.status !== 'success').length,
          issueFlaggedCount: 0,
        },
        maxDurationSec: Math.max(0, ...t.rows.map((r) => r.durationSec)),
        quantitative: t.rows.map((r, ri) => ({
          resultId: `${opts.id}-q-${t.orderIndex}-${ri}`,
          sessionId: r.sessionId,
          participantCode: r.code,
          status: r.status,
          durationSec: r.durationSec,
          clickCount: r.clicks,
          wrongClickCount: r.wrong ?? 0,
          offPathCount: 0,
          rageClickCount: 0,
          deadClickCount: 0,
          usedHint: Boolean(r.usedHint),
          hintSource: r.usedHint ? 'manual' : 'none',
          successRatePct: r.status === 'success' ? 100 : 0,
        })),
        summary: {
          avgDurationSec: 0,
          avgClicks: 0,
          wrongClickTotal: 0,
          offPathTotal: 0,
          rageClickTotal: 0,
          deadClickTotal: 0,
          successRatePct: 0,
        },
        qualitative: t.rows.map((r, ri) => ({
          resultId: `${opts.id}-ql-${t.orderIndex}-${ri}`,
          sessionId: r.sessionId,
          participantCode: r.code,
          status: r.status,
          usedHint: Boolean(r.usedHint),
          hintSource: r.usedHint ? 'manual' : 'none',
          seqScore: 5,
          feedbackText: 'ok',
          autoFlags: [],
          usabilityIssue: '',
          researcherNote: '',
        })),
      })),
      sus: {
        rawTable: susRaw.map((r) => ({ sessionId: r.sessionId, participantCode: r.code, answers: r.answers })),
        calculationTable: susCalc,
        avgSusScore: avgSus,
        interpretation: avgSus !== null ? getSusInterpretation(avgSus) : null,
      },
      issues: (opts.issues ?? []).map((iss) => ({
        id: iss.id,
        studyId: opts.id,
        missionId: `${opts.id}-m1`,
        missionOrderIndex: 1,
        missionTitle: 'Task 1',
        title: iss.title,
        description: '',
        severity: iss.severity,
        status: 'open',
        tag: '',
        evidenceCount: iss.evidence.length,
        evidence: iss.evidence.map((e, ei) => ({
          noteId: `${iss.id}-n${ei}`,
          sessionId: e.sessionId,
          participantCode: e.code,
          missionOrderIndex: 1,
          timestampMs: e.offsetMs,
          offsetMs: e.offsetMs,
          note: '',
          tag: '',
        })),
        createdAt: '',
        updatedAt: '',
      })),
    },
  };
}

describe('mergeReportBundles', () => {
  it('uses approved defaults: merged_all, sequential, prefixed', () => {
    assert.equal(DEFAULT_COMBINED_TABLE_OPTIONS.preset, 'merged_all');
    assert.equal(DEFAULT_COMBINED_TABLE_OPTIONS.taskAlignment, 'sequential');
    assert.equal(DEFAULT_COMBINED_TABLE_OPTIONS.participantLabelMode, 'prefixed');
  });

  it('recalculates weighted averages from raw rows (no mean-of-means bias) and maps prefixed codes consistently', () => {
    // S1 has 1 row (100s), S2 has 3 rows (20s each). Raw mean MUST be (100+60)/4 = 40s, NOT (100+20)/2 = 60s!
    const b1 = makeMockBundle({
      id: 'st1',
      title: 'Studi Satu',
      profileFields: [
        { id: 'r', label: 'Peran' },
        { id: 'a', label: 'Usia' },
      ],
      sessions: [{ id: 's1-1', code: 'R1', name: 'Andi', profile: { r: 'Mhs', a: '20' } }],
      tasks: [
        {
          orderIndex: 1,
          title: 'Login',
          rows: [{ sessionId: 's1-1', code: 'R1', durationSec: 100, clicks: 10, status: 'success' }],
        },
      ],
      sus: [{ sessionId: 's1-1', code: 'R1', answers: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3] }], // 50.0
      issues: [
        { id: 'i1', title: 'Minor A', severity: 2, evidence: [{ sessionId: 's1-1', code: 'R1', offsetMs: 1000 }] },
      ],
    });
    const b2 = makeMockBundle({
      id: 'st2',
      title: 'Studi Dua',
      profileFields: [
        { id: 'r', label: ' Peran ' },
        { id: 'e', label: 'Pengalaman' },
      ],
      sessions: [
        { id: 's2-1', code: 'R1', name: 'Budi', profile: { r: 'Dev', e: 'Baru' } },
        { id: 's2-2', code: 'R2', name: 'Cici', profile: { r: 'Dev', e: 'Lama' } },
        { id: 's2-3', code: 'R3', name: 'Dodi', profile: { r: 'PM', e: 'Baru' } },
      ],
      tasks: [
        {
          orderIndex: 1,
          title: 'Login',
          rows: [
            { sessionId: 's2-1', code: 'R1', durationSec: 20, clicks: 4, status: 'success' },
            { sessionId: 's2-2', code: 'R2', durationSec: 20, clicks: 4, status: 'success' },
            { sessionId: 's2-3', code: 'R3', durationSec: 20, clicks: 4, status: 'give_up', wrong: 1 },
          ],
        },
      ],
      sus: [
        { sessionId: 's2-1', code: 'R1', answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] }, // 100.0
      ],
      issues: [
        { id: 'i2', title: 'Catastrophic B', severity: 4, evidence: [{ sessionId: 's2-3', code: 'R3', offsetMs: 5000 }] },
      ],
    });

    const parallel = mergeReportBundles(
      [b1, b2],
      ['S1', 'S2'],
      createCombinedOptionsFromPreset('merged_all', {
        taskAlignment: 'parallel',
        participantLabelMode: 'prefixed',
      }),
    );

    assert.equal(parallel.tasksMerged.length, 1);
    assert.equal(parallel.tasksMerged[0].summary.avgDurationSec, 40);
    assert.equal(parallel.tasksMerged[0].summary.avgClicks, 5.5);
    assert.equal(parallel.tasksMerged[0].summary.successRatePct, 75);
    assert.equal(parallel.tasksMerged[0].quantitative[0].participantCode, 'S1-R1');
    assert.equal(parallel.tasksMerged[0].quantitative[1].participantCode, 'S2-R1');
    assert.equal(parallel.susMerged.avgSusScore, 75);
    assert.deepEqual(parallel.unionProfileLabels, ['Peran', 'Usia', 'Pengalaman']);
    assert.equal(parallel.issuesMerged[0].title, 'Catastrophic B');
    assert.equal(parallel.issuesMerged[0].evidence[0].participantCode, 'S2-R3');
    assert.equal(parallel.issuesMerged[1].evidence[0].participantCode, 'S1-R1');
  });

  it('supports renumber mode, sequential alignment, differing task counts warning, and study without SUS', () => {
    const b1 = makeMockBundle({
      id: 'a',
      title: 'Alpha',
      profileFields: [],
      sessions: [{ id: 'sa1', code: 'R1', name: 'A1', profile: {} }],
      tasks: [
        {
          orderIndex: 1,
          title: 'T1',
          rows: [{ sessionId: 'sa1', code: 'R1', durationSec: 10, clicks: 2, status: 'success' }],
        },
      ],
      sus: [], // no SUS data!
    });
    const b2 = makeMockBundle({
      id: 'b',
      title: 'Beta',
      profileFields: [],
      sessions: [
        { id: 'sb1', code: 'R1', name: 'B1', profile: {} },
        { id: 'sb2', code: 'R2', name: 'B2', profile: {} },
      ],
      tasks: [
        {
          orderIndex: 1,
          title: 'T1',
          rows: [{ sessionId: 'sb1', code: 'R1', durationSec: 20, clicks: 3, status: 'success' }],
        },
        {
          orderIndex: 2,
          title: 'T2',
          rows: [{ sessionId: 'sb2', code: 'R2', durationSec: 30, clicks: 4, status: 'success' }],
        },
      ],
      sus: [{ sessionId: 'sb1', code: 'R1', answers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2] }], // 75.0
    });

    const parallelRenumber = mergeReportBundles(
      [b1, b2],
      ['S1', 'S2'],
      createCombinedOptionsFromPreset('merged_all', {
        taskAlignment: 'parallel',
        participantLabelMode: 'renumber',
      }),
    );

    // Warning for differing task counts + no SUS study
    assert.ok(parallelRenumber.warnings.some((w) => w.includes('1 vs 2')));
    assert.ok(parallelRenumber.warnings.some((w) => w.includes('S1')));
    // Renumber R1..R3 consistently
    assert.equal(parallelRenumber.profilesMerged.map((p) => p.participantCode).join(','), 'R1,R2,R3');
    // Study without SUS must NOT drag down average SUS (must remain 75.0)
    assert.equal(parallelRenumber.susMerged.avgSusScore, 75);
    // Task 2 only has S2 row (no fake zero row for S1)
    assert.equal(parallelRenumber.tasksMerged[1].quantitative.length, 1);
    assert.equal(parallelRenumber.tasksMerged[1].summary.avgDurationSec, 30);

    // Sequential mode produces 3 separate groups: [S1] Task 1, [S2] Task 1, [S2] Task 2
    const seq = mergeReportBundles(
      [b1, b2],
      ['S1', 'S2'],
      createCombinedOptionsFromPreset('merged_all', {
        taskAlignment: 'sequential',
        participantLabelMode: 'prefixed',
      }),
    );
    assert.equal(seq.tasksMerged.length, 3);
    assert.deepEqual(
      seq.tasksMerged.map((t) => t.displayLabel),
      ['[S1] Task 1', '[S2] Task 1', '[S2] Task 2'],
    );
    // Separated keeps original R1, R2 codes per study
    const sep = mergeReportBundles(
      [b1, b2],
      ['S1', 'S2'],
      createCombinedOptionsFromPreset('separated_by_study'),
    );
    assert.equal(sep.perStudy[1].profiles[0].participantCode, 'R1');
    assert.equal(sep.perStudy[1].profiles[1].participantCode, 'R2');
    assert.equal(sep.comparisonRows.length, 3);
    assert.equal(sep.comparisonRows[2].isCombined, true);
  });
});

describe('evaluateSessionQuality & computeSegmentCrossTabs', () => {
  it('flags straight-lining SUS, absolute/relative speeders, and all-failed sessions accurately', () => {
    assert.equal(computeNumericMedian([10, 40, 20, 30]), 25);
    assert.equal(computeNumericMedian([]), null);

    const straightAndFast = evaluateSessionQuality({
      susAnswers: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      taskDurationsSec: [1.5, 2.0],
      taskStatuses: ['give_up', 'drop_off'],
      studyMedianTaskDurationSec: 30,
      studySessionCount: 6,
    });
    assert.equal(straightAndFast.isFlagged, true);
    assert.deepEqual(
      straightAndFast.flags.map((f) => f.code),
      ['sus_straight_lining', 'speeder', 'all_failed'],
    );

    const clean = evaluateSessionQuality({
      susAnswers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
      taskDurationsSec: [24, 32],
      taskStatuses: ['success', 'success'],
      studyMedianTaskDurationSec: 30,
      studySessionCount: 6,
    });
    assert.equal(clean.isFlagged, false);
    assert.equal(clean.flags.length, 0);
    assert.equal(clean.avgTaskDurationSec, 28);

    assert.equal(excludeSessionSchema.safeParse({ excluded: true }).success, true);
    assert.equal(excludeSessionSchema.safeParse({ excluded: 'yes' }).success, false);
  });

  it('computes viewport and profile cross-tabs with exact metrics per segment', () => {
    const groups = computeSegmentCrossTabs({
      profileFields: [
        { id: 'role', label: 'Peran', fieldType: 'select', required: true },
        { id: 'only_one', label: 'Konstan', fieldType: 'text', required: false },
      ],
      sessions: [
        { id: 's1', viewportBucket: 'desktop', status: 'completed', participantProfile: { role: 'Mahasiswa', only_one: 'X' }, susScore: 80 },
        { id: 's2', viewportBucket: 'mobile', status: 'completed', participantProfile: { role: 'Umum', only_one: 'X' }, susScore: 50 },
        { id: 's3', viewportBucket: 'mobile', status: 'abandoned', participantProfile: { role: 'Umum', only_one: 'X' }, susScore: null },
      ],
      attempts: [
        { sessionId: 's1', missionId: 'm1', status: 'success', durationSec: 20, usedHint: false, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
        { sessionId: 's2', missionId: 'm1', status: 'success', durationSec: 40, usedHint: true, wrongClickCount: 1, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
        { sessionId: 's3', missionId: 'm1', status: 'drop_off', durationSec: 60, usedHint: false, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
      ],
    });

    assert.equal(groups.length, 2); // viewport + role (only_one skipped because < 2 distinct values)
    const vp = groups.find((g) => g.dimensionId === 'viewport')!;
    const desktopRow = vp.rows.find((r) => r.segmentKey === 'desktop')!;
    const mobileRow = vp.rows.find((r) => r.segmentKey === 'mobile')!;
    const totalRow = vp.rows.find((r) => r.isTotal)!;

    assert.equal(desktopRow.learnabilityPct, 100);
    assert.equal(desktopRow.avgSusScore, 80);
    assert.equal(desktopRow.susAcceptability, 'Acceptable');
    assert.equal(mobileRow.learnabilityPct, 50);
    assert.equal(mobileRow.errorRatePct, 100);
    assert.equal(mobileRow.avgSusScore, 50);
    assert.equal(mobileRow.susAcceptability, 'Marginal');
    assert.equal(totalRow.respondentCount, 3);
    assert.equal(totalRow.avgSusScore, 65);
  });
});
