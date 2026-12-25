import ExcelJS from 'exceljs';
import {
  UTEST_ATTRIBUTION,
  computeAdjustedWaldCI,
  computeDescriptiveStats,
  computeSusAdvancedStats,
  getNielsenSeverityMeta,
} from '@utest/shared';
import { formatOffsetClock } from './issue-synthesis.js';
import type { getStudyAnalyticsAndTables } from './report-tables.js';

type ReportBundle = NonNullable<Awaited<ReturnType<typeof getStudyAnalyticsAndTables>>>;

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF18181B' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 22;
}

function autoFitColumns(sheet: ExcelJS.Worksheet) {
  sheet.columns.forEach((col) => {
    let max = 12;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > max) max = Math.min(48, len + 3);
    });
    col.width = max;
  });
}

export async function buildXlsxExport(data: ReportBundle): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = UTEST_ATTRIBUTION.shortLabel;
  wb.created = new Date();

  // 1. Ringkasan & Narasi
  const summarySheet = wb.addWorksheet('Ringkasan & Narasi');
  summarySheet.addRow(['Studi', data.study.title]);
  summarySheet.addRow(['URL Target', data.study.baseUrl]);
  summarySheet.addRow(['Platform Pengujian', UTEST_ATTRIBUTION.shortLabel]);
  summarySheet.addRow(['Total Responden', data.analytics.totalSessions]);
  summarySheet.addRow(['Selesai Penuh', data.analytics.completedCount]);
  summarySheet.addRow(['Completion Rate (%)', data.analytics.overallCompletionRate]);
  summarySheet.addRow(['Rata-rata SUS', data.analytics.avgSusScore ?? '—']);
  summarySheet.addRow([
    'Interpretasi SUS',
    data.analytics.susInterpretation
      ? `${data.analytics.susInterpretation.acceptability} (Grade ${data.analytics.susInterpretation.grade} — ${data.analytics.susInterpretation.adjective})`
      : '—',
  ]);
  summarySheet.addRow(['Learnability (%)', data.tables.usabilityMetrics.learnabilityPct]);
  summarySheet.addRow(['Efficiency (dtk)', data.tables.usabilityMetrics.efficiencyAvgSec]);
  summarySheet.addRow(['Error Rate (%)', data.tables.usabilityMetrics.errorRatePct]);
  summarySheet.addRow([]);
  summarySheet.addRow(['Ringkasan Narasi Otomatis']);
  const narRow = summarySheet.addRow([data.tables.narrativeSummary]);
  narRow.alignment = { wrapText: true, vertical: 'top' };
  summarySheet.getColumn(1).width = 24;
  summarySheet.getColumn(2).width = 68;

  // 1b. Skenario Task
  const scenarioSheet = wb.addWorksheet('Skenario Task');
  const scenarioHeader = scenarioSheet.addRow([
    'No',
    'Judul Task',
    'Konteks Awal',
    'Instruksi Tugas',
    'URL Mulai',
    'Kondisi Sukses',
    'Tujuan Pengujian',
  ]);
  styleHeaderRow(scenarioHeader);
  for (const sc of data.tables.taskScenarios) {
    scenarioSheet.addRow([
      `Task ${sc.orderIndex}`,
      sc.title,
      sc.contextText,
      sc.instruction,
      sc.startUrl,
      sc.successValue ? `${sc.successType}: ${sc.successValue}` : sc.successType,
      sc.objectiveText,
    ]);
  }
  autoFitColumns(scenarioSheet);

  // 1c. Metrik Usability
  const metricSheet = wb.addWorksheet('Metrik Usability');
  const metricHeader = metricSheet.addRow(['Metrik Usability', 'Hasil Data', 'Rincian']);
  styleHeaderRow(metricHeader);
  const m = data.tables.usabilityMetrics;
  metricSheet.addRow([
    'Learnability',
    `${m.learnabilityPct}%`,
    `${m.totalSuccesses} / ${m.totalOpportunities} percobaan berhasil`,
  ]);
  metricSheet.addRow([
    'Efficiency',
    `${m.efficiencyAvgSec} detik`,
    `Rata-rata waktu dari ${m.attemptedTaskCount} task`,
  ]);
  metricSheet.addRow([
    'Error Rate',
    `${m.errorRatePct}%`,
    `${m.totalErrorAttempts} / ${m.totalOpportunities} percobaan gagal atau error interaksi`,
  ]);
  metricSheet.addRow([
    'Satisfaction (SUS)',
    data.analytics.avgSusScore ?? '—',
    data.analytics.susInterpretation
      ? `${data.analytics.susInterpretation.acceptability} (Grade ${data.analytics.susInterpretation.grade} — ${data.analytics.susInterpretation.adjective})`
      : 'Belum tersedia',
  ]);
  metricSheet.addRow([]);
  const taskMetricHeader = metricSheet.addRow([
    'Task',
    'Percobaan',
    'Berhasil',
    'Success Rate (%)',
    'Rata-rata Waktu (dtk)',
    'Percobaan Error',
    'Error Rate (%)',
  ]);
  styleHeaderRow(taskMetricHeader);
  for (const tm of m.perTask) {
    metricSheet.addRow([
      `Task ${tm.orderIndex} — ${tm.title}`,
      tm.totalAttempts,
      tm.successCount,
      tm.successRatePct,
      tm.avgDurationSec,
      tm.errorAttemptCount,
      tm.errorRatePct,
    ]);
  }
  autoFitColumns(metricSheet);

  // 2. Profil Responden
  const profSheet = wb.addWorksheet('Profil Responden');
  const profHeader = profSheet.addRow([
    'Responden',
    'Nama',
    'Perangkat',
    ...data.study.profileFields.map((f) => f.label),
    'Status',
  ]);
  styleHeaderRow(profHeader);
  for (const p of data.tables.profiles) {
    profSheet.addRow([
      p.participantCode,
      p.participantName,
      p.viewportBucket,
      ...data.study.profileFields.map((f) => p.profile[f.id] ?? ''),
      p.status,
    ]);
  }
  autoFitColumns(profSheet);

  // 3. Kuantitatif Task
  const quantSheet = wb.addWorksheet('Kuantitatif Task');
  const quantHeader = quantSheet.addRow([
    'Task',
    'Responden',
    'Waktu (dtk)',
    'Klik',
    'Salah Klik',
    'Nyasar',
    'Rage Click',
    'Dead Click',
    'Sumber Petunjuk',
    'Status',
    'Success Rate (%)',
  ]);
  styleHeaderRow(quantHeader);
  let quantCount = 0;
  for (const t of data.tables.tasks) {
    for (const q of t.quantitative) {
      quantSheet.addRow([
        `Task ${t.orderIndex} — ${t.title}`,
        q.participantCode,
        q.durationSec,
        q.clickCount,
        q.wrongClickCount,
        q.offPathCount,
        q.rageClickCount,
        q.deadClickCount,
        q.hintSource,
        q.status,
        q.successRatePct,
      ]);
      quantCount++;
    }
  }
  if (quantCount > 0) {
    const lastDataRow = 1 + quantCount;
    const avgRow = quantSheet.addRow([
      'Rata-rata / Total',
      '',
      { formula: `AVERAGE(C2:C${lastDataRow})` },
      { formula: `AVERAGE(D2:D${lastDataRow})` },
      { formula: `SUM(E2:E${lastDataRow})` },
      { formula: `SUM(F2:F${lastDataRow})` },
      { formula: `SUM(G2:G${lastDataRow})` },
      { formula: `SUM(H2:H${lastDataRow})` },
      '',
      '',
      { formula: `AVERAGE(K2:K${lastDataRow})` },
    ]);
    avgRow.font = { bold: true };
    const medRow = quantSheet.addRow([
      'Median',
      '',
      { formula: `MEDIAN(C2:C${lastDataRow})` },
      { formula: `MEDIAN(D2:D${lastDataRow})` },
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    medRow.font = { italic: true };
    if (quantCount >= 2) {
      const sdRow = quantSheet.addRow([
        'Standar Deviasi (SD)',
        '',
        { formula: `STDEV.S(C2:C${lastDataRow})` },
        { formula: `STDEV.S(D2:D${lastDataRow})` },
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ]);
      sdRow.font = { italic: true };
    }
  }
  autoFitColumns(quantSheet);

  // 4. Kualitatif & Task Issue
  const qualSheet = wb.addWorksheet('Kualitatif & Task Issue');
  const qualHeader = qualSheet.addRow([
    'Task',
    'Responden',
    'Status',
    'Petunjuk',
    'SEQ',
    'Tag Feedback',
    'Feedback Responden',
    'Auto Flags',
    'Task Issue',
    'Catatan Peneliti',
  ]);
  styleHeaderRow(qualHeader);
  for (const t of data.tables.tasks) {
    for (const q of t.qualitative) {
      qualSheet.addRow([
        `Task ${t.orderIndex} — ${t.title}`,
        q.participantCode,
        q.status,
        q.hintSource,
        q.seqScore ?? '',
        (q.feedbackTags ?? []).join(', '),
        q.feedbackText,
        q.autoFlags.join('; '),
        q.usabilityIssue,
        q.researcherNote,
      ]);
    }
  }
  autoFitColumns(qualSheet);

  // 5. Skor Mentah SUS
  const rawSheet = wb.addWorksheet('Skor Mentah SUS');
  const rawHeader = rawSheet.addRow([
    'Responden',
    'Q1',
    'Q2',
    'Q3',
    'Q4',
    'Q5',
    'Q6',
    'Q7',
    'Q8',
    'Q9',
    'Q10',
  ]);
  styleHeaderRow(rawHeader);
  data.tables.sus.rawTable.forEach((r) => {
    rawSheet.addRow([r.participantCode, ...r.answers]);
  });
  if (data.tables.sus.rawTable.length > 0) {
    const lastRow = 1 + data.tables.sus.rawTable.length;
    const cols = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
    const avgRow = rawSheet.addRow([
      'Rata-rata',
      ...cols.map((col) => ({ formula: `AVERAGE(${col}2:${col}${lastRow})` })),
    ]);
    avgRow.font = { bold: true };
  }
  autoFitColumns(rawSheet);

  // 6. Perhitungan SUS
  const calcSheet = wb.addWorksheet('Perhitungan SUS');
  const calcHeader = calcSheet.addRow([
    'Responden',
    'C1',
    'C2',
    'C3',
    'C4',
    'C5',
    'C6',
    'C7',
    'C8',
    'C9',
    'C10',
    'Jumlah',
    'Skor SUS',
    'Grade',
    'Kategori',
  ]);
  styleHeaderRow(calcHeader);
  data.tables.sus.calculationTable.forEach((c, idx) => {
    const rowNum = idx + 2;
    calcSheet.addRow([
      c.participantCode,
      ...c.convertedScores,
      { formula: `SUM(B${rowNum}:K${rowNum})` },
      { formula: `L${rowNum}*2.5` },
      c.grade,
      c.acceptability,
    ]);
  });
  if (data.tables.sus.calculationTable.length > 0) {
    const lastRow = 1 + data.tables.sus.calculationTable.length;
    const avgRow = calcSheet.addRow([
      'Rata-rata',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `AVERAGE(L2:L${lastRow})` },
      { formula: `AVERAGE(M2:M${lastRow})` },
      '',
      '',
    ]);
    avgRow.font = { bold: true };
    const medRow = calcSheet.addRow([
      'Median',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `MEDIAN(L2:L${lastRow})` },
      { formula: `MEDIAN(M2:M${lastRow})` },
      '',
      '',
    ]);
    medRow.font = { italic: true };
    if (data.tables.sus.calculationTable.length >= 2) {
      const sdRow = calcSheet.addRow([
        'Standar Deviasi (SD)',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        { formula: `STDEV.S(L2:L${lastRow})` },
        { formula: `STDEV.S(M2:M${lastRow})` },
        '',
        '',
      ]);
      sdRow.font = { italic: true };
    }
  }
  autoFitColumns(calcSheet);

  // 6b. Statistik & Reliabilitas (ISO 25062 + Sauro-Lewis + Cronbach Alpha)
  const statSheet = wb.addWorksheet('Statistik & Reliabilitas');
  const susAdv = computeSusAdvancedStats(
    data.tables.sus.calculationTable.map((c) => c.convertedScores),
    data.tables.sus.calculationTable.map((c) => c.totalScore),
  );
  const overallCI = computeAdjustedWaldCI(
    data.tables.usabilityMetrics.totalSuccesses,
    data.tables.usabilityMetrics.totalOpportunities,
  );
  const susCount = data.tables.sus.calculationTable.length;
  const susLastRow = 1 + susCount;

  const statHead = statSheet.addRow(['Indikator Statistik', 'Nilai', 'Catatan / Standar']);
  styleHeaderRow(statHead);
  statSheet.addRow([
    'Task Completion Rate (Overall)',
    `${overallCI.ratePct}%`,
    `Adjusted-Wald 95% CI: ${overallCI.lowPct}% – ${overallCI.highPct}% (${overallCI.successes}/${overallCI.trials})`,
  ]);
  statSheet.addRow([
    'SUS Mean (Formula)',
    susCount > 0 ? { formula: `AVERAGE('Perhitungan SUS'!M2:M${susLastRow})` } : '—',
    susAdv.cgs
      ? `Sauro-Lewis CGS Grade ${susAdv.cgs.grade} (~Persentil ke-${susAdv.cgs.approxPercentile})`
      : 'Belum ada responden SUS',
  ]);
  statSheet.addRow([
    'SUS Median (Formula)',
    susCount > 0 ? { formula: `MEDIAN('Perhitungan SUS'!M2:M${susLastRow})` } : '—',
    susCount > 0 ? `Min ${susAdv.descriptive.min} – Max ${susAdv.descriptive.max}` : '—',
  ]);
  statSheet.addRow([
    'SUS Standar Deviasi (Formula)',
    susCount >= 2 ? { formula: `STDEV.S('Perhitungan SUS'!M2:M${susLastRow})` } : '—',
    susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
      ? `Student-t 95% CI: ${susAdv.ci95ClampedLow} – ${susAdv.ci95ClampedHigh}`
      : 'Minimal 2 responden untuk SD & CI',
  ]);
  statSheet.addRow([
    'Selisih terhadap Benchmark Global (68)',
    susAdv.benchmark68Delta !== null
      ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${susAdv.benchmark68Delta}`
      : '—',
    susAdv.aboveBenchmark68 ? 'Di atas rata-rata global (68)' : 'Di bawah rata-rata global (68)',
  ]);
  statSheet.addRow([
    'Sub-Skala SUS: Usability (8 butir)',
    susAdv.usabilitySubscale ?? '—',
    'Lewis & Sauro (2009): Q1, Q2, Q3, Q5, Q6, Q7, Q8, Q9',
  ]);
  statSheet.addRow([
    'Sub-Skala SUS: Learnability (2 butir)',
    susAdv.learnabilitySubscale ?? '—',
    'Lewis & Sauro (2009): Q4 & Q10',
  ]);
  statSheet.addRow([
    'Reliabilitas SUS — Cronbach Alpha',
    susAdv.cronbachAlpha.alpha ?? '—',
    `${susAdv.cronbachAlpha.interpretation} — ${susAdv.cronbachAlpha.note}`,
  ]);

  statSheet.addRow([]);
  const taskStatHead = statSheet.addRow([
    'Task',
    'n',
    'Success Rate (%)',
    '95% CI (Adjusted-Wald)',
    'Mean Waktu (dtk)',
    'Median (dtk)',
    'Geometric Mean (dtk)',
    'SD (dtk)',
    'Min–Max (dtk)',
  ]);
  styleHeaderRow(taskStatHead);
  for (const t of data.tables.tasks) {
    const successes = t.quantitative.filter((q) => q.status === 'success').length;
    const ci = computeAdjustedWaldCI(successes, t.quantitative.length);
    const durations = t.quantitative
      .filter((q) => q.status === 'success' && q.durationSec > 0)
      .map((q) => q.durationSec);
    const fallbackDurations = t.quantitative.filter((q) => q.durationSec > 0).map((q) => q.durationSec);
    const dStat = computeDescriptiveStats(durations.length > 0 ? durations : fallbackDurations, 2);
    statSheet.addRow([
      `Task ${t.orderIndex} — ${t.title}`,
      t.quantitative.length,
      ci.ratePct,
      `${ci.lowPct}% – ${ci.highPct}%`,
      dStat.n > 0 ? dStat.mean : '—',
      dStat.n > 0 ? dStat.median : '—',
      dStat.geometricMean ?? '—',
      dStat.n >= 2 ? dStat.sd : '—',
      dStat.n > 0 ? `${dStat.min} – ${dStat.max}` : '—',
    ]);
  }
  autoFitColumns(statSheet);

  // 7. Sintesis Isu UX
  const issueSheet = wb.addWorksheet('Sintesis Isu UX');
  const issueHeader = issueSheet.addRow([
    'Severity',
    'Level',
    'Status',
    'Judul Isu',
    'Tag',
    'Task',
    'Akar Masalah / Deskripsi',
    'Rekomendasi',
    'Responden Terdampak',
    'Jumlah Bukti',
    'Bukti Timestamp Replay',
  ]);
  styleHeaderRow(issueHeader);
  for (const iss of data.tables.issues ?? []) {
    const meta = getNielsenSeverityMeta(iss.severity);
    const evidenceText = iss.evidence
      .map((ev) => `${ev.participantCode} (${formatOffsetClock(ev.offsetMs)}): ${ev.note}`)
      .join(' | ');
    const impacted =
      typeof iss.affectedRespondentCount === 'number' && typeof iss.totalRespondents === 'number' && iss.totalRespondents > 0
        ? `${iss.affectedRespondentCount}/${iss.totalRespondents} (${iss.affectedPct ?? 0}%)`
        : String(iss.affectedRespondentCount ?? 0);
    issueSheet.addRow([
      meta.code,
      meta.shortLabel,
      iss.status,
      iss.title,
      iss.tag,
      iss.missionOrderIndex ? `Task ${iss.missionOrderIndex} — ${iss.missionTitle}` : 'Umum',
      iss.description,
      iss.recommendation ?? '',
      impacted,
      iss.evidenceCount,
      evidenceText,
    ]);
  }
  autoFitColumns(issueSheet);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
