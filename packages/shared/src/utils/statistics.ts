import type {
  NielsenSeverity,
  StudyIssueDto,
  UsabilityMetricsSummary,
} from '../types/index.js';
import { UTEST_ATTRIBUTION } from '../constants/index.js';
import type { MergeableReportBundle } from './report-merge.js';
import { computeSusItemDiagnostics, getSusInterpretation } from './sus.js';

function roundTo(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

// =========================================================================
// 1. Student-t Critical Values (two-tailed alpha = 0.05 -> 95% CI)
// =========================================================================

const T_CRITICAL_95: Record<number, number> = {
  1: 12.706,
  2: 4.303,
  3: 3.182,
  4: 2.776,
  5: 2.571,
  6: 2.447,
  7: 2.365,
  8: 2.306,
  9: 2.262,
  10: 2.228,
  11: 2.201,
  12: 2.179,
  13: 2.16,
  14: 2.145,
  15: 2.131,
  16: 2.12,
  17: 2.11,
  18: 2.101,
  19: 2.093,
  20: 2.086,
  21: 2.08,
  22: 2.074,
  23: 2.069,
  24: 2.064,
  25: 2.06,
  26: 2.056,
  27: 2.052,
  28: 2.048,
  29: 2.045,
  30: 2.042,
};

export function getTCritical95(df: number): number {
  if (!Number.isFinite(df) || df <= 0) return 1.96;
  const rounded = Math.floor(df);
  if (rounded <= 30) return T_CRITICAL_95[rounded] ?? 2.042;
  if (rounded <= 40) return 2.021;
  if (rounded <= 60) return 2.0;
  if (rounded <= 120) return 1.98;
  return 1.96;
}

// =========================================================================
// 2. Descriptive Statistics + Geometric Mean + Student-t 95% CI
// =========================================================================

export interface DescriptiveStats {
  n: number;
  mean: number;
  median: number;
  sd: number;
  min: number;
  max: number;
  geometricMean: number | null;
  ci95Low: number | null;
  ci95High: number | null;
  marginOfError: number | null;
}

export function computeDescriptiveStats(rawValues: number[], decimals = 2): DescriptiveStats {
  const values = rawValues.filter((v) => Number.isFinite(v));
  const n = values.length;
  if (n === 0) {
    return {
      n: 0,
      mean: 0,
      median: 0,
      sd: 0,
      min: 0,
      max: 0,
      geometricMean: null,
      ci95Low: null,
      ci95High: null,
      marginOfError: null,
    };
  }

  const sorted = values.slice().sort((a, b) => a - b);
  const sum = values.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const min = sorted[0];
  const max = sorted[n - 1];

  const positive = values.filter((v) => v > 0);
  const geometricMean =
    positive.length > 0
      ? roundTo(
          Math.exp(positive.reduce((acc, v) => acc + Math.log(v), 0) / positive.length),
          decimals,
        )
      : null;

  if (n < 2) {
    return {
      n,
      mean: roundTo(mean, decimals),
      median: roundTo(median, decimals),
      sd: 0,
      min: roundTo(min, decimals),
      max: roundTo(max, decimals),
      geometricMean,
      ci95Low: null,
      ci95High: null,
      marginOfError: null,
    };
  }

  const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
  const sd = Math.sqrt(variance);
  const tCrit = getTCritical95(n - 1);
  const moe = tCrit * (sd / Math.sqrt(n));

  return {
    n,
    mean: roundTo(mean, decimals),
    median: roundTo(median, decimals),
    sd: roundTo(sd, decimals),
    min: roundTo(min, decimals),
    max: roundTo(max, decimals),
    geometricMean,
    ci95Low: roundTo(mean - moe, decimals),
    ci95High: roundTo(mean + moe, decimals),
    marginOfError: roundTo(moe, decimals),
  };
}

// =========================================================================
// 3. Adjusted-Wald 95% Binomial Confidence Interval (Sauro & Lewis)
// =========================================================================

export interface BinomialCI {
  successes: number;
  trials: number;
  ratePct: number;
  lowPct: number;
  highPct: number;
  marginPct: number;
}

export function computeAdjustedWaldCI(successes: number, trials: number, z = 1.96): BinomialCI {
  const n = Math.max(0, Math.round(trials));
  const x = Math.max(0, Math.min(n, Math.round(successes)));
  if (n === 0) {
    return { successes: 0, trials: 0, ratePct: 0, lowPct: 0, highPct: 0, marginPct: 0 };
  }

  const z2 = z * z;
  const nAdj = n + z2;
  const pAdj = (x + z2 / 2) / nAdj;
  const moe = z * Math.sqrt((pAdj * (1 - pAdj)) / nAdj);
  const low = Math.max(0, pAdj - moe) * 100;
  const high = Math.min(1, pAdj + moe) * 100;

  return {
    successes: x,
    trials: n,
    ratePct: roundTo((x / n) * 100, 1),
    lowPct: roundTo(low, 1),
    highPct: roundTo(high, 1),
    marginPct: roundTo(moe * 100, 1),
  };
}

// =========================================================================
// 4. Sauro-Lewis Curved Grading Scale (CGS), Subscales & Cronbach's Alpha
// =========================================================================

export interface SauroLewisCgsResult {
  grade: 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'C-' | 'D' | 'F';
  percentileRange: string;
  approxPercentile: number;
}

const CGS_BREAKPOINTS: { score: number; pct: number }[] = [
  { score: 0, pct: 0 },
  { score: 51.7, pct: 15 },
  { score: 62.7, pct: 35 },
  { score: 65.0, pct: 41 },
  { score: 68.0, pct: 50 },
  { score: 71.1, pct: 60 },
  { score: 72.6, pct: 65 },
  { score: 74.1, pct: 70 },
  { score: 77.2, pct: 80 },
  { score: 78.9, pct: 85 },
  { score: 80.8, pct: 90 },
  { score: 84.1, pct: 96 },
  { score: 100, pct: 100 },
];

export function getSauroLewisCgs(score: number): SauroLewisCgsResult {
  const s = Math.max(0, Math.min(100, score));
  let approxPercentile = 100;
  for (let i = 1; i < CGS_BREAKPOINTS.length; i++) {
    const prev = CGS_BREAKPOINTS[i - 1];
    const curr = CGS_BREAKPOINTS[i];
    if (s <= curr.score) {
      const ratio = (s - prev.score) / Math.max(0.0001, curr.score - prev.score);
      approxPercentile = Math.round(prev.pct + ratio * (curr.pct - prev.pct));
      break;
    }
  }

  if (s >= 84.1) return { grade: 'A+', percentileRange: '96–100%', approxPercentile };
  if (s >= 80.8) return { grade: 'A', percentileRange: '90–95%', approxPercentile };
  if (s >= 78.9) return { grade: 'A-', percentileRange: '85–89%', approxPercentile };
  if (s >= 77.2) return { grade: 'B+', percentileRange: '80–84%', approxPercentile };
  if (s >= 74.1) return { grade: 'B', percentileRange: '70–79%', approxPercentile };
  if (s >= 72.6) return { grade: 'B-', percentileRange: '65–69%', approxPercentile };
  if (s >= 71.1) return { grade: 'C+', percentileRange: '60–64%', approxPercentile };
  if (s >= 65.0) return { grade: 'C', percentileRange: '41–59%', approxPercentile };
  if (s >= 62.7) return { grade: 'C-', percentileRange: '35–40%', approxPercentile };
  if (s >= 51.7) return { grade: 'D', percentileRange: '15–34%', approxPercentile };
  return { grade: 'F', percentileRange: '0–14%', approxPercentile };
}

export interface CronbachAlphaResult {
  alpha: number | null;
  interpretation: string;
  isReliable: boolean;
  sampleSize: number;
  note: string;
}

/**
 * Computes Cronbach's Alpha internal consistency on SUS converted item rows (each 10 items, 0..4).
 */
export function computeCronbachAlpha(convertedRows: number[][]): CronbachAlphaResult {
  const validRows = convertedRows.filter((r) => Array.isArray(r) && r.length === 10);
  const n = validRows.length;
  const k = 10;

  if (n < 3) {
    return {
      alpha: null,
      interpretation: 'Sampel belum cukup',
      isReliable: false,
      sampleSize: n,
      note: 'Minimal diperlukan 3 responden SUS untuk menghitung reliabilitas Cronbach Alpha.',
    };
  }

  const sampleVariance = (vals: number[]): number => {
    const mean = vals.reduce((acc, v) => acc + v, 0) / vals.length;
    return vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (vals.length - 1);
  };

  let sumItemVariances = 0;
  for (let j = 0; j < k; j++) {
    sumItemVariances += sampleVariance(validRows.map((row) => row[j] ?? 0));
  }

  const rowTotals = validRows.map((row) => row.reduce((acc, v) => acc + (v ?? 0), 0));
  const totalVariance = sampleVariance(rowTotals);

  if (totalVariance <= 1e-9) {
    return {
      alpha: null,
      interpretation: 'Tidak dapat dihitung',
      isReliable: false,
      sampleSize: n,
      note: 'Varians total bernilai nol (seluruh responden menghasilkan jumlah skor SUS identik).',
    };
  }

  const rawAlpha = (k / (k - 1)) * (1 - sumItemVariances / totalVariance);
  const alpha = roundTo(rawAlpha, 3);

  let interpretation: string;
  if (alpha >= 0.9) interpretation = 'Sangat Baik (Excellent)';
  else if (alpha >= 0.8) interpretation = 'Baik (Good)';
  else if (alpha >= 0.7) interpretation = 'Reliabel (Acceptable)';
  else if (alpha >= 0.6) interpretation = 'Cukup (Questionable)';
  else if (alpha >= 0.5) interpretation = 'Lemah (Poor)';
  else interpretation = 'Tidak Reliabel (Unacceptable)';

  return {
    alpha,
    interpretation,
    isReliable: alpha >= 0.7,
    sampleSize: n,
    note:
      alpha >= 0.7
        ? 'Instrumen SUS menunjukkan konsistensi internal yang layak (alpha >= 0,70).'
        : 'Konsistensi internal berada di bawah ambang 0,70; periksa pola jawaban inkonsisten atau ukuran sampel.',
  };
}

export interface SusAdvancedStats {
  descriptive: DescriptiveStats;
  ci95ClampedLow: number | null;
  ci95ClampedHigh: number | null;
  benchmark68Delta: number | null;
  aboveBenchmark68: boolean;
  cgs: SauroLewisCgsResult | null;
  usabilitySubscale: number | null; // Lewis & Sauro (2009): 8 items (Q1,2,3,5,6,7,8,9) * 3.125
  learnabilitySubscale: number | null; // Lewis & Sauro (2009): 2 items (Q4, Q10) * 12.5
  cronbachAlpha: CronbachAlphaResult;
}

const USABILITY_ITEM_INDICES = [0, 1, 2, 4, 5, 6, 7, 8] as const;
const LEARNABILITY_ITEM_INDICES = [3, 9] as const;

export function computeSusAdvancedStats(
  convertedRows: number[][],
  totalScores?: number[],
): SusAdvancedStats {
  const validRows = convertedRows.filter((r) => Array.isArray(r) && r.length === 10);
  const scores =
    totalScores && totalScores.length > 0
      ? totalScores
      : validRows.map((row) => roundTo(row.reduce((a, b) => a + b, 0) * 2.5, 1));

  const descriptive = computeDescriptiveStats(scores, 2);
  const cronbachAlpha = computeCronbachAlpha(validRows);

  if (scores.length === 0) {
    return {
      descriptive,
      ci95ClampedLow: null,
      ci95ClampedHigh: null,
      benchmark68Delta: null,
      aboveBenchmark68: false,
      cgs: null,
      usabilitySubscale: null,
      learnabilitySubscale: null,
      cronbachAlpha,
    };
  }

  const usabilityScores = validRows.map(
    (row) => USABILITY_ITEM_INDICES.reduce<number>((acc, idx) => acc + (row[idx] ?? 0), 0) * 3.125,
  );
  const learnabilityScores = validRows.map(
    (row) => LEARNABILITY_ITEM_INDICES.reduce<number>((acc, idx) => acc + (row[idx] ?? 0), 0) * 12.5,
  );

  const usabilitySubscale =
    usabilityScores.length > 0
      ? roundTo(usabilityScores.reduce((a, b) => a + b, 0) / usabilityScores.length, 1)
      : null;
  const learnabilitySubscale =
    learnabilityScores.length > 0
      ? roundTo(learnabilityScores.reduce((a, b) => a + b, 0) / learnabilityScores.length, 1)
      : null;

  return {
    descriptive,
    ci95ClampedLow:
      descriptive.ci95Low !== null ? roundTo(Math.max(0, descriptive.ci95Low), 1) : null,
    ci95ClampedHigh:
      descriptive.ci95High !== null ? roundTo(Math.min(100, descriptive.ci95High), 1) : null,
    benchmark68Delta: roundTo(descriptive.mean - 68, 1),
    aboveBenchmark68: descriptive.mean >= 68,
    cgs: getSauroLewisCgs(descriptive.mean),
    usabilitySubscale,
    learnabilitySubscale,
    cronbachAlpha,
  };
}

// =========================================================================
// 5. APA 7th Usability Testing & SUS References (Deterministic)
// =========================================================================

export interface ApaReferenceItem {
  id: string;
  category: 'core' | 'sus' | 'issues';
  citation: string;
}

export const APA_USABILITY_REFERENCES: ApaReferenceItem[] = [
  {
    id: 'utest-sabil-ahmad',
    category: 'core',
    citation: UTEST_ATTRIBUTION.apaCitation,
  },
  {
    id: 'bangor-2008',
    category: 'sus',
    citation:
      'Bangor, A., Kortum, P. T., & Miller, J. T. (2008). An empirical evaluation of the System Usability Scale. International Journal of Human-Computer Interaction, 24(6), 574-594. https://doi.org/10.1080/10447310802205776',
  },
  {
    id: 'bangor-2009',
    category: 'sus',
    citation:
      'Bangor, A., Kortum, P., & Miller, J. (2009). Determining what individual SUS scores mean: Adding an adjective rating scale. Journal of Usability Studies, 4(3), 114-123.',
  },
  {
    id: 'brooke-1996',
    category: 'sus',
    citation:
      'Brooke, J. (1996). SUS: A "quick and dirty" usability scale. In P. W. Jordan, B. Thomas, B. A. Weerdmeester, & I. L. McClelland (Eds.), Usability evaluation in industry (pp. 189-194). Taylor & Francis.',
  },
  {
    id: 'cronbach-1951',
    category: 'sus',
    citation:
      'Cronbach, L. J. (1951). Coefficient alpha and the internal structure of tests. Psychometrika, 16(3), 297-334. https://doi.org/10.1007/BF02310555',
  },
  {
    id: 'iso-25062',
    category: 'core',
    citation:
      'International Organization for Standardization. (2006). Software engineering — Software product Quality Requirements and Evaluation (SQuaRE) — Common Industry Format (CIF) for usability test reports (ISO/IEC Standard No. 25062:2006).',
  },
  {
    id: 'iso-9241-11',
    category: 'core',
    citation:
      'International Organization for Standardization. (2018). Ergonomics of human-system interaction — Part 11: Usability: Definitions and concepts (ISO Standard No. 9241-11:2018).',
  },
  {
    id: 'lewis-sauro-2009',
    category: 'sus',
    citation:
      'Lewis, J. R., & Sauro, J. (2009). The factor structure of the System Usability Scale. In M. Kurosu (Ed.), Human Centered Design (LNCS 5619, pp. 94-103). Springer. https://doi.org/10.1007/978-3-642-02806-9_12',
  },
  {
    id: 'nielsen-1994',
    category: 'issues',
    citation:
      'Nielsen, J. (1994). Severity ratings for usability problems. Nielsen Norman Group. https://www.nngroup.com/articles/how-to-rate-the-severity-of-usability-problems/',
  },
  {
    id: 'sauro-lewis-2016',
    category: 'core',
    citation:
      'Sauro, J., & Lewis, J. R. (2016). Quantifying the user experience: Practical statistics for user research (2nd ed.). Morgan Kaufmann.',
  },
];

export function selectApaReferences(opts: { includeSus?: boolean; includeIssues?: boolean }): ApaReferenceItem[] {
  return APA_USABILITY_REFERENCES.filter((ref) => {
    if (ref.category === 'sus' && opts.includeSus === false) return false;
    if (ref.category === 'issues' && opts.includeIssues === false) return false;
    return true;
  });
}

// =========================================================================
// 6. Executive Digest, Priority Action Matrix & Highlight Quotes (Rule-Based)
// =========================================================================

export interface ExecutiveTaskInput {
  orderIndex: number;
  title: string;
  quantitative: {
    participantCode: string;
    status: string;
    durationSec: number;
    clickCount: number;
    wrongClickCount: number;
    offPathCount: number;
    rageClickCount: number;
    deadClickCount: number;
    usedHint: boolean;
  }[];
  qualitative: {
    participantCode: string;
    status: string;
    seqScore: number | null;
    feedbackText: string | null;
    feedbackTags?: string[];
    usabilityIssue: string;
  }[];
  summary: {
    avgDurationSec: number;
    successRatePct: number;
    wrongClickTotal: number;
    offPathTotal: number;
    rageClickTotal: number;
    deadClickTotal: number;
    hintUsedCount?: number;
  };
}

export interface ExecutiveActionItem {
  id: string;
  bucket: 'critical_blocker' | 'high_priority' | 'quick_win';
  severityLabel: string;
  title: string;
  detail: string;
  taskRef: string;
  suggestedOwner: 'UI/UX Design' | 'UX Copy' | 'Frontend / Interaksi';
  evidenceCount: number;
}

export interface ExecutiveQuote {
  participantCode: string;
  taskLabel: string;
  seqScore: number | null;
  sentiment: 'friction' | 'neutral' | 'positive';
  text: string;
}

export interface ExecutiveDigest {
  verdict: {
    status: 'healthy' | 'warning' | 'critical';
    badge: string;
    headline: string;
    summary: string;
  };
  topFindings: string[];
  actionMatrix: ExecutiveActionItem[];
  quotes: ExecutiveQuote[];
  completionCI: BinomialCI;
  taskStats: {
    orderIndex: number;
    title: string;
    durationStats: DescriptiveStats;
    successCI: BinomialCI;
    avgSeq: number | null;
  }[];
}

function inferOwnerArea(text: string, tag?: string): ExecutiveActionItem['suggestedOwner'] {
  const hay = `${text} ${tag ?? ''}`.toLowerCase();
  if (/(copy|label|teks|kata|istilah|bahasa|bingung membaca|judul|instruksi)/.test(hay)) {
    return 'UX Copy';
  }
  if (/(lambat|bug|error|dead click|tidak merespons|macet|broken|crash|klik mati|rage)/.test(hay)) {
    return 'Frontend / Interaksi';
  }
  return 'UI/UX Design';
}

export function buildExecutiveDigest(input: {
  studyTitle: string;
  participantCount: number;
  metrics: UsabilityMetricsSummary;
  tasks: ExecutiveTaskInput[];
  susConvertedRows: number[][];
  avgSusScore: number | null;
  issues: StudyIssueDto[];
}): ExecutiveDigest {
  const completionCI = computeAdjustedWaldCI(
    input.metrics.totalSuccesses,
    input.metrics.totalOpportunities,
  );

  const taskStats = input.tasks.map((t) => {
    const successDurations = t.quantitative
      .filter((r) => r.status === 'success' && r.durationSec > 0)
      .map((r) => r.durationSec);
    const allDurations = t.quantitative.filter((r) => r.durationSec > 0).map((r) => r.durationSec);
    const durationStats = computeDescriptiveStats(
      successDurations.length > 0 ? successDurations : allDurations,
      2,
    );
    const successes = t.quantitative.filter((r) => r.status === 'success').length;
    const successCI = computeAdjustedWaldCI(successes, t.quantitative.length);
    const seqs = t.qualitative
      .map((q) => q.seqScore)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgSeq =
      seqs.length > 0 ? roundTo(seqs.reduce((a, b) => a + b, 0) / seqs.length, 2) : null;
    return {
      orderIndex: t.orderIndex,
      title: t.title,
      durationStats,
      successCI,
      avgSeq,
    };
  });

  // Verdict determination
  const learn = input.metrics.learnabilityPct;
  const sus = input.avgSusScore;
  const criticalIssues = input.issues.filter((i) => i.status === 'open' && i.severity >= 3);
  let verdictStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
  let verdictBadge = 'Siap Rilis / Layak';
  let verdictHeadline = 'Alur utama bekerja efektif dengan kepuasan pengguna yang baik';

  if (input.participantCount === 0) {
    verdictStatus = 'warning';
    verdictBadge = 'Menunggu Data';
    verdictHeadline = 'Belum ada responden yang menyelesaikan pengujian';
  } else if (learn < 65 || (sus !== null && sus < 50) || criticalIssues.length >= 2) {
    verdictStatus = 'critical';
    verdictBadge = 'Perlu Perbaikan Kritis';
    verdictHeadline = 'Ditemukan hambatan besar yang menghalangi keberhasilan pengguna';
  } else if (learn < 85 || (sus !== null && sus <= 70) || criticalIssues.length > 0) {
    verdictStatus = 'warning';
    verdictBadge = 'Perlu Iterasi Terarah';
    verdictHeadline = 'Sebagian besar tugas selesai, namun masih ada friksi yang perlu dirapikan';
  }

  const susClause =
    sus !== null
      ? (() => {
          const interp = getSusInterpretation(sus);
          const cgs = getSauroLewisCgs(sus);
          return `Skor SUS ${sus.toFixed(1).replace('.', ',')} (${interp.acceptability}, CGS ${cgs.grade}, persentil ~${cgs.approxPercentile}%).`;
        })()
      : 'Skor SUS belum tersedia.';

  const verdictSummary =
    input.participantCount === 0
      ? `Bagikan tautan studi "${input.studyTitle}" kepada responden untuk mulai membangun temuan eksekutif.`
      : `Dari ${input.participantCount} responden pada ${input.metrics.taskCount} skenario, tingkat keberhasilan mencapai ${learn.toFixed(1).replace('.', ',')}% (95% CI: ${completionCI.lowPct.toFixed(1).replace('.', ',')}%–${completionCI.highPct.toFixed(1).replace('.', ',')}%) dengan error rate ${input.metrics.errorRatePct.toFixed(1).replace('.', ',')}%. ${susClause}`;

  // Top findings (max 4 sharp bullet headlines)
  const topFindings: string[] = [];
  if (input.tasks.length > 0 && input.metrics.totalOpportunities > 0) {
    const sortedByFriction = input.tasks
      .slice()
      .sort(
        (a, b) =>
          (100 - b.summary.successRatePct) * 2 +
          b.summary.wrongClickTotal +
          b.summary.rageClickTotal -
          ((100 - a.summary.successRatePct) * 2 +
            a.summary.wrongClickTotal +
            a.summary.rageClickTotal),
      );
    const hardest = sortedByFriction[0];
    if (hardest) {
      const frictionParts: string[] = [];
      if (hardest.summary.wrongClickTotal > 0)
        frictionParts.push(`${hardest.summary.wrongClickTotal} salah klik`);
      if (hardest.summary.rageClickTotal > 0)
        frictionParts.push(`${hardest.summary.rageClickTotal} rage click`);
      if (hardest.summary.deadClickTotal > 0)
        frictionParts.push(`${hardest.summary.deadClickTotal} dead click`);
      const hintUsedTotal =
        hardest.summary.hintUsedCount ?? hardest.quantitative.filter((q) => q.usedHint).length;
      if (hintUsedTotal > 0)
        frictionParts.push(`${hintUsedTotal}× petunjuk`);
      topFindings.push(
        `Titik friksi utama ada pada Task ${hardest.orderIndex} ("${hardest.title}"): keberhasilan ${hardest.summary.successRatePct}% dengan rata-rata ${hardest.summary.avgDurationSec.toFixed(1).replace('.', ',')} dtk${frictionParts.length > 0 ? ` (${frictionParts.join(', ')})` : ''}.`,
      );
    }

    const best = input.tasks
      .slice()
      .sort((a, b) => b.summary.successRatePct - a.summary.successRatePct || a.summary.avgDurationSec - b.summary.avgDurationSec)[0];
    if (best && (!hardest || best.orderIndex !== hardest.orderIndex)) {
      topFindings.push(
        `Alur paling lancar adalah Task ${best.orderIndex} ("${best.title}") dengan keberhasilan ${best.summary.successRatePct}% dan waktu rata-rata ${best.summary.avgDurationSec.toFixed(1).replace('.', ',')} detik.`,
      );
    }
  }

  if (criticalIssues.length > 0) {
    topFindings.push(
      `Terdapat ${criticalIssues.length} isu prioritas kritis/mayor terbuka (S3–S4), terutama "${criticalIssues[0].title}".`,
    );
  }

  if (input.susConvertedRows.length > 0) {
    const diag = computeSusItemDiagnostics(input.susConvertedRows);
    const weak = diag.filter((d) => d.isWeakest);
    if (weak.length > 0) {
      topFindings.push(
        `Butir SUS terlemah: ${weak.map((w) => `${w.code} (${w.avgConverted.toFixed(2).replace('.', ',')}/4,0)`).join(' dan ')} — menunjukkan area persepsi yang paling menahan skor kepuasan.`,
      );
    }
  }

  // Action Priority Matrix
  const actionMatrix: ExecutiveActionItem[] = [];
  const openIssues = input.issues
    .filter((i) => i.status !== 'wont_fix')
    .slice()
    .sort((a, b) => b.severity - a.severity || b.evidenceCount - a.evidenceCount);

  for (const iss of openIssues) {
    const bucket: ExecutiveActionItem['bucket'] =
      iss.severity >= 3
        ? 'critical_blocker'
        : iss.severity === 2
          ? 'high_priority'
          : 'quick_win';
    const sevMap: Record<NielsenSeverity, string> = {
      4: 'S4 · Kritis',
      3: 'S3 · Mayor',
      2: 'S2 · Minor',
      1: 'S1 · Kosmetik',
      0: 'S0 · Observasi',
    };
    actionMatrix.push({
      id: iss.id,
      bucket,
      severityLabel: sevMap[iss.severity] ?? `S${iss.severity}`,
      title: iss.title,
      detail: iss.description || 'Evaluasi bukti rekaman dan perbaiki alur terkait pada iterasi berikutnya.',
      taskRef: iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
      suggestedOwner: inferOwnerArea(`${iss.title} ${iss.description}`, iss.tag),
      evidenceCount: iss.evidenceCount,
    });
  }

  // Auto-populate action items from high-friction tasks when issue board is empty
  if (actionMatrix.length === 0) {
    for (const t of input.tasks) {
      const failRate = 100 - t.summary.successRatePct;
      if (
        failRate >= 25 ||
        t.summary.wrongClickTotal >= 2 ||
        t.summary.rageClickTotal >= 1 ||
        t.summary.deadClickTotal >= 2
      ) {
        const bucket: ExecutiveActionItem['bucket'] =
          failRate >= 35 ? 'critical_blocker' : failRate >= 15 || t.summary.wrongClickTotal >= 3 ? 'high_priority' : 'quick_win';
        const reasonBits: string[] = [];
        if (failRate > 0) reasonBits.push(`tingkat gagal ${failRate}%`);
        if (t.summary.wrongClickTotal > 0) reasonBits.push(`${t.summary.wrongClickTotal} salah klik`);
        if (t.summary.rageClickTotal > 0) reasonBits.push(`${t.summary.rageClickTotal} rage click`);
        if (t.summary.deadClickTotal > 0) reasonBits.push(`${t.summary.deadClickTotal} dead click`);
        actionMatrix.push({
          id: `auto-task-${t.orderIndex}`,
          bucket,
          severityLabel: bucket === 'critical_blocker' ? 'Auto · Kritis' : bucket === 'high_priority' ? 'Auto · Tinggi' : 'Auto · Quick Win',
          title: `Perbaiki hambatan interaksi pada Task ${t.orderIndex} (${t.title})`,
          detail: `Terdeteksi otomatis dari telemetri: ${reasonBits.join(', ')}. Tinjau hierarki tombol, kejelasan label, dan elemen non-interaktif.`,
          taskRef: `Task ${t.orderIndex}`,
          suggestedOwner:
            t.summary.rageClickTotal > 0 || t.summary.deadClickTotal >= 2
              ? 'Frontend / Interaksi'
              : 'UI/UX Design',
          evidenceCount: t.quantitative.length,
        });
      }
    }
  }

  // Highlight Quotes (up to 6 most informative verbal responses)
  const rawQuotes: (ExecutiveQuote & { priority: number })[] = [];
  for (const t of input.tasks) {
    for (const q of t.qualitative) {
      const text = (q.feedbackText ?? '').trim();
      if (text.length < 8) continue;
      const sentiment: ExecutiveQuote['sentiment'] =
        q.status !== 'success' || (q.seqScore !== null && q.seqScore <= 4) || Boolean(q.usabilityIssue)
          ? 'friction'
          : q.seqScore !== null && q.seqScore >= 6
            ? 'positive'
            : 'neutral';
      const priority =
        (sentiment === 'friction' ? 30 : sentiment === 'positive' ? 15 : 10) +
        Math.min(20, Math.floor(text.length / 12));
      rawQuotes.push({
        participantCode: q.participantCode,
        taskLabel: `Task ${t.orderIndex}: ${t.title}`,
        seqScore: q.seqScore,
        sentiment,
        text: text.length > 260 ? `${text.slice(0, 257)}...` : text,
        priority,
      });
    }
  }

  const quotes = rawQuotes
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 6)
    .map(({ priority: _p, ...rest }) => rest);

  return {
    verdict: {
      status: verdictStatus,
      badge: verdictBadge,
      headline: verdictHeadline,
      summary: verdictSummary,
    },
    topFindings,
    actionMatrix,
    quotes,
    completionCI,
    taskStats,
  };
}

