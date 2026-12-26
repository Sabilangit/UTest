import type {
  HintSource,
  MissionResultStatus,
  ProfileFieldDef,
  StudyIssueDto,
  StudyTargetType,
  SusInterpretation,
  TaskScenarioRow,
  UsabilityMetricsSummary,
} from '../types/index.js';
import { UTEST_ATTRIBUTION } from '../constants/index.js';
import { computeUsabilityMetrics, hasAttemptError } from './metrics.js';
import {
  computeSusItemDiagnostics,
  getSusInterpretation,
  type SusItemDiagnostic,
} from './sus.js';

export type TableMergeMode = 'merged' | 'separated';
export type ParticipantLabelMode = 'renumber' | 'prefixed';
export type TaskAlignmentMode = 'parallel' | 'sequential';
export type CombinedTablePreset = 'merged_all' | 'separated_by_study' | 'custom';

export interface CombinedTableOptions {
  preset: CombinedTablePreset;
  participantLabelMode: ParticipantLabelMode;
  taskAlignment: TaskAlignmentMode;
  scenarios: TableMergeMode;
  quantitative: TableMergeMode;
  qualitative: TableMergeMode;
  issues: TableMergeMode;
  sus: TableMergeMode;
  profiles: TableMergeMode;
  metrics: TableMergeMode;
}

export const DEFAULT_COMBINED_TABLE_OPTIONS: CombinedTableOptions = {
  preset: 'merged_all',
  participantLabelMode: 'prefixed',
  taskAlignment: 'sequential',
  scenarios: 'merged',
  quantitative: 'merged',
  qualitative: 'merged',
  issues: 'merged',
  sus: 'merged',
  profiles: 'merged',
  metrics: 'merged',
};

export function createCombinedOptionsFromPreset(
  preset: 'merged_all' | 'separated_by_study',
  overrides?: Partial<Pick<CombinedTableOptions, 'participantLabelMode' | 'taskAlignment'>>,
): CombinedTableOptions {
  const mode: TableMergeMode = preset === 'merged_all' ? 'merged' : 'separated';
  return {
    preset,
    participantLabelMode:
      overrides?.participantLabelMode ?? DEFAULT_COMBINED_TABLE_OPTIONS.participantLabelMode,
    taskAlignment: overrides?.taskAlignment ?? DEFAULT_COMBINED_TABLE_OPTIONS.taskAlignment,
    scenarios: mode,
    quantitative: mode,
    qualitative: mode,
    issues: mode,
    sus: mode,
    profiles: mode,
    metrics: mode,
  };
}

export interface StudySourceDescriptor {
  studyId: string;
  alias: string;
  title: string;
  baseUrl: string;
  targetType: StudyTargetType;
  participantCount: number;
  taskCount: number;
  avgSusScore: number | null;
  participantRangeLabel: string;
}

export interface MergeableQuantitativeRow {
  resultId: string;
  sessionId: string;
  participantCode: string;
  status: string;
  durationSec: number;
  clickCount: number;
  wrongClickCount: number;
  offPathCount: number;
  rageClickCount: number;
  deadClickCount: number;
  usedHint: boolean;
  hintSource: string;
  successRatePct: number;
}

export interface MergeableQualitativeRow {
  resultId: string;
  sessionId: string;
  participantCode: string;
  status: string;
  usedHint: boolean;
  hintSource: string;
  seqScore: number | null;
  feedbackText: string;
  feedbackTags?: string[];
  autoFlags: string[];
  usabilityIssue: string;
  researcherNote: string;
}

export interface MergeableTaskData {
  missionId: string;
  orderIndex: number;
  title: string;
  issueSummary: {
    unassistedSuccessCount: number;
    manualHintCount: number;
    autoHintCount: number;
    wrongOrOffPathCount: number;
    rageOrDeadCount: number;
    failedCount: number;
    issueFlaggedCount: number;
  };
  maxDurationSec: number;
  quantitative: MergeableQuantitativeRow[];
  summary: {
    avgDurationSec: number;
    avgClicks: number;
    wrongClickTotal: number;
    offPathTotal: number;
    rageClickTotal: number;
    deadClickTotal: number;
    successRatePct: number;
  };
  qualitative: MergeableQualitativeRow[];
  feedbackTagCounts?: { tag: string; count: number }[];
}

export interface MergeableProfileRow {
  sessionId: string;
  participantCode: string;
  participantName: string;
  viewportBucket: string;
  status: string;
  profile: Record<string, string>;
}

export interface MergeableSusData {
  rawTable: {
    sessionId: string;
    participantCode: string;
    answers: number[];
  }[];
  calculationTable: {
    sessionId: string;
    participantCode: string;
    convertedScores: number[];
    rawSum: number;
    totalScore: number;
    grade: string;
    adjective: string;
    acceptability: string;
  }[];
  avgSusScore: number | null;
  interpretation: SusInterpretation | null;
}

