import ExcelJS from 'exceljs';
import {
  UTEST_ATTRIBUTION,
  getNielsenSeverityMeta,
  getSusInterpretation,
} from '@utest/shared';
import { formatOffsetClock } from './issue-synthesis.js';
import type { getStudyAnalyticsAndTables } from './report-tables.js';

export type ReportBundle = NonNullable<Awaited<ReturnType<typeof getStudyAnalyticsAndTables>>>;

export type CombinedCsvType = 'all' | 'summary' | 'profiles' | 'sus_raw' | 'sus_calc';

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

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsvRow(cols: unknown[]): string {
  return cols.map(csvCell).join(',');
}

export function buildCombinedReport(bundles: ReportBundle[]) {
  const studies = bundles.map((b) => ({
    studyId: b.study.id,
    shortCode: b.study.shortCode,
    title: b.study.title,
    baseUrl: b.study.baseUrl,
    taskCount: b.tables.tasks.length,
    totalSessions: b.analytics.totalSessions,
    completedCount: b.analytics.completedCount,
    completionRate: b.analytics.overallCompletionRate,
    avgTaskDurationSec: b.analytics.avgTaskDurationSec,
    susCount: b.tables.sus.calculationTable.length,
    avgSusScore: b.analytics.avgSusScore,
    susInterpretation: b.analytics.susInterpretation,
  }));

  const totalSessions = bundles.reduce((acc, b) => acc + b.analytics.totalSessions, 0);
  const completedCount = bundles.reduce((acc, b) => acc + b.analytics.completedCount, 0);
  const overallCompletionRate =
    totalSessions > 0 ? Math.round((completedCount / totalSessions) * 1000) / 10 : 0;

  const allSusScores = bundles.flatMap((b) =>
    b.tables.sus.calculationTable.map((c) => c.totalScore),
  );
  const susCount = allSusScores.length;
  const avgSusScore =
    susCount > 0
      ? Math.round((allSusScores.reduce((a, b) => a + b, 0) / susCount) * 10) / 10
      : null;
  const susInterpretation =
    avgSusScore !== null ? getSusInterpretation(avgSusScore) : null;

  const profileLabels: string[] = [];
  const seenLabels = new Set<string>();
  for (const b of bundles) {
    for (const f of b.study.profileFields) {
      const label = f.label.trim();
      if (label && !seenLabels.has(label)) {
        seenLabels.add(label);
        profileLabels.push(label);
      }
    }
  }

  const profiles = bundles.flatMap((b) =>
    b.tables.profiles.map((p) => {
      const profileByLabel: Record<string, string> = {};
      for (const f of b.study.profileFields) {
        const label = f.label.trim();
        if (label) {
          profileByLabel[label] = p.profile[f.id] ?? '';
        }
      }
      return {
        studyTitle: b.study.title,
        participantCode: p.participantCode,
        participantName: p.participantName,
        viewportBucket: p.viewportBucket,
        status: p.status,
        profileByLabel,
      };
    }),
  );

  const susRaw = bundles.flatMap((b) =>
    b.tables.sus.rawTable.map((r) => ({
      studyTitle: b.study.title,
      participantCode: r.participantCode,
      answers: r.answers,
    })),
  );

  const susCalc = bundles.flatMap((b) =>
    b.tables.sus.calculationTable.map((c) => ({
      studyTitle: b.study.title,
      participantCode: c.participantCode,
      convertedScores: c.convertedScores,
      rawSum: c.rawSum,
      susScore: c.totalScore,
      grade: c.grade,
      acceptability: c.acceptability,
    })),
  );

  const quantitative = bundles.flatMap((b) =>
    b.tables.tasks.flatMap((t) =>
      t.quantitative.map((q) => ({
        studyTitle: b.study.title,
        taskLabel: `Task ${t.orderIndex} — ${t.title}`,
        ...q,
      })),
    ),
  );

  const qualitative = bundles.flatMap((b) =>
    b.tables.tasks.flatMap((t) =>
      t.qualitative.map((q) => ({
        studyTitle: b.study.title,
        taskLabel: `Task ${t.orderIndex} — ${t.title}`,
        ...q,
      })),
    ),
  );

  return {
    overall: {
      studyCount: bundles.length,
      totalSessions,
      completedCount,
      overallCompletionRate,
      susCount,
      avgSusScore,
      susInterpretation,
    },
    studies,
    profileLabels,
    profiles,
    susRaw,
    susCalc,
    quantitative,
    qualitative,
  };
}