// =========================================================================
// 7. Before vs After Iteration Comparison (CombinedReportPage)
// =========================================================================

export type ComparisonDirection = 'improved' | 'regressed' | 'unchanged';

export interface MetricDelta {
  before: number | null;
  after: number | null;
  delta: number | null;
  direction: ComparisonDirection;
}

export interface BeforeAfterTaskComparison {
  orderIndex: number;
  beforeTitle: string | null;
  afterTitle: string | null;
  displayTitle: string;
  successRate: MetricDelta;
  avgDurationSec: MetricDelta;
  errorRate: MetricDelta;
  beforeAttempts: number;
  afterAttempts: number;
}

export interface BeforeAfterComparisonResult {
  baselineLabel: string;
  followupLabel: string;
  baselineRespondents: number;
  followupRespondents: number;
  learnability: MetricDelta;
  efficiencySec: MetricDelta;
  errorRate: MetricDelta;
  susScore: MetricDelta;
  tasks: BeforeAfterTaskComparison[];
  summaryText: string;
}

function makeDelta(
  before: number | null,
  after: number | null,
  higherIsBetter: boolean,
  threshold = 0.05,
): MetricDelta {
  if (before === null || after === null) {
    return { before, after, delta: null, direction: 'unchanged' };
  }
  const delta = roundTo(after - before, 2);
  if (Math.abs(delta) < threshold) {
    return { before: roundTo(before, 2), after: roundTo(after, 2), delta: 0, direction: 'unchanged' };
  }
  const improved = higherIsBetter ? delta > 0 : delta < 0;
  return {
    before: roundTo(before, 2),
    after: roundTo(after, 2),
    delta,
    direction: improved ? 'improved' : 'regressed',
  };
}

