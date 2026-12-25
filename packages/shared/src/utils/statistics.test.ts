import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBeforeAfterComparison,
  buildExecutiveDigest,
  computeAdjustedWaldCI,
  computeCronbachAlpha,
  computeDescriptiveStats,
  computeSusAdvancedStats,
  computeTwoProportionSignificance,
  computeWelchTTest,
  getSauroLewisCgs,
  selectApaReferences,
} from './statistics.js';
import { computeUsabilityMetrics } from './metrics.js';

describe('Advanced Usability Statistics (ISO 25062 & Sauro-Lewis)', () => {
  it('computes descriptive stats, geometric mean, and Student-t 95% CI accurately', () => {
    const stats = computeDescriptiveStats([10, 20, 30, 40, 50]);
    assert.equal(stats.n, 5);
    assert.equal(stats.mean, 30);
    assert.equal(stats.median, 30);
    assert.equal(stats.min, 10);
    assert.equal(stats.max, 50);
    assert.ok(Math.abs(stats.sd - 15.81) < 0.05);
    assert.ok(stats.geometricMean !== null && stats.geometricMean < stats.mean);
    assert.ok(stats.ci95Low !== null && stats.ci95High !== null);
    assert.ok(stats.ci95Low < 30 && stats.ci95High > 30);
  });

  it('computes Adjusted-Wald 95% CI for small binomial samples without degenerate 100% bounds', () => {
    const ci = computeAdjustedWaldCI(5, 5);
    assert.equal(ci.ratePct, 100);
    assert.ok(ci.lowPct > 45 && ci.lowPct < 70);
    assert.equal(ci.highPct, 100);

    const ciMid = computeAdjustedWaldCI(8, 10);
    assert.equal(ciMid.ratePct, 80);
    assert.ok(ciMid.lowPct >= 45 && ciMid.lowPct <= 55);
    assert.ok(ciMid.highPct >= 90 && ciMid.highPct <= 97);
  });

  it('maps Sauro-Lewis Curved Grading Scale (CGS) and approximate percentiles', () => {
    const cgs68 = getSauroLewisCgs(68);
    assert.equal(cgs68.grade, 'C');
    assert.equal(cgs68.approxPercentile, 50);

    const cgs85 = getSauroLewisCgs(85);
    assert.equal(cgs85.grade, 'A+');
    assert.ok(cgs85.approxPercentile >= 96);

    const cgs45 = getSauroLewisCgs(45);
    assert.equal(cgs45.grade, 'F');
    assert.ok(cgs45.approxPercentile < 15);
  });

  it('computes Cronbach Alpha and SUS Usability/Learnability subscales', () => {
    // 5 realistic respondents with consistent positive correlation across items -> high alpha
    const convertedRows = [
      [4, 4, 4, 4, 4, 4, 4, 4, 4, 4], // 100
      [3, 4, 3, 3, 3, 4, 3, 3, 4, 3], // 82.5
      [3, 3, 3, 2, 3, 3, 3, 2, 3, 2], // 67.5
      [2, 2, 2, 2, 2, 2, 2, 2, 2, 2], // 50
      [1, 1, 2, 1, 1, 1, 1, 2, 1, 1], // 30
    ];
    const alpha = computeCronbachAlpha(convertedRows);
    assert.ok(alpha.alpha !== null && alpha.alpha > 0.9);
    assert.equal(alpha.isReliable, true);

    const adv = computeSusAdvancedStats(convertedRows);
    assert.equal(adv.descriptive.mean, 66);
    assert.equal(adv.aboveBenchmark68, false);
    assert.equal(adv.benchmark68Delta, -2);
    assert.ok(adv.usabilitySubscale !== null && adv.learnabilitySubscale !== null);
    assert.ok(adv.usabilitySubscale > adv.learnabilitySubscale);
  });

  it('handles small sample (< 3) and zero-variance Cronbach Alpha gracefully', () => {
    const tooSmall = computeCronbachAlpha([[3, 3, 3, 3, 3, 3, 3, 3, 3, 3]]);
    assert.equal(tooSmall.alpha, null);

    const zeroVar = computeCronbachAlpha([
      [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    ]);
    assert.equal(zeroVar.alpha, null);
  });

  it('selects APA 7th references based on active sections', () => {
    const full = selectApaReferences({ includeSus: true, includeIssues: true });
    const noSus = selectApaReferences({ includeSus: false, includeIssues: false });
    assert.ok(full.length > noSus.length);
    assert.ok(full.some((r) => r.id === 'brooke-1996'));
    assert.ok(!noSus.some((r) => r.id === 'brooke-1996'));
    assert.equal(full[0]?.id, 'utest-sabil-ahmad');
    assert.match(full[0]?.citation ?? '', /Sabil Ahmad/);
    assert.ok(noSus.some((r) => r.id === 'utest-sabil-ahmad'));
  });

  it('builds deterministic executive digest, priority matrix, and quotes', () => {
    const metrics = computeUsabilityMetrics([
      {
        orderIndex: 1,
        title: 'Checkout Pesanan',
        totalAttempts: 4,
        unassistedSuccessCount: 2,
        assistedSuccessCount: 0,
        giveUpCount: 2,
        dropOffCount: 0,
        avgDurationSec: 42.5,
        errorAttemptCount: 2,
        wrongClickTotal: 5,
        offPathTotal: 1,
        rageClickTotal: 2,
        deadClickTotal: 1,
      },
    ]);

    const digest = buildExecutiveDigest({
      studyTitle: 'Checkout App',
      participantCount: 4,
      metrics,
      tasks: [
        {
          orderIndex: 1,
          title: 'Checkout Pesanan',
          quantitative: [
            { participantCode: 'R1', status: 'success', durationSec: 30, clickCount: 4, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0, usedHint: false },
            { participantCode: 'R2', status: 'give_up', durationSec: 55, clickCount: 12, wrongClickCount: 5, offPathCount: 1, rageClickCount: 2, deadClickCount: 1, usedHint: true },
          ],
          qualitative: [
            { participantCode: 'R2', status: 'give_up', seqScore: 2, feedbackText: 'Tombol bayar sulit ditemukan di bagian bawah halaman.', usabilityIssue: 'CTA tidak terlihat' },
          ],
          summary: {
            avgDurationSec: 42.5,
            successRatePct: 50,
            wrongClickTotal: 5,
            offPathTotal: 1,
            rageClickTotal: 2,
            deadClickTotal: 1,
            hintUsedCount: 1,
          },
        },
      ],
      susConvertedRows: [],
      avgSusScore: 55,
      issues: [],
    });

    assert.equal(digest.verdict.status, 'critical');
    assert.ok(digest.topFindings.length >= 1);
    assert.ok(digest.actionMatrix.length >= 1);
    assert.equal(digest.actionMatrix[0].bucket, 'critical_blocker');
    assert.equal(digest.quotes.length, 1);
    assert.equal(digest.quotes[0].sentiment, 'friction');
  });

  it('builds Before vs After comparison deltas accurately', () => {
    const mkBundle = (title: string, learn: number, eff: number, err: number, sus: number) => {
      const usabilityMetrics = {
        taskCount: 1,
        totalOpportunities: 10,
        totalSuccesses: Math.round(learn / 10),
        totalUnassistedSuccesses: Math.round(learn / 10),
        totalAssistedSuccesses: 0,
        learnabilityPct: learn,
        unassistedLearnabilityPct: learn,
        efficiencyAvgSec: eff,
        efficiencySumOfTaskAvgsSec: eff,
        attemptedTaskCount: 1,
        totalErrorAttempts: Math.round(err / 10),
        errorRatePct: err,
        totalFailures: 0,
        totalWrongClicks: 0,
        totalOffPath: 0,
        totalRageClicks: 0,
        totalDeadClicks: 0,
        perTask: [
          {
            orderIndex: 1,
            title: 'Login',
            totalAttempts: 10,
            successCount: Math.round(learn / 10),
            unassistedSuccessCount: Math.round(learn / 10),
            assistedSuccessCount: 0,
            successRatePct: learn,
            avgDurationSec: eff,
            errorAttemptCount: Math.round(err / 10),
            errorRatePct: err,
            failureCount: 0,
            wrongClickTotal: 0,
            offPathTotal: 0,
            rageClickTotal: 0,
            deadClickTotal: 0,
          },
        ],
      };
      return {
        study: { id: title, title, baseUrl: 'https://example.com', targetType: 'web' as const, profileFields: [] },
        analytics: {
          totalSessions: 1,
          completedCount: 1,
          overallCompletionRate: 100,
          avgTaskDurationSec: eff,
          avgSusScore: sus,
          susInterpretation: null,
          usabilityMetrics,
        },
        tables: {
          profiles: [{ sessionId: 's1', participantCode: 'R1', participantName: 'A', viewportBucket: 'desktop', status: 'completed', profile: {} }],
          taskScenarios: [],
          usabilityMetrics,
          tasks: [
            {
              missionId: 'm1',
              orderIndex: 1,
              title: 'Login',
              quantitative: [],
              qualitative: [],
              maxDurationSec: eff,
              summary: { avgDurationSec: eff, avgClicks: 3, wrongClickTotal: 0, offPathTotal: 0, rageClickTotal: 0, deadClickTotal: 0, hintUsedCount: 0, successRatePct: learn },
              issueSummary: { unassistedSuccessCount: 8, manualHintCount: 0, autoHintCount: 0, wrongOrOffPathCount: 0, rageOrDeadCount: 0, failedCount: 0, issueFlaggedCount: 0 },
            },
          ],
          sus: { avgSusScore: sus, interpretation: null, rawTable: [], calculationTable: [] },
          issues: [],
        },
      };
    };

    const cmp = buildBeforeAfterComparison(
      mkBundle('Iterasi 1', 70, 28, 30, 62),
      mkBundle('Iterasi 2', 90, 18, 10, 81),
    );
    assert.equal(cmp.learnability.direction, 'improved');
    assert.equal(cmp.learnability.delta, 20);
    assert.equal(cmp.efficiencySec.direction, 'improved');
    assert.equal(cmp.efficiencySec.delta, -10);
    assert.equal(cmp.errorRate.direction, 'improved');
    assert.equal(cmp.susScore.direction, 'improved');
    assert.equal(cmp.susScore.delta, 19);
    assert.equal(cmp.tasks.length, 1);
  });

  it('computes two-proportion Fisher exact & z-test significance accurately', () => {
    // Fisher exact small sample: 2/10 (20%) vs 9/10 (90%) -> highly significant
    const sig = computeTwoProportionSignificance(2, 10, 9, 10);
    assert.equal(sig.method, 'fisher_exact');
    assert.equal(sig.significant, true);
    assert.ok(sig.pValue !== null && sig.pValue < 0.01);
    assert.equal(sig.diffPct, 70);

    // Small sample non-significant: 5/10 vs 6/10
    const nonSig = computeTwoProportionSignificance(5, 10, 6, 10);
    assert.equal(nonSig.method, 'fisher_exact');
    assert.equal(nonSig.significant, false);
    assert.ok(nonSig.pValue !== null && nonSig.pValue > 0.5);

    // Large sample uses two_proportion_z: 80/150 vs 125/150
    const large = computeTwoProportionSignificance(80, 150, 125, 150);
    assert.equal(large.method, 'two_proportion_z');
    assert.equal(large.significant, true);
    assert.ok(large.pValue !== null && large.pValue < 0.001);

    // Insufficient sample
    const insuff = computeTwoProportionSignificance(1, 1, 2, 2);
    assert.equal(insuff.method, 'insufficient');
    assert.equal(insuff.pValue, null);
    assert.equal(insuff.significant, false);
  });

  it('computes two-tailed Welch t-test for continuous UX metrics', () => {
    const sig = computeWelchTTest([45, 50, 52, 48, 55], [78, 82, 85, 80, 75]);
    assert.equal(sig.significant, true);
    assert.ok(sig.pValue !== null && sig.pValue < 0.001);
    assert.equal(sig.diff, 30);

    const same = computeWelchTTest([70, 72, 68, 71], [69, 71, 70, 72]);
    assert.equal(same.significant, false);
    assert.ok(same.pValue !== null && same.pValue > 0.5);

    const small = computeWelchTTest([70], [80, 85]);
    assert.equal(small.pValue, null);
    assert.equal(small.significant, false);
  });
});