export interface MergeableReportBundle {
  study: {
    id: string;
    title: string;
    description?: string;
    baseUrl: string;
    targetType?: StudyTargetType;
    profileFields: ProfileFieldDef[];
  };
  analytics: {
    totalSessions: number;
    completedCount: number;
    overallCompletionRate: number;
    avgTaskDurationSec: number;
    avgSusScore: number | null;
    susInterpretation: SusInterpretation | null;
    usabilityMetrics?: UsabilityMetricsSummary;
  };
  tables: {
    taskScenarios?: TaskScenarioRow[];
    usabilityMetrics?: UsabilityMetricsSummary;
    profiles: MergeableProfileRow[];
    tasks: MergeableTaskData[];
    sus: MergeableSusData;
    issues?: StudyIssueDto[];
  };
}

export interface MergedScenarioRow extends TaskScenarioRow {
  sourceStudyAlias: string;
  sourceStudyTitle: string;
  displayNo: string;
  note?: string;
}

export interface MergedQuantitativeRow extends MergeableQuantitativeRow {
  sourceStudyAlias: string;
  sourceStudyId: string;
  originalParticipantCode: string;
}

export interface MergedQualitativeRow extends MergeableQualitativeRow {
  sourceStudyAlias: string;
  sourceStudyId: string;
  originalParticipantCode: string;
}

export interface MergedTaskGroup {
  key: string;
  orderIndex: number;
  displayLabel: string;
  title: string;
  sourceStudyAlias: string | null;
  sourceStudyTitle: string | null;
  quantitative: MergedQuantitativeRow[];
  summary: {
    avgDurationSec: number;
    avgClicks: number;
    wrongClickTotal: number;
    offPathTotal: number;
    rageClickTotal: number;
    deadClickTotal: number;
    successRatePct: number;
    unassistedSuccessCount: number;
    assistedSuccessCount: number;
    giveUpCount: number;
    dropOffCount: number;
    errorAttemptCount: number;
  };
  qualitative: MergedQualitativeRow[];
}

export interface MergedIssueRow extends StudyIssueDto {
  sourceStudyAlias: string;
  sourceStudyTitle: string;
}

export interface MergedSusRawRow {
  sourceStudyAlias: string;
  sourceStudyId: string;
  sessionId: string;
  participantCode: string;
  originalParticipantCode: string;
  answers: number[];
}

export interface MergedSusCalcRow {
  sourceStudyAlias: string;
  sourceStudyId: string;
  sessionId: string;
  participantCode: string;
  originalParticipantCode: string;
  convertedScores: number[];
  rawSum: number;
  totalScore: number;
  grade: string;
  adjective: string;
  acceptability: string;
}

export interface MergedSusBlock {
  rawTable: MergedSusRawRow[];
  calculationTable: MergedSusCalcRow[];
  rawAvgPerQ: number[];
  avgSusScore: number | null;
  interpretation: SusInterpretation | null;
  diagnostics: SusItemDiagnostic[];
}

export interface MergedProfileRow {
  sourceStudyAlias: string;
  sourceStudyId: string;
  sessionId: string;
  participantCode: string;
  originalParticipantCode: string;
  participantName: string;
  viewportBucket: string;
  status: string;
  valuesByLabel: Record<string, string>;
}

export interface StudyComparisonMetricRow {
  alias: string;
  title: string;
  participantCount: number;
  completedCount: number;
  learnabilityPct: number;
  unassistedLearnabilityPct: number;
  efficiencyAvgSec: number;
  errorRatePct: number;
  totalWrongClicks: number;
  totalOffPath: number;
  avgSusScore: number | null;
  susGrade: string;
  susAcceptability: string;
  susAdjective: string;
  issueCount: number;
  isCombined?: boolean;
}

export interface PerStudyMergedSlice {
  descriptor: StudySourceDescriptor;
  scenarios: MergedScenarioRow[];
  tasks: MergedTaskGroup[];
  issues: MergedIssueRow[];
  sus: MergedSusBlock;
  profileLabels: string[];
  profiles: MergedProfileRow[];
  metrics: UsabilityMetricsSummary;
}

