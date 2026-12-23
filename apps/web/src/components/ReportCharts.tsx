import type { SusAdvancedStats, SusItemDiagnostic } from '@utest/shared';
import { fmtDec, type ReportTaskVisual } from '../utils/academicReportMeta.js';

export interface TaskChartDatum {
  orderIndex: number;
  title: string;
  totalAttempts: number;
  unassistedSuccess: number;
  assistedSuccess: number;
  failedCount: number;
  avgDurationSec: number;
  medianDurationSec?: number;
  geometricMeanSec?: number | null;
  avgSeqScore: number | null;
}

export function TaskSuccessStackedChart({
  tasks,
  variant = 'semantic',
}: {
  tasks: TaskChartDatum[];
  variant?: 'semantic' | 'academic';
}) {
  if (tasks.length === 0) return null;
  const unassistedCls = variant === 'academic' ? 'bg-zinc-900' : 'bg-emerald-600';
  const assistedCls = variant === 'academic' ? 'bg-zinc-500' : 'bg-amber-400';
  const failedCls = variant === 'academic' ? 'bg-zinc-200 border border-zinc-400' : 'bg-rose-500';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-[11px] text-zinc-600">
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-xs ${unassistedCls}`} /> Sukses Murni
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-xs ${assistedCls}`} /> Sukses + Petunjuk
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-xs ${failedCls}`} /> Gagal / Drop-off
        </span>
      </div>

      <div className="space-y-2.5">
        {tasks.map((t) => {
          const total = Math.max(1, t.totalAttempts);
          const uPct = t.totalAttempts > 0 ? Math.round((t.unassistedSuccess / total) * 100) : 0;
          const aPct = t.totalAttempts > 0 ? Math.round((t.assistedSuccess / total) * 100) : 0;
          const fPct = t.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;
          const totalSuccess = t.unassistedSuccess + t.assistedSuccess;

          return (
            <div key={t.orderIndex} className="space-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-zinc-900 truncate">
                  Task {t.orderIndex}: {t.title}
                </span>
                <span className="text-[11px] text-zinc-600 tabular-nums shrink-0">
                  Murni {uPct}% · Hint {aPct}% · Gagal {fPct}% ({totalSuccess}/{t.totalAttempts})
                </span>
              </div>
              <div className="h-3 w-full bg-zinc-100 rounded-full overflow-hidden flex">
                {t.unassistedSuccess > 0 && (
                  <div
                    className={unassistedCls}
                    style={{ width: `${(t.unassistedSuccess / total) * 100}%` }}
                  />
                )}
                {t.assistedSuccess > 0 && (
                  <div
                    className={assistedCls}
                    style={{ width: `${(t.assistedSuccess / total) * 100}%` }}
                  />
                )}
                {t.failedCount > 0 && (
                  <div
                    className={failedCls}
                    style={{ width: `${(t.failedCount / total) * 100}%` }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TaskDurationSeqChart({
  tasks,
  variant = 'semantic',
}: {
  tasks: TaskChartDatum[];
  variant?: 'semantic' | 'academic';
}) {
  if (tasks.length === 0) return null;
  const maxDur = Math.max(1, ...tasks.map((t) => t.avgDurationSec));
  const barCls = variant === 'academic' ? 'bg-zinc-800' : 'bg-[#0068FF]';
  const geoCls = variant === 'academic' ? 'bg-zinc-400' : 'bg-[#60A5FA]';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-[11px] text-zinc-600">
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-xs ${barCls}`} /> Rata-rata (Mean)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-xs ${geoCls}`} /> Geometric Mean
        </span>
        <span className="inline-flex items-center gap-1.5 text-zinc-500">
          SEQ = Skala Kemudahan (1–7)
        </span>
      </div>

      <div className="space-y-3">
        {tasks.map((t) => {
          const avgW = Math.min(100, (t.avgDurationSec / maxDur) * 100);
          const geoVal = t.geometricMeanSec ?? t.medianDurationSec ?? null;
          const geoW = geoVal !== null ? Math.min(100, (geoVal / maxDur) * 100) : 0;
          const seqTone =
            t.avgSeqScore === null
              ? 'bg-zinc-100 text-zinc-600 border-zinc-200'
              : variant === 'academic'
                ? 'bg-zinc-100 text-zinc-900 border-zinc-400'
                : t.avgSeqScore >= 5.5
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : t.avgSeqScore >= 4.0
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200';

          return (
            <div key={t.orderIndex} className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-900 truncate">
                  Task {t.orderIndex}: {t.title}
                </span>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-[11px] text-zinc-700">
                    {fmtDec(t.avgDurationSec, 1)} dtk
                    {geoVal !== null ? ` · Geo ${fmtDec(geoVal, 1)} dtk` : ''}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${seqTone}`}>
                    SEQ {t.avgSeqScore !== null ? `${fmtDec(t.avgSeqScore, 1)}/7` : '—'}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${barCls}`} style={{ width: `${avgW}%` }} />
                </div>
                {geoVal !== null && (
                  <div className="h-1.5 w-full bg-zinc-100/70 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${geoCls}`} style={{ width: `${geoW}%` }} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SusItemDiagnosticChart({
  diagnostics,
  variant = 'semantic',
}: {
  diagnostics: SusItemDiagnostic[];
  variant?: 'semantic' | 'academic';
}) {
  if (diagnostics.length === 0) return null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-600">
        <span>Kontribusi rata-rata per butir (skala 0,0 – 4,0)</span>
        <span className="tabular-nums">Garis putus-putus = Ambang target 3,0</span>
      </div>
      <div className="space-y-2 relative">
        {diagnostics.map((d) => {
          const pct = Math.max(0, Math.min(100, (d.avgConverted / 4) * 100));
          const barCls =
            variant === 'academic'
              ? d.isWeakest
                ? 'bg-zinc-400 border border-zinc-800'
                : 'bg-zinc-900'
              : d.isWeakest
                ? 'bg-rose-500'
                : d.avgConverted >= 3.0
                  ? 'bg-emerald-600'
                  : 'bg-amber-400';

          return (
            <div key={d.code} className="grid grid-cols-[44px_1fr_54px] items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-zinc-800">
                {d.code}
                <span className="text-[10px] font-sans text-zinc-400 ml-0.5">
                  {d.polarity === 'positive' ? '+' : '−'}
                </span>
              </span>
              <div className="relative h-3.5 bg-zinc-100 rounded-sm overflow-hidden">
                <div className={`h-full ${barCls}`} style={{ width: `${pct}%` }} />
                {/* 3.0 threshold = 75% */}
                <div
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 border-l border-dashed border-zinc-700/80"
                  style={{ left: '75%' }}
                />
              </div>
              <span
                className={`text-right tabular-nums font-semibold ${
                  d.isWeakest && variant !== 'academic' ? 'text-rose-700' : 'text-zinc-800'
                }`}
              >
                {fmtDec(d.avgConverted, 2)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SusSubscaleBenchmarkCard({
  susStats,
  variant = 'semantic',
}: {
  susStats: SusAdvancedStats;
  variant?: 'semantic' | 'academic';
}) {
  if (susStats.descriptive.n === 0) return null;

  const bars = [
    { label: 'Skor SUS Keseluruhan', value: susStats.descriptive.mean },
    ...(susStats.usabilitySubscale !== null
      ? [{ label: 'Sub-Skala Usability (8 butir)', value: susStats.usabilitySubscale }]
      : []),
    ...(susStats.learnabilitySubscale !== null
      ? [{ label: 'Sub-Skala Learnability (Q4 & Q10)', value: susStats.learnabilitySubscale }]
      : []),
  ];

  return (
    <div
      className={`rounded-xl border p-4 space-y-3 ${
        variant === 'academic' ? 'border-zinc-400 bg-white' : 'border-zinc-200 bg-zinc-50/70'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-zinc-900">
          Benchmark Global (SUS = 68), Sub-Skala & Reliabilitas
        </div>
        {susStats.cgs && (
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
              variant === 'academic'
                ? 'border border-zinc-800 text-zinc-900'
                : 'bg-[#EBF3FF] text-[#0068FF]'
            }`}
          >
            Sauro-Lewis CGS: {susStats.cgs.grade} (~Persentil {susStats.cgs.approxPercentile}%)
          </span>
        )}
      </div>

      <div className="space-y-2">
        {bars.map((b) => (
          <div key={b.label} className="space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-700">{b.label}</span>
              <span className="font-semibold text-zinc-900 tabular-nums">{fmtDec(b.value, 1)} / 100</span>
            </div>
            <div className="relative h-2.5 bg-zinc-200/80 rounded-full overflow-hidden">
              <div
                className={
                  variant === 'academic'
                    ? 'h-full bg-zinc-900 rounded-full'
                    : b.value >= 68
                      ? 'h-full bg-emerald-600 rounded-full'
                      : 'h-full bg-amber-500 rounded-full'
                }
                style={{ width: `${Math.max(0, Math.min(100, b.value))}%` }}
              />
              <div
                title="Benchmark Global SUS = 68"
                className="absolute top-0 bottom-0 border-l-2 border-zinc-900"
                style={{ left: '68%' }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-200 text-[11px] tabular-nums">
        <div>
          <div className="text-zinc-500">95% CI (Student-t)</div>
          <div className="font-semibold text-zinc-900">
            {susStats.ci95ClampedLow !== null && susStats.ci95ClampedHigh !== null
              ? `${fmtDec(susStats.ci95ClampedLow, 1)} – ${fmtDec(susStats.ci95ClampedHigh, 1)}`
              : 'n < 2'}
          </div>
        </div>
        <div>
          <div className="text-zinc-500">Median · SD</div>
          <div className="font-semibold text-zinc-900">
            {fmtDec(susStats.descriptive.median, 1)} · ±{fmtDec(susStats.descriptive.sd, 1)}
          </div>
        </div>
        <div>
          <div className="text-zinc-500">vs Benchmark 68</div>
          <div className="font-semibold text-zinc-900">
            {susStats.benchmark68Delta !== null
              ? `${susStats.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susStats.benchmark68Delta, 1)} poin`
              : '—'}
          </div>
        </div>
        <div>
          <div className="text-zinc-500">Cronbach&apos;s Alpha (α)</div>
          <div className="font-semibold text-zinc-900">
            {susStats.cronbachAlpha.alpha !== null
              ? `${fmtDec(susStats.cronbachAlpha.alpha, 3)} (${susStats.cronbachAlpha.isReliable ? 'Reliabel' : 'Rendah'})`
              : 'n < 3'}
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeatmapVisualCard({
  visual,
  compact = false,
}: {
  visual: ReportTaskVisual;
  compact?: boolean;
}) {
  const aspectRatio = visual.width > 0 && visual.height > 0 ? visual.width / visual.height : 16 / 10;
  const isPortrait = aspectRatio < 0.85;

  return (
    <div className="border border-zinc-200 rounded-xl bg-white overflow-hidden break-inside-avoid flex flex-col">
      <div className="px-3 py-2 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <div className="font-semibold text-zinc-900 truncate">
            Task {visual.orderIndex}: {visual.title}
          </div>
          <div className="text-[11px] text-zinc-500 truncate">{visual.surfaceLabel}</div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-[10px] tabular-nums">
          <span className="px-2 py-0.5 rounded-full bg-zinc-200/80 text-zinc-800 font-medium">
            {visual.totalClicks} klik
          </span>
          {visual.issueClicks > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">
              {visual.issueClicks} bermasalah
            </span>
          )}
        </div>
      </div>

      <div
        className={`relative bg-zinc-100 flex items-center justify-center p-2.5 ${
          compact ? 'max-h-[240px]' : 'max-h-[320px]'
        }`}
      >
        <div
          className="relative overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xs"
          style={{
            maxHeight: compact ? '216px' : '296px',
            aspectRatio: `${visual.width} / ${visual.height}`,
            width: isPortrait ? 'auto' : '100%',
            height: isPortrait ? (compact ? '216px' : '296px') : 'auto',
          }}
        >
          <img
            src={visual.imageUrl}
            alt={`Heatmap ${visual.surfaceLabel}`}
            className="w-full h-full object-contain block select-none"
            loading="lazy"
          />
          {/* Click overlay markers */}
          <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
            {visual.points.map((pt, idx) => {
              const isIssue = pt.isWrongClick || pt.isRageClick || pt.isDeadClick;
              return (
                <span
                  key={idx}
                  style={{
                    left: `${Math.max(0, Math.min(100, pt.xPct))}%`,
                    top: `${Math.max(0, Math.min(100, pt.yPct))}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className={`absolute rounded-full ${
                    isIssue
                      ? 'w-3.5 h-3.5 bg-rose-500/55 ring-2 ring-rose-600/80'
                      : 'w-3 h-3 bg-[#0068FF]/45 ring-1 ring-[#0068FF]/70'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