export function buildBeforeAfterComparison(
  baseline: MergeableReportBundle,
  followup: MergeableReportBundle,
  labels?: { baseline?: string; followup?: string },
): BeforeAfterComparisonResult {
  const baselineLabel = labels?.baseline?.trim() || `${baseline.study.title} (Iterasi 1)`;
  const followupLabel = labels?.followup?.trim() || `${followup.study.title} (Iterasi 2)`;

  const baseMetrics = baseline.tables.usabilityMetrics ?? baseline.analytics.usabilityMetrics;
  const followMetrics = followup.tables.usabilityMetrics ?? followup.analytics.usabilityMetrics;

  const learnability = makeDelta(
    baseMetrics?.learnabilityPct ?? null,
    followMetrics?.learnabilityPct ?? null,
    true,
    0.1,
  );
  const efficiencySec = makeDelta(
    baseMetrics?.efficiencyAvgSec ?? baseline.analytics.avgTaskDurationSec ?? null,
    followMetrics?.efficiencyAvgSec ?? followup.analytics.avgTaskDurationSec ?? null,
    false,
    0.1,
  );
  const errorRate = makeDelta(
    baseMetrics?.errorRatePct ?? null,
    followMetrics?.errorRatePct ?? null,
    false,
    0.1,
  );
  const susScore = makeDelta(
    baseline.tables.sus.avgSusScore ?? baseline.analytics.avgSusScore,
    followup.tables.sus.avgSusScore ?? followup.analytics.avgSusScore,
    true,
    0.5,
  );

  const maxTasks = Math.max(baseline.tables.tasks.length, followup.tables.tasks.length);
  const tasks: BeforeAfterTaskComparison[] = [];
  for (let i = 0; i < maxTasks; i++) {
    const bt = baseline.tables.tasks[i];
    const ft = followup.tables.tasks[i];
    const bMetric = baseMetrics?.perTask[i];
    const fMetric = followMetrics?.perTask[i];
    tasks.push({
      orderIndex: i + 1,
      beforeTitle: bt?.title ?? null,
      afterTitle: ft?.title ?? null,
      displayTitle: ft?.title ?? bt?.title ?? `Task ${i + 1}`,
      successRate: makeDelta(
        bMetric ? bMetric.successRatePct : (bt?.summary.successRatePct ?? null),
        fMetric ? fMetric.successRatePct : (ft?.summary.successRatePct ?? null),
        true,
        0.1,
      ),
      avgDurationSec: makeDelta(
        bMetric ? bMetric.avgDurationSec : (bt?.summary.avgDurationSec ?? null),
        fMetric ? fMetric.avgDurationSec : (ft?.summary.avgDurationSec ?? null),
        false,
        0.1,
      ),
      errorRate: makeDelta(
        bMetric ? bMetric.errorRatePct : null,
        fMetric ? fMetric.errorRatePct : null,
        false,
        0.1,
      ),
      beforeAttempts: bMetric?.totalAttempts ?? bt?.quantitative.length ?? 0,
      afterAttempts: fMetric?.totalAttempts ?? ft?.quantitative.length ?? 0,
    });
  }

  const fmtSigned = (d: number | null, suffix: string) => {
    if (d === null) return '—';
    const sign = d > 0 ? '+' : '';
    return `${sign}${d.toFixed(1).replace('.', ',')}${suffix}`;
  };

  const improvements: string[] = [];
  if (learnability.direction === 'improved')
    improvements.push(`learnability naik ${fmtSigned(learnability.delta, '%')}`);
  if (efficiencySec.direction === 'improved')
    improvements.push(`waktu rata-rata lebih cepat ${fmtSigned(efficiencySec.delta, ' dtk')}`);
  if (errorRate.direction === 'improved')
    improvements.push(`error rate turun ${fmtSigned(errorRate.delta, '%')}`);
  if (susScore.direction === 'improved')
    improvements.push(`skor SUS meningkat ${fmtSigned(susScore.delta, ' poin')}`);

  const regressions: string[] = [];
  if (learnability.direction === 'regressed')
    regressions.push(`learnability turun ${fmtSigned(learnability.delta, '%')}`);
  if (efficiencySec.direction === 'regressed')
    regressions.push(`waktu rata-rata melambat ${fmtSigned(efficiencySec.delta, ' dtk')}`);
  if (errorRate.direction === 'regressed')
    regressions.push(`error rate naik ${fmtSigned(errorRate.delta, '%')}`);
  if (susScore.direction === 'regressed')
    regressions.push(`skor SUS turun ${fmtSigned(susScore.delta, ' poin')}`);

  let summaryText = `Perbandingan "${baselineLabel}" (n=${baseline.tables.profiles.length}) terhadap "${followupLabel}" (n=${followup.tables.profiles.length}): `;
  if (improvements.length > 0 && regressions.length === 0) {
    summaryText += `Iterasi terbaru menunjukkan peningkatan konsisten — ${improvements.join(', ')}.`;
  } else if (improvements.length > 0 && regressions.length > 0) {
    summaryText += `Terjadi kemajuan pada ${improvements.join(', ')}, namun masih perlu perhatian karena ${regressions.join(', ')}.`;
  } else if (regressions.length > 0) {
    summaryText += `Performa menurun pada ${regressions.join(', ')}; disarankan meninjau ulang perubahan desain yang diterapkan.`;
  } else {
    summaryText += `Performa antar kedua iterasi relatif stabil tanpa perubahan signifikan.`;
  }

  return {
    baselineLabel,
    followupLabel,
    baselineRespondents: baseline.tables.profiles.length,
    followupRespondents: followup.tables.profiles.length,
    learnability,
    efficiencySec,
    errorRate,
    susScore,
    tasks,
    summaryText,
  };
}