export interface MergedReportOutput {
  options: CombinedTableOptions;
  sources: StudySourceDescriptor[];
  warnings: string[];
  totalParticipants: number;
  totalOpportunities: number;
  participantCodeMap: Record<string, string>; // key: `${studyId}::${sessionId}`
  // Merged views
  scenariosMerged: MergedScenarioRow[];
  tasksMerged: MergedTaskGroup[];
  issuesMerged: MergedIssueRow[];
  susMerged: MergedSusBlock;
  unionProfileLabels: string[];
  profilesMerged: MergedProfileRow[];
  combinedMetrics: UsabilityMetricsSummary;
  // Separated views (always populated for comparisons and separated rendering)
  perStudy: PerStudyMergedSlice[];
  comparisonRows: StudyComparisonMetricRow[];
  // Deterministic academic narrative defaults
  defaults: {
    background: string;
    introduction: string;
    conclusion: string;
  };
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function computeTaskSummary(rows: MergedQuantitativeRow[]): MergedTaskGroup['summary'] {
  const count = rows.length;
  if (count === 0) {
    return {
      avgDurationSec: 0,
      avgClicks: 0,
      wrongClickTotal: 0,
      offPathTotal: 0,
      rageClickTotal: 0,
      deadClickTotal: 0,
      successRatePct: 0,
      unassistedSuccessCount: 0,
      assistedSuccessCount: 0,
      giveUpCount: 0,
      dropOffCount: 0,
      errorAttemptCount: 0,
    };
  }
  const sumDuration = rows.reduce((s, r) => s + r.durationSec, 0);
  const sumClicks = rows.reduce((s, r) => s + r.clickCount, 0);
  const wrongClickTotal = rows.reduce((s, r) => s + r.wrongClickCount, 0);
  const offPathTotal = rows.reduce((s, r) => s + r.offPathCount, 0);
  const rageClickTotal = rows.reduce((s, r) => s + r.rageClickCount, 0);
  const deadClickTotal = rows.reduce((s, r) => s + r.deadClickCount, 0);
  const unassistedSuccessCount = rows.filter((r) => r.status === 'success' && !r.usedHint).length;
  const assistedSuccessCount = rows.filter((r) => r.status === 'success' && r.usedHint).length;
  const giveUpCount = rows.filter((r) => r.status === 'give_up').length;
  const dropOffCount = rows.filter((r) => r.status === 'drop_off').length;
  const successCount = unassistedSuccessCount + assistedSuccessCount;
  const errorAttemptCount = rows.filter((r) =>
    hasAttemptError({
      status: r.status as MissionResultStatus,
      wrongClickCount: r.wrongClickCount,
      offPathCount: r.offPathCount,
      rageClickCount: r.rageClickCount,
      deadClickCount: r.deadClickCount,
    }),
  ).length;

  return {
    avgDurationSec: round2(sumDuration / count),
    avgClicks: round1(sumClicks / count),
    wrongClickTotal,
    offPathTotal,
    rageClickTotal,
    deadClickTotal,
    successRatePct: round1((successCount / count) * 100),
    unassistedSuccessCount,
    assistedSuccessCount,
    giveUpCount,
    dropOffCount,
    errorAttemptCount,
  };
}

function buildMetricsFromGroups(groups: MergedTaskGroup[]): UsabilityMetricsSummary {
  const distinctAliases = new Set(groups.map((g) => g.sourceStudyAlias).filter(Boolean));
  const includeAliasPrefix = distinctAliases.size > 1;
  return computeUsabilityMetrics(
    groups.map((g) => ({
      orderIndex: g.orderIndex,
      title:
        includeAliasPrefix && g.sourceStudyAlias && !g.title.startsWith(`[${g.sourceStudyAlias}]`)
          ? `[${g.sourceStudyAlias}] ${g.title}`
          : g.title,
      totalAttempts: g.quantitative.length,
      unassistedSuccessCount: g.summary.unassistedSuccessCount,
      assistedSuccessCount: g.summary.assistedSuccessCount,
      giveUpCount: g.summary.giveUpCount,
      dropOffCount: g.summary.dropOffCount,
      avgDurationSec: g.summary.avgDurationSec,
      errorAttemptCount: g.summary.errorAttemptCount,
      wrongClickTotal: g.summary.wrongClickTotal,
      offPathTotal: g.summary.offPathTotal,
      rageClickTotal: g.summary.rageClickTotal,
      deadClickTotal: g.summary.deadClickTotal,
    })),
  );
}

function isValidSusAnswers(answers: number[]): boolean {
  return (
    Array.isArray(answers) &&
    answers.length === 10 &&
    answers.every((n) => Number.isInteger(n) && n >= 1 && n <= 5)
  );
}

function buildSusBlock(
  rawTable: MergedSusRawRow[],
  calculationTable: MergedSusCalcRow[],
): MergedSusBlock {
  const rawAvgPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (rawTable.length === 0) return 0;
    const sum = rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return round1(sum / rawTable.length);
  });
  const count = calculationTable.length;
  const avgSusScore =
    count > 0
      ? round1(calculationTable.reduce((acc, c) => acc + c.totalScore, 0) / count)
      : null;
  const interpretation = avgSusScore !== null ? getSusInterpretation(avgSusScore) : null;
  const diagnostics = computeSusItemDiagnostics(
    calculationTable.map((c) => c.convertedScores),
  );
  return {
    rawTable,
    calculationTable,
    rawAvgPerQ,
    avgSusScore,
    interpretation,
    diagnostics,
  };
}

function normalizeScenarioList(bundle: MergeableReportBundle): TaskScenarioRow[] {
  if (bundle.tables.taskScenarios && bundle.tables.taskScenarios.length > 0) {
    return bundle.tables.taskScenarios;
  }
  return bundle.tables.tasks.map((t) => ({
    missionId: t.missionId,
    orderIndex: t.orderIndex,
    title: t.title,
    contextText: '',
    instruction: '-',
    hintText: '',
    startUrl: '/',
    successType: 'manual',
    successValue: '',
    checkpointCount: 0,
    objectiveText: 'Menguji kejelasan dan kemudahan penyelesaian tugas secara mandiri.',
  }));
}

function fmtComma(val: number, digits: number): string {
  return val.toFixed(digits).replace('.', ',');
}

