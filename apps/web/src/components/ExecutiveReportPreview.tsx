import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  MessageSquareQuote,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  UTEST_ATTRIBUTION,
  buildExecutiveDigest,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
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
import { SusRatingRuler } from './SusRatingRuler.js';
import { SusRadialGauge } from './analytics/SusRadialGauge.js';
import {
  fmtDec,
  type AcademicReportMeta,
  type PrintReportData,
  type ReportTaskVisual,
} from '../utils/academicReportMeta.js';

interface ExecutiveReportPreviewProps {
  data: PrintReportData;
  metrics: UsabilityMetricsSummary;
  meta: AcademicReportMeta;
  sections?: { sus?: boolean; susDiagnostics?: boolean };
  visuals?: ReportTaskVisual[];
  printDate: string;
  anonymizedBanner?: boolean;
}

export function ExecutiveReportPreview({
  data,
  metrics,
  meta,
  sections,
  visuals = [],
  printDate,
  anonymizedBanner = false,
}: ExecutiveReportPreviewProps) {
  const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
  const susTotals = data.sus.calculationTable.map((c) => c.totalScore);
  const susAdv = computeSusAdvancedStats(susConverted, susTotals);
  const susDiag = computeSusItemDiagnostics(susConverted);
  const digest = buildExecutiveDigest({
    studyTitle: data.study.title,
    participantCount: data.profiles.length,
    metrics,
    tasks: data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: data.sus.avgSusScore,
    issues: data.issues ?? [],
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

  const verdictStyle =
    digest.verdict.status === 'healthy'
      ? {
          wrap: 'bg-emerald-50/70 border-emerald-200',
          badge: 'bg-emerald-600 text-white',
          icon: CheckCircle2,
          iconColor: 'text-emerald-700',
        }
      : digest.verdict.status === 'warning'
        ? {
            wrap: 'bg-amber-50/70 border-amber-200',
            badge: 'bg-amber-500 text-white',
            icon: AlertTriangle,
            iconColor: 'text-amber-700',
          }
        : {
            wrap: 'bg-rose-50/70 border-rose-200',
            badge: 'bg-rose-600 text-white',
            icon: AlertTriangle,
            iconColor: 'text-rose-700',
          };
  const VerdictIcon = verdictStyle.icon;

  const avgGeoSec = (() => {
    const geos = digest.taskStats
      .map((ts) => ts.durationStats.geometricMean)
      .filter((v): v is number => v !== null);
    if (geos.length === 0) return null;
    return geos.reduce((a, b) => a + b, 0) / geos.length;
  })();

  return (
    <div className="space-y-6">
      {/* Header & Executive Verdict */}
      <section className="space-y-4">
        <div className="h-1 w-full rounded-full bg-gradient-to-r from-[#0068FF] via-[#3B82F6] to-[#93C5FD]" />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EBF3FF] text-[#0068FF] text-[11px] font-semibold">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Executive Stakeholder Report
              </span>
              <span className="text-xs text-zinc-500">
                {data.study.targetType === 'prototype' ? 'Prototype Interaktif' : 'Website Live'}
              </span>
              {anonymizedBanner && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                  Identitas responden dianonimkan
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-zinc-900 tracking-tight">{data.study.title}</h1>
            {data.study.description?.trim() && (
              <p className="text-sm text-zinc-600 max-w-3xl">{data.study.description.trim()}</p>
            )}
          </div>
          <div className="text-right text-xs text-zinc-500 tabular-nums shrink-0">
            <div>{meta.reportDate || printDate}</div>
            <div className="font-medium text-zinc-700 mt-0.5">
              {data.profiles.length} Responden · {metrics.taskCount} Task
            </div>
          </div>
        </div>

        {/* Verdict Banner + Executive SUS Radial Gauge */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
          <div className={`lg:col-span-8 rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-2.5 ${verdictStyle.wrap}`}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <VerdictIcon className={`w-4 h-4 ${verdictStyle.iconColor}`} aria-hidden="true" />
                  <span className="text-sm font-bold text-zinc-900">{digest.verdict.headline}</span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${verdictStyle.badge}`}>
                  {digest.verdict.badge}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-zinc-700 leading-relaxed">
                {digest.verdict.summary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-black/8 text-[11px] text-zinc-600 tabular-nums">
              <span>
                Learnability: <strong className="text-zinc-900">{fmtDec(metrics.learnabilityPct, 1)}%</strong>
              </span>
              <span>
                Efficiency: <strong className="text-zinc-900">{fmtDec(metrics.efficiencyAvgSec, 1)} dtk</strong>
              </span>
              <span>
                Error Rate: <strong className="text-zinc-900">{fmtDec(metrics.errorRatePct, 1)}%</strong>
              </span>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-2xl border border-zinc-200 bg-[#F8FAFD] p-4 flex flex-col items-center justify-center">
            <SusRadialGauge
              score={data.sus.avgSusScore}
              interpretation={data.sus.interpretation}
              size="sm"
              forceLight
            />
            {susAdv.cgs && (
              <div className="mt-1.5 text-[11px] text-zinc-600 tabular-nums text-center">
                Sauro–Lewis CGS <strong className="text-zinc-900">{susAdv.cgs.grade}</strong> · Persentil ~
                {susAdv.cgs.approxPercentile}%
              </div>
            )}
          </div>
        </div>

        {/* 4 Core KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Learnability
            </div>
            <div className="text-2xl font-bold text-zinc-900 tabular-nums">
              {fmtDec(metrics.learnabilityPct, 1)}%
            </div>
            <div className="text-[11px] text-zinc-500 tabular-nums">
              95% CI: {fmtDec(digest.completionCI.lowPct, 0)}%–{fmtDec(digest.completionCI.highPct, 0)}%
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Efficiency
            </div>
            <div className="text-2xl font-bold text-zinc-900 tabular-nums">
              {fmtDec(metrics.efficiencyAvgSec, 1)} <span className="text-sm font-semibold text-zinc-500">dtk</span>
            </div>
            <div className="text-[11px] text-zinc-500 tabular-nums">
              {avgGeoSec !== null ? `Geo. Mean ~${fmtDec(avgGeoSec, 1)} dtk` : `${metrics.attemptedTaskCount} task`}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Error Rate
            </div>
            <div
              className={`text-2xl font-bold tabular-nums ${
                metrics.errorRatePct > 25 ? 'text-rose-700' : 'text-zinc-900'
              }`}
            >
              {fmtDec(metrics.errorRatePct, 1)}%
            </div>
            <div className="text-[11px] text-zinc-500 tabular-nums">
              {metrics.totalWrongClicks} salah klik · {metrics.totalRageClicks} rage
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-[#F4F8FF] p-3.5 space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#0068FF]">
              Satisfaction (SUS)
            </div>
            <div className="text-2xl font-bold text-[#0068FF] tabular-nums">
              {data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '—'}
            </div>
            <div className="text-[11px] text-zinc-600 tabular-nums">
              {susAdv.cgs
                ? `CGS ${susAdv.cgs.grade} · Persentil ~${susAdv.cgs.approxPercentile}%`
                : 'Belum tersedia'}
            </div>
          </div>
        </div>
      </section>

      {/* Top Findings */}
      {digest.topFindings.length > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3 break-inside-avoid">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[#0068FF]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wider">
              Temuan Utama (60-Second Brief)
            </h2>
          </div>
          <ul className="space-y-2">
            {digest.topFindings.map((finding, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-sm text-zinc-800 leading-relaxed">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-[#0068FF] shrink-0" aria-hidden="true" />
                <span>{finding}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Visual Task Performance Charts */}
      {taskChartData.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 break-inside-avoid">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3">
            <h2 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
              Keberhasilan per Task
            </h2>
            <TaskSuccessStackedChart tasks={taskChartData} variant="semantic" />
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3">
            <h2 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
              Waktu Penyelesaian &amp; Kemudahan (SEQ)
            </h2>
            <TaskDurationSeqChart tasks={taskChartData} variant="semantic" />
          </div>
        </section>
      )}

      {/* Priority Action Matrix */}
      {digest.actionMatrix.length > 0 && (
        <section className="space-y-3 break-inside-avoid">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wider">
              Matriks Prioritas Perbaikan &amp; Rekomendasi Aksi
            </h2>
            <span className="text-xs text-zinc-500 tabular-nums">
              {digest.actionMatrix.length} item prioritas
            </span>
          </div>
          <div className="border border-zinc-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-600">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold uppercase tracking-wider text-[10px] w-28">
                    Prioritas
                  </th>
                  <th className="px-3 py-2 text-left font-semibold uppercase tracking-wider text-[10px]">
                    Temuan &amp; Aksi yang Disarankan
                  </th>
                  <th className="px-3 py-2 text-left font-semibold uppercase tracking-wider text-[10px] w-24">
                    Task
                  </th>
                  <th className="px-3 py-2 text-left font-semibold uppercase tracking-wider text-[10px] w-36">
                    Area / PIC
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {digest.actionMatrix.map((item) => {
                  const badgeCls =
                    item.bucket === 'critical_blocker'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : item.bucket === 'high_priority'
                        ? 'bg-amber-100 text-amber-800 border-amber-200'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-semibold ${badgeCls}`}>
                          {item.severityLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-zinc-900">{item.title}</div>
                        <div className="text-zinc-600 mt-0.5 leading-relaxed">{item.detail}</div>
                      </td>
                      <td className="px-3 py-2.5 text-zinc-700 whitespace-nowrap">{item.taskRef}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 text-zinc-700 font-medium text-[11px]">
                          {item.suggestedOwner}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Visual Heatmap Snapshots */}
      {meta.includeHeatmapThumbnails !== false && visuals.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-violet-600" aria-hidden="true" />
              <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wider">
                Bukti Visual Heatmap &amp; Pola Klik Layar
              </h2>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-zinc-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0068FF]/60" /> Klik normal
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" /> Salah / Rage / Dead click
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visuals.map((v) => (
              <HeatmapVisualCard key={v.missionId} visual={v} />
            ))}
          </div>
        </section>
      )}

      {/* SUS Benchmark, Subscales & Diagnostics */}
      {sections?.sus !== false && data.sus.avgSusScore !== null && (
        <section className="space-y-4 break-inside-avoid">
          <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wider">
            Kepuasan Pengguna (SUS), Sub-Skala &amp; Diagnostik
          </h2>
          <SusRatingRuler score={data.sus.avgSusScore} variant="semantic" />
          <SusSubscaleBenchmarkCard susStats={susAdv} variant="semantic" />
          {sections?.susDiagnostics !== false && susConverted.length > 0 && (
            <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
              <h3 className="text-xs font-semibold text-zinc-900">
                Profil Kontribusi per Butir SUS (Q1–Q10)
              </h3>
              <SusItemDiagnosticChart diagnostics={susDiag} variant="semantic" />
            </div>
          )}
        </section>
      )}

      {/* Highlight Quotes */}
      {digest.quotes.length > 0 && (
        <section className="space-y-3 break-inside-avoid">
          <div className="flex items-center gap-2">
            <MessageSquareQuote className="w-4 h-4 text-[#0068FF]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wider">
              Kutipan Responden Terpilih
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {digest.quotes.map((q, idx) => {
              const borderCls =
                q.sentiment === 'friction'
                  ? 'border-l-rose-500'
                  : q.sentiment === 'positive'
                    ? 'border-l-emerald-500'
                    : 'border-l-zinc-400';
              return (
                <blockquote
                  key={idx}
                  className={`rounded-xl border border-zinc-200 border-l-4 ${borderCls} bg-zinc-50/70 p-3.5 space-y-2`}
                >
                  <p className="text-xs sm:text-sm text-zinc-800 italic leading-relaxed">
                    &ldquo;{q.text}&rdquo;
                  </p>
                  <footer className="text-[11px] text-zinc-500 tabular-nums">
                    <strong className="text-zinc-800">{q.participantCode}</strong> · {q.taskLabel}
                    {q.seqScore !== null && ` · SEQ ${q.seqScore}/7`}
                  </footer>
                </blockquote>
              );
            })}
          </div>
        </section>
      )}

      <footer className="pt-4 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>{UTEST_ATTRIBUTION.footerText}</span>
        <span className="tabular-nums">{meta.reportDate || printDate}</span>
      </footer>
    </div>
  );
}
