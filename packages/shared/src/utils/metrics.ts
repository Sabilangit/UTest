import type {
  MissionResultStatus,
  MissionSuccessType,
  StudyTargetType,
  UsabilityMetricTaskInput,
  UsabilityMetricsSummary,
} from '../types/index.js';
import { UTEST_ATTRIBUTION } from '../constants/index.js';
import { getSusInterpretation } from './sus.js';

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function hasAttemptError(row: {
  status: MissionResultStatus;
  wrongClickCount: number;
  offPathCount: number;
  rageClickCount: number;
  deadClickCount: number;
}): boolean {
  return (
    row.status === 'give_up' ||
    row.status === 'drop_off' ||
    row.wrongClickCount > 0 ||
    row.offPathCount > 0 ||
    row.rageClickCount > 0 ||
    row.deadClickCount >= 2
  );
}

export function formatMissionObjective(input: {
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  checkpointCount?: number;
}): string {
  const start = input.startUrl?.trim() || '/';
  const val = input.successValue?.trim() || '';
  const cpSuffix =
    input.checkpointCount && input.checkpointCount > 0
      ? ` (${input.checkpointCount} checkpoint wajib).`
      : '.';

  switch (input.successType) {
    case 'url_exact':
      return `Menguji alur navigasi dari ${start} hingga mencapai halaman tepat "${val || start}"${cpSuffix}`;
    case 'url_contains':
      return `Menguji alur navigasi dari ${start} hingga URL memuat "${val || start}"${cpSuffix}`;
    case 'url_regex':
      return `Menguji alur navigasi dari ${start} hingga URL cocok dengan pola "${val}"${cpSuffix}`;
    case 'element_click':
      return `Menguji kemudahan menemukan dan menekan elemen target (${val || 'elemen tujuan'}) dari ${start}${cpSuffix}`;
    case 'element_visible':
      return `Menguji keberhasilan alur dari ${start} hingga elemen "${val || 'indikator sukses'}" muncul${cpSuffix}`;
    case 'text_visible':
      return `Menguji keberhasilan alur dari ${start} hingga teks "${val || 'konfirmasi'}" tampil${cpSuffix}`;
    case 'click_text':
      return `Menguji kemudahan menemukan dan menekan tombol/tautan "${val || 'target'}"${cpSuffix}`;
    case 'screen_reached':
      return `Menguji alur navigasi prototipe hingga layar "${val || 'layar tujuan'}" tercapai${cpSuffix}`;
    case 'hotspot_click':
      return `Menguji ketepatan interaksi pada area hotspot target "${val || 'hotspot tujuan'}"${cpSuffix}`;
    case 'manual':
    default:
      return `Menguji kejelasan dan kemudahan penyelesaian tugas secara mandiri sesuai instruksi${cpSuffix}`;
  }
}

export function computeUsabilityMetrics(
  tasks: UsabilityMetricTaskInput[],
): UsabilityMetricsSummary {
  const perTask = tasks.map((t) => {
    const successCount = t.unassistedSuccessCount + t.assistedSuccessCount;
    const failureCount = t.giveUpCount + t.dropOffCount;
    const successRatePct =
      t.totalAttempts > 0 ? round2((successCount / t.totalAttempts) * 100) : 0;
    const errorRatePct =
      t.totalAttempts > 0 ? round2((t.errorAttemptCount / t.totalAttempts) * 100) : 0;
    return {
      orderIndex: t.orderIndex,
      title: t.title,
      totalAttempts: t.totalAttempts,
      successCount,
      unassistedSuccessCount: t.unassistedSuccessCount,
      assistedSuccessCount: t.assistedSuccessCount,
      successRatePct,
      avgDurationSec: round2(t.avgDurationSec),
      errorAttemptCount: t.errorAttemptCount,
      errorRatePct,
      failureCount,
      wrongClickTotal: t.wrongClickTotal,
      offPathTotal: t.offPathTotal,
      rageClickTotal: t.rageClickTotal,
      deadClickTotal: t.deadClickTotal,
    };
  });

  const totalOpportunities = perTask.reduce((sum, t) => sum + t.totalAttempts, 0);
  const totalSuccesses = perTask.reduce((sum, t) => sum + t.successCount, 0);
  const totalUnassistedSuccesses = perTask.reduce(
    (sum, t) => sum + t.unassistedSuccessCount,
    0,
  );
  const totalAssistedSuccesses = perTask.reduce((sum, t) => sum + t.assistedSuccessCount, 0);
  const totalErrorAttempts = perTask.reduce((sum, t) => sum + t.errorAttemptCount, 0);
  const totalFailures = perTask.reduce((sum, t) => sum + t.failureCount, 0);
  const totalWrongClicks = perTask.reduce((sum, t) => sum + t.wrongClickTotal, 0);
  const totalOffPath = perTask.reduce((sum, t) => sum + t.offPathTotal, 0);
  const totalRageClicks = perTask.reduce((sum, t) => sum + t.rageClickTotal, 0);
  const totalDeadClicks = perTask.reduce((sum, t) => sum + t.deadClickTotal, 0);

  const attemptedTasks = perTask.filter((t) => t.totalAttempts > 0);
  const efficiencySumOfTaskAvgsSec = round2(
    attemptedTasks.reduce((sum, t) => sum + t.avgDurationSec, 0),
  );
  const efficiencyAvgSec =
    attemptedTasks.length > 0
      ? round2(efficiencySumOfTaskAvgsSec / attemptedTasks.length)
      : 0;

  return {
    taskCount: perTask.length,
    totalOpportunities,
    totalSuccesses,
    totalUnassistedSuccesses,
    totalAssistedSuccesses,
    learnabilityPct:
      totalOpportunities > 0 ? round2((totalSuccesses / totalOpportunities) * 100) : 0,
    unassistedLearnabilityPct:
      totalOpportunities > 0
        ? round2((totalUnassistedSuccesses / totalOpportunities) * 100)
        : 0,
    efficiencyAvgSec,
    efficiencySumOfTaskAvgsSec,
    attemptedTaskCount: attemptedTasks.length,
    totalErrorAttempts,
    errorRatePct:
      totalOpportunities > 0 ? round2((totalErrorAttempts / totalOpportunities) * 100) : 0,
    totalFailures,
    totalWrongClicks,
    totalOffPath,
    totalRageClicks,
    totalDeadClicks,
    perTask,
  };
}