function buildCombinedNarrativeDefaults(input: {
  sources: StudySourceDescriptor[];
  options: CombinedTableOptions;
  totalParticipants: number;
  totalOpportunities: number;
  combinedMetrics: UsabilityMetricsSummary;
  combinedSus: MergedSusBlock;
  perStudy: PerStudyMergedSlice[];
  topIssue?: MergedIssueRow;
  totalIssueCount: number;
}): { background: string; introduction: string; conclusion: string } {
  const {
    sources,
    options,
    totalParticipants,
    totalOpportunities,
    combinedMetrics,
    combinedSus,
    perStudy,
    topIssue,
    totalIssueCount,
  } = input;

  const studyListText = sources.map((s) => `${s.alias}: "${s.title}"`).join('; ');
  const isAllSeparated =
    options.quantitative === 'separated' &&
    options.qualitative === 'separated' &&
    options.sus === 'separated';
  const modeDesc =
    options.preset === 'merged_all'
      ? 'Gabung Semua'
      : options.preset === 'separated_by_study'
        ? 'Pisah per Studi'
        : isAllSeparated
          ? 'Pisah per Studi'
          : 'Kustom';

  const background =
    `Laporan gabungan ini menyajikan hasil evaluasi UI/UX dari ${sources.length} studi yang dijalankan menggunakan platform ${UTEST_ATTRIBUTION.platformName} yang dikembangkan oleh ${UTEST_ATTRIBUTION.developerName} (${studyListText}). Seluruh data pengujian dianalisis menggunakan metode Usability Testing berbasis tugas dan instrumen System Usability Scale (SUS) dengan total ${totalParticipants} responden dan ${totalOpportunities} percobaan task.\n\n` +
    `Penyusunan dokumen menggunakan konfigurasi ${modeDesc}. Seluruh angka rata-rata, tingkat keberhasilan, tingkat error, dan skor SUS dihitung ulang langsung dari baris data mentah (bukan rata-rata dari rata-rata) agar konsisten secara statistik dan dapat ditelusuri kembali ke studi asalnya.`;

  const numberingNote = isAllSeparated
    ? 'Setiap responden pada masing-masing studi mempertahankan kode aslinya (contoh: R1, R2, ...) karena seluruh tabel utama dipisah per sub-bagian studi.'
    : options.participantLabelMode === 'prefixed'
      ? 'Setiap responden pada tabel gabungan diberi kode ber-prefix studi (contoh: S1-R1, S2-R1) agar identitas asal studi langsung terlihat tanpa mengubah urutan asli.'
      : 'Setiap responden pada tabel gabungan dinomori ulang secara berurutan (R1 hingga R' +
        `${totalParticipants}) dengan kolom Studi sebagai penanda asal data.`;

  const introduction =
    `Penggabungan data multi-studi memungkinkan peneliti menilai kualitas pengalaman pengguna (UX) secara menyeluruh lintas gelombang pengujian, varian antarmuka, atau segmen pengguna. Bukti kuantitatif dan kualitatif dianalisis bersama untuk memetakan hambatan interaksi yang benar-benar menghambat penyelesaian tugas.\n\n` +
    `${numberingNote} Daftar studi yang digabungkan ditampilkan pada awal bagian PEMBAHASAN sebagai acuan cepat bagi pembaca.`;

  const susClause =
    combinedSus.avgSusScore !== null && combinedSus.interpretation
      ? `rata-rata skor SUS gabungan sebesar ${fmtComma(combinedSus.avgSusScore, 1)} (kategori "${combinedSus.interpretation.acceptability}", Grade ${combinedSus.interpretation.grade} ("${combinedSus.interpretation.adjective}"))`
      : 'skor SUS gabungan yang belum tersedia karena belum ada responden yang mengisi kuesioner SUS lengkap';

  let comparisonSentence = '';
  if (perStudy.length >= 2) {
    const first = perStudy[0];
    const last = perStudy[perStudy.length - 1];
    if (first.sus.avgSusScore !== null && last.sus.avgSusScore !== null) {
      const delta = round1(last.sus.avgSusScore - first.sus.avgSusScore);
      const sign = delta > 0 ? '+' : '';
      comparisonSentence =
        delta === 0
          ? ` Dibandingkan antar studi, skor SUS tetap stabil pada ${fmtComma(first.sus.avgSusScore, 1)} dari ${first.descriptor.alias} hingga ${last.descriptor.alias}.`
          : ` Dibandingkan antar studi, skor SUS berubah dari ${fmtComma(first.sus.avgSusScore, 1)} (${first.descriptor.alias}) menjadi ${fmtComma(last.sus.avgSusScore, 1)} (${last.descriptor.alias}, ${sign}${fmtComma(delta, 1)} poin).`;
    }
  }

  const metricsSentence =
    combinedMetrics.totalOpportunities > 0
      ? ` Dari aspek learnability, tingkat keberhasilan penyelesaian tugas mencapai ${fmtComma(combinedMetrics.learnabilityPct, 2)}% (${combinedMetrics.totalSuccesses} dari ${combinedMetrics.totalOpportunities} percobaan), efisiensi rata-rata ${fmtComma(combinedMetrics.efficiencyAvgSec, 2)} detik, dan error rate ${fmtComma(combinedMetrics.errorRatePct, 2)}%.`
      : '';

  const issueParagraph =
    totalIssueCount > 0 && topIssue
      ? `Secara keseluruhan tercatat ${totalIssueCount} temuan masalah terstruktur, dengan prioritas utama pada "${topIssue.title}" [${topIssue.sourceStudyAlias} · Severity S${topIssue.severity}]. Perbaikan bertahap pada isu dengan keparahan tertinggi diharapkan meningkatkan efisiensi alur dan kepuasan pengguna.`
      : 'Tidak ditemukan temuan masalah terstruktur pada papan sintesis isu hingga laporan ini dibuat.';

  const conclusion =
    `Berdasarkan hasil evaluasi gabungan dari ${sources.length} studi terhadap ${totalParticipants} responden, diperoleh ${susClause}.${comparisonSentence}${metricsSentence}\n\n${issueParagraph}`;

  return { background, introduction, conclusion };
}

