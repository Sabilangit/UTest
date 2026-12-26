import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  buildAcademicDefaultSections,
  buildExecutiveDigest,
  computeAdjustedWaldCI,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
  getNielsenSeverityMeta,
  getSusInterpretation,
  selectApaReferences,
  type TaskScenarioRow,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import {
  HeatmapVisualCard,
  SusItemDiagnosticChart,
  SusSubscaleBenchmarkCard,
  TaskDurationSeqChart,
  TaskSuccessStackedChart,
  type TaskChartDatum,
} from './ReportCharts.js';
import { formatMissionStatusText } from './StatusBadge.js';
import { SusRatingRuler } from './SusRatingRuler.js';
import type { AcademicPdfSections } from '../utils/academicPdf.js';
import {
  HINT_LABEL,
  fmtDec,
  formatOffsetMs,
  parseAcademicAuthors,
  type AcademicReportMeta,
  type PrintReportData,
  type ReportTaskVisual,
} from '../utils/academicReportMeta.js';

interface AcademicReportPreviewProps {
  data: PrintReportData;
  meta: AcademicReportMeta;
  metrics: UsabilityMetricsSummary;
  scenarios: TaskScenarioRow[];
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}

function susTint(score: number): string {
  if (score > 70) return 'bg-emerald-50 text-emerald-900';
  if (score >= 50) return 'bg-amber-50 text-amber-900';
  return 'bg-rose-50 text-rose-900';
}