export function buildAcademicDefaultSections(input: {
  studyTitle: string;
  studyDescription?: string;
  targetType?: StudyTargetType;
  taskCount: number;
  participantCount: number;
  metrics?: UsabilityMetricsSummary;
  avgSusScore: number | null;
  issueCount: number;
  topIssueTitle?: string;
}): { background: string; introduction: string; conclusion: string } {
  const objectLabel = input.targetType === 'prototype' ? 'prototipe' : 'aplikasi web';
  const descClause = input.studyDescription?.trim()
    ? ` ${input.studyDescription.trim().replace(/\.$/, '')}.`
    : '';

  const background =
    `Laporan ini menyajikan hasil evaluasi UI/UX dari ${objectLabel} "${input.studyTitle}" menggunakan metode Usability Testing berbasis tugas dan instrumen System Usability Scale (SUS).${descClause} ${UTEST_ATTRIBUTION.narrativeClause} untuk mengukur tingkat kemudahan penggunaan (usability) dan kepuasan pengguna (user satisfaction) terhadap desain antarmuka serta alur interaksi yang berjalan.\n\n` +
    `Sebanyak ${input.taskCount} skenario tugas dirancang untuk memandu ${input.participantCount} responden selama pengujian, sehingga menghasilkan data kuantitatif (tingkat keberhasilan, waktu penyelesaian, jumlah klik, dan tingkat error) serta data kualitatif (skor kemudahan SEQ, tanggapan verbal, dan temuan masalah). Seluruh data dianalisis bersama skor akhir SUS untuk menentukan kategori kelayakan (Acceptable, Marginal, atau Not Acceptable) serta merumuskan prioritas perbaikan.`;

  const introduction =
    `Keberhasilan sebuah produk digital sangat bergantung pada kualitas pengalaman pengguna (User Experience/UX) dan kemudahan penggunaan (Usability) antarmukanya. Apabila pengguna kesulitan dalam memahami navigasi, menemukan fitur penting, atau menyelesaikan alur utama, maka efektivitas penggunaan produk akan menurun.\n\n` +
    `Oleh karena itu, evaluasi usability secara empiris pada "${input.studyTitle}" diperlukan untuk memetakan titik hambatan yang benar-benar dialami pengguna. Hasil evaluasi ini disusun sebagai dasar rekomendasi perbaikan iteratif yang didukung data kuantitatif dan bukti kualitatif dari sesi pengujian.`;

  const susSentence =
    input.avgSusScore !== null
      ? (() => {
          const score = Math.round(input.avgSusScore * 10) / 10;
          const interp = getSusInterpretation(score);
          return `rata-rata skor SUS sebesar ${score.toFixed(1).replace('.', ',')} (kategori "${interp.acceptability}", Grade ${interp.grade} — "${interp.adjective}")`;
        })()
      : 'skor SUS yang belum tersedia karena belum ada responden yang mengisi kuesioner akhir';

  const metricsSentence =
    input.metrics && input.metrics.totalOpportunities > 0
      ? ` Dari aspek learnability, tingkat keberhasilan penyelesaian tugas mencapai ${input.metrics.learnabilityPct.toFixed(2).replace('.', ',')}% (${input.metrics.totalSuccesses} dari ${input.metrics.totalOpportunities} percobaan), dengan rata-rata waktu penyelesaian (efficiency) ${input.metrics.efficiencyAvgSec.toFixed(2).replace('.', ',')} detik dan tingkat error (error rate) ${input.metrics.errorRatePct.toFixed(2).replace('.', ',')}%.`
      : '';

  const issueParagraph =
    input.issueCount > 0
      ? `Meskipun demikian, ditemukan ${input.issueCount} temuan masalah usability yang perlu ditindaklanjuti${input.topIssueTitle ? `, dengan prioritas utama pada "${input.topIssueTitle}"` : ''}. Perbaikan bertahap pada area tersebut diharapkan dapat meningkatkan efisiensi alur, menurunkan tingkat kesalahan, dan mendorong kepuasan pengguna ke tingkat yang lebih optimal.`
      : `Tidak ditemukan temuan masalah terstruktur pada papan sintesis isu hingga laporan ini dicetak. Pemantauan berkelanjutan tetap disarankan apabila terdapat perubahan fitur atau tambahan skenario pengujian baru.`;

  const conclusion =
    `Berdasarkan hasil evaluasi yang telah dilakukan menggunakan metode Usability Testing dan System Usability Scale (SUS) terhadap "${input.studyTitle}", diperoleh ${susSentence}.${metricsSentence}\n\n${issueParagraph}`;

  return { background, introduction, conclusion };
}