export function mergeReportBundles(
  bundles: MergeableReportBundle[],
  aliases: string[] = [],
  options: CombinedTableOptions = DEFAULT_COMBINED_TABLE_OPTIONS,
): MergedReportOutput {
  const warnings: string[] = [];
  const participantCodeMap: Record<string, string> = {};

  // 1. Build study aliases + consistent participant code map for merged views
  const resolvedAliases = bundles.map((b, idx) => {
    const candidate = (aliases[idx] ?? '').trim();
    return candidate || `S${idx + 1}`;
  });

  let runningSeq = 1;
  const sources: StudySourceDescriptor[] = [];

  for (let bi = 0; bi < bundles.length; bi++) {
    const b = bundles[bi];
    const alias = resolvedAliases[bi];
    const startSeq = runningSeq;

    // Collect every unique sessionId seen across profiles, tasks, and SUS (preserving profile order first)
    const seenSessions = new Map<string, string>();
    for (const p of b.tables.profiles) {
      if (!seenSessions.has(p.sessionId)) seenSessions.set(p.sessionId, p.participantCode);
    }
    for (const t of b.tables.tasks) {
      for (const q of t.quantitative) {
        if (!seenSessions.has(q.sessionId)) seenSessions.set(q.sessionId, q.participantCode);
      }
      for (const q of t.qualitative) {
        if (!seenSessions.has(q.sessionId)) seenSessions.set(q.sessionId, q.participantCode);
      }
    }
    for (const r of b.tables.sus.rawTable) {
      if (!seenSessions.has(r.sessionId)) seenSessions.set(r.sessionId, r.participantCode);
    }
    for (const c of b.tables.sus.calculationTable) {
      if (!seenSessions.has(c.sessionId)) seenSessions.set(c.sessionId, c.participantCode);
    }

    const mappedCodes: string[] = [];
    for (const [sessionId, origCode] of seenSessions.entries()) {
      const mergedCode =
        options.participantLabelMode === 'prefixed'
          ? `${alias}-${origCode}`
          : `R${runningSeq}`;
      participantCodeMap[`${b.study.id}::${sessionId}`] = mergedCode;
      mappedCodes.push(mergedCode);
      runningSeq += 1;
    }

    const endSeq = runningSeq - 1;
    const isAllSeparated =
      options.preset === 'separated_by_study' ||
      (options.quantitative === 'separated' &&
        options.qualitative === 'separated' &&
        options.sus === 'separated');
    const origCodes = Array.from(seenSessions.values());
    const rangeLabel =
      seenSessions.size === 0
        ? '0'
        : isAllSeparated
          ? `${seenSessions.size} (${origCodes[0]}-${origCodes[origCodes.length - 1]})`
          : options.participantLabelMode === 'prefixed'
            ? `${seenSessions.size} (${mappedCodes[0]}..${mappedCodes[mappedCodes.length - 1]})`
            : `${seenSessions.size} (R${startSeq}-R${endSeq})`;

    sources.push({
      studyId: b.study.id,
      alias,
      title: b.study.title,
      baseUrl: b.study.baseUrl,
      targetType: b.study.targetType ?? 'web',
      participantCount: b.tables.profiles.length,
      taskCount: b.tables.tasks.length,
      avgSusScore: b.tables.sus.avgSusScore,
      participantRangeLabel: rangeLabel,
    });
  }

  const getMergedCode = (studyId: string, alias: string, sessionId: string, origCode: string) =>
    participantCodeMap[`${studyId}::${sessionId}`] ??
    (options.participantLabelMode === 'prefixed' ? `${alias}-${origCode}` : origCode);

  // Detect differing task counts when aligning in parallel
  const taskCounts = bundles.map((b) => b.tables.tasks.length);
  const hasDifferingTaskCounts = new Set(taskCounts).size > 1;
  if (
    bundles.length >= 2 &&
    hasDifferingTaskCounts &&
    (options.scenarios === 'merged' ||
      options.quantitative === 'merged' ||
      options.qualitative === 'merged') &&
    options.taskAlignment === 'parallel'
  ) {
    warnings.push(
      `Jumlah task antar studi berbeda (${taskCounts.join(' vs ')}): task tambahan hanya berisi data dari studi yang memilikinya.`,
    );
  }

  // 2. Union profile field labels (case-sensitive trim, matching combined-report.ts)
  const unionProfileLabels: string[] = [];
  const seenProfileLabels = new Set<string>();
  for (const b of bundles) {
    for (const f of b.study.profileFields) {
      const label = f.label.trim();
      if (label && !seenProfileLabels.has(label)) {
        seenProfileLabels.add(label);
        unionProfileLabels.push(label);
      }
    }
  }

  // 3. Per-study slices (used for separated views & comparison table)
  const perStudy: PerStudyMergedSlice[] = bundles.map((b, bi) => {
    const descriptor = sources[bi];
    const alias = descriptor.alias;
    const rawScenarios = normalizeScenarioList(b);
    const scenarios: MergedScenarioRow[] = rawScenarios.map((sc) => ({
      ...sc,
      sourceStudyAlias: alias,
      sourceStudyTitle: b.study.title,
      displayNo: `Task ${sc.orderIndex}`,
    }));

    const tasks: MergedTaskGroup[] = b.tables.tasks.map((t) => {
      const quantRows: MergedQuantitativeRow[] = t.quantitative.map((q) => ({
        ...q,
        sourceStudyAlias: alias,
        sourceStudyId: b.study.id,
        originalParticipantCode: q.participantCode,
      }));
      const qualRows: MergedQualitativeRow[] = t.qualitative.map((q) => ({
        ...q,
        sourceStudyAlias: alias,
        sourceStudyId: b.study.id,
        originalParticipantCode: q.participantCode,
      }));
      return {
        key: `${b.study.id}::${t.missionId}`,
        orderIndex: t.orderIndex,
        displayLabel: `Task ${t.orderIndex} - ${alias}`,
        title: t.title,
        sourceStudyAlias: alias,
        sourceStudyTitle: b.study.title,
        quantitative: quantRows,
        summary: computeTaskSummary(quantRows),
        qualitative: qualRows,
      };
    });

    const issues: MergedIssueRow[] = (b.tables.issues ?? [])
      .map((iss) => ({
        ...iss,
        sourceStudyAlias: alias,
        sourceStudyTitle: b.study.title,
      }))
      .sort((a, z) => z.severity - a.severity || z.evidenceCount - a.evidenceCount);

    const susRawMap = new Map(b.tables.sus.rawTable.map((r) => [r.sessionId, r]));
    const susCalcFiltered = b.tables.sus.calculationTable.filter((c) => {
      const raw = susRawMap.get(c.sessionId);
      return raw ? isValidSusAnswers(raw.answers) : c.convertedScores.length === 10;
    });
    const validSessionIds = new Set(susCalcFiltered.map((c) => c.sessionId));
    const susRawFiltered = b.tables.sus.rawTable.filter(
      (r) => validSessionIds.has(r.sessionId) && isValidSusAnswers(r.answers),
    );
    const sus = buildSusBlock(
      susRawFiltered.map((r) => ({
        sourceStudyAlias: alias,
        sourceStudyId: b.study.id,
        sessionId: r.sessionId,
        participantCode: r.participantCode,
        originalParticipantCode: r.participantCode,
        answers: [...r.answers],
      })),
      susCalcFiltered.map((c) => ({
        sourceStudyAlias: alias,
        sourceStudyId: b.study.id,
        sessionId: c.sessionId,
        participantCode: c.participantCode,
        originalParticipantCode: c.participantCode,
        convertedScores: [...c.convertedScores],
        rawSum: c.rawSum,
        totalScore: c.totalScore,
        grade: c.grade,
        adjective: c.adjective,
        acceptability: c.acceptability,
      })),
    );

    const profileLabels: string[] = [];
    const localSeen = new Set<string>();
    for (const f of b.study.profileFields) {
      const lbl = f.label.trim();
      if (lbl && !localSeen.has(lbl)) {
        localSeen.add(lbl);
        profileLabels.push(lbl);
      }
    }

    const profiles: MergedProfileRow[] = b.tables.profiles.map((p) => {
      const valuesByLabel: Record<string, string> = {};
      for (const f of b.study.profileFields) {
        const lbl = f.label.trim();
        if (lbl) valuesByLabel[lbl] = p.profile[f.id] ?? '';
      }
      return {
        sourceStudyAlias: alias,
        sourceStudyId: b.study.id,
        sessionId: p.sessionId,
        participantCode: p.participantCode,
        originalParticipantCode: p.participantCode,
        participantName: p.participantName,
        viewportBucket: p.viewportBucket,
        status: p.status,
        valuesByLabel,
      };
    });

    const metrics = buildMetricsFromGroups(tasks);

    return {
      descriptor,
      scenarios,
      tasks,
      issues,
      sus,
      profileLabels,
      profiles,
      metrics,
    };
  });

  // 4. Merged Scenarios
  const effectiveParallel = options.taskAlignment === 'parallel' && !hasDifferingTaskCounts;
  let scenariosMerged: MergedScenarioRow[] = [];
  if (effectiveParallel && bundles.length > 0) {
    const orderSet = new Set<number>();
    for (const slice of perStudy) {
      for (const sc of slice.scenarios) orderSet.add(sc.orderIndex);
    }
    const sortedOrders = Array.from(orderSet).sort((a, b) => a - b);
    scenariosMerged = sortedOrders.map((orderIndex) => {
      const matches = perStudy
        .map((slice) => ({
          alias: slice.descriptor.alias,
          sc: slice.scenarios.find((s) => s.orderIndex === orderIndex),
        }))
        .filter((m): m is { alias: string; sc: MergedScenarioRow } => Boolean(m.sc));
      const base = matches[0].sc;
      const diffTitles = matches.filter((m, i) => i > 0 && m.sc.title !== base.title);
      const titleNote = diffTitles.map((m) => `(${m.alias}: ${m.sc.title})`).join(' ');
      return {
        ...base,
        sourceStudyAlias: matches.map((m) => m.alias).join('/'),
        sourceStudyTitle: matches.map((m) => m.sc.sourceStudyTitle).join(' / '),
        displayNo: `Task ${orderIndex}`,
        note: titleNote || undefined,
      };
    });
  } else {
    scenariosMerged = perStudy.flatMap((slice) =>
      slice.scenarios.map((sc) => ({
        ...sc,
        displayNo: `[${slice.descriptor.alias}] Task ${sc.orderIndex}`,
      })),
    );
  }

  // 5. Merged Tasks (Quantitative + Qualitative)
  let tasksMerged: MergedTaskGroup[] = [];
  if (options.taskAlignment === 'parallel') {
    const orderSet = new Set<number>();
    for (const b of bundles) {
      for (const t of b.tables.tasks) orderSet.add(t.orderIndex);
    }
    const sortedOrders = Array.from(orderSet).sort((a, b) => a - b);
    tasksMerged = sortedOrders.map((orderIndex) => {
      const matchingTasks: { studyId: string; alias: string; studyTitle: string; task: MergeableTaskData }[] = [];
      for (let bi = 0; bi < bundles.length; bi++) {
        const b = bundles[bi];
        const found = b.tables.tasks.find((t) => t.orderIndex === orderIndex);
        if (found) {
          matchingTasks.push({
            studyId: b.study.id,
            alias: resolvedAliases[bi],
            studyTitle: b.study.title,
            task: found,
          });
        }
      }
      const quantRows: MergedQuantitativeRow[] = matchingTasks.flatMap(({ studyId, alias, task }) =>
        task.quantitative.map((q) => ({
          ...q,
          sourceStudyAlias: alias,
          sourceStudyId: studyId,
          originalParticipantCode: q.participantCode,
          participantCode: getMergedCode(studyId, alias, q.sessionId, q.participantCode),
        })),
      );
      const qualRows: MergedQualitativeRow[] = matchingTasks.flatMap(({ studyId, alias, task }) =>
        task.qualitative.map((q) => ({
          ...q,
          sourceStudyAlias: alias,
          sourceStudyId: studyId,
          originalParticipantCode: q.participantCode,
          participantCode: getMergedCode(studyId, alias, q.sessionId, q.participantCode),
        })),
      );
      const aliasesJoined = matchingTasks.map((m) => m.alias).join(' & ');
      return {
        key: `parallel-${orderIndex}`,
        orderIndex,
        displayLabel: `Task ${orderIndex} (${aliasesJoined})`,
        title: matchingTasks[0]?.task.title ?? `Task ${orderIndex}`,
        sourceStudyAlias: null,
        sourceStudyTitle: null,
        quantitative: quantRows,
        summary: computeTaskSummary(quantRows),
        qualitative: qualRows,
      };
    });
  } else {
    tasksMerged = perStudy.flatMap((slice) =>
      slice.tasks.map((t) => ({
        ...t,
        key: `seq-${slice.descriptor.studyId}-${t.orderIndex}`,
        displayLabel: `[${slice.descriptor.alias}] Task ${t.orderIndex}`,
        quantitative: t.quantitative.map((q) => ({
          ...q,
          participantCode: getMergedCode(
            q.sourceStudyId,
            q.sourceStudyAlias,
            q.sessionId,
            q.originalParticipantCode,
          ),
        })),
        qualitative: t.qualitative.map((q) => ({
          ...q,
          participantCode: getMergedCode(
            q.sourceStudyId,
            q.sourceStudyAlias,
            q.sessionId,
            q.originalParticipantCode,
          ),
        })),
      })),
    );
  }

  // 6. Merged Issues (sorted severity DESC -> evidenceCount DESC, evidence codes translated)
  const issuesMerged: MergedIssueRow[] = perStudy
    .flatMap((slice) =>
      slice.issues.map((iss) => ({
        ...iss,
        evidence: iss.evidence.map((ev) => ({
          ...ev,
          participantCode: getMergedCode(
            slice.descriptor.studyId,
            slice.descriptor.alias,
            ev.sessionId,
            ev.participantCode,
          ),
        })),
      })),
    )
    .sort((a, b) => b.severity - a.severity || b.evidenceCount - a.evidenceCount);

  // 7. Merged SUS (complete 10-item valid rows only)
  const susMerged = buildSusBlock(
    perStudy.flatMap((slice) =>
      slice.sus.rawTable.map((r) => ({
        ...r,
        participantCode: getMergedCode(
          r.sourceStudyId,
          r.sourceStudyAlias,
          r.sessionId,
          r.originalParticipantCode,
        ),
      })),
    ),
    perStudy.flatMap((slice) =>
      slice.sus.calculationTable.map((c) => ({
        ...c,
        participantCode: getMergedCode(
          c.sourceStudyId,
          c.sourceStudyAlias,
          c.sessionId,
          c.originalParticipantCode,
        ),
      })),
    ),
  );

  // 8. Merged Profiles (union columns)
  const profilesMerged: MergedProfileRow[] = perStudy.flatMap((slice) =>
    slice.profiles.map((p) => ({
      ...p,
      participantCode: getMergedCode(
        p.sourceStudyId,
        p.sourceStudyAlias,
        p.sessionId,
        p.originalParticipantCode,
      ),
    })),
  );

  // 9. Combined Metrics (always computed from ALL raw attempts across all studies)
  const allSequentialGroups: MergedTaskGroup[] = perStudy.flatMap((s) => s.tasks);
  const combinedMetrics = buildMetricsFromGroups(
    options.taskAlignment === 'parallel' ? tasksMerged : allSequentialGroups,
  );
  // Note: ensure efficiencyAvgSec / errorRatePct / learnabilityPct stay strictly consistent with active alignment.
  // When parallel and same taskCount, perTask shows combined Task 1, Task 2, Task 3.

  const totalParticipants = sources.reduce((acc, s) => acc + s.participantCount, 0);
  const totalCompleted = bundles.reduce((acc, b) => acc + b.analytics.completedCount, 0);

  const comparisonRows: StudyComparisonMetricRow[] = [
    ...perStudy.map((slice, bi) => ({
      alias: slice.descriptor.alias,
      title: slice.descriptor.title,
      participantCount: slice.descriptor.participantCount,
      completedCount: bundles[bi].analytics.completedCount,
      learnabilityPct: slice.metrics.learnabilityPct,
      unassistedLearnabilityPct: slice.metrics.unassistedLearnabilityPct,
      efficiencyAvgSec: slice.metrics.efficiencyAvgSec,
      errorRatePct: slice.metrics.errorRatePct,
      totalWrongClicks: slice.metrics.totalWrongClicks,
      totalOffPath: slice.metrics.totalOffPath,
      avgSusScore: slice.sus.avgSusScore,
      susGrade: slice.sus.interpretation?.grade ?? '-',
      susAcceptability: slice.sus.interpretation?.acceptability ?? '-',
      susAdjective: slice.sus.interpretation?.adjective ?? '-',
      issueCount: slice.issues.length,
    })),
    {
      alias: 'Gabungan',
      title: `Gabungan (${sources.length} studi)`,
      participantCount: totalParticipants,
      completedCount: totalCompleted,
      learnabilityPct: combinedMetrics.learnabilityPct,
      unassistedLearnabilityPct: combinedMetrics.unassistedLearnabilityPct,
      efficiencyAvgSec: combinedMetrics.efficiencyAvgSec,
      errorRatePct: combinedMetrics.errorRatePct,
      totalWrongClicks: combinedMetrics.totalWrongClicks,
      totalOffPath: combinedMetrics.totalOffPath,
      avgSusScore: susMerged.avgSusScore,
      susGrade: susMerged.interpretation?.grade ?? '-',
      susAcceptability: susMerged.interpretation?.acceptability ?? '-',
      susAdjective: susMerged.interpretation?.adjective ?? '-',
      issueCount: issuesMerged.length,
      isCombined: true,
    },
  ];

  // Check if any study has no SUS data
  const noSusStudies = perStudy.filter((s) => s.sus.calculationTable.length === 0);
  if (noSusStudies.length > 0 && bundles.length >= 2) {
    warnings.push(
      `Studi tanpa data SUS lengkap dikecualikan dari pembagi SUS: ${noSusStudies.map((s) => s.descriptor.alias).join(', ')}.`,
    );
  }

  const defaults = buildCombinedNarrativeDefaults({
    sources,
    options,
    totalParticipants,
    totalOpportunities: combinedMetrics.totalOpportunities,
    combinedMetrics,
    combinedSus: susMerged,
    perStudy,
    topIssue: issuesMerged[0],
    totalIssueCount: issuesMerged.length,
  });

  // Unused HintSource import guard (keep type check happy if unused)
  void ('' as unknown as HintSource);

  return {
    options,
    sources,
    warnings,
    totalParticipants,
    totalOpportunities: combinedMetrics.totalOpportunities,
    participantCodeMap,
    scenariosMerged,
    tasksMerged,
    issuesMerged,
    susMerged,
    unionProfileLabels,
    profilesMerged,
    combinedMetrics,
    perStudy,
    comparisonRows,
    defaults,
  };
}