// =========================================================================
// 8. Statistical Significance Tests (Fisher's Exact / N-1 Chi-Sq & Welch's t)
// =========================================================================

export interface ProportionSignificanceResult {
  rate1Pct: number;
  rate2Pct: number;
  diffPct: number;
  pValue: number | null;
  significant: boolean;
  method: 'fisher_exact' | 'two_proportion_z' | 'insufficient';
  label: string;
}

const LOG_FACT_CACHE: number[] = [0, 0];
function logFactorial(n: number): number {
  if (n <= 1) return 0;
  for (let i = LOG_FACT_CACHE.length; i <= n; i += 1) {
    LOG_FACT_CACHE[i] = LOG_FACT_CACHE[i - 1] + Math.log(i);
  }
  return LOG_FACT_CACHE[n];
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? ans : 2 - ans;
}

/**
 * Two-tailed significance test comparing two proportions (s1/n1 vs s2/n2).
 * Uses Fisher's exact test for small-to-medium UX samples (N <= 200) and N-1 two-proportion z-test otherwise.
 */
export function computeTwoProportionSignificance(
  s1Raw: number,
  n1Raw: number,
  s2Raw: number,
  n2Raw: number,
): ProportionSignificanceResult {
  const n1 = Math.max(0, Math.round(n1Raw));
  const n2 = Math.max(0, Math.round(n2Raw));
  const s1 = Math.max(0, Math.min(n1, Math.round(s1Raw)));
  const s2 = Math.max(0, Math.min(n2, Math.round(s2Raw)));

  const rate1Pct = n1 > 0 ? roundTo((s1 / n1) * 100, 1) : 0;
  const rate2Pct = n2 > 0 ? roundTo((s2 / n2) * 100, 1) : 0;
  const diffPct = roundTo(rate2Pct - rate1Pct, 1);

  if (n1 < 2 || n2 < 2) {
    return {
      rate1Pct,
      rate2Pct,
      diffPct,
      pValue: null,
      significant: false,
      method: 'insufficient',
      label: 'Sampel belum cukup',
    };
  }

  const totalN = n1 + n2;
  const totalS = s1 + s2;
  const totalF = totalN - totalS;

  if (totalS === 0 || totalF === 0) {
    return {
      rate1Pct,
      rate2Pct,
      diffPct,
      pValue: 1,
      significant: false,
      method: totalN <= 200 ? 'fisher_exact' : 'two_proportion_z',
      label: 'Tidak berbeda (p = 1,00)',
    };
  }

  let pValue: number;
  let method: 'fisher_exact' | 'two_proportion_z';

  if (totalN <= 200) {
    method = 'fisher_exact';
    const denom = logChoose(totalN, totalS);
    const hyperProb = (a: number) => Math.exp(logChoose(n1, a) + logChoose(n2, totalS - a) - denom);
    const pObs = hyperProb(s1);
    const minA = Math.max(0, totalS - n2);
    const maxA = Math.min(n1, totalS);
    let sumP = 0;
    for (let a = minA; a <= maxA; a += 1) {
      const p = hyperProb(a);
      if (p <= pObs + 1e-12) {
        sumP += p;
      }
    }
    pValue = Math.min(1, Math.max(0, sumP));
  } else {
    method = 'two_proportion_z';
    const pPool = totalS / totalN;
    const se = Math.sqrt(pPool * (1 - pPool) * (1 / n1 + 1 / n2));
    if (se <= 1e-12) {
      pValue = 1;
    } else {
      const z = Math.abs(s2 / n2 - s1 / n1) / se;
      pValue = Math.min(1, Math.max(0, erfcApprox(z / Math.SQRT2)));
    }
  }

  const roundedP = roundTo(pValue, 4);
  const significant = pValue < 0.05;
  const pStr = roundedP < 0.001 ? '< 0,001' : `= ${roundedP.toFixed(3).replace('.', ',')}`;

  return {
    rate1Pct,
    rate2Pct,
    diffPct,
    pValue: roundedP,
    significant,
    method,
    label: significant ? `Signifikan (p ${pStr})` : `Belum signifikan (p ${pStr})`,
  };
}

