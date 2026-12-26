import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  computeAdjustedWaldCI,
  computeDescriptiveStats,
  computeSusAdvancedStats,
  getNielsenSeverityMeta,
  selectApaReferences,
  type MergedReportOutput,
} from '@utest/shared';
import {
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
} from '../utils/academicReportMeta.js';

interface CombinedAcademicReportPreviewProps {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}

function susTint(score: number): string {
  if (score > 70) return 'bg-emerald-50 text-emerald-900';
  if (score >= 50) return 'bg-amber-50 text-amber-900';
  return 'bg-rose-50 text-rose-900';
}

export function CombinedAcademicReportPreview({
  merged,
  meta,
  sections,
}: CombinedAcademicReportPreviewProps) {
  const opts = merged.options;
  const authors = parseAcademicAuthors(meta.authorsText);
  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const titleLines = (
    meta.reportTitle ||
    `Evaluasi UI/UX Gabungan (${merged.sources.length} Studi)\ndengan Usability Testing dan System Usability Scale (SUS)`
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const presetLabel =
    opts.preset === 'merged_all'
      ? 'Gabung Semua'
      : opts.preset === 'separated_by_study'
        ? 'Pisah per Studi'
        : 'Kustom';

  const kampusPad =
    meta.marginPreset === 'kampus_4433'
      ? 'pl-14 pr-10 pt-14 pb-10 print:pl-12 print:pr-8 print:pt-10 print:pb-8'
      : 'px-10 py-10 print:px-4 print:py-4';

  const showStats = meta.includeStatistics !== false;
  const apaRefs =
    meta.includeReferences !== false
      ? selectApaReferences({ includeSus: sections.sus, includeIssues: sections.issues })
      : [];

  // Dynamic sequential section letters (no duplicate letters!)
  let secCode = 65; // 'A'
  const nextLetter = () => String.fromCharCode(secCode++);
  const scenarioLetter = sections.scenarios && merged.scenariosMerged.length > 0 ? nextLetter() : '';
  const utLetter =
    sections.quantitative || sections.qualitative || sections.issues ? nextLetter() : '';
  const susLetter = sections.sus ? nextLetter() : '';
  const profileLetter = sections.profiles && merged.totalParticipants > 0 ? nextLetter() : '';
  const statsLetter = showStats ? nextLetter() : '';
  const compareLetter =
    opts.metrics === 'separated' && merged.perStudy.length >= 2 ? nextLetter() : '';

  // Derived combined stats & chart data
  const susConverted = merged.susMerged.calculationTable.map((c) => c.convertedScores);
  const susAdv = computeSusAdvancedStats(
    susConverted,
    merged.susMerged.calculationTable.map((c) => c.totalScore),
  );
  const compCI = computeAdjustedWaldCI(
    merged.combinedMetrics.totalSuccesses,
    merged.combinedMetrics.totalOpportunities,
  );
  const taskChartData: TaskChartDatum[] = merged.tasksMerged.map((tg, idx) => {
    const durations = tg.quantitative.map((q) => q.durationSec).filter((v) => Number.isFinite(v));
    const durStats = computeDescriptiveStats(durations, 2);
    const seqs = tg.qualitative
      .map((q) => q.seqScore)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgSeq = seqs.length > 0 ? seqs.reduce((a, b) => a + b, 0) / seqs.length : null;
    const unassisted = tg.summary.unassistedSuccessCount;
    const assisted = tg.summary.assistedSuccessCount;
    const failed = Math.max(0, tg.quantitative.length - unassisted - assisted);
    return {
      orderIndex: idx + 1,
      title: tg.displayLabel,
      totalAttempts: tg.quantitative.length,
      unassistedSuccess: unassisted,
      assistedSuccess: assisted,
      failedCount: failed,
      avgDurationSec: tg.summary.avgDurationSec,
      medianDurationSec: durStats.median,
      geometricMeanSec: durStats.geometricMean,
      avgSeqScore: avgSeq,
    };
  });

  const susBuckets =
    opts.sus === 'merged'
      ? [
          {
            key: 'merged',
            heading: '',
            label: 'Gabungan',
            sus: merged.susMerged,
            showStudy: true,
            figLabel: 'Rating scale SUS scores (Gabungan)',
          },
        ]
      : merged.perStudy.map((s, si) => ({
          key: s.descriptor.studyId,
          heading: `${si + 1}. SUS Studi ${si + 1} (${s.descriptor.alias}): ${s.descriptor.title}`,
          label: s.descriptor.alias,
          sus: s.sus,
          showStudy: false,
          figLabel: `Rating scale SUS scores (${s.descriptor.alias}: ${s.descriptor.title})`,
        }));

  // Pre-register ALL tables & figures so Daftar Tabel & Daftar Gambar appear BEFORE Pembahasan with exact numbering
  let tblNum = 0;
  const tblLabels: { label: string; id: string }[] = [];
  const registerTable = (label: string, id: string) => {
    tblNum += 1;
    const cap = `Tabel ${tblNum}. ${label}`;
    tblLabels.push({ label: cap, id });
    return cap;
  };

  let figNum = 0;
  const figLabels: { label: string; id: string }[] = [];
  const registerFigure = (label: string, id: string) => {
    figNum += 1;
    const cap = `Gambar ${figNum}. ${label}`;
    figLabels.push({ label: cap, id });
    return cap;
  };

  const legendCap = registerTable('Daftar Studi yang Digabungkan', 'comb-tbl-legend');

  const scenarioMergedCap =
    sections.scenarios && merged.scenariosMerged.length > 0 && opts.scenarios === 'merged'
      ? registerTable(
          opts.taskAlignment === 'parallel'
            ? 'Task Scenario (Gabungan Paralel)'
            : 'Task Scenario (Gabungan Berurutan)',
          'comb-tbl-scenario-merged',
        )
      : '';
  const scenarioPerStudyCaps =
    sections.scenarios && merged.scenariosMerged.length > 0 && opts.scenarios === 'separated'
      ? merged.perStudy.map((sl) =>
          sl.scenarios.length > 0
            ? registerTable(
                `Task Scenario - ${sl.descriptor.alias} (${sl.descriptor.title})`,
                `comb-tbl-scenario-${sl.descriptor.studyId}`,
              )
            : '',
        )
      : [];

  const quantMergedCaps =
    sections.quantitative && opts.quantitative === 'merged'
      ? merged.tasksMerged.map((tg, i) =>
          registerTable(`Data Kuantitatif ${tg.displayLabel}`, `comb-tbl-qm-${i}`),
        )
      : [];
  const quantSeparatedCaps =
    sections.quantitative && opts.quantitative === 'separated'
      ? merged.perStudy.map((sl) =>
          sl.tasks.map((tg, i) =>
            registerTable(
              `Data Kuantitatif Task ${tg.orderIndex} - ${sl.descriptor.alias}`,
              `comb-tbl-qs-${sl.descriptor.studyId}-${i}`,
            ),
          ),
        )
      : [];

  const qualMergedCaps =
    sections.qualitative && opts.qualitative === 'merged'
      ? merged.tasksMerged.map((tg, i) =>
          registerTable(`Data Kualitatif ${tg.displayLabel}`, `comb-tbl-qualm-${i}`),
        )
      : [];
  const qualSeparatedCaps =
    sections.qualitative && opts.qualitative === 'separated'
      ? merged.perStudy.map((sl) =>
          sl.tasks.map((tg, i) =>
            registerTable(
              `Data Kualitatif Task ${tg.orderIndex} - ${sl.descriptor.alias}`,
              `comb-tbl-quals-${sl.descriptor.studyId}-${i}`,
            ),
          ),
        )
      : [];

  const issueMergedCap =
    sections.issues && opts.issues === 'merged'
      ? registerTable('Temuan Masalah (Gabungan)', 'comb-tbl-issues-merged')
      : '';
  const issueSeparatedCaps =
    sections.issues && opts.issues === 'separated'
      ? merged.perStudy.map((sl) =>
          registerTable(`Temuan Masalah - ${sl.descriptor.alias}`, `comb-tbl-issues-${sl.descriptor.studyId}`),
        )
      : [];

  const likertCap = sections.sus ? registerTable('Skala Likert', 'comb-tbl-likert') : '';
  const susQCap = sections.sus
    ? registerTable('Daftar Pertanyaan Kuesioner SUS', 'comb-tbl-sus-q')
    : '';
  const susBucketCaps = sections.sus
    ? susBuckets.map((b) => {
        const rawCap = registerTable(
          b.showStudy
            ? 'Hasil Skor Responden SUS (Gabungan)'
            : `Hasil Skor Responden SUS - ${b.label}`,
          `comb-tbl-sus-raw-${b.key}`,
        );
        const calcCap = registerTable(
          b.showStudy
            ? 'Hasil Perhitungan SUS (Gabungan)'
            : `Hasil Perhitungan SUS - ${b.label}`,
          `comb-tbl-sus-calc-${b.key}`,
        );
        const figCap = registerFigure(b.figLabel, `comb-fig-sus-${b.key}`);
        const diagCap =
          sections.susDiagnostics && b.sus.calculationTable.length > 0
            ? registerTable(
                b.showStudy
                  ? 'Diagnostik per Butir SUS (Q1-Q10 Gabungan)'
                  : `Diagnostik per Butir SUS - ${b.label}`,
                `comb-tbl-sus-diag-${b.key}`,
              )
            : '';
        return { rawCap, calcCap, figCap, diagCap };
      })
    : [];
  const susGradeCap = sections.sus
    ? registerTable('SUS Score Grade Scale (Bangor et al.)', 'comb-tbl-sus-grade')
    : '';

  const profileMergedCap =
    sections.profiles && merged.totalParticipants > 0 && opts.profiles === 'merged'
      ? registerTable('Profil Responden (Gabungan Union)', 'comb-tbl-prof-merged')
      : '';
  const profileSeparatedCaps =
    sections.profiles && merged.totalParticipants > 0 && opts.profiles === 'separated'
      ? merged.perStudy.map((sl) =>
          sl.profiles.length > 0
            ? registerTable(`Profil Responden - ${sl.descriptor.alias}`, `comb-tbl-prof-${sl.descriptor.studyId}`)
            : '',
        )
      : [];

  const taskSuccessFigCap =
    showStats && taskChartData.length > 0
      ? registerFigure('Grafik Perbandingan Tingkat Keberhasilan per Task (Gabungan)', 'comb-fig-task-success')
      : '';
  const taskDurationFigCap =
    showStats && taskChartData.length > 0
      ? registerFigure(
          'Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task (Gabungan)',
          'comb-fig-task-dur',
        )
      : '';
  const susDiagFigCap =
    showStats && sections.sus && sections.susDiagnostics && susConverted.length > 0
      ? registerFigure('Profil Kontribusi Rata-rata per Butir SUS Gabungan (Q1–Q10)', 'comb-fig-sus-diag')
      : '';
  const statsSummaryCap = showStats
    ? registerTable(
        'Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Reliabilitas (Gabungan)',
        'comb-tbl-stats',
      )
    : '';

  const finalMetricsCap = registerTable(
    compareLetter
      ? 'Hasil Perhitungan Metrik (Per Studi dan Gabungan)'
      : 'Hasil Perhitungan Metrik (Gabungan)',
    'comb-tbl-metrics',
  );

  // Build TOC matching exact dynamic headings
  const tocItems: { label: string; href: string; level: 0 | 1 | 2 | 3 }[] = [
    { label: 'DAFTAR ISI', href: '#comb-toc', level: 0 },
    { label: 'DAFTAR TABEL', href: '#comb-lot', level: 0 },
    ...(figLabels.length > 0 ? [{ label: 'DAFTAR GAMBAR', href: '#comb-lof', level: 0 as const }] : []),
    ...(sections.narrative
      ? [
          { label: 'LATAR BELAKANG', href: '#comb-bg', level: 0 as const },
          { label: 'PENDAHULUAN', href: '#comb-intro', level: 0 as const },
        ]
      : []),
    { label: 'PEMBAHASAN', href: '#comb-body', level: 0 },
    ...(scenarioLetter
      ? [{ label: `${scenarioLetter}. Task Scenario`, href: '#comb-scenarios', level: 1 as const }]
      : []),
    ...(utLetter
      ? [{ label: `${utLetter}. Usability Testing`, href: '#comb-ut', level: 1 as const }]
      : []),
    ...(sections.quantitative
      ? [
          { label: '1. Data Kuantitatif', href: '#comb-quant', level: 2 as const },
          ...(opts.quantitative === 'merged'
            ? [
                { label: 'a. Learnability', href: '#comb-learn', level: 3 as const },
                { label: 'b. Efficiency', href: '#comb-eff', level: 3 as const },
                { label: 'c. Error', href: '#comb-err', level: 3 as const },
              ]
            : []),
        ]
      : []),
    ...(sections.qualitative
      ? [{ label: '2. Data Kualitatif', href: '#comb-qual', level: 2 as const }]
      : []),
    ...(sections.issues
      ? [{ label: 'a. Temuan Masalah', href: '#comb-issues', level: 3 as const }]
      : []),
    ...(susLetter
      ? [{ label: `${susLetter}. System Usability Scale (SUS)`, href: '#comb-sus', level: 1 as const }]
      : []),
    ...(profileLetter
      ? [{ label: `${profileLetter}. Profil Responden`, href: '#comb-profiles', level: 1 as const }]
      : []),
    ...(statsLetter
      ? [
          {
            label: `${statsLetter}. Analisis Statistik Lanjutan & Reliabilitas (ISO 25062)`,
            href: '#comb-stats',
            level: 1 as const,
          },
        ]
      : []),
    ...(compareLetter
      ? [{ label: `${compareLetter}. Perbandingan Antar Studi`, href: '#comb-compare', level: 1 as const }]
      : []),
    ...(sections.narrative
      ? [{ label: 'PENUTUP', href: '#comb-close', level: 0 as const }]
      : []),
    ...(apaRefs.length > 0
      ? [{ label: 'DAFTAR PUSTAKA', href: '#comb-refs', level: 0 as const }]
      : []),
  ];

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
          <p className="text-sm italic text-zinc-600 pt-2">
            Laporan Gabungan Multi-Studi (Preset: {presetLabel})
          </p>
          <p className="text-xs text-zinc-600">
            {merged.sources.map((s) => `${s.alias}: ${s.title}`).join(' · ')}
          </p>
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
              <p className="text-sm text-zinc-800">
                {meta.supervisorLabel.trim() || 'Dosen Pengampu:'}
              </p>
              <p className="text-sm font-bold text-zinc-950">{meta.supervisorName.trim()}</p>
            </div>
          )}
        </div>

        <div className="space-y-1 text-sm font-bold text-zinc-950 uppercase pb-4">
          {instLines.length > 0 ? (
            <>
              {instLines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              {meta.reportDate.trim() && (
                <p className="font-normal normal-case text-xs text-zinc-700 pt-1">
                  {meta.reportDate}
                </p>
              )}
            </>
          ) : (
            <>
              <p>Laporan Gabungan ({merged.sources.length} Studi)</p>
              <p className="font-normal normal-case text-zinc-700">{meta.reportDate}</p>
            </>
          )}
        </div>
      </section>

      {/* Page 2: Daftar Isi */}
      <section
        id="comb-toc"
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
          Seluruh isi pratinjau sinkron 100% dengan file ekspor <strong>PDF (.pdf)</strong> dan{' '}
          <strong>Word (.docx)</strong>.
        </p>
      </section>

      {/* Page 3: Daftar Tabel */}
      <section
        id="comb-lot"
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
          id="comb-lof"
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
      <div
        className={`utest-academic-page utest-page-break bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none ${kampusPad} space-y-8 text-[13.5px] leading-relaxed text-zinc-900`}
      >
        {/* Narrative: Latar Belakang & Pendahuluan */}
        {sections.narrative && (
          <>
            <section id="comb-bg" className="space-y-3">
              <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">
                LATAR BELAKANG
              </h2>
              {(meta.backgroundText.trim() || merged.defaults.background)
                .split(/\n\s*\n/)
                .map((p, i) => (
                  <p key={i} className="text-justify indent-8">
                    {p.trim()}
                  </p>
                ))}
            </section>
            <section id="comb-intro" className="space-y-3">
              <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">
                PENDAHULUAN
              </h2>
              {(meta.introductionText.trim() || merged.defaults.introduction)
                .split(/\n\s*\n/)
                .map((p, i) => (
                  <p key={i} className="text-justify indent-8">
                    {p.trim()}
                  </p>
                ))}
            </section>
          </>
        )}

        {/* Main Body: PEMBAHASAN */}
        <section id="comb-body" className={sections.narrative ? 'utest-page-break space-y-7' : 'space-y-7'}>
          <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">PEMBAHASAN</h2>

          {/* Legend Table */}
          <div id="comb-tbl-legend" className="space-y-2 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className={thCls}>Alias</th>
                  <th className={thCls}>Judul Studi</th>
                  <th className={thCls}>Tipe Target</th>
                  <th className={thCls}>Responden</th>
                  <th className={thCls}>Task</th>
                  <th className={thCls}>Rata-rata SUS</th>
                </tr>
              </thead>
              <tbody>
                {merged.sources.map((s) => (
                  <tr key={s.studyId}>
                    <td className={`${tdCls} text-center font-semibold`}>{s.alias}</td>
                    <td className={tdCls}>{s.title}</td>
                    <td className={`${tdCls} text-center`}>
                      {s.targetType === 'prototype' ? 'Prototipe' : 'Web'}
                    </td>
                    <td className={`${tdCls} text-center tabular-nums`}>{s.participantRangeLabel}</td>
                    <td className={`${tdCls} text-center tabular-nums`}>{s.taskCount}</td>
                    <td className={`${tdCls} text-center tabular-nums`}>
                      {s.avgSusScore !== null ? fmtDec(s.avgSusScore, 1) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs font-bold text-center text-zinc-950">{legendCap}</p>
          </div>

          {merged.warnings.length > 0 && (
            <div className="border-l-4 border-amber-500 bg-amber-50/70 px-3.5 py-2.5 text-xs italic text-amber-950">
              <strong>Catatan Penggabungan Data:</strong> {merged.warnings.join(' ')}
            </div>
          )}

          {/* A. Task Scenario */}
          {sections.scenarios && merged.scenariosMerged.length > 0 && (
            <div id="comb-scenarios" className="space-y-3">
              <h3 className="text-[15px] font-bold text-zinc-950">{scenarioLetter}. Task Scenario</h3>
              <p className="text-justify indent-8">
                Task Scenario berfungsi sebagai panduan dan kerangka kerja inti pelaksanaan{' '}
                <em>Usability Testing</em> pada seluruh studi yang digabungkan. Tabel berikut merangkum
                konteks, instruksi, dan tujuan pengujian tiap tugas.
              </p>
              {opts.scenarios === 'merged' ? (
                <div id="comb-tbl-scenario-merged" className="space-y-2 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        <th className={thCls}>No.</th>
                        <th className={thCls}>Judul Task</th>
                        <th className={thCls}>Deskripsi Detail Skenario</th>
                        <th className={thCls}>Tujuan Pengujian Utama</th>
                      </tr>
                    </thead>
                    <tbody>
                      {merged.scenariosMerged.map((sc, idx) => (
                        <tr key={`${sc.missionId}-${idx}`} className="align-top">
                          <td className={`${tdCls} whitespace-nowrap font-bold`}>{sc.displayNo}</td>
                          <td className={`${tdCls} font-bold`}>
                            {sc.title}
                            {sc.note && (
                              <span className="block text-[11px] font-normal text-zinc-600">
                                {sc.note}
                              </span>
                            )}
                          </td>
                          <td className={tdCls}>
                            {sc.contextText?.trim() && (
                              <div className="mb-1">
                                <strong>Konteks:</strong> {sc.contextText.trim()}
                              </div>
                            )}
                            <div>{sc.instruction?.trim() || '-'}</div>
                          </td>
                          <td className={tdCls}>
                            {meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center text-zinc-950">{scenarioMergedCap}</p>
                </div>
              ) : (
                merged.perStudy.map((slice, si) =>
                  slice.scenarios.length > 0 ? (
                    <div
                      key={slice.descriptor.studyId}
                      id={`comb-tbl-scenario-${slice.descriptor.studyId}`}
                      className="space-y-2 overflow-x-auto"
                    >
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr>
                            <th className={thCls}>No.</th>
                            <th className={thCls}>Judul Task</th>
                            <th className={thCls}>Deskripsi Detail Skenario</th>
                            <th className={thCls}>Tujuan Pengujian Utama</th>
                          </tr>
                        </thead>
                        <tbody>
                          {slice.scenarios.map((sc) => (
                            <tr key={sc.missionId} className="align-top">
                              <td className={`${tdCls} whitespace-nowrap font-bold`}>
                                Task {sc.orderIndex}
                              </td>
                              <td className={`${tdCls} font-bold`}>{sc.title}</td>
                              <td className={tdCls}>
                                {sc.contextText?.trim() && (
                                  <div className="mb-1">
                                    <strong>Konteks:</strong> {sc.contextText.trim()}
                                  </div>
                                )}
                                <div>{sc.instruction?.trim() || '-'}</div>
                              </td>
                              <td className={tdCls}>
                                {meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">
                        {scenarioPerStudyCaps[si]}
                      </p>
                    </div>
                  ) : null,
                )
              )}
            </div>
          )}

          {/* B. Usability Testing */}
          {(sections.quantitative || sections.qualitative || sections.issues) && (
            <div id="comb-ut" className="space-y-6">
              <div className="space-y-2">
                <h3 className="text-[15px] font-bold text-zinc-950">{utLetter}. Usability Testing</h3>
                <p className="text-justify indent-8">
                  <em>Usability Testing</em> digunakan untuk menilai kemudahan, kecepatan, dan tingkat
                  kendala pengguna saat menyelesaikan serangkaian skenario tugas terukur pada
                  studi-studi yang dievaluasi.
                </p>
              </div>

              {/* B.1 Kuantitatif */}
              {sections.quantitative && (
                <div id="comb-quant" className="space-y-5 pl-2">
                  <h4 className="text-sm font-bold text-zinc-950">1. Data Kuantitatif</h4>
                  {opts.quantitative === 'merged' ? (
                    <>
                      {merged.tasksMerged.map((tg, idx) => (
                        <div key={tg.key} id={`comb-tbl-qm-${idx}`} className="space-y-1.5 overflow-x-auto">
                          <table className="w-full border-collapse text-[11px] tabular-nums">
                            <thead>
                              <tr>
                                <th className={thCls}>Studi</th>
                                <th className={thCls}>Resp.</th>
                                <th className={thCls}>Waktu (s)</th>
                                <th className={thCls}>Klik</th>
                                <th className={thCls}>Salah</th>
                                <th className={thCls}>Nyasar</th>
                                <th className={thCls}>Rage/Dead</th>
                                <th className={thCls}>Petunjuk</th>
                                <th className={thCls}>Status</th>
                                <th className={thCls}>Success</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tg.quantitative.length === 0 ? (
                                <tr>
                                  <td colSpan={10} className={`${tdCls} text-center text-zinc-500`}>
                                    Belum ada data percobaan.
                                  </td>
                                </tr>
                              ) : (
                                tg.quantitative.map((q) => (
                                  <tr key={q.resultId}>
                                    <td className={`${tdCls} text-center`}>{q.sourceStudyAlias}</td>
                                    <td className={`${tdCls} font-medium`}>{q.participantCode}</td>
                                    <td className={`${tdCls} text-right`}>{fmtDec(q.durationSec, 2)}</td>
                                    <td className={`${tdCls} text-right`}>{q.clickCount}</td>
                                    <td className={`${tdCls} text-right`}>{q.wrongClickCount}</td>
                                    <td className={`${tdCls} text-right`}>{q.offPathCount}</td>
                                    <td className={`${tdCls} text-center`}>
                                      {q.rageClickCount}/{q.deadClickCount}
                                    </td>
                                    <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                    <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                    <td className={`${tdCls} text-center`}>{q.successRatePct}%</td>
                                  </tr>
                                ))
                              )}
                              {tg.quantitative.length > 0 && (
                                <tr className="bg-zinc-100 font-bold">
                                  <td className={`${tdCls} text-center`}>All</td>
                                  <td className={tdCls}>Rata/Tot</td>
                                  <td className={`${tdCls} text-right`}>
                                    {fmtDec(tg.summary.avgDurationSec, 2)}
                                  </td>
                                  <td className={`${tdCls} text-right`}>
                                    {fmtDec(tg.summary.avgClicks, 1)}
                                  </td>
                                  <td className={`${tdCls} text-right`}>{tg.summary.wrongClickTotal}</td>
                                  <td className={`${tdCls} text-right`}>{tg.summary.offPathTotal}</td>
                                  <td className={`${tdCls} text-center`}>
                                    {tg.summary.rageClickTotal}/{tg.summary.deadClickTotal}
                                  </td>
                                  <td className={`${tdCls} text-center`}>-</td>
                                  <td className={`${tdCls} text-center`}>-</td>
                                  <td className={`${tdCls} text-center`}>
                                    {fmtDec(tg.summary.successRatePct, 1)}%
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                          <p className="text-xs font-bold text-center text-zinc-950">
                            {quantMergedCaps[idx]}
                          </p>
                        </div>
                      ))}

                      {/* Full Step-by-Step Learnability / Efficiency / Error Breakdown (Matches Combined PDF & Word!) */}
                      <div id="comb-learn" className="space-y-2 pl-4 break-inside-avoid">
                        <h5 className="text-sm font-bold italic text-zinc-950">a. Learnability</h5>
                        <p className="text-justify">
                          Pengukuran <em>learnability</em> menilai seberapa mudah pengguna mempelajari
                          dan menyelesaikan tugas melalui indikator tingkat keberhasilan penyelesaian
                          tugas (<em>task success rate</em>).
                        </p>
                        <p className="font-bold">Langkah 1: Jumlah total peluang keberhasilan</p>
                        <p className="tabular-nums">
                          Total kesempatan = {merged.combinedMetrics.totalOpportunities} percobaan (
                          {merged.combinedMetrics.taskCount} kelompok task).
                        </p>
                        <p className="font-bold">Langkah 2: Jumlah task yang berhasil</p>
                        <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                          {merged.combinedMetrics.perTask.map((tm, tmIdx) => (
                            <li key={`learn-${tm.orderIndex}-${tmIdx}`}>
                              Task {tm.orderIndex} ({tm.title}) berhasil diselesaikan{' '}
                              <strong>{tm.successCount}</strong> dari {tm.totalAttempts} percobaan (
                              {fmtDec(tm.successRatePct, 1)}%).
                            </li>
                          ))}
                        </ul>
                        <p className="font-bold">Langkah 3: Success Rate (Learnability Score)</p>
                        <p className="tabular-nums">
                          Success Rate (%) = {merged.combinedMetrics.totalSuccesses} :{' '}
                          {merged.combinedMetrics.totalOpportunities} × 100% ={' '}
                          <strong>{fmtDec(merged.combinedMetrics.learnabilityPct, 2)}%</strong> (murni
                          tanpa petunjuk: {fmtDec(merged.combinedMetrics.unassistedLearnabilityPct, 2)}
                          %).
                        </p>
                      </div>

                      <div id="comb-eff" className="space-y-2 pl-4 break-inside-avoid">
                        <h5 className="text-sm font-bold italic text-zinc-950">b. Efficiency</h5>
                        <p className="text-justify">
                          <em>Efficiency</em> mengukur seberapa cepat pengguna menyelesaikan task
                          berdasarkan rata-rata waktu penyelesaian per tugas.
                        </p>
                        <p className="font-bold">Langkah 1: Tentukan total percobaan task</p>
                        <p className="tabular-nums">
                          Total percobaan = {merged.combinedMetrics.totalOpportunities} percobaan.
                        </p>
                        <p className="font-bold">Langkah 2: Hitung rata-rata waktu per task</p>
                        <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                          {merged.combinedMetrics.perTask.map((tm, tmIdx) => (
                            <li key={`eff-${tm.orderIndex}-${tmIdx}`}>
                              Rata-rata Task {tm.orderIndex} ({tm.title}) ={' '}
                              {fmtDec(tm.avgDurationSec, 2)} detik
                            </li>
                          ))}
                        </ul>
                        <p className="font-bold">Langkah 3: Hitung efficiency keseluruhan</p>
                        <p className="tabular-nums">
                          Efficiency (Time) = {fmtDec(merged.combinedMetrics.efficiencySumOfTaskAvgsSec, 2)}{' '}
                          : {Math.max(1, merged.combinedMetrics.attemptedTaskCount)} ={' '}
                          <strong>{fmtDec(merged.combinedMetrics.efficiencyAvgSec, 2)} detik</strong>.
                        </p>
                      </div>

                      <div id="comb-err" className="space-y-2 pl-4 break-inside-avoid">
                        <h5 className="text-sm font-bold italic text-zinc-950">c. Error</h5>
                        <p className="text-justify">
                          Metrik <em>error</em> mengukur persentase percobaan yang mengalami kegagalan (
                          <em>give up</em> / <em>drop-off</em>) atau friksi interaksi (salah klik &gt; 0,
                          nyasar URL &gt; 0, <em>rage click</em> &gt; 0, atau <em>dead click</em> ≥ 2).
                        </p>
                        <p className="font-bold">Langkah 1: Hitung total peluang task</p>
                        <p className="tabular-nums">
                          {merged.combinedMetrics.totalOpportunities} percobaan task.
                        </p>
                        <p className="font-bold">Langkah 2: Hitung percobaan dengan error per task</p>
                        <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                          {merged.combinedMetrics.perTask.map((tm, tmIdx) => (
                            <li key={`err-${tm.orderIndex}-${tmIdx}`}>
                              Task {tm.orderIndex} ({tm.title}):{' '}
                              <strong>{tm.errorAttemptCount}</strong> percobaan (gagal:{' '}
                              {tm.failureCount}, salah klik: {tm.wrongClickTotal}, nyasar:{' '}
                              {tm.offPathTotal}, rage: {tm.rageClickTotal}, dead:{' '}
                              {tm.deadClickTotal})
                            </li>
                          ))}
                        </ul>
                        <p className="font-bold">Langkah 3: Hitung error rate</p>
                        <p className="tabular-nums">
                          Error Rate = {merged.combinedMetrics.totalErrorAttempts} :{' '}
                          {merged.combinedMetrics.totalOpportunities} × 100% ={' '}
                          <strong>{fmtDec(merged.combinedMetrics.errorRatePct, 2)}%</strong>.
                        </p>
                      </div>
                    </>
                  ) : (
                    merged.perStudy.map((slice, si) => (
                      <div key={slice.descriptor.studyId} className="space-y-3 pl-3">
                        <p className="text-xs font-bold italic text-zinc-950">
                          Studi {si + 1} ({slice.descriptor.alias}): {slice.descriptor.title}
                        </p>
                        {slice.tasks.map((tg, ti) => (
                          <div
                            key={tg.key}
                            id={`comb-tbl-qs-${slice.descriptor.studyId}-${ti}`}
                            className="space-y-1.5 overflow-x-auto"
                          >
                            <table className="w-full border-collapse text-[11px] tabular-nums">
                              <thead>
                                <tr>
                                  <th className={thCls}>Responden</th>
                                  <th className={thCls}>Waktu (s)</th>
                                  <th className={thCls}>Klik</th>
                                  <th className={thCls}>Salah</th>
                                  <th className={thCls}>Nyasar</th>
                                  <th className={thCls}>Rage/Dead</th>
                                  <th className={thCls}>Petunjuk</th>
                                  <th className={thCls}>Status</th>
                                  <th className={thCls}>Success Rate</th>
                                </tr>
                              </thead>
                              <tbody>
                                {tg.quantitative.length === 0 ? (
                                  <tr>
                                    <td colSpan={9} className={`${tdCls} text-center text-zinc-500`}>
                                      Belum ada data percobaan.
                                    </td>
                                  </tr>
                                ) : (
                                  tg.quantitative.map((q) => (
                                    <tr key={q.resultId}>
                                      <td className={`${tdCls} font-medium`}>{q.participantCode}</td>
                                      <td className={`${tdCls} text-right`}>{fmtDec(q.durationSec, 2)}</td>
                                      <td className={`${tdCls} text-right`}>{q.clickCount}</td>
                                      <td className={`${tdCls} text-right`}>{q.wrongClickCount}</td>
                                      <td className={`${tdCls} text-right`}>{q.offPathCount}</td>
                                      <td className={`${tdCls} text-center`}>
                                        {q.rageClickCount}/{q.deadClickCount}
                                      </td>
                                      <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                      <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                      <td className={`${tdCls} text-center`}>{q.successRatePct}%</td>
                                    </tr>
                                  ))
                                )}
                                {tg.quantitative.length > 0 && (
                                  <tr className="bg-zinc-100 font-bold">
                                    <td className={tdCls}>Rata-rata / Total</td>
                                    <td className={`${tdCls} text-right`}>
                                      {fmtDec(tg.summary.avgDurationSec, 2)}
                                    </td>
                                    <td className={`${tdCls} text-right`}>
                                      {fmtDec(tg.summary.avgClicks, 1)}
                                    </td>
                                    <td className={`${tdCls} text-right`}>{tg.summary.wrongClickTotal}</td>
                                    <td className={`${tdCls} text-right`}>{tg.summary.offPathTotal}</td>
                                    <td className={`${tdCls} text-center`}>
                                      {tg.summary.rageClickTotal}/{tg.summary.deadClickTotal}
                                    </td>
                                    <td className={`${tdCls} text-center`}>-</td>
                                    <td className={`${tdCls} text-center`}>-</td>
                                    <td className={`${tdCls} text-center`}>
                                      {fmtDec(tg.summary.successRatePct, 1)}%
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                            <p className="text-xs font-bold text-center text-zinc-950">
                              {quantSeparatedCaps[si]?.[ti]}
                            </p>
                          </div>
                        ))}
                        <p className="text-xs font-semibold tabular-nums text-zinc-800">
                          Ringkasan {slice.descriptor.alias}: Learnability{' '}
                          {fmtDec(slice.metrics.learnabilityPct, 2)}% · Efficiency{' '}
                          {fmtDec(slice.metrics.efficiencyAvgSec, 2)} detik · Error Rate{' '}
                          {fmtDec(slice.metrics.errorRatePct, 2)}%.
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* B.2 Kualitatif */}
              {sections.qualitative && (
                <div id="comb-qual" className="space-y-5 pl-2">
                  <h4 className="text-sm font-bold text-zinc-950">2. Data Kualitatif</h4>
                  {(opts.qualitative === 'merged'
                    ? [{ id: 'merged', label: '', tasks: merged.tasksMerged, showStudy: true, studyIdx: -1 }]
                    : merged.perStudy.map((s, si) => ({
                        id: s.descriptor.studyId,
                        label: `Studi ${si + 1} (${s.descriptor.alias}): ${s.descriptor.title}`,
                        tasks: s.tasks,
                        showStudy: false,
                        studyIdx: si,
                      }))
                  ).map((bucket) => (
                    <div key={bucket.id} className="space-y-3">
                      {bucket.label && (
                        <p className="text-xs font-bold italic pl-3 text-zinc-950">{bucket.label}</p>
                      )}
                      {bucket.tasks.map((tg, ti) => (
                        <div
                          key={tg.key}
                          id={
                            bucket.showStudy
                              ? `comb-tbl-qualm-${ti}`
                              : `comb-tbl-quals-${bucket.id}-${ti}`
                          }
                          className="space-y-1.5 overflow-x-auto"
                        >
                          <table className="w-full border-collapse text-[11px]">
                            <thead>
                              <tr>
                                {bucket.showStudy && <th className={thCls}>Studi</th>}
                                <th className={thCls}>Resp.</th>
                                <th className={thCls}>Status</th>
                                <th className={thCls}>Petunjuk</th>
                                <th className={thCls}>SEQ</th>
                                <th className={thCls}>Feedback Responden</th>
                                <th className={thCls}>Task Issue</th>
                                <th className={thCls}>Catatan Peneliti</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tg.qualitative.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={bucket.showStudy ? 8 : 7}
                                    className={`${tdCls} text-center text-zinc-500`}
                                  >
                                    Belum ada data kualitatif.
                                  </td>
                                </tr>
                              ) : (
                                tg.qualitative.map((q) => (
                                  <tr key={q.resultId} className="align-top">
                                    {bucket.showStudy && (
                                      <td className={`${tdCls} text-center`}>{q.sourceStudyAlias}</td>
                                    )}
                                    <td className={`${tdCls} font-medium tabular-nums whitespace-nowrap`}>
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
                            {bucket.showStudy
                              ? qualMergedCaps[ti]
                              : qualSeparatedCaps[bucket.studyIdx]?.[ti]}
                          </p>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* B.2.a Temuan Masalah */}
              {sections.issues && (
                <div id="comb-issues" className="space-y-3 pl-4">
                  <h5 className="text-sm font-bold italic text-zinc-950">a. Temuan Masalah</h5>
                  <p className="text-justify">
                    Berdasarkan hasil <em>usability testing</em>, berikut daftar kendala yang
                    ditemukan beserta tingkat keparahan (skala Nielsen S0–S4) dan sumber bukti sesi.
                  </p>
                  {opts.issues === 'merged' ? (
                    <div id="comb-tbl-issues-merged" className="space-y-2 overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr>
                            <th className={`${thCls} w-10`}>No</th>
                            <th className={`${thCls} w-14`}>Studi</th>
                            <th className={thCls}>Temuan Masalah</th>
                            <th className={`${thCls} w-28`}>Severity</th>
                            <th className={`${thCls} w-20`}>Task</th>
                            <th className={`${thCls} w-40`}>Sumber Bukti</th>
                          </tr>
                        </thead>
                        <tbody>
                          {merged.issuesMerged.length > 0 ? (
                            merged.issuesMerged.map((iss, idx) => {
                              const m = getNielsenSeverityMeta(iss.severity);
                              return (
                                <tr key={iss.id} className="align-top">
                                  <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                                  <td className={`${tdCls} text-center font-medium`}>
                                    {iss.sourceStudyAlias}
                                  </td>
                                  <td className={`${tdCls} font-semibold`}>{iss.title}</td>
                                  <td className={`${tdCls} text-center`}>
                                    {m.code} ({m.shortLabel})
                                  </td>
                                  <td className={`${tdCls} text-center`}>
                                    {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                                  </td>
                                  <td className={`${tdCls} tabular-nums`}>
                                    {iss.evidence.length > 0
                                      ? iss.evidence
                                          .map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`)
                                          .join(', ')
                                      : `Task ${iss.missionOrderIndex ?? '-'}`}
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={6} className={`${tdCls} text-center text-zinc-500`}>
                                Belum ada isu terstruktur.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">{issueMergedCap}</p>
                      {merged.issuesMerged.map((iss, idx) =>
                        iss.description.trim() ? (
                          <p key={iss.id} className="text-justify indent-8 pt-1">
                            <strong>
                              Masalah {idx + 1} [{iss.sourceStudyAlias}] ({iss.title}):
                            </strong>{' '}
                            {iss.description.trim()}
                          </p>
                        ) : null,
                      )}
                    </div>
                  ) : (
                    merged.perStudy.map((slice, si) => (
                      <div
                        key={slice.descriptor.studyId}
                        id={`comb-tbl-issues-${slice.descriptor.studyId}`}
                        className="space-y-2 overflow-x-auto"
                      >
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr>
                              <th className={`${thCls} w-10`}>No</th>
                              <th className={thCls}>Temuan Masalah</th>
                              <th className={`${thCls} w-28`}>Severity</th>
                              <th className={`${thCls} w-20`}>Task</th>
                              <th className={`${thCls} w-40`}>Sumber Bukti</th>
                            </tr>
                          </thead>
                          <tbody>
                            {slice.issues.length > 0 ? (
                              slice.issues.map((iss, idx) => {
                                const m = getNielsenSeverityMeta(iss.severity);
                                return (
                                  <tr key={iss.id} className="align-top">
                                    <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                                    <td className={`${tdCls} font-semibold`}>{iss.title}</td>
                                    <td className={`${tdCls} text-center`}>
                                      {m.code} ({m.shortLabel})
                                    </td>
                                    <td className={`${tdCls} text-center`}>
                                      {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                                    </td>
                                    <td className={`${tdCls} tabular-nums`}>
                                      {iss.evidence.length > 0
                                        ? iss.evidence
                                            .map(
                                              (e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`,
                                            )
                                            .join(', ')
                                        : `Task ${iss.missionOrderIndex ?? '-'}`}
                                    </td>
                                  </tr>
                                );
                              })
                            ) : (
                              <tr>
                                <td colSpan={5} className={`${tdCls} text-center text-zinc-500`}>
                                  Belum ada isu terstruktur.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                        <p className="text-xs font-bold text-center text-zinc-950">
                          {issueSeparatedCaps[si]}
                        </p>
                        {slice.issues.map((iss, idx) =>
                          iss.description.trim() ? (
                            <p key={iss.id} className="text-justify indent-8 pt-1">
                              <strong>
                                Masalah {idx + 1} ({iss.title}):
                              </strong>{' '}
                              {iss.description.trim()}
                            </p>
                          ) : null,
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* C. System Usability Scale (SUS) */}
          {sections.sus && (
            <div id="comb-sus" className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-[15px] font-bold text-zinc-950">
                  {susLetter}. System Usability Scale (SUS)
                </h3>
                <p className="text-justify indent-8">
                  Kuesioner SUS terdiri dari 10 pernyataan baku dengan skala Likert 5 tingkatan (1 =
                  Sangat Tidak Setuju, 2 = Tidak Setuju, 3 = Netral, 4 = Setuju, dan 5 = Sangat
                  Setuju).
                </p>
              </div>

              {/* Skala Likert */}
              <div id="comb-tbl-likert" className="space-y-2 max-w-md mx-auto">
                <table className="w-full border-collapse text-xs tabular-nums">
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
                <p className="text-xs font-bold text-center text-zinc-950">{likertCap}</p>
              </div>

              {/* Daftar 10 Pertanyaan SUS (Previously Missing from Combined Preview!) */}
              <div id="comb-tbl-sus-q" className="space-y-2">
                <table className="w-full border-collapse text-xs">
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
                <p className="text-xs font-bold text-center text-zinc-950">{susQCap}</p>
              </div>

              {/* 3 Langkah Perhitungan SUS (Previously Missing from Combined Preview!) */}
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

              {/* SUS Buckets: Raw Score + Calculation + Ruler + Interpretation + Diagnostics */}
              {susBuckets.map((bucket, bIdx) => {
                const caps = susBucketCaps[bIdx];
                return (
                  <div key={bucket.key} className="space-y-4">
                    {bucket.heading && (
                      <h4 className="text-sm font-bold pl-2 text-zinc-950">{bucket.heading}</h4>
                    )}

                    {/* Raw SUS Table (Q1-Q10) — Previously Missing from Combined Preview! */}
                    <div id={`comb-tbl-sus-raw-${bucket.key}`} className="space-y-1.5 overflow-x-auto">
                      <table className="w-full border-collapse text-xs tabular-nums">
                        <thead>
                          <tr>
                            {bucket.showStudy && <th className={thCls}>Studi</th>}
                            <th className={thCls}>Resp.</th>
                            {Array.from({ length: 10 }, (_, i) => (
                              <th key={i} className={thCls}>
                                Q{i + 1}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {bucket.sus.rawTable.length === 0 ? (
                            <tr>
                              <td
                                colSpan={bucket.showStudy ? 12 : 11}
                                className={`${tdCls} text-center text-zinc-500`}
                              >
                                Belum ada jawaban SUS.
                              </td>
                            </tr>
                          ) : (
                            bucket.sus.rawTable.map((r) => (
                              <tr key={`${r.sourceStudyId}-${r.sessionId}`}>
                                {bucket.showStudy && (
                                  <td className={`${tdCls} text-center`}>{r.sourceStudyAlias}</td>
                                )}
                                <td className={`${tdCls} font-semibold`}>{r.participantCode}</td>
                                {r.answers.map((ans, idx) => (
                                  <td key={idx} className={`${tdCls} text-center`}>
                                    {ans}
                                  </td>
                                ))}
                              </tr>
                            ))
                          )}
                          {bucket.sus.rawTable.length > 0 && (
                            <tr className="bg-zinc-100 font-bold">
                              {bucket.showStudy && <td className={`${tdCls} text-center`}>All</td>}
                              <td className={tdCls}>Rata-rata</td>
                              {bucket.sus.rawAvgPerQ.map((v, idx) => (
                                <td key={idx} className={`${tdCls} text-center`}>
                                  {fmtDec(v, 1)}
                                </td>
                              ))}
                            </tr>
                          )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">{caps?.rawCap}</p>
                    </div>

                    {/* Calc table (C1-C10) */}
                    <div id={`comb-tbl-sus-calc-${bucket.key}`} className="space-y-1.5 overflow-x-auto">
                      <table className="w-full border-collapse text-[11px] tabular-nums">
                        <thead>
                          <tr>
                            {bucket.showStudy && <th className={thCls}>Studi</th>}
                            <th className={thCls}>Resp.</th>
                            {Array.from({ length: 10 }, (_, i) => (
                              <th key={i} className={thCls}>
                                C{i + 1}
                              </th>
                            ))}
                            <th className={thCls}>Jml</th>
                            <th className={thCls}>Skor</th>
                            <th className={thCls}>Gr.</th>
                            <th className={thCls}>Kategori</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bucket.sus.calculationTable.length === 0 ? (
                            <tr>
                              <td
                                colSpan={bucket.showStudy ? 16 : 15}
                                className={`${tdCls} text-center text-zinc-500`}
                              >
                                Belum ada perhitungan SUS.
                              </td>
                            </tr>
                          ) : (
                            bucket.sus.calculationTable.map((c) => (
                              <tr key={`${c.sourceStudyId}-${c.sessionId}`}>
                                {bucket.showStudy && (
                                  <td className={`${tdCls} text-center`}>{c.sourceStudyAlias}</td>
                                )}
                                <td className={`${tdCls} font-semibold`}>{c.participantCode}</td>
                                {c.convertedScores.map((v, idx) => (
                                  <td key={idx} className={`${tdCls} text-center`}>
                                    {v}
                                  </td>
                                ))}
                                <td className={`${tdCls} text-center`}>{c.rawSum}</td>
                                <td
                                  className={`${tdCls} text-center font-bold ${susTint(c.totalScore)}`}
                                >
                                  {fmtDec(c.totalScore, 1)}
                                </td>
                                <td className={`${tdCls} text-center font-semibold`}>{c.grade}</td>
                                <td className={tdCls}>{c.acceptability}</td>
                              </tr>
                            ))
                          )}
                          {bucket.sus.calculationTable.length > 0 &&
                            bucket.sus.avgSusScore !== null && (
                              <tr className="bg-zinc-100 font-bold">
                                {bucket.showStudy && <td className={`${tdCls} text-center`}>All</td>}
                                <td className={tdCls}>Rata-rata</td>
                                <td colSpan={10} className={`${tdCls} text-center`}>
                                  -
                                </td>
                                <td className={`${tdCls} text-center`}>
                                  {fmtDec(bucket.sus.avgSusScore / 2.5, 1)}
                                </td>
                                <td
                                  className={`${tdCls} text-center ${susTint(bucket.sus.avgSusScore)}`}
                                >
                                  {fmtDec(bucket.sus.avgSusScore, 1)}
                                </td>
                                <td className={`${tdCls} text-center`}>
                                  {bucket.sus.interpretation?.grade ?? '-'}
                                </td>
                                <td className={tdCls}>
                                  {bucket.sus.interpretation?.acceptability ?? '-'}
                                </td>
                              </tr>
                            )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">{caps?.calcCap}</p>
                    </div>

                    {/* Ruler Figure */}
                    <div id={`comb-fig-sus-${bucket.key}`} className="space-y-2 py-2 break-inside-avoid">
                      <div className="border border-zinc-300 p-3 bg-white">
                        <SusRatingRuler
                          score={bucket.sus.avgSusScore}
                          variant="monochrome"
                          decimalComma
                        />
                      </div>
                      <p className="text-xs font-bold text-center text-zinc-950">{caps?.figCap}</p>
                    </div>

                    {/* SUS Interpretation Paragraph (Previously Missing from Combined Preview!) */}
                    {bucket.sus.avgSusScore !== null && bucket.sus.interpretation && (
                      <p className="text-justify indent-8">
                        {bucket.showStudy
                          ? `Pada skor gabungan ${fmtDec(bucket.sus.avgSusScore, 1)} (n = ${bucket.sus.calculationTable.length}), metrik satisfaction menunjukkan tingkat kepuasan pengguna berada pada kategori "${bucket.sus.interpretation.acceptability}", Grade ${bucket.sus.interpretation.grade} ("${bucket.sus.interpretation.adjective}"). Acuan kategori mengikuti standar Bangor et al. (Not Acceptable < 50, Marginal 50–70, Acceptable > 70).`
                          : `Pada ${bucket.label}, rata-rata skor SUS adalah ${fmtDec(bucket.sus.avgSusScore, 1)} (n = ${bucket.sus.calculationTable.length}), berada pada kategori "${bucket.sus.interpretation.acceptability}", Grade ${bucket.sus.interpretation.grade} ("${bucket.sus.interpretation.adjective}").`}
                      </p>
                    )}

                    {/* Diagnostics */}
                    {sections.susDiagnostics && bucket.sus.calculationTable.length > 0 && (
                      <div
                        id={`comb-tbl-sus-diag-${bucket.key}`}
                        className="space-y-1.5 overflow-x-auto break-inside-avoid"
                      >
                        <table className="w-full border-collapse text-xs tabular-nums">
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
                            {bucket.sus.diagnostics.map((d) => (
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
                        <p className="text-xs font-bold text-center text-zinc-950">
                          {caps?.diagCap}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Grade scale reference */}
              <div id="comb-tbl-sus-grade" className="space-y-1.5 max-w-md mx-auto break-inside-avoid">
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-14`}>No</th>
                      <th className={`${thCls} w-20`}>Grade</th>
                      <th className={thCls}>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_GRADE_RANGES.map((g, i) => (
                      <tr key={g.grade}>
                        <td className={`${tdCls} text-center`}>{i + 1}</td>
                        <td className={`${tdCls} text-center font-bold`}>{g.grade}</td>
                        <td className={`${tdCls} text-center`}>{g.rangeLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{susGradeCap}</p>
              </div>
            </div>
          )}

          {/* Profil Responden */}
          {sections.profiles && merged.totalParticipants > 0 && (
            <div id="comb-profiles" className="space-y-3">
              <h3 className="text-[15px] font-bold text-zinc-950">
                {profileLetter}. Profil Responden
              </h3>
              {opts.profiles === 'merged' ? (
                <div id="comb-tbl-prof-merged" className="space-y-1.5 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        <th className={thCls}>Studi</th>
                        <th className={thCls}>Resp.</th>
                        <th className={thCls}>Nama</th>
                        <th className={thCls}>Perangkat</th>
                        {merged.unionProfileLabels.map((lbl) => (
                          <th key={lbl} className={thCls}>
                            {lbl}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {merged.profilesMerged.map((p) => (
                        <tr key={`${p.sourceStudyId}-${p.sessionId}`}>
                          <td className={`${tdCls} text-center`}>{p.sourceStudyAlias}</td>
                          <td className={`${tdCls} font-semibold tabular-nums`}>{p.participantCode}</td>
                          <td className={tdCls}>{p.participantName}</td>
                          <td className={`${tdCls} text-center`}>{p.viewportBucket}</td>
                          {merged.unionProfileLabels.map((lbl) => (
                            <td key={lbl} className={tdCls}>
                              {p.valuesByLabel[lbl] || '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center text-zinc-950">{profileMergedCap}</p>
                </div>
              ) : (
                merged.perStudy.map((slice, si) =>
                  slice.profiles.length > 0 ? (
                    <div
                      key={slice.descriptor.studyId}
                      id={`comb-tbl-prof-${slice.descriptor.studyId}`}
                      className="space-y-1.5 overflow-x-auto"
                    >
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr>
                            <th className={thCls}>Resp.</th>
                            <th className={thCls}>Nama</th>
                            <th className={thCls}>Perangkat</th>
                            {slice.profileLabels.map((lbl) => (
                              <th key={lbl} className={thCls}>
                                {lbl}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {slice.profiles.map((p) => (
                            <tr key={p.sessionId}>
                              <td className={`${tdCls} font-semibold tabular-nums`}>
                                {p.participantCode}
                              </td>
                              <td className={tdCls}>{p.participantName}</td>
                              <td className={`${tdCls} text-center`}>{p.viewportBucket}</td>
                              {slice.profileLabels.map((lbl) => (
                                <td key={lbl} className={tdCls}>
                                  {p.valuesByLabel[lbl] || '-'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center text-zinc-950">
                        {profileSeparatedCaps[si]}
                      </p>
                    </div>
                  ) : null,
                )
              )}
            </div>
          )}

          {/* Statistik Lanjutan & Grafik Visual (ISO/IEC 25062 & Sauro-Lewis) */}
          {showStats && (
            <div id="comb-stats" className="space-y-5 pt-2">
              <h3 className="text-[15px] font-bold text-zinc-950">
                {statsLetter}. Analisis Statistik Lanjutan &amp; Reliabilitas (ISO/IEC 25062 &amp; Sauro–Lewis)
              </h3>

              {taskSuccessFigCap && (
                <div id="comb-fig-task-success" className="space-y-2 break-inside-avoid">
                  <div className="border border-zinc-300 p-4 bg-white">
                    <TaskSuccessStackedChart tasks={taskChartData} variant="academic" />
                  </div>
                  <p className="text-xs font-bold text-center text-zinc-950">{taskSuccessFigCap}</p>
                </div>
              )}

              {taskDurationFigCap && (
                <div id="comb-fig-task-dur" className="space-y-2 break-inside-avoid">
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
                <div id="comb-fig-sus-diag" className="space-y-2 break-inside-avoid">
                  <div className="border border-zinc-300 p-4 bg-white">
                    <SusItemDiagnosticChart diagnostics={merged.susMerged.diagnostics} variant="academic" />
                  </div>
                  <p className="text-xs font-bold text-center text-zinc-950">{susDiagFigCap}</p>
                </div>
              )}

              <div id="comb-tbl-stats" className="space-y-2 overflow-x-auto break-inside-avoid">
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
                      <td className={tdCls}>Completion Rate Gabungan (Adjusted-Wald 95% CI)</td>
                      <td className={`${tdCls} text-center font-semibold`}>{fmtDec(compCI.ratePct, 1)}%</td>
                      <td className={tdCls}>
                        95% CI: {fmtDec(compCI.lowPct, 1)}% – {fmtDec(compCI.highPct, 1)}% ({compCI.successes}/{compCI.trials})
                      </td>
                    </tr>
                    <tr>
                      <td className={tdCls}>SUS Mean ± SD Gabungan (Student-t 95% CI)</td>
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
                      <td className={tdCls}>
                        Lewis &amp; Sauro (2009): 8 butir Usability vs Q4 &amp; Q10 Learnability
                      </td>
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
                <p className="text-xs font-bold text-center text-zinc-950">{statsSummaryCap}</p>
              </div>
            </div>
          )}

          {/* Perbandingan Antar Studi / Hasil Perhitungan Metrik */}
          <div id={compareLetter ? 'comb-compare' : 'comb-tbl-metrics'} className="space-y-2 overflow-x-auto">
            {compareLetter ? (
              <>
                <h3 className="text-[15px] font-bold text-zinc-950">
                  {compareLetter}. Perbandingan Antar Studi
                </h3>
                <div id="comb-tbl-metrics" className="space-y-2">
                  <table className="w-full border-collapse text-xs tabular-nums">
                    <thead>
                      <tr>
                        <th className={thCls}>Studi</th>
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
                      {merged.comparisonRows.map((r) => (
                        <tr key={r.alias} className={r.isCombined ? 'bg-zinc-100 font-bold' : ''}>
                          <td className={tdCls}>{r.isCombined ? 'Gabungan' : r.alias}</td>
                          <td className={`${tdCls} text-center`}>{r.participantCount}</td>
                          <td className={`${tdCls} text-center`}>{fmtDec(r.learnabilityPct, 2)}%</td>
                          <td className={`${tdCls} text-center`}>
                            {fmtDec(r.efficiencyAvgSec, 2)} dtk
                          </td>
                          <td className={`${tdCls} text-center`}>{fmtDec(r.errorRatePct, 2)}%</td>
                          <td
                            className={`${tdCls} text-center font-semibold ${
                              !r.isCombined && r.avgSusScore !== null ? susTint(r.avgSusScore) : ''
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
                  <p className="text-xs font-bold text-center text-zinc-950">{finalMetricsCap}</p>
                </div>
              </>
            ) : (
              <div className="space-y-2 max-w-lg mx-auto">
                <table className="w-full border-collapse text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th className={thCls}>Metrik Usability</th>
                      <th className={thCls}>Hasil Data Gabungan (n = {merged.totalParticipants})</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={`${tdCls} text-center italic`}>Learnability</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {fmtDec(merged.combinedMetrics.learnabilityPct, 2)}%
                      </td>
                    </tr>
                    <tr>
                      <td className={`${tdCls} text-center italic`}>Efficiency</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {fmtDec(merged.combinedMetrics.efficiencyAvgSec, 2)} detik
                      </td>
                    </tr>
                    <tr>
                      <td className={`${tdCls} text-center italic`}>Error Rate</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {fmtDec(merged.combinedMetrics.errorRatePct, 2)}%
                      </td>
                    </tr>
                    <tr>
                      <td className={`${tdCls} text-center italic`}>Satisfaction (SUS)</td>
                      <td className={`${tdCls} text-center font-semibold`}>
                        {merged.susMerged.avgSusScore !== null
                          ? `${fmtDec(merged.susMerged.avgSusScore, 1)} (Grade ${merged.susMerged.interpretation?.grade ?? '-'}, ${merged.susMerged.interpretation?.acceptability ?? '-'})`
                          : '-'}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center text-zinc-950">{finalMetricsCap}</p>
              </div>
            )}
          </div>
        </section>

        {/* PENUTUP */}
        {sections.narrative && (
          <section id="comb-close" className="space-y-3 pt-4 break-inside-avoid">
            <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">PENUTUP</h2>
            {(meta.conclusionText.trim() || merged.defaults.conclusion)
              .split(/\n\s*\n/)
              .map((p, i) => (
                <p key={i} className="text-justify indent-8">
                  {p.trim()}
                </p>
              ))}
          </section>
        )}

        {/* DAFTAR PUSTAKA (APA 7th) */}
        {apaRefs.length > 0 && (
          <section id="comb-refs" className="space-y-3 pt-4 border-t border-zinc-300 break-inside-avoid">
            <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">
              DAFTAR PUSTAKA
            </h2>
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