export function AcademicReportPreview({
  data,
  meta,
  metrics,
  scenarios,
  sections,
  visuals = [],
}: AcademicReportPreviewProps) {
  const issues = data.issues ?? [];
  const defaults = buildAcademicDefaultSections({
    studyTitle: data.study.title,
    studyDescription: data.study.description,
    targetType: data.study.targetType,
    taskCount: data.tasks.length,
    participantCount: data.profiles.length,
    metrics,
    avgSusScore: data.sus.avgSusScore,
    issueCount: issues.length,
    topIssueTitle: issues[0]?.title,
  });

  const authors = parseAcademicAuthors(meta.authorsText);
  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const titleLines = (
    meta.reportTitle ||
    `Evaluasi UI/UX ${data.study.title}\ndengan Usability Testing dan System Usability Scale (SUS)`
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let sectionCode = 65; // 'A'
  const nextLetter = () => String.fromCharCode(sectionCode++);
  const scenarioLetter = sections.scenarios && scenarios.length > 0 ? nextLetter() : '';
  const utLetter =
    sections.quantitative || sections.qualitative || sections.issues ? nextLetter() : '';
  const susLetter = sections.sus ? nextLetter() : '';
  const showCrossTabs = sections.crossTabs !== false && (data.crossTabs?.length ?? 0) > 0;
  const crossTabLetter = showCrossTabs ? nextLetter() : '';
  const showStats = meta.includeStatistics !== false;
  const statsLetter = showStats ? nextLetter() : '';
  const activeVisuals = meta.includeHeatmapThumbnails !== false ? visuals : [];
  const heatmapLetter = activeVisuals.length > 0 ? nextLetter() : '';

  const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
  const susDiagnostics = computeSusItemDiagnostics(susConverted);
  const susAdv = computeSusAdvancedStats(
    susConverted,
    data.sus.calculationTable.map((c) => c.totalScore),
  );
  const compCI = computeAdjustedWaldCI(metrics.totalSuccesses, metrics.totalOpportunities);
  const digest = buildExecutiveDigest({
    studyTitle: data.study.title,
    participantCount: data.profiles.length,
    metrics,
    tasks: data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: data.sus.avgSusScore,
    issues,
  });

  let tblNum = 0;
  const tblLabels: { label: string; id: string }[] = [];
  const registerTable = (label: string, id: string) => {
    tblNum += 1;
    const caption = `Tabel ${tblNum}. ${label}`;
    tblLabels.push({ label: caption, id });
    return caption;
  };

  const scenarioCaption =
    sections.scenarios && scenarios.length > 0 ? registerTable('Task Scenario', 'acad-tbl-scenario') : '';
  const quantCaptions = sections.quantitative
    ? data.tasks.map((t) => registerTable(`Data Kuantitatif Task ${t.orderIndex}`, `acad-tbl-q-${t.orderIndex}`))
    : [];
  const qualCaptions = sections.qualitative
    ? data.tasks.map((t) => registerTable(`Data Kualitatif Task ${t.orderIndex}`, `acad-tbl-qual-${t.orderIndex}`))
    : [];
  const issueCaption = sections.issues ? registerTable('Temuan Masalah', 'acad-tbl-issues') : '';
  const likertCaption = sections.sus ? registerTable('Skala Likert', 'acad-tbl-likert') : '';
  const susQCaption = sections.sus ? registerTable('Daftar Pertanyaan Kuesioner SUS', 'acad-tbl-sus-q') : '';
  const susRawCaption = sections.sus ? registerTable('Hasil Skor Responden', 'acad-tbl-sus-raw') : '';
  const susCalcCaption = sections.sus ? registerTable('Hasil Perhitungan SUS', 'acad-tbl-sus-calc') : '';
  const susGradeCaption = sections.sus
    ? registerTable('SUS Score Grade Scale (Bangor et al.)', 'acad-tbl-sus-grade')
    : '';
  const susDiagCaption =
    sections.sus && sections.susDiagnostics && data.sus.calculationTable.length > 0
      ? registerTable('Diagnostik per Butir SUS (Q1-Q10)', 'acad-tbl-sus-diag')
      : '';
  const customSurveyCaption =
    sections.customSurvey && (data.customSurvey?.length ?? 0) > 0
      ? registerTable('Ringkasan Pertanyaan Tambahan', 'acad-tbl-custom-survey')
      : '';
  const profileCaption =
    sections.profiles && data.profiles.length > 0
      ? registerTable('Profil Responden', 'acad-tbl-profiles')
      : '';
  const crossTabCaptions = showCrossTabs
    ? data.crossTabs!.map((grp) =>
        registerTable(
          `Perbandingan Metrik per Segmen (${grp.dimensionLabel})`,
          `acad-tbl-ct-${grp.dimensionId}`,
        ),
      )
    : [];
  const statsSummaryCaption = showStats
    ? registerTable(
        'Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Uji Reliabilitas',
        'acad-tbl-stats-summary',
      )
    : '';
  const statsTaskCaption =
    showStats && digest.taskStats.length > 0
      ? registerTable(
          'Statistik Sebaran Waktu & Interval Kepercayaan 95% per Task',
          'acad-tbl-stats-tasks',
        )
      : '';
  const summaryMetricCaption = registerTable('Hasil Perhitungan Metrik', 'acad-tbl-metrics');

  const avgRawPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (data.sus.rawTable.length === 0) return '0,0';
    const sum = data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return fmtDec(sum / data.sus.rawTable.length, 1);
  });

  const taskChartData: TaskChartDatum[] = data.tasks.map((t, idx) => {
    const stat = digest.taskStats[idx];
    const unassisted = t.quantitative.filter((q) => q.status === 'success' && !q.usedHint).length;
    const assisted = t.quantitative.filter((q) => q.status === 'success' && q.usedHint).length;
    const failed = Math.max(0, t.quantitative.length - unassisted - assisted);
    return {
      orderIndex: t.orderIndex,
      title: t.title,
      totalAttempts: t.quantitative.length,
      unassistedSuccess: unassisted,
      assistedSuccess: assisted,
      failedCount: failed,
      avgDurationSec: t.summary.avgDurationSec,
      medianDurationSec: stat?.durationStats.median,
      geometricMeanSec: stat?.durationStats.geometricMean ?? null,
      avgSeqScore: stat?.avgSeq ?? null,
    };
  });

  let figNum = 0;
  const figLabels: { label: string; id: string }[] = [];
  const registerFigure = (label: string, id: string) => {
    figNum += 1;
    const caption = `Gambar ${figNum}. ${label}`;
    figLabels.push({ label: caption, id });
    return caption;
  };

  const susRulerFigCap = sections.sus
    ? registerFigure('Rating scale SUS scores', 'acad-fig-sus')
    : '';
  const taskSuccessFigCap =
    showStats && taskChartData.length > 0
      ? registerFigure('Grafik Perbandingan Tingkat Keberhasilan per Task', 'acad-fig-task-success')
      : '';
  const taskDurationFigCap =
    showStats && taskChartData.length > 0
      ? registerFigure('Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task', 'acad-fig-task-dur')
      : '';
  const susDiagFigCap =
    showStats && sections.sus && sections.susDiagnostics && susConverted.length > 0
      ? registerFigure('Profil Kontribusi Rata-rata per Butir SUS (Q1–Q10)', 'acad-fig-sus-diag')
      : '';
  const heatmapFigCaps = activeVisuals.map((v) =>
    registerFigure(`Heatmap Task ${v.orderIndex} — ${v.surfaceLabel}`, `acad-fig-hm-${v.missionId}`),
  );
  const apaRefs =
    meta.includeReferences !== false
      ? selectApaReferences({ includeSus: sections.sus, includeIssues: sections.issues })
      : [];

  const tocItems: { label: string; href: string; level: 0 | 1 | 2 | 3 }[] = [
    { label: 'DAFTAR ISI', href: '#acad-toc', level: 0 },
    { label: 'DAFTAR TABEL', href: '#acad-lot', level: 0 },
    ...(figLabels.length > 0 ? [{ label: 'DAFTAR GAMBAR', href: '#acad-lof', level: 0 as const }] : []),
    ...(sections.narrative
      ? [
          { label: 'LATAR BELAKANG', href: '#acad-bg', level: 0 as const },
          { label: 'PENDAHULUAN', href: '#acad-intro', level: 0 as const },
        ]
      : []),
    { label: 'PEMBAHASAN', href: '#acad-body', level: 0 },
    ...(scenarioLetter
      ? [{ label: `${scenarioLetter}. Task Scenario`, href: '#acad-scenarios', level: 1 as const }]
      : []),
    ...(utLetter
      ? [{ label: `${utLetter}. Usability Testing`, href: '#acad-ut', level: 1 as const }]
      : []),
    ...(sections.quantitative
      ? [
          { label: '1. Data Kuantitatif', href: '#acad-quant', level: 2 as const },
          { label: 'a. Learnability', href: '#acad-learn', level: 3 as const },
          { label: 'b. Efficiency', href: '#acad-eff', level: 3 as const },
          { label: 'c. Error', href: '#acad-err', level: 3 as const },
        ]
      : []),
    ...(sections.qualitative
      ? [{ label: '2. Data Kualitatif', href: '#acad-qual', level: 2 as const }]
      : []),
    ...(sections.issues
      ? [{ label: 'a. Temuan Masalah', href: '#acad-issues', level: 3 as const }]
      : []),
    ...(susLetter
      ? [{ label: `${susLetter}. System Usability Scale (SUS)`, href: '#acad-sus', level: 1 as const }]
      : []),
    ...(crossTabLetter
      ? [
          {
            label: `${crossTabLetter}. Perbandingan Segmen (Cross-Tab)`,
            href: '#acad-crosstabs',
            level: 1 as const,
          },
        ]
      : []),
    ...(statsLetter
      ? [
          {
            label: `${statsLetter}. Analisis Statistik Lanjutan & Reliabilitas (ISO 25062)`,
            href: '#acad-stats',
            level: 1 as const,
          },
        ]
      : []),
    ...(heatmapLetter
      ? [{ label: `${heatmapLetter}. Bukti Visual Heatmap & Pola Klik`, href: '#acad-heatmaps', level: 1 as const }]
      : []),
    ...(sections.narrative
      ? [{ label: 'PENUTUP', href: '#acad-close', level: 0 as const }]
      : []),
    ...(apaRefs.length > 0
      ? [{ label: 'DAFTAR PUSTAKA', href: '#acad-refs', level: 0 as const }]
      : []),
  ];
  const kampusPad =
    meta.marginPreset === 'kampus_4433'
      ? 'pl-14 pr-10 pt-14 pb-10 print:pl-12 print:pr-8 print:pt-10 print:pb-8'
      : 'px-10 py-10 print:px-4 print:py-4';

  const thCls = 'border border-zinc-900 px-2 py-1.5 font-bold bg-zinc-100 text-zinc-950 text-center';
  const tdCls = 'border border-zinc-900 px-2 py-1.5 text-zinc-900';

  return (
    <div className="utest-academic-doc space-y-6 print:space-y-0">
      {/* Page 1: Cover */}
      <section className="utest-academic-page utest-cover-page bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none px-10 py-14 print:px-6 print:py-8 min-h-[760px] flex flex-col justify-between text-center">
        <div className="space-y-2 pt-4">
          {titleLines.map((line, i) => (
            <h1 key={i} className="text-xl font-bold text-zinc-950 leading-snug">
              {line}
            </h1>
          ))}
        </div>

        <div className="my-8 flex flex-col items-center justify-center gap-6">
          {meta.logoDataUrl && (
            <img
              src={meta.logoDataUrl}
              alt="Logo sampul"
              className="max-h-40 max-w-40 object-contain"
            />
          )}

          {(meta.groupName.trim() || authors.length > 0) && (
            <div className="space-y-4 w-full max-w-sm">
              <div className="space-y-0.5">
                <p className="text-sm text-zinc-800">Disusun oleh:</p>
                {meta.groupName.trim() && (
                  <p className="text-base font-bold text-zinc-950">{meta.groupName.trim()}</p>
                )}
              </div>
              {authors.length > 0 && (
                <div className="space-y-2 pt-2 text-sm font-bold text-zinc-950">
                  {authors.map((a, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-4 text-left">
                      <span>{a.name}</span>
                      {a.id && <span className="tabular-nums shrink-0">({a.id})</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {meta.supervisorName.trim() && (
            <div className="pt-4 space-y-0.5">
              <p className="text-sm text-zinc-800">{meta.supervisorLabel.trim() || 'Dosen Pengampu:'}</p>
              <p className="text-sm font-bold text-zinc-950">{meta.supervisorName.trim()}</p>
            </div>
          )}
        </div>

        <div className="space-y-1 pb-4">
          {instLines.length > 0 ? (
            instLines.map((line, i) => (
              <p key={i} className="text-sm font-bold text-zinc-950 uppercase tracking-wide">
                {line}
              </p>
            ))
          ) : (
            <>
              <p className="text-sm font-bold text-zinc-950 uppercase">{data.study.title}</p>
              {data.study.targetType !== 'prototype' && (
                <p className="text-xs font-mono text-zinc-600">{data.study.baseUrl}</p>
              )}
              <p className="text-xs text-zinc-700">{meta.reportDate}</p>
            </>
          )}
        </div>
      </section>

      {/* Page 2: Daftar Isi */}
      <section
        id="acad-toc"
        className={`utest-academic-page utest-page-break bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none ${kampusPad} space-y-5`}
      >
        <h2 className="text-base font-bold text-center text-zinc-950 tracking-wide">DAFTAR ISI</h2>
        <div className="space-y-2 text-sm text-zinc-900">
          {tocItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="flex items-baseline hover:underline"
              style={{ paddingLeft: `${item.level * 18}px` }}
            >
              <span className={item.level === 0 ? 'font-bold' : ''}>{item.label}</span>
              <span className="utest-dot-leader" aria-hidden="true" />
              <span className="text-xs text-zinc-500 print:hidden">Lihat</span>
            </a>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500 text-center print:hidden">
          Nomor halaman Romawi/Arab disusun eksak saat mengunduh melalui <strong>Unduh PDF</strong>, dan struktur Heading 1–3 siap pakai pada ekspor <strong>Word (.docx)</strong>.
        </p>
      </section>

      {/* Page 3: Daftar Tabel */}
      <section
        id="acad-lot"
        className={`utest-academic-page utest-page-break bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none ${kampusPad} space-y-5`}
      >
        <h2 className="text-base font-bold text-center text-zinc-950 tracking-wide">
          DAFTAR TABEL
        </h2>
        <div className="space-y-2 text-sm text-zinc-900">
          {tblLabels.map((t) => (
            <a key={t.id} href={`#${t.id}`} className="flex items-baseline hover:underline">
              <span className="font-semibold">{t.label}</span>
              <span className="utest-dot-leader" aria-hidden="true" />
              <span className="text-xs text-zinc-500 print:hidden">Lihat</span>
            </a>
          ))}
        </div>
      </section>

      {/* Page 4: Daftar Gambar */}
      {figLabels.length > 0 && (
        <section
          id="acad-lof"
          className={`utest-academic-page utest-page-break bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none ${kampusPad} space-y-5`}
        >
          <h2 className="text-base font-bold text-center text-zinc-950 tracking-wide">
            DAFTAR GAMBAR
          </h2>
          <div className="space-y-2 text-sm text-zinc-900">
            {figLabels.map((fig) => (
              <a key={fig.id} href={`#${fig.id}`} className="flex items-baseline hover:underline">
                <span className="font-semibold">{fig.label}</span>
                <span className="utest-dot-leader" aria-hidden="true" />
                <span className="text-xs text-zinc-500 print:hidden">Lihat</span>
              </a>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500 text-center print:hidden">
            Halaman pengantar otomatis bernomor Romawi (i, ii, iii) dan isi bernomor Arab (1, 2, 3) pada file PDF.
          </p>
        </section>
      )}

      {/* Body Pages */}
      <div className={`utest-academic-page utest-page-break bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none ${kampusPad} space-y-7 text-[13.5px] leading-relaxed text-zinc-900`}>
        {sections.narrative && (
          <>
            <section id="acad-bg" className="space-y-3">
              <h2 className="text-base font-bold text-center text-zinc-950">LATAR BELAKANG</h2>
              {(meta.backgroundText.trim() || defaults.background)
                .split('\n\n')
                .map((para, idx) => (
                  <p key={idx} className="text-justify indent-8">
                    {para}
                  </p>
                ))}
            </section>

            <section id="acad-intro" className="space-y-3">
              <h2 className="text-base font-bold text-center text-zinc-950">PENDAHULUAN</h2>
              {(meta.introductionText.trim() || defaults.introduction)
                .split('\n\n')
                .map((para, idx) => (
                  <p key={idx} className="text-justify indent-8">
                    {para}
                  </p>
                ))}
            </section>
          </>
        )}

        <section id="acad-body" className={sections.narrative ? 'utest-page-break space-y-6' : 'space-y-6'}>
          <h2 className="text-base font-bold text-center text-zinc-950">PEMBAHASAN</h2>

          {/* A. Task Scenario */}
          {sections.scenarios && scenarios.length > 0 && (
            <div id="acad-scenarios" className="space-y-3">
              <h3 className="text-[15px] font-bold text-zinc-950">{scenarioLetter}. Task Scenario</h3>
              <p className="text-justify indent-8">
                Task Scenario berfungsi sebagai panduan dan kerangka kerja inti pelaksanaan{' '}
                <em>Usability Testing</em>. Skenario berikut merangkum konteks, instruksi, dan
                tujuan pengujian tiap tugas yang dikerjakan responden.
              </p>
              <div id="acad-tbl-scenario" className="space-y-2 overflow-x-auto">
                <table className="w-full text-xs border border-zinc-900 border-collapse">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-16`}>No.</th>
                      <th className={`${thCls} w-36`}>Judul Task</th>
                      <th className={thCls}>Deskripsi Detail Skenario</th>
                      <th className={`${thCls} w-52`}>Tujuan Pengujian Utama</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.map((sc) => (
                      <tr key={sc.missionId} className="align-top">
                        <td className={`${tdCls} font-bold whitespace-nowrap`}>
                          Task {sc.orderIndex}
                        </td>
                        <td className={`${tdCls} font-bold`}>{sc.title}</td>
                        <td className={tdCls}>
                          {sc.contextText?.trim() && (
                            <p className="mb-1">
                              <strong>Konteks:</strong> {sc.contextText.trim()}
                            </p>
                          )}
                          <p>{sc.instruction || '-'}</p>
                        </td>
                        <td className={tdCls}>{sc.objectiveText}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{scenarioCaption}</p>
              </div>
            </div>
          )}

          {/* B. Usability Testing */}
          {(sections.quantitative || sections.qualitative || sections.issues) && (
            <div id="acad-ut" className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-[15px] font-bold text-zinc-950">{utLetter}. Usability Testing</h3>
                <p className="text-justify indent-8">
                  <em>Usability Testing</em> digunakan untuk menilai kemudahan dan efektivitas
                  pengguna dalam berinteraksi dengan sistem melalui serangkaian tugas terukur.
                </p>
              </div>

              {/* 1. Data Kuantitatif */}
              {sections.quantitative && (
                <div id="acad-quant" className="space-y-5 pl-2">
                  <h4 className="text-sm font-bold text-zinc-950">1. Data Kuantitatif</h4>
                  {data.tasks.map((t, idx) => (
                    <div key={t.missionId} id={`acad-tbl-q-${t.orderIndex}`} className="space-y-2 overflow-x-auto">
                      <table className="w-full text-[11px] border border-zinc-900 border-collapse tabular-nums">
                        <thead>
                          <tr>
                            <th className={thCls}>Responden</th>
                            <th className={thCls}>Total Waktu (s)</th>
                            <th className={thCls}>Klik</th>
                            <th className={thCls}>Salah Klik</th>
                            <th className={thCls}>Nyasar</th>
                            <th className={thCls}>Rage / Dead</th>
                            <th className={thCls}>Petunjuk</th>
                            <th className={thCls}>Status</th>
                            <th className={thCls}>Success Rate (%)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {t.quantitative.length === 0 ? (
                            <tr>
                              <td colSpan={9} className={`${tdCls} text-center text-zinc-500`}>
                                Belum ada data percobaan.
                              </td>
                            </tr>
                          ) : (
                            t.quantitative.map((q) => (
                              <tr key={q.resultId}>
                                <td className={`${tdCls} font-semibold`}>{q.participantCode}</td>
                                <td className={`${tdCls} text-right`}>{fmtDec(q.durationSec, 2)}</td>
                                <td className={`${tdCls} text-right`}>{q.clickCount}</td>
                                <td className={`${tdCls} text-right`}>{q.wrongClickCount}</td>
                                <td className={`${tdCls} text-right`}>{q.offPathCount}</td>
                                <td className={`${tdCls} text-center`}>
                                  {q.rageClickCount} / {q.deadClickCount}
                                </td>
                                <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                <td className={`${tdCls} text-center`}>{q.successRatePct}%</td>
                              </tr>
                            ))
                          )}
                          {t.quantitative.length > 0 && (
                            <tr className="bg-zinc-100 font-bold">
                              <td className={tdCls}>Rata-rata / Total</td>
                              <td className={`${tdCls} text-right`}>
                                {fmtDec(t.summary.avgDurationSec, 2)}
                              </td>
                              <td className={`${tdCls} text-right`}>
                                {fmtDec(t.summary.avgClicks, 1)}
                              </td>
                              <td className={`${tdCls} text-right`}>{t.summary.wrongClickTotal}</td>
                              <td className={`${tdCls} text-right`}>{t.summary.offPathTotal}</td>
                              <td className={`${tdCls} text-center`}>
                                {t.summary.rageClickTotal} / {t.summary.deadClickTotal}
                              </td>
                              <td className={`${tdCls} text-center`}>-</td>
                              <td className={`${tdCls} text-center`}>-</td>
                              <td className={`${tdCls} text-center`}>{t.summary.successRatePct}%</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">
                        {quantCaptions[idx]}
                      </p>
                    </div>
                  ))}

                  {/* a. Learnability */}
                  <div id="acad-learn" className="space-y-2 pl-4 break-inside-avoid">
                    <h5 className="text-sm font-bold italic text-zinc-950">a. Learnability</h5>
                    <p className="text-justify">
                      Tujuan pengukuran <em>learnability</em> adalah menilai seberapa mudah pengguna
                      mempelajari dan menyelesaikan tugas melalui indikator{' '}
                      <em>task success rate</em>.
                    </p>
                    <p className="font-bold">Langkah 1: Jumlah total peluang keberhasilan</p>
                    <p className="tabular-nums">
                      Total kesempatan = {metrics.totalOpportunities} percobaan ({metrics.taskCount}{' '}
                      task).
                    </p>
                    <p className="font-bold">Langkah 2: Jumlah task yang berhasil</p>
                    <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                      {metrics.perTask.map((tm) => (
                        <li key={tm.orderIndex}>
                          Task {tm.orderIndex} ({tm.title}) berhasil diselesaikan{' '}
                          <strong>{tm.successCount}</strong> dari {tm.totalAttempts} percobaan (
                          {fmtDec(tm.successRatePct, 1)}%).
                        </li>
                      ))}
                    </ul>
                    <p className="font-bold">Langkah 3: Success Rate (Learnability Score)</p>
                    <p className="tabular-nums">
                      Success Rate (%) = {metrics.totalSuccesses} : {metrics.totalOpportunities} ×
                      100% = <strong>{fmtDec(metrics.learnabilityPct, 2)}%</strong> (murni tanpa
                      petunjuk: {fmtDec(metrics.unassistedLearnabilityPct, 2)}%).
                    </p>
                  </div>

                  {/* b. Efficiency */}
                  <div id="acad-eff" className="space-y-2 pl-4 break-inside-avoid">
                    <h5 className="text-sm font-bold italic text-zinc-950">b. Efficiency</h5>
                    <p className="text-justify">
                      <em>Efficiency</em> mengukur seberapa cepat pengguna menyelesaikan task
                      berdasarkan rata-rata waktu penyelesaian per tugas.
                    </p>
                    <p className="font-bold">Langkah 1: Tentukan total percobaan task</p>
                    <p className="tabular-nums">
                      Total percobaan = {metrics.totalOpportunities} percobaan.
                    </p>
                    <p className="font-bold">Langkah 2: Hitung rata-rata waktu per task</p>
                    <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                      {metrics.perTask.map((tm) => (
                        <li key={tm.orderIndex}>
                          Rata-rata Task {tm.orderIndex} = {fmtDec(tm.avgDurationSec, 2)} detik
                        </li>
                      ))}
                    </ul>
                    <p className="font-bold">Langkah 3: Hitung efficiency keseluruhan</p>
                    <p className="tabular-nums">
                      Efficiency (Time) = {fmtDec(metrics.efficiencySumOfTaskAvgsSec, 2)} :{' '}
                      {Math.max(1, metrics.attemptedTaskCount)} ={' '}
                      <strong>{fmtDec(metrics.efficiencyAvgSec, 2)} detik</strong>.
                    </p>
                  </div>

                  {/* c. Error */}
                  <div id="acad-err" className="space-y-2 pl-4 break-inside-avoid">
                    <h5 className="text-sm font-bold italic text-zinc-950">c. Error</h5>
                    <p className="text-justify">
                      Metrik <em>error</em> mengukur persentase percobaan yang mengalami kegagalan (
                      <em>give up</em> / <em>drop-off</em>) atau friksi interaksi (salah klik &gt; 0,
                      nyasar URL &gt; 0, <em>rage click</em> &gt; 0, atau <em>dead click</em> ≥ 2).
                    </p>
                    <p className="font-bold">Langkah 1: Hitung total peluang task</p>
                    <p className="tabular-nums">{metrics.totalOpportunities} percobaan task.</p>
                    <p className="font-bold">Langkah 2: Hitung percobaan dengan error</p>
                    <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                      {metrics.perTask.map((tm) => (
                        <li key={tm.orderIndex}>
                          Task {tm.orderIndex}: <strong>{tm.errorAttemptCount}</strong> percobaan
                          (gagal: {tm.failureCount}, salah klik: {tm.wrongClickTotal}, nyasar:{' '}
                          {tm.offPathTotal}, rage: {tm.rageClickTotal}, dead: {tm.deadClickTotal})
                        </li>
                      ))}
                    </ul>
                    <p className="font-bold">Langkah 3: Hitung error rate</p>
                    <p className="tabular-nums">
                      Error Rate = {metrics.totalErrorAttempts} : {metrics.totalOpportunities} ×
                      100% = <strong>{fmtDec(metrics.errorRatePct, 2)}%</strong>.
                    </p>
                  </div>
                </div>
              )}

              {/* 2. Data Kualitatif */}
              {sections.qualitative && (
                <div id="acad-qual" className="space-y-5 pl-2">
                  <h4 className="text-sm font-bold text-zinc-950">2. Data Kualitatif</h4>
                  {data.tasks.map((t, idx) => (
                    <div
                      key={`qual-${t.missionId}`}
                      id={`acad-tbl-qual-${t.orderIndex}`}
                      className="space-y-2 overflow-x-auto"
                    >
                      <table className="w-full text-[11px] border border-zinc-900 border-collapse">
                        <thead>
                          <tr>
                            <th className={thCls}>Responden</th>
                            <th className={thCls}>Status</th>
                            <th className={thCls}>Petunjuk</th>
                            <th className={thCls}>SEQ</th>
                            <th className={thCls}>Feedback Responden</th>
                            <th className={thCls}>Task Issue</th>
                            <th className={thCls}>Catatan Peneliti</th>
                          </tr>
                        </thead>
                        <tbody>
                          {t.qualitative.length === 0 ? (
                            <tr>
                              <td colSpan={7} className={`${tdCls} text-center text-zinc-500`}>
                                Belum ada data kualitatif.
                              </td>
                            </tr>
                          ) : (
                            t.qualitative.map((q) => (
                              <tr key={q.resultId} className="align-top">
                                <td className={`${tdCls} font-semibold tabular-nums whitespace-nowrap`}>
                                  {q.participantCode}
                                </td>
                                <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {q.seqScore !== null ? `${q.seqScore}/7` : '-'}
                                </td>
                                <td className={tdCls}>
                                  {q.feedbackTags && q.feedbackTags.length > 0 && (
                                    <div className="italic text-zinc-600 mb-0.5">
                                      [{q.feedbackTags.join(', ')}]
                                    </div>
                                  )}
                                  {q.feedbackText || (q.feedbackTags?.length ? '' : '-')}
                                </td>
                                <td className={tdCls}>
                                  {q.autoFlags.length > 0 && (
                                    <div className="text-zinc-700">{q.autoFlags.join('; ')}</div>
                                  )}
                                  {q.usabilityIssue && (
                                    <div className="font-bold text-zinc-950">{q.usabilityIssue}</div>
                                  )}
                                  {q.autoFlags.length === 0 && !q.usabilityIssue && '-'}
                                </td>
                                <td className={tdCls}>{q.researcherNote || '-'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">
                        {qualCaptions[idx]}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* a. Temuan Masalah */}
              {sections.issues && (
                <div id="acad-issues" className="space-y-3 pl-4">
                  <h5 className="text-sm font-bold italic text-zinc-950">a. Temuan Masalah</h5>
                  <p className="text-justify">
                    Berdasarkan hasil <em>usability testing</em>, berikut daftar kendala yang
                    ditemukan beserta tingkat keparahan (skala Nielsen S0–S4) dan sumber bukti sesi.
                  </p>
                  <div id="acad-tbl-issues" className="space-y-2 overflow-x-auto">
                    <table className="w-full text-xs border border-zinc-900 border-collapse">
                      <thead>
                        <tr>
                          <th className={`${thCls} w-12`}>No</th>
                          <th className={thCls}>Temuan Masalah</th>
                          <th className={`${thCls} w-28`}>Severity</th>
                          <th className={`${thCls} w-20`}>Task</th>
                          <th className={`${thCls} w-44`}>Sumber Bukti</th>
                        </tr>
                      </thead>
                      <tbody>
                        {issues.length === 0 ? (
                          <tr>
                            <td colSpan={5} className={`${tdCls} text-center text-zinc-500`}>
                              Belum ada isu terstruktur pada Sintesis Isu.
                            </td>
                          </tr>
                        ) : (
                          issues.map((iss, idx) => {
                            const metaSev = getNielsenSeverityMeta(iss.severity);
                            return (
                              <tr key={iss.id} className="align-top">
                                <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                                <td className={`${tdCls} font-semibold`}>{iss.title}</td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {metaSev.code} ({metaSev.shortLabel})
                                </td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                                </td>
                                <td className={`${tdCls} tabular-nums`}>
                                  {iss.evidence.length > 0
                                    ? iss.evidence
                                        .map((ev) => `${ev.participantCode} (${formatOffsetMs(ev.offsetMs)})`)
                                        .join(', ')
                                    : `Task ${iss.missionOrderIndex ?? '-'}`}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                    <p className="text-xs font-bold text-center text-zinc-950">{issueCaption}</p>
                  </div>
                  {issues.map((iss, idx) =>
                    iss.description.trim() ? (
                      <p key={iss.id} className="text-justify indent-8">
                        <strong>
                          Masalah {idx + 1} ({iss.title}):
                        </strong>{' '}
                        {iss.description.trim()}
                      </p>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          )}

          {/* C. System Usability Scale (SUS) */}
          {sections.sus && (
            <div id="acad-sus" className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-[15px] font-bold text-zinc-950">
                  {susLetter}. System Usability Scale (SUS)
                </h3>
                <p className="text-justify indent-8">
                  Kuesioner SUS terdiri dari 10 pernyataan yang dinilai menggunakan skala Likert 5
                  tingkatan (1 = Sangat Tidak Setuju, 2 = Tidak Setuju, 3 = Netral, 4 = Setuju, dan
                  5 = Sangat Setuju).
                </p>
              </div>

              <div id="acad-tbl-likert" className="space-y-2 max-w-md mx-auto">
                <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-14`}>No</th>
                      <th className={thCls}>Skala</th>
                      <th className={`${thCls} w-16`}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_LIKERT_SCALE.map((l) => (
                      <tr key={l.score}>
                        <td className={`${tdCls} text-center`}>{l.score}</td>
                        <td className={tdCls}>{l.label}</td>
                        <td className={`${tdCls} text-center`}>{l.score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{likertCaption}</p>
              </div>

              <div id="acad-tbl-sus-q" className="space-y-2">
                <table className="w-full text-xs border border-zinc-900 border-collapse">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-14`}>No</th>
                      <th className={thCls}>Pertanyaan (Question)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_QUESTIONS_ID.map((q) => (
                      <tr key={q.code}>
                        <td className={`${tdCls} text-center font-semibold`}>{q.code}</td>
                        <td className={tdCls}>
                          {q.text}
                          {q.polarity === 'negative' ? ' (R)' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[11px] italic text-zinc-700">R: Pertanyaan negatif</p>
                <p className="text-xs font-bold text-center text-zinc-950">{susQCaption}</p>
              </div>

              <div className="space-y-1.5 text-sm break-inside-avoid">
                <p>Untuk melakukan perhitungan skor SUS, langkah-langkah yang dilakukan adalah:</p>
                <ol className="list-decimal pl-6 space-y-1">
                  <li>
                    <strong>Mengonversi skor:</strong> pernyataan positif (Q1, Q3, Q5, Q7, Q9)
                    dikurangkan 1 (<code>x - 1</code>); pernyataan negatif (Q2, Q4, Q6, Q8, Q10)
                    dihitung <code>5 - x</code>.
                  </li>
                  <li>
                    <strong>Menghitung total skor setiap responden:</strong> jumlahkan skor konversi
                    C1 s.d. C10 (rentang 0–40).
                  </li>
                  <li>
                    <strong>Mengonversi ke skala SUS:</strong> kalikan total skor dengan{' '}
                    <strong>2,5</strong> untuk mendapatkan skor SUS (rentang 0–100).
                  </li>
                </ol>
              </div>

              {/* Raw SUS */}
              <div id="acad-tbl-sus-raw" className="space-y-2 overflow-x-auto">
                <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className={thCls}>Responden</th>
                      {Array.from({ length: 10 }, (_, i) => (
                        <th key={i} className={thCls}>
                          Q{i + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.sus.rawTable.length === 0 ? (
                      <tr>
                        <td colSpan={11} className={`${tdCls} text-center text-zinc-500`}>
                          Belum ada jawaban SUS.
                        </td>
                      </tr>
                    ) : (
                      data.sus.rawTable.map((r) => (
                        <tr key={r.sessionId}>
                          <td className={`${tdCls} font-semibold`}>{r.participantCode}</td>
                          {r.answers.map((ans, idx) => (
                            <td key={idx} className={`${tdCls} text-center`}>
                              {ans}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                    {data.sus.rawTable.length > 0 && (
                      <tr className="bg-zinc-100 font-bold">
                        <td className={tdCls}>Rata-rata</td>
                        {avgRawPerQ.map((v, idx) => (
                          <td key={idx} className={`${tdCls} text-center`}>
                            {v}
                          </td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{susRawCaption}</p>
              </div>

              {/* SUS Calculation */}
              <div id="acad-tbl-sus-calc" className="space-y-2 overflow-x-auto">
                <table className="w-full text-[11px] border border-zinc-900 border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className={thCls}>Responden</th>
                      {Array.from({ length: 10 }, (_, i) => (
                        <th key={i} className={thCls}>
                          C{i + 1}
                        </th>
                      ))}
                      <th className={thCls}>Jumlah</th>
                      <th className={thCls}>Skor SUS</th>
                      <th className={thCls}>Grade</th>
                      <th className={thCls}>Kategori</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sus.calculationTable.length === 0 ? (
                      <tr>
                        <td colSpan={15} className={`${tdCls} text-center text-zinc-500`}>
                          Belum ada perhitungan SUS.
                        </td>
                      </tr>
                    ) : (
                      data.sus.calculationTable.map((c) => (
                        <tr key={c.sessionId}>
                          <td className={`${tdCls} font-semibold`}>{c.participantCode}</td>
                          {c.convertedScores.map((val, idx) => (
                            <td key={idx} className={`${tdCls} text-center`}>
                              {val}
                            </td>
                          ))}
                          <td className={`${tdCls} text-center`}>{c.rawSum}</td>
                          <td className={`${tdCls} text-center font-bold ${susTint(c.totalScore)}`}>
                            {fmtDec(c.totalScore, 1)}
                          </td>
                          <td className={`${tdCls} text-center font-semibold`}>{c.grade}</td>
                          <td className={tdCls}>{c.acceptability}</td>
                        </tr>
                      ))
                    )}
                    {data.sus.calculationTable.length > 0 && data.sus.avgSusScore !== null && (
                      <tr className="bg-zinc-100 font-bold">
                        <td className={tdCls}>Rata-rata</td>
                        <td colSpan={10} className={`${tdCls} text-center`}>
                          -
                        </td>
                        <td className={`${tdCls} text-center`}>
                          {fmtDec(data.sus.avgSusScore / 2.5, 1)}
                        </td>
                        <td className={`${tdCls} text-center ${susTint(data.sus.avgSusScore)}`}>
                          {fmtDec(data.sus.avgSusScore, 1)}
                        </td>
                        <td className={`${tdCls} text-center`}>
                          {data.sus.interpretation?.grade ?? '-'}
                        </td>
                        <td className={tdCls}>{data.sus.interpretation?.acceptability ?? '-'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{susCalcCaption}</p>
              </div>

              {/* SUS Grade Table */}
              <div id="acad-tbl-sus-grade" className="space-y-2 max-w-md mx-auto break-inside-avoid">
                <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-14`}>No</th>
                      <th className={`${thCls} w-20`}>Grade</th>
                      <th className={thCls}>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_GRADE_RANGES.map((g, idx) => (
                      <tr key={g.grade}>
                        <td className={`${tdCls} text-center`}>{idx + 1}</td>
                        <td className={`${tdCls} text-center font-bold`}>{g.grade}</td>
                        <td className={`${tdCls} text-center`}>{g.rangeLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{susGradeCaption}</p>
              </div>

              {/* Gambar 1: Bangor 3-tier ruler */}
              <div id="acad-fig-sus" className="space-y-2 break-inside-avoid">
                <div className="border border-zinc-300 p-3 bg-white">
                  <SusRatingRuler score={data.sus.avgSusScore} variant="monochrome" decimalComma />
                </div>
                <p className="text-xs font-bold text-center text-zinc-950">
                  {susRulerFigCap || 'Gambar 1. Rating scale SUS scores'}
                </p>
              </div>

              {data.sus.avgSusScore !== null && (
                <p className="text-justify indent-8">
                  {(() => {
                    const interp = getSusInterpretation(data.sus.avgSusScore!);
                    return `Pada skor ${fmtDec(data.sus.avgSusScore!, 1)}, metrik satisfaction menunjukkan bahwa tingkat kepuasan pengguna berada pada kategori "${interp.acceptability}", Grade ${interp.grade} ("${interp.adjective}"). Acuan kategori mengikuti standar Bangor et al. (Not Acceptable < 50, Marginal 50–70, Acceptable > 70).`;
                  })()}
                </p>
              )}

              {/* Optional Per-Item Diagnostics */}
              {sections.susDiagnostics && data.sus.calculationTable.length > 0 && (
                <div id="acad-tbl-sus-diag" className="space-y-2 break-inside-avoid">
                  <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                    <thead>
                      <tr>
                        <th className={`${thCls} w-14`}>Kode</th>
                        <th className={`${thCls} w-24`}>Polaritas</th>
                        <th className={thCls}>Pernyataan</th>
                        <th className={`${thCls} w-24`}>Rata-rata / 4,0</th>
                        <th className={`${thCls} w-24`}>Catatan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {susDiagnostics.map((d) => (
                        <tr key={d.code}>
                          <td className={`${tdCls} text-center font-semibold`}>{d.code}</td>
                          <td className={`${tdCls} text-center`}>
                            {d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)'}
                          </td>
                          <td className={tdCls}>{d.text}</td>
                          <td className={`${tdCls} text-center font-semibold`}>
                            {fmtDec(d.avgConverted, 2)}
                          </td>
                          <td className={`${tdCls} text-center`}>
                            {d.isWeakest ? 'Prioritas' : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center text-zinc-950">{susDiagCaption}</p>
                </div>
              )}
            </div>
          )}

          {/* Optional Custom Survey */}
          {sections.customSurvey && (data.customSurvey?.length ?? 0) > 0 && (
            <div id="acad-tbl-custom-survey" className="space-y-2 break-inside-avoid">
              <table className="w-full text-xs border border-zinc-900 border-collapse">
                <thead>
                  <tr>
                    <th className={`${thCls} w-12`}>No</th>
                    <th className={thCls}>Pertanyaan Tambahan</th>
                    <th className={`${thCls} w-28`}>Tipe</th>
                    <th className={thCls}>Ringkasan Jawaban</th>
                  </tr>
                </thead>
                <tbody>
                  {data.customSurvey!.map((q, idx) => (
                    <tr key={q.questionId} className="align-top">
                      <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                      <td className={tdCls}>{q.prompt}</td>
                      <td className={`${tdCls} text-center`}>{q.questionType}</td>
                      <td className={tdCls}>
                        {q.questionType === 'open_text'
                          ? q.responses.map((r) => (
                              <div key={r.sessionId}>
                                <strong>{r.participantCode}:</strong> {r.answerValue}
                              </div>
                            ))
                          : q.distribution
                              .map((d) => `${d.label}: ${d.count} (${d.pct}%)`)
                              .join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs font-bold text-center text-zinc-950">{customSurveyCaption}</p>
            </div>
          )}

          {/* Optional Profiles */}
          {sections.profiles && data.profiles.length > 0 && (
            <div id="acad-tbl-profiles" className="space-y-2 overflow-x-auto break-inside-avoid">
              <table className="w-full text-xs border border-zinc-900 border-collapse">
                <thead>
                  <tr>
                    <th className={thCls}>Responden</th>
                    <th className={thCls}>Nama</th>
                    <th className={thCls}>Perangkat</th>
                    {data.study.profileFields.map((f) => (
                      <th key={f.id} className={thCls}>
                        {f.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.profiles.map((p) => (
                    <tr key={p.sessionId}>
                      <td className={`${tdCls} font-semibold tabular-nums`}>{p.participantCode}</td>
                      <td className={tdCls}>{p.participantName}</td>
                      <td className={`${tdCls} text-center`}>{p.viewportBucket}</td>
                      {data.study.profileFields.map((f) => (
                        <td key={f.id} className={tdCls}>
                          {p.profile[f.id] ?? '-'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs font-bold text-center text-zinc-950">{profileCaption}</p>
            </div>
          )}

          {/* Optional Segment Cross-Tabs */}
          {showCrossTabs && (
            <div id="acad-crosstabs" className="space-y-4 pt-2">
              <h3 className="text-[15px] font-bold text-zinc-950">
                {crossTabLetter}. Perbandingan Segmen (Cross-Tab)
              </h3>
              {data.crossTabs!.map((grp, grpIdx) => (
                <div
                  key={grp.dimensionId}
                  id={`acad-tbl-ct-${grp.dimensionId}`}
                  className="space-y-2 overflow-x-auto break-inside-avoid"
                >
                  <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                    <thead>
                      <tr>
                        <th className={thCls}>{grp.dimensionLabel}</th>
                        <th className={thCls}>Resp.</th>
                        <th className={thCls}>Learnability</th>
                        <th className={thCls}>Efficiency</th>
                        <th className={thCls}>Error Rate</th>
                        <th className={thCls}>SUS</th>
                        <th className={thCls}>Grade</th>
                        <th className={thCls}>Kategori</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grp.rows.map((r) => (
                        <tr key={r.segmentKey} className={r.isTotal ? 'bg-zinc-100 font-bold' : ''}>
                          <td className={tdCls}>{r.segmentLabel}</td>
                          <td className={`${tdCls} text-center`}>{r.respondentCount}</td>
                          <td className={`${tdCls} text-center`}>{fmtDec(r.learnabilityPct, 2)}%</td>
                          <td className={`${tdCls} text-center`}>{fmtDec(r.efficiencyAvgSec, 2)} dtk</td>
                          <td className={`${tdCls} text-center`}>{fmtDec(r.errorRatePct, 2)}%</td>
                          <td
                            className={`${tdCls} text-center font-semibold ${
                              !r.isTotal && r.avgSusScore !== null ? susTint(r.avgSusScore) : ''
                            }`}
                          >
                            {r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-'}
                          </td>
                          <td className={`${tdCls} text-center`}>{r.susGrade}</td>
                          <td className={`${tdCls} text-center`}>{r.susAcceptability}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center text-zinc-950">
                    {crossTabCaptions[grpIdx]}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Statistik Lanjutan, Grafik Visual & Uji Reliabilitas (ISO 25062 + Sauro-Lewis) */}
          {showStats && (
            <div id="acad-stats" className="space-y-5 pt-2">
              <h3 className="text-[15px] font-bold text-zinc-950">
                {statsLetter}. Analisis Statistik Lanjutan &amp; Reliabilitas (ISO/IEC 25062 &amp; Sauro–Lewis)
              </h3>

              {taskChartData.length > 0 && (
                <div id="acad-fig-task-success" className="space-y-2 break-inside-avoid">
                  <div className="border border-zinc-300 p-4 bg-white">
                    <TaskSuccessStackedChart tasks={taskChartData} variant="academic" />
                  </div>
                  <p className="text-xs font-bold text-center text-zinc-950">{taskSuccessFigCap}</p>
                </div>
              )}

              {taskChartData.length > 0 && (
                <div id="acad-fig-task-dur" className="space-y-2 break-inside-avoid">
                  <div className="border border-zinc-300 p-4 bg-white">
                    <TaskDurationSeqChart tasks={taskChartData} variant="academic" />
                  </div>
                  <p className="text-xs font-bold text-center text-zinc-950">{taskDurationFigCap}</p>
                </div>
              )}

              {susConverted.length > 0 && (
                <div className="break-inside-avoid">
                  <SusSubscaleBenchmarkCard susStats={susAdv} variant="academic" />
                </div>
              )}

              {susDiagFigCap && (
                <div id="acad-fig-sus-diag" className="space-y-2 break-inside-avoid">
                  <div className="border border-zinc-300 p-4 bg-white">
                    <SusItemDiagnosticChart diagnostics={susDiagnostics} variant="academic" />
                  </div>
                  <p className="text-xs font-bold text-center text-zinc-950">{susDiagFigCap}</p>
                </div>
              )}

              <div id="acad-tbl-stats-summary" className="space-y-2 overflow-x-auto break-inside-avoid">
                <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className={thCls}>Indikator Statistik</th>
                      <th className={thCls}>Nilai</th>
                      <th className={thCls}>Standar / Interpretasi</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={tdCls}>Completion Rate (Adjusted-Wald 95% CI)</td>
                      <td className={`${tdCls} text-center font-semibold`}>{fmtDec(compCI.ratePct, 1)}%</td>
                      <td className={tdCls}>
                        95% CI: {fmtDec(compCI.lowPct, 1)}% – {fmtDec(compCI.highPct, 1)}% ({compCI.successes}/{compCI.trials})
                      </td>
                    </tr>
                    <tr>
                      <td className={tdCls}>SUS Mean ± SD (Student-t 95% CI)</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {susAdv.descriptive.n > 0
                          ? `${fmtDec(susAdv.descriptive.mean, 1)} ± ${fmtDec(susAdv.descriptive.sd, 1)}`
                          : '-'}
                      </td>
                      <td className={tdCls}>
                        {susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
                          ? `Median ${fmtDec(susAdv.descriptive.median, 1)} · 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
                          : 'Minimal 2 responden untuk SD & CI'}
                      </td>
                    </tr>
                    <tr>
                      <td className={tdCls}>Sauro–Lewis CGS &amp; Benchmark Global (68)</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~P${susAdv.cgs.approxPercentile})` : '-'}
                      </td>
                      <td className={tdCls}>
                        {susAdv.benchmark68Delta !== null
                          ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin vs rata-rata global 68`
                          : '-'}
                      </td>
                    </tr>
                    <tr>
                      <td className={tdCls}>Sub-Skala SUS (Usability vs Learnability)</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
                          ? `${fmtDec(susAdv.usabilitySubscale, 1)} / ${fmtDec(susAdv.learnabilitySubscale, 1)}`
                          : '-'}
                      </td>
                      <td className={tdCls}>Lewis &amp; Sauro (2009): 8 butir Usability vs Q4 &amp; Q10 Learnability</td>
                    </tr>
                    <tr>
                      <td className={tdCls}>Uji Reliabilitas SUS (Cronbach&apos;s α)</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-'}
                      </td>
                      <td className={tdCls}>
                        {susAdv.cronbachAlpha.interpretation} — {susAdv.cronbachAlpha.note}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{statsSummaryCaption}</p>
              </div>

              {digest.taskStats.length > 0 && (
                <div id="acad-tbl-stats-tasks" className="space-y-2 overflow-x-auto break-inside-avoid">
                  <table className="w-full text-xs border border-zinc-900 border-collapse tabular-nums">
                    <thead>
                      <tr>
                        <th className={thCls}>Task</th>
                        <th className={thCls}>Success (95% CI)</th>
                        <th className={thCls}>Mean</th>
                        <th className={thCls}>Median</th>
                        <th className={thCls}>Geo. Mean</th>
                        <th className={thCls}>SD</th>
                        <th className={thCls}>SEQ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {digest.taskStats.map((ts) => (
                        <tr key={ts.orderIndex}>
                          <td className={tdCls}>Task {ts.orderIndex}: {ts.title}</td>
                          <td className={`${tdCls} text-center`}>
                            {fmtDec(ts.successCI.ratePct, 1)}% ({fmtDec(ts.successCI.lowPct, 0)}–{fmtDec(ts.successCI.highPct, 0)}%)
                          </td>
                          <td className={`${tdCls} text-right`}>{ts.durationStats.n > 0 ? `${fmtDec(ts.durationStats.mean, 1)} dtk` : '-'}</td>
                          <td className={`${tdCls} text-right`}>{ts.durationStats.n > 0 ? `${fmtDec(ts.durationStats.median, 1)} dtk` : '-'}</td>
                          <td className={`${tdCls} text-right`}>{ts.durationStats.geometricMean !== null ? `${fmtDec(ts.durationStats.geometricMean, 1)} dtk` : '-'}</td>
                          <td className={`${tdCls} text-right`}>{ts.durationStats.n >= 2 ? fmtDec(ts.durationStats.sd, 1) : '-'}</td>
                          <td className={`${tdCls} text-center`}>{ts.avgSeq !== null ? `${fmtDec(ts.avgSeq, 1)}/7` : '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center text-zinc-950">{statsTaskCaption}</p>
                </div>
              )}
            </div>
          )}

          {/* Bukti Visual Heatmap */}
          {activeVisuals.length > 0 && (
            <div id="acad-heatmaps" className="space-y-4 pt-2">
              <h3 className="text-[15px] font-bold text-zinc-950">
                {heatmapLetter}. Bukti Visual Heatmap &amp; Pola Klik
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeVisuals.map((v, idx) => (
                  <div key={v.missionId} id={`acad-fig-hm-${v.missionId}`} className="space-y-1.5 break-inside-avoid">
                    <HeatmapVisualCard visual={v} compact />
                    <p className="text-xs font-bold text-center text-zinc-950">
                      {heatmapFigCaps[idx]}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Final 4-Metric Summary Table */}
          <div id="acad-tbl-metrics" className="space-y-2 max-w-lg mx-auto break-inside-avoid pt-2">
            <table className="w-full text-sm border border-zinc-900 border-collapse tabular-nums">
              <thead>
                <tr>
                  <th className={thCls}>Metrik Usability</th>
                  <th className={thCls}>Hasil Data</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={`${tdCls} text-center italic`}>Learnability</td>
                  <td className={`${tdCls} text-center font-semibold`}>
                    {fmtDec(metrics.learnabilityPct, 2)}%
                  </td>
                </tr>
                <tr>
                  <td className={`${tdCls} text-center italic`}>Efficiency</td>
                  <td className={`${tdCls} text-center font-semibold`}>
                    {fmtDec(metrics.efficiencyAvgSec, 2)} detik
                  </td>
                </tr>
                <tr>
                  <td className={`${tdCls} text-center italic`}>Error Rate</td>
                  <td className={`${tdCls} text-center font-semibold`}>
                    {fmtDec(metrics.errorRatePct, 2)}%
                  </td>
                </tr>
                <tr>
                  <td className={`${tdCls} text-center italic`}>Satisfaction (SUS)</td>
                  <td className={`${tdCls} text-center font-semibold`}>
                    {data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-'}
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="text-xs font-bold text-center text-zinc-950">{summaryMetricCaption}</p>
          </div>
        </section>

        {sections.narrative && (
          <section id="acad-close" className="space-y-3 pt-2 break-inside-avoid">
            <h2 className="text-base font-bold text-center text-zinc-950">PENUTUP</h2>
            {(meta.conclusionText.trim() || defaults.conclusion)
              .split('\n\n')
              .map((para, idx) => (
                <p key={idx} className="text-justify indent-8">
                  {para}
                </p>
              ))}
          </section>
        )}

        {apaRefs.length > 0 && (
          <section id="acad-refs" className="space-y-3 pt-4 border-t border-zinc-300 break-inside-avoid">
            <h2 className="text-base font-bold text-center text-zinc-950">DAFTAR PUSTAKA</h2>
            <div className="space-y-2 text-xs leading-relaxed text-zinc-900">
              {apaRefs.map((ref) => (
                <p key={ref.id} className="pl-6 -indent-6">
                  {ref.citation}
                </p>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
