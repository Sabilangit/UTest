import { ArrowLeftRight, TrendingDown, TrendingUp } from 'lucide-react';
import {
  UTEST_ATTRIBUTION,
  buildBeforeAfterComparison,
  type MergeableReportBundle,
  type MetricDelta,
} from '@utest/shared';
import { fmtDec } from '../utils/academicReportMeta.js';

function DeltaBadge({
  metric,
  suffix = '',
  decimals = 1,
}: {
  metric: MetricDelta;
  suffix?: string;
  decimals?: number;
}) {
  if (metric.delta === null) {
    return <span className="text-[11px] text-zinc-400">—</span>;
  }
  const sign = metric.delta > 0 ? '+' : '';
  const cls =
    metric.direction === 'improved'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : metric.direction === 'regressed'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-zinc-100 text-zinc-600 border-zinc-200';
  const Icon = metric.delta > 0 ? TrendingUp : TrendingDown;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${cls}`}
    >
      {metric.delta !== 0 && <Icon className="w-3 h-3" aria-hidden="true" />}
      {sign}
      {fmtDec(metric.delta, decimals)}
      {suffix}
    </span>
  );
}

export function BeforeAfterComparisonPreview({
  bundles,
  baselineId,
  followupId,
  onSelectBaseline,
  onSelectFollowup,
  onSwap,
}: {
  bundles: MergeableReportBundle[];
  baselineId: string;
  followupId: string;
  onSelectBaseline: (id: string) => void;
  onSelectFollowup: (id: string) => void;
  onSwap: () => void;
}) {
  const baseline = bundles.find((b) => b.study.id === baselineId) ?? bundles[0];
  const followup = bundles.find((b) => b.study.id === followupId) ?? bundles[1] ?? bundles[0];

  if (!baseline || !followup || bundles.length < 2) {
    return (
      <div className="bg-mz-surface border border-mz-border rounded-2xl p-8 text-center text-xs text-mz-muted">
        Pilih minimal 2 studi untuk melihat komparasi Before vs After antar iterasi.
      </div>
    );
  }

  const cmp = buildBeforeAfterComparison(baseline, followup);

  const cards = [
    {
      label: 'Learnability (Success)',
      metric: cmp.learnability,
      suffix: '%',
      decimals: 1,
    },
    {
      label: 'Efficiency (Waktu)',
      metric: cmp.efficiencySec,
      suffix: ' dtk',
      decimals: 1,
    },
    {
      label: 'Error Rate',
      metric: cmp.errorRate,
      suffix: '%',
      decimals: 1,
    },
    {
      label: 'Satisfaction (SUS)',
      metric: cmp.susScore,
      suffix: '',
      decimals: 1,
    },
  ];

  return (
    <article
      className="utest-print-paper bg-white text-zinc-900 border border-zinc-200 rounded-2xl print:rounded-none print:border-none p-6 sm:p-8 print:p-0 space-y-6 shadow-sm print:shadow-none"
      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
    >
      {/* Selector Bar (screen only) */}
      <div className="print:hidden rounded-xl border border-zinc-200 bg-zinc-50 p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
          <span className="font-semibold text-zinc-500 uppercase text-[10px] shrink-0">
            Before:
          </span>
          <select
            aria-label="Studi Before (Iterasi 1)"
            value={baseline.study.id}
            onChange={(e) => onSelectBaseline(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white text-zinc-900 font-medium"
          >
            {bundles.map((b) => (
              <option key={b.study.id} value={b.study.id}>
                {b.study.title} (n={b.tables.profiles.length})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onSwap}
          title="Tukar urutan Before dan After"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 cursor-pointer shrink-0 font-medium"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
          Tukar
        </button>

        <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
          <span className="font-semibold text-[#0068FF] uppercase text-[10px] shrink-0">
            After:
          </span>
          <select
            aria-label="Studi After (Iterasi 2)"
            value={followup.study.id}
            onChange={(e) => onSelectFollowup(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white text-zinc-900 font-medium"
          >
            {bundles.map((b) => (
              <option key={b.study.id} value={b.study.id}>
                {b.study.title} (n={b.tables.profiles.length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Header */}
      <header className="border-b border-zinc-200 pb-4 space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0068FF]">
          UTest · Laporan Komparasi Iterasi (Before vs After)
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight">
          {baseline.study.title} → {followup.study.title}
        </h1>
        <p className="text-sm text-zinc-700 leading-relaxed">{cmp.summaryText}</p>
      </header>

      {/* 4 Delta KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 break-inside-avoid">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {c.label}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <div>
                <div className="text-[10px] text-zinc-400 uppercase">Before</div>
                <div className="text-sm font-semibold text-zinc-600">
                  {c.metric.before !== null ? `${fmtDec(c.metric.before, c.decimals)}${c.suffix}` : '—'}
                </div>
              </div>
              <span className="text-zinc-300">→</span>
              <div className="text-right">
                <div className="text-[10px] text-[#0068FF] uppercase font-semibold">After</div>
                <div className="text-lg font-bold text-zinc-900">
                  {c.metric.after !== null ? `${fmtDec(c.metric.after, c.decimals)}${c.suffix}` : '—'}
                </div>
              </div>
            </div>
            <div className="pt-1 border-t border-zinc-200/80 flex justify-end">
              <DeltaBadge metric={c.metric} suffix={c.suffix} decimals={c.decimals} />
            </div>
          </div>
        ))}
      </section>

      {/* Visual Per-Task Success Comparison */}
      {cmp.tasks.length > 0 && (
        <section className="space-y-3 break-inside-avoid">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900">
              Perbandingan Keberhasilan per Task
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-zinc-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-zinc-400" /> Before ({baseline.study.title})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0068FF]" /> After ({followup.study.title})
              </span>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-zinc-200 p-4 bg-white">
            {cmp.tasks.map((t) => {
              const bVal = t.successRate.before ?? 0;
              const aVal = t.successRate.after ?? 0;
              return (
                <div key={t.orderIndex} className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-900">
                      Task {t.orderIndex}: {t.displayTitle}
                    </span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="text-[11px] text-zinc-500">
                        {t.successRate.before !== null ? `${fmtDec(bVal, 1)}%` : '—'} →{' '}
                        <strong className="text-zinc-900">
                          {t.successRate.after !== null ? `${fmtDec(aVal, 1)}%` : '—'}
                        </strong>
                      </span>
                      <DeltaBadge metric={t.successRate} suffix="%" decimals={1} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-zinc-400 rounded-full"
                        style={{ width: `${Math.max(0, Math.min(100, bVal))}%` }}
                      />
                    </div>
                    <div className="h-2.5 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0068FF] rounded-full"
                        style={{ width: `${Math.max(0, Math.min(100, aVal))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Detailed Task Delta Table */}
      {cmp.tasks.length > 0 && (
        <section className="space-y-2 break-inside-avoid overflow-x-auto">
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900">
            Tabel Rincian Delta per Task
          </h2>
          <table className="w-full text-xs border border-zinc-200 border-collapse tabular-nums">
            <thead className="bg-zinc-50 text-zinc-600">
              <tr>
                <th className="border border-zinc-200 px-2.5 py-2 text-left">Task</th>
                <th className="border border-zinc-200 px-2.5 py-2 text-center">Success (Before → After)</th>
                <th className="border border-zinc-200 px-2.5 py-2 text-center">Δ Success</th>
                <th className="border border-zinc-200 px-2.5 py-2 text-center">Waktu (Before → After)</th>
                <th className="border border-zinc-200 px-2.5 py-2 text-center">Δ Waktu</th>
                <th className="border border-zinc-200 px-2.5 py-2 text-center">Δ Error Rate</th>
              </tr>
            </thead>
            <tbody>
              {cmp.tasks.map((t) => (
                <tr key={t.orderIndex}>
                  <td className="border border-zinc-200 px-2.5 py-2 font-medium text-zinc-900">
                    Task {t.orderIndex}: {t.displayTitle}
                  </td>
                  <td className="border border-zinc-200 px-2.5 py-2 text-center">
                    {t.successRate.before !== null ? `${fmtDec(t.successRate.before, 1)}%` : '—'} →{' '}
                    <strong>
                      {t.successRate.after !== null ? `${fmtDec(t.successRate.after, 1)}%` : '—'}
                    </strong>
                  </td>
                  <td className="border border-zinc-200 px-2.5 py-2 text-center">
                    <DeltaBadge metric={t.successRate} suffix="%" />
                  </td>
                  <td className="border border-zinc-200 px-2.5 py-2 text-center">
                    {t.avgDurationSec.before !== null ? `${fmtDec(t.avgDurationSec.before, 1)} dtk` : '—'} →{' '}
                    <strong>
                      {t.avgDurationSec.after !== null ? `${fmtDec(t.avgDurationSec.after, 1)} dtk` : '—'}
                    </strong>
                  </td>
                  <td className="border border-zinc-200 px-2.5 py-2 text-center">
                    <DeltaBadge metric={t.avgDurationSec} suffix=" dtk" />
                  </td>
                  <td className="border border-zinc-200 px-2.5 py-2 text-center">
                    <DeltaBadge metric={t.errorRate} suffix="%" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className="pt-4 border-t border-zinc-200 text-[11px] text-zinc-500">
        {UTEST_ATTRIBUTION.footerText}
      </footer>
    </article>
  );
}