export async function buildCombinedXlsxExport(bundles: ReportBundle[]): Promise<Buffer> {
  const report = buildCombinedReport(bundles);
  const wb = new ExcelJS.Workbook();
  wb.creator = UTEST_ATTRIBUTION.shortLabel;
  wb.created = new Date();

  // 1. Ringkasan Gabungan
  const summarySheet = wb.addWorksheet('Ringkasan Gabungan');
  summarySheet.addRow(['Platform Pengujian', UTEST_ATTRIBUTION.shortLabel]);
  summarySheet.addRow(['Jumlah Studi', report.overall.studyCount]);
  summarySheet.addRow(['Total Responden', report.overall.totalSessions]);
  summarySheet.addRow(['Selesai Penuh', report.overall.completedCount]);
  summarySheet.addRow(['Completion Rate (%)', report.overall.overallCompletionRate]);
  summarySheet.addRow(['Responden SUS', report.overall.susCount]);
  summarySheet.addRow(['Rata-rata SUS Gabungan', report.overall.avgSusScore ?? '—']);
  summarySheet.addRow(['Grade', report.overall.susInterpretation?.grade ?? '—']);
  summarySheet.addRow(['Acceptability', report.overall.susInterpretation?.acceptability ?? '—']);
  summarySheet.addRow([
    'Adjective Rating',
    report.overall.susInterpretation?.adjective ?? '—',
  ]);
  summarySheet.addRow([]);

  const summaryHeader = summarySheet.addRow([
    'Studi',
    'URL Target',
    'Jumlah Task',
    'Total Responden',
    'Selesai',
    'Completion Rate (%)',
    'Responden SUS',
    'Rata-rata SUS',
    'Grade',
    'Kategori',
  ]);
  styleHeaderRow(summaryHeader);
  for (const s of report.studies) {
    summarySheet.addRow([
      s.title,
      s.baseUrl,
      s.taskCount,
      s.totalSessions,
      s.completedCount,
      s.completionRate,
      s.susCount,
      s.avgSusScore ?? '—',
      s.susInterpretation?.grade ?? '—',
      s.susInterpretation?.acceptability ?? '—',
    ]);
  }
  autoFitColumns(summarySheet);

  // 2. Profil Gabungan
  const profSheet = wb.addWorksheet('Profil Gabungan');
  const profHeader = profSheet.addRow([
    'Studi',
    'Responden',
    'Nama',
    'Perangkat',
    ...report.profileLabels,
    'Status',
  ]);
  styleHeaderRow(profHeader);
  for (const p of report.profiles) {
    profSheet.addRow([
      p.studyTitle,
      p.participantCode,
      p.participantName,
      p.viewportBucket,
      ...report.profileLabels.map((label) => p.profileByLabel[label] ?? ''),
      p.status,
    ]);
  }
  autoFitColumns(profSheet);

  // 3. Skor Mentah SUS
  const rawSheet = wb.addWorksheet('Skor Mentah SUS');
  const rawHeader = rawSheet.addRow([
    'Studi',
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
  for (const r of report.susRaw) {
    rawSheet.addRow([r.studyTitle, r.participantCode, ...r.answers]);
  }
  if (report.susRaw.length > 0) {
    const lastRow = 1 + report.susRaw.length;
    const cols = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
    const avgRow = rawSheet.addRow([
      'Rata-rata',
      '',
      ...cols.map((col) => ({ formula: `AVERAGE(${col}2:${col}${lastRow})` })),
    ]);
    avgRow.font = { bold: true };
  }
  autoFitColumns(rawSheet);

  // 4. Perhitungan SUS
  const calcSheet = wb.addWorksheet('Perhitungan SUS');
  const calcHeader = calcSheet.addRow([
    'Studi',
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
  report.susCalc.forEach((c, idx) => {
    const rowNum = idx + 2;
    calcSheet.addRow([
      c.studyTitle,
      c.participantCode,
      ...c.convertedScores,
      { formula: `SUM(C${rowNum}:L${rowNum})` },
      { formula: `M${rowNum}*2.5` },
      c.grade,
      c.acceptability,
    ]);
  });
  if (report.susCalc.length > 0) {
    const lastRow = 1 + report.susCalc.length;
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
      '',
      { formula: `AVERAGE(M2:M${lastRow})` },
      { formula: `AVERAGE(N2:N${lastRow})` },
      '',
      '',
    ]);
    avgRow.font = { bold: true };
  }
  autoFitColumns(calcSheet);

  // 5. Kuantitatif Task
  const quantSheet = wb.addWorksheet('Kuantitatif Task');
  const quantHeader = quantSheet.addRow([
    'Studi',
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
  for (const q of report.quantitative) {
    quantSheet.addRow([
      q.studyTitle,
      q.taskLabel,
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
  }
  if (report.quantitative.length > 0) {
    const lastDataRow = 1 + report.quantitative.length;
    const avgRow = quantSheet.addRow([
      'Rata-rata / Total',
      '',
      '',
      { formula: `AVERAGE(D2:D${lastDataRow})` },
      { formula: `AVERAGE(E2:E${lastDataRow})` },
      { formula: `SUM(F2:F${lastDataRow})` },
      { formula: `SUM(G2:G${lastDataRow})` },
      { formula: `SUM(H2:H${lastDataRow})` },
      { formula: `SUM(I2:I${lastDataRow})` },
      '',
      '',
      { formula: `AVERAGE(L2:L${lastDataRow})` },
    ]);
    avgRow.font = { bold: true };
  }
  autoFitColumns(quantSheet);

  // 6. Kualitatif & Task Issue
  const qualSheet = wb.addWorksheet('Kualitatif & Task Issue');
  const qualHeader = qualSheet.addRow([
    'Studi',
    'Task',
    'Responden',
    'Status',
    'Petunjuk',
    'SEQ',
    'Feedback Tags',
    'Feedback Responden',
    'Auto Flags',
    'Task Issue',
    'Catatan Peneliti',
  ]);
  styleHeaderRow(qualHeader);
  for (const q of report.qualitative) {
    qualSheet.addRow([
      q.studyTitle,
      q.taskLabel,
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
  autoFitColumns(qualSheet);

  // 7. Skenario Task
  const scenarioSheet = wb.addWorksheet('Skenario Task');
  const scenarioHeader = scenarioSheet.addRow([
    'Studi',
    'No',
    'Judul Task',
    'Konteks Awal',
    'Instruksi Tugas',
    'Tujuan Pengujian',
  ]);
  styleHeaderRow(scenarioHeader);
  for (const b of bundles) {
    for (const sc of b.tables.taskScenarios ?? []) {
      scenarioSheet.addRow([
        b.study.title,
        `Task ${sc.orderIndex}`,
        sc.title,
        sc.contextText,
        sc.instruction,
        sc.objectiveText,
      ]);
    }
  }
  autoFitColumns(scenarioSheet);

  // 8. Metrik Usability per Studi
  const metricsSheet = wb.addWorksheet('Metrik Usability');
  const metricsHeader = metricsSheet.addRow([
    'Studi',
    'Responden',
    'Learnability (%)',
    'Efficiency (dtk)',
    'Error Rate (%)',
    'Rata-rata SUS',
    'Grade',
    'Kategori',
  ]);
  styleHeaderRow(metricsHeader);
  for (const b of bundles) {
    const m = b.tables.usabilityMetrics;
    metricsSheet.addRow([
      b.study.title,
      b.tables.profiles.length,
      m.learnabilityPct,
      m.efficiencyAvgSec,
      m.errorRatePct,
      b.analytics.avgSusScore ?? '—',
      b.analytics.susInterpretation?.grade ?? '—',
      b.analytics.susInterpretation?.acceptability ?? '—',
    ]);
  }
  autoFitColumns(metricsSheet);

  // 9. Temuan Masalah
  const issuesSheet = wb.addWorksheet('Temuan Masalah');
  const issuesHeader = issuesSheet.addRow([
    'Studi',
    'Severity',
    'Judul Masalah',
    'Deskripsi',
    'Task',
    'Sumber Bukti',
  ]);
  styleHeaderRow(issuesHeader);
  for (const b of bundles) {
    for (const iss of b.tables.issues ?? []) {
      const sev = getNielsenSeverityMeta(iss.severity);
      const ev = iss.evidence
        .map((e) => `${e.participantCode} (${formatOffsetClock(e.offsetMs)})`)
        .join(', ');
      issuesSheet.addRow([
        b.study.title,
        `${sev.code} (${sev.shortLabel})`,
        iss.title,
        iss.description,
        iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
        ev || (iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : '-'),
      ]);
    }
  }
  autoFitColumns(issuesSheet);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildCombinedCsvExport(bundles: ReportBundle[], type: CombinedCsvType): string {
  const report = buildCombinedReport(bundles);
  const lines: string[] = [];

  const addSummary = () => {
    lines.push(
      toCsvRow([
        'Studi',
        'URL Target',
        'Jumlah Task',
        'Total Responden',
        'Selesai',
        'Completion Rate (%)',
        'Responden SUS',
        'Rata-rata SUS',
        'Grade',
        'Kategori',
      ]),
    );
    for (const s of report.studies) {
      lines.push(
        toCsvRow([
          s.title,
          s.baseUrl,
          s.taskCount,
          s.totalSessions,
          s.completedCount,
          s.completionRate,
          s.susCount,
          s.avgSusScore ?? '',
          s.susInterpretation?.grade ?? '',
          s.susInterpretation?.acceptability ?? '',
        ]),
      );
    }
    lines.push(
      toCsvRow([
        `Gabungan (${report.overall.studyCount} studi)`,
        '',
        '',
        report.overall.totalSessions,
        report.overall.completedCount,
        report.overall.overallCompletionRate,
        report.overall.susCount,
        report.overall.avgSusScore ?? '',
        report.overall.susInterpretation?.grade ?? '',
        report.overall.susInterpretation?.acceptability ?? '',
      ]),
    );
  };

  const addProfiles = () => {
    lines.push(
      toCsvRow([
        'Studi',
        'Responden',
        'Nama',
        'Perangkat',
        ...report.profileLabels,
        'Status',
      ]),
    );
    for (const p of report.profiles) {
      lines.push(
        toCsvRow([
          p.studyTitle,
          p.participantCode,
          p.participantName,
          p.viewportBucket,
          ...report.profileLabels.map((label) => p.profileByLabel[label] ?? ''),
          p.status,
        ]),
      );
    }
  };

  const addSusRaw = () => {
    lines.push(
      toCsvRow([
        'Studi',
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
      ]),
    );
    for (const r of report.susRaw) {
      lines.push(toCsvRow([r.studyTitle, r.participantCode, ...r.answers]));
    }
  };

  const addSusCalc = () => {
    lines.push(
      toCsvRow([
        'Studi',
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
      ]),
    );
    for (const c of report.susCalc) {
      lines.push(
        toCsvRow([
          c.studyTitle,
          c.participantCode,
          ...c.convertedScores,
          c.rawSum,
          c.susScore,
          c.grade,
          c.acceptability,
        ]),
      );
    }
  };

  if (type === 'summary') addSummary();
  else if (type === 'profiles') addProfiles();
  else if (type === 'sus_raw') addSusRaw();
  else if (type === 'sus_calc') addSusCalc();
  else {
    lines.push('=== RINGKASAN GABUNGAN ===');
    addSummary();
    lines.push('');
    lines.push('=== PROFIL GABUNGAN ===');
    addProfiles();
    lines.push('');
    lines.push('=== SKOR MENTAH SUS ===');
    addSusRaw();
    lines.push('');
    lines.push('=== PERHITUNGAN SUS ===');
    addSusCalc();
    lines.push('');
    lines.push('=== INFORMASI PLATFORM ===');
    lines.push(toCsvRow(['Platform Pengujian', UTEST_ATTRIBUTION.shortLabel]));
  }

  return '\uFEFF' + lines.join('\r\n');
}
