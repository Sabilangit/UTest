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
  getViewportBucket,
  bulkDeleteSessionsSchema,
  getNielsenSeverityMeta,
  createStudyIssueSchema,
  createReplayNoteSchema,
  missionStateSchema,
  updateStudySchema,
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
    });
    assert.equal(normalized.smartFrictionEnabled, true);
    assert.equal(normalized.deadClickThreshold, 3);
    assert.equal(normalized.idleHintSeconds, 0);
    assert.equal(normalized.autoNavigateStartUrl, true);
    assert.deepEqual(normalized.checkpoints, []);
    assert.equal(normalized.checkpointEnforce, true);
    assert.equal(normalized.checkpointOrder, 'any');
    assert.equal(normalized.showCheckpointsInBar, false);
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
    assert.match(sections.conclusion, /71,8/);
    assert.match(sections.conclusion, /Acceptable/);
    assert.match(sections.conclusion, /Tombol tersembunyi/);
  });
});