export interface MeanSignificanceResult {
  mean1: number | null;
  mean2: number | null;
  diff: number | null;
  tStat: number | null;
  df: number | null;
  pValue: number | null;
  significant: boolean;
  label: string;
}

function logGamma(z: number): number {
  const g = 7;
  const c = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i += 1) {
    x += c[i] / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regularizedIncompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/**
 * Two-tailed Welch's t-test for comparing continuous UX metrics (e.g. SUS score or task duration).
 */
export function computeWelchTTest(rawA: number[], rawB: number[]): MeanSignificanceResult {
  const a = rawA.filter((v) => Number.isFinite(v));
  const b = rawB.filter((v) => Number.isFinite(v));
  if (a.length < 2 || b.length < 2) {
    return {
      mean1: a.length > 0 ? roundTo(a.reduce((x, y) => x + y, 0) / a.length, 2) : null,
      mean2: b.length > 0 ? roundTo(b.reduce((x, y) => x + y, 0) / b.length, 2) : null,
      diff: null,
      tStat: null,
      df: null,
      pValue: null,
      significant: false,
      label: 'Sampel belum cukup',
    };
  }
  const mean1 = a.reduce((x, y) => x + y, 0) / a.length;
  const mean2 = b.reduce((x, y) => x + y, 0) / b.length;
  const var1 = a.reduce((acc, v) => acc + Math.pow(v - mean1, 2), 0) / (a.length - 1);
  const var2 = b.reduce((acc, v) => acc + Math.pow(v - mean2, 2), 0) / (b.length - 1);
  const seSq = var1 / a.length + var2 / b.length;
  const diff = roundTo(mean2 - mean1, 2);

  if (seSq <= 1e-12) {
    const pValue = Math.abs(mean2 - mean1) <= 1e-9 ? 1 : 0;
    return {
      mean1: roundTo(mean1, 2),
      mean2: roundTo(mean2, 2),
      diff,
      tStat: null,
      df: a.length + b.length - 2,
      pValue,
      significant: pValue < 0.05,
      label: pValue < 0.05 ? 'Signifikan (p < 0,001)' : 'Tidak berbeda (p = 1,00)',
    };
  }

  const tStat = (mean2 - mean1) / Math.sqrt(seSq);
  const dfNum = seSq * seSq;
  const dfDen =
    Math.pow(var1 / a.length, 2) / (a.length - 1) +
    Math.pow(var2 / b.length, 2) / (b.length - 1);
  const df = Math.max(1, dfNum / Math.max(1e-12, dfDen));
  const x = df / (df + tStat * tStat);
  const pValue = Math.min(1, Math.max(0, regularizedIncompleteBeta(df / 2, 0.5, x)));
  const roundedP = roundTo(pValue, 4);
  const significant = pValue < 0.05;
  const pStr = roundedP < 0.001 ? '< 0,001' : `= ${roundedP.toFixed(3).replace('.', ',')}`;

  return {
    mean1: roundTo(mean1, 2),
    mean2: roundTo(mean2, 2),
    diff,
    tStat: roundTo(tStat, 3),
    df: roundTo(df, 1),
    pValue: roundedP,
    significant,
    label: significant ? `Signifikan (p ${pStr})` : `Belum signifikan (p ${pStr})`,
  };
}
