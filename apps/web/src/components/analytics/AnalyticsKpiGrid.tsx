import { useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  ChevronRight,
  Clock,
  Info,
  Layers,
  Target,
  Trophy,
} from 'lucide-react';
import {
  computeAdjustedWaldCI,
  getSauroLewisCgs,
  type ResponseTimelinePoint,
  type SusInterpretation,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import {
  MazeBlockIcon,
  MazeHeroMetricStrip,
  MazeStatTile,
} from '../maze/index.js';
import { NarrativeCard } from '../NarrativeCard.js';
import { Card } from '../ui/index.js';
import { SusRadialGauge } from './SusRadialGauge.js';

export interface FunnelItem {
  orderIndex: number;
  title: string;
  totalAttempts: number;
  unassistedSuccess: number;
  assistedSuccess: number;
  giveUp: number;
  dropOff: number;
}

export interface TaskQuadrantDatum {
  orderIndex: number;
  title: string;
  successRatePct: number;
  medianDurationSec: number;
  avgDurationSec: number;
  avgSeqScore: number | null;
  errorCount: number;
  totalAttempts: number;
}

interface AnalyticsKpiGridProps {
  studyTitle?: string;
  targetType?: 'web' | 'prototype';
  narrativeSummary?: string;
  totalSessions: number;
  completedCount: number;
  maxRespondents: number | null;
  overallCompletionRate: number;
  avgTaskDurationSec: number;
  avgSusScore: number | null;
  susInterpretation: SusInterpretation | null;
  usabilityMetrics?: UsabilityMetricsSummary;
  funnel: FunnelItem[];
  quadrantTasks?: TaskQuadrantDatum[];
  responseTimeline?: ResponseTimelinePoint[];
  inviteSources?: { source: 'direct' | 'whatsapp' | 'qr' | 'unknown'; started: number; completed: number }[];
  segmentQuotas?: { segment: string; limit: number; completed: number; active: number; remaining: number }[] | null;
  onOpenSusTab: () => void;
  onOpenTaskTab: (taskIdx: number) => void;
}

const INVITE_SOURCE_LABEL: Record<'direct' | 'whatsapp' | 'qr' | 'unknown', string> = {
  direct: 'Tautan langsung',
  whatsapp: 'WhatsApp',
  qr: 'QR Code',
  unknown: 'Tidak diketahui',
};

export function AnalyticsKpiGrid({
  studyTitle,
  targetType = 'web',
  narrativeSummary,
  totalSessions,
  completedCount,
  maxRespondents,
  overallCompletionRate,
  avgTaskDurationSec,
  avgSusScore,
  susInterpretation,
  usabilityMetrics,
  funnel,
  quadrantTasks = [],
  responseTimeline = [],
  inviteSources = [],
  segmentQuotas = null,
  onOpenSusTab,
  onOpenTaskTab,
}: AnalyticsKpiGridProps) {
  const [hoveredFunnelIdx, setHoveredFunnelIdx] = useState<number | null>(null);
  const [hoveredQuadIdx, setHoveredQuadIdx] = useState<number | null>(null);

  const quotaPct = maxRespondents
    ? Math.min(100, Math.round((completedCount / maxRespondents) * 100))
    : null;

  const learnabilityCI = usabilityMetrics
    ? computeAdjustedWaldCI(usabilityMetrics.totalSuccesses, usabilityMetrics.totalOpportunities)
    : null;

  const susCgs = avgSusScore !== null ? getSauroLewisCgs(avgSusScore) : null;
  const lowSampleWarning = totalSessions > 0 && totalSessions < 5;

  const medianOfTasksSec = (() => {
    const valid = quadrantTasks.filter((t) => t.totalAttempts > 0 && t.medianDurationSec > 0);
    if (valid.length === 0) return null;
    const avg = valid.reduce((acc, t) => acc + t.medianDurationSec, 0) / valid.length;
    return Math.round(avg * 10) / 10;
  })();

  // Identify highest-friction task for immediate researcher triage
  const bottleneck = funnel.reduce<{
    idx: number;
    item: FunnelItem;
    failPct: number;
    assistPct: number;
    frictionPct: number;
  } | null>((best, item, idx) => {
    if (item.totalAttempts <= 0) return best;
    const failCount = item.giveUp + item.dropOff;
    const failPct = Math.round((failCount / item.totalAttempts) * 100);
    const assistPct = Math.round((item.assistedSuccess / item.totalAttempts) * 100);
    const frictionPct = failPct + assistPct;
    if (frictionPct === 0) return best;
    if (!best || failPct > best.failPct || (failPct === best.failPct && frictionPct > best.frictionPct)) {
      return { idx, item, failPct, assistPct, frictionPct };
    }
    return best;
  }, null);

  const populatedQuadrantTasks = quadrantTasks.filter((t) => t.totalAttempts > 0);
  const showQuadrant = populatedQuadrantTasks.length >= 2;
  const showRecruitmentPanel =
    responseTimeline.length > 0 ||
    inviteSources.some((i) => i.started > 0) ||
    Boolean(segmentQuotas && segmentQuotas.length > 0);

  return (
    <div className="space-y-5">
      {/* Unified Overview Header & Non-Redundant 4-Metric Strip */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <MazeBlockIcon kind="overview" size="lg" />
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-mz-ink tracking-tight leading-snug">
                {studyTitle || 'Ringkasan Studi'}
              </h2>
              <div className="text-xs text-mz-muted mt-0.5 tabular-nums">
                {targetType === 'prototype' ? 'Figma Prototype Study' : 'Web Usability Study'} ·{' '}
                {funnel.length} task · {totalSessions} sesi masuk ({overallCompletionRate}% selesai)
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 shrink-0">
            <MazeStatTile
              value={
                <>
                  {completedCount}
                  {maxRespondents ? (
                    <span className="text-xs font-normal text-mz-muted">/{maxRespondents}</span>
                  ) : null}
                </>
              }
              label="Selesai"
            />
            <MazeStatTile value={`${overallCompletionRate}%`} label="Completion" />
            <MazeStatTile value={funnel.length} label="Tasks" />
          </div>
        </div>

        {lowSampleWarning && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/75 dark:bg-amber-500/10 text-[11.5px] text-amber-900 dark:text-amber-200">
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              Ukuran sampel masih kecil (n = {totalSessions}). Persentase dan interval kepercayaan 95% akan jauh lebih stabil setelah minimal 5 responden.
            </span>
          </div>
        )}

        <MazeHeroMetricStrip
          items={[
            {
              id: 'learnability',
              icon: Trophy,
              value: usabilityMetrics
                ? `${usabilityMetrics.learnabilityPct.toFixed(1)}%`
                : `${overallCompletionRate}%`,
              label: 'Learnability (Sukses Task)',
              sublabel:
                usabilityMetrics && learnabilityCI && usabilityMetrics.totalOpportunities > 0
                  ? `${usabilityMetrics.totalSuccesses}/${usabilityMetrics.totalOpportunities} · 95% CI ${learnabilityCI.lowPct}%–${learnabilityCI.highPct}%`
                  : 'Belum ada percobaan task',
              tone:
                !usabilityMetrics || usabilityMetrics.totalOpportunities === 0
                  ? 'default'
                  : usabilityMetrics.learnabilityPct >= 80
                    ? 'emerald'
                    : usabilityMetrics.learnabilityPct >= 50
                      ? 'amber'
                      : 'rose',
            },
            {
              id: 'efficiency',
              icon: Clock,
              value: `${(medianOfTasksSec ?? usabilityMetrics?.efficiencyAvgSec ?? avgTaskDurationSec).toFixed(1)}s`,
              label: medianOfTasksSec !== null ? 'Efficiency (Median)' : 'Efficiency (Rata-rata)',
              sublabel:
                medianOfTasksSec !== null
                  ? `Rata-rata ${(usabilityMetrics?.efficiencyAvgSec ?? avgTaskDurationSec).toFixed(1)} dtk per task`
                  : `Rata-rata lintas ${usabilityMetrics?.attemptedTaskCount ?? funnel.length} task`,
              tone: 'default',
            },
            {
              id: 'error_rate',
              icon: Layers,
              value: usabilityMetrics ? `${usabilityMetrics.errorRatePct.toFixed(1)}%` : '0%',
              label: 'Error Rate',
              sublabel: usabilityMetrics
                ? `${usabilityMetrics.totalErrorAttempts}/${usabilityMetrics.totalOpportunities} percobaan ada error`
                : 'Belum ada data error',
              tone:
                !usabilityMetrics || usabilityMetrics.totalOpportunities === 0
                  ? 'default'
                  : usabilityMetrics.errorRatePct > 25
                    ? 'rose'
                    : usabilityMetrics.errorRatePct > 0
                      ? 'amber'
                      : 'emerald',
            },
          ]}
        />
      </div>

      {/* Narrative + Bottleneck vs SUS Health Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 space-y-4">
          {narrativeSummary && <NarrativeCard summary={narrativeSummary} />}

          {bottleneck && (
            <button
              type="button"
              onClick={() => onOpenTaskTab(bottleneck.idx)}
              className="w-full text-left bg-mz-surface border border-mz-border utest-card-hover rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer group"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                    bottleneck.failPct > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300'
                      : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-mz-muted">Titik Friksi Utama</div>
                  <div className="text-sm font-semibold text-mz-ink truncate mt-0.5">
                    Task {bottleneck.item.orderIndex}: {bottleneck.item.title}
                  </div>
                  <div className="text-xs text-mz-muted tabular-nums mt-0.5">
                    {bottleneck.failPct > 0
                      ? `${bottleneck.failPct}% gagal / drop-off`
                      : `${bottleneck.assistPct}% butuh petunjuk`}
                    {bottleneck.failPct > 0 && bottleneck.assistPct > 0
                      ? ` · ${bottleneck.assistPct}% butuh petunjuk`
                      : ''}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-mz-accent shrink-0">
                <span className="hidden sm:inline">Periksa</span>
                <ChevronRight
                  className="w-4 h-4 group-hover:translate-x-0.5 transition-transform"
                  aria-hidden="true"
                />
              </span>
            </button>
          )}
        </div>

        {/* SUS Health & Quota Card */}
        <Card className="lg:col-span-5 overflow-hidden rounded-xl border-mz-border">
          <button
            type="button"
            onClick={onOpenSusTab}
            className="w-full p-5 text-left hover:bg-mz-tile/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between text-xs text-mz-muted mb-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Award className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                Satisfaction (Skor SUS)
              </span>
              <ChevronRight
                className="w-4 h-4 text-mz-muted group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </div>

            <SusRadialGauge
              score={avgSusScore}
              interpretation={susInterpretation}
              size="sm"
            />
          </button>

          <div className="grid grid-cols-2 divide-x divide-mz-border border-t border-mz-border bg-mz-tile">
            <div className="p-3.5">
              <div className="text-[11px] text-mz-muted">Benchmark (68)</div>
              <div className="text-sm font-semibold text-mz-ink tabular-nums mt-0.5">
                {avgSusScore !== null ? (
                  <>
                    <span
                      className={
                        avgSusScore >= 68
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }
                    >
                      {avgSusScore - 68 >= 0 ? '+' : ''}
                      {(avgSusScore - 68).toFixed(1)}
                    </span>
                    {susCgs && (
                      <span className="text-[11px] font-normal text-mz-muted ml-1.5">
                        CGS {susCgs.grade} (~P{susCgs.approxPercentile})
                      </span>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="text-[10.5px] text-mz-muted mt-0.5">
                {avgSusScore !== null
                  ? avgSusScore >= 68
                    ? 'Di atas rata-rata industri'
                    : 'Di bawah rata-rata industri'
                  : 'Belum ada data SUS'}
              </div>
            </div>

            <div className="p-3.5">
              <div className="text-[11px] text-mz-muted">Target Kuota</div>
              <div className="text-sm font-semibold text-mz-ink tabular-nums mt-0.5">
                {completedCount}
                {maxRespondents ? (
                  <span className="text-xs font-normal text-mz-muted">/{maxRespondents}</span>
                ) : (
                  <span className="text-xs font-normal text-mz-muted"> selesai</span>
                )}
              </div>
              {quotaPct !== null ? (
                <div
                  role="progressbar"
                  aria-valuenow={quotaPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Kuota responden ${quotaPct}%`}
                  className="h-1.5 w-full bg-mz-border rounded-full overflow-hidden mt-1.5"
                >
                  <div
                    className={`h-full transition-[width] duration-200 ${
                      quotaPct === 100
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-mz-accent'
                    }`}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              ) : (
                <div className="text-[10.5px] text-mz-muted tabular-nums mt-0.5">
                  Tanpa batas kuota
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Funnel per Task */}
      <Card className="p-5 space-y-4 rounded-xl border-mz-border bg-mz-surface">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-mz-ink">
              Task mana yang paling sering gagal atau butuh petunjuk?
            </h2>
            <p className="text-[11px] text-mz-muted mt-0.5">
              Arahkan kursor untuk rincian atau klik task untuk membuka tabel percobaan &amp; jalur.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-mz-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400"
                aria-hidden="true"
              />
              Sukses Murni
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" aria-hidden="true" />
              Sukses + Petunjuk
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
              Menyerah / Drop-off
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          {funnel.map((f, fIdx) => {
            const tot = Math.max(1, f.totalAttempts);
            const uPct = f.totalAttempts > 0 ? Math.round((f.unassistedSuccess / tot) * 100) : 0;
            const aPct = f.totalAttempts > 0 ? Math.round((f.assistedSuccess / tot) * 100) : 0;
            const failCount = f.giveUp + f.dropOff;
            const failPct = f.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;
            const isBottleneck = bottleneck?.idx === fIdx;
            const isHovered = hoveredFunnelIdx === fIdx;
            return (
              <button
                key={f.orderIndex}
                type="button"
                aria-label={`Task ${f.orderIndex}: ${f.title}. Murni ${uPct}%, Petunjuk ${aPct}%, Gagal ${failPct}%`}
                onClick={() => onOpenTaskTab(fIdx)}
                onMouseEnter={() => setHoveredFunnelIdx(fIdx)}
                onMouseLeave={() => setHoveredFunnelIdx(null)}
                onFocus={() => setHoveredFunnelIdx(fIdx)}
                onBlur={() => setHoveredFunnelIdx(null)}
                className={`w-full text-left space-y-2 rounded-xl border p-3 transition-colors cursor-pointer group ${
                  isHovered
                    ? 'bg-mz-tile border-mz-accent/40'
                    : isBottleneck
                      ? 'bg-mz-tile/70 border-amber-200/80 dark:border-amber-500/30 hover:bg-mz-tile'
                      : 'border-transparent hover:bg-mz-tile/70 hover:border-mz-border'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-mz-ink inline-flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-mz-surface border border-mz-border text-[10px] font-bold text-mz-muted tabular-nums shrink-0">
                      {f.orderIndex}
                    </span>
                    <span>{f.title}</span>
                    {isBottleneck && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                        Friksi tertinggi
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-2 text-[11px] text-mz-muted tabular-nums">
                    <span>
                      Murni {uPct}% · Petunjuk {aPct}% · Gagal {failPct}%
                    </span>
                    <span className="font-semibold text-mz-ink">
                      ({f.unassistedSuccess + f.assistedSuccess}/{f.totalAttempts})
                    </span>
                    <ChevronRight
                      className="w-3.5 h-3.5 text-mz-muted group-hover:translate-x-0.5 group-hover:text-mz-accent transition-transform"
                      aria-hidden="true"
                    />
                  </span>
                </div>
                <div className="h-5 w-full bg-mz-tile border border-mz-border/60 rounded-lg overflow-hidden flex text-[10px] font-semibold tabular-nums">
                  {f.unassistedSuccess > 0 && (
                    <div
                      className="bg-emerald-600 dark:bg-emerald-500 text-white flex items-center justify-center overflow-hidden transition-[width] duration-200"
                      style={{ width: `${(f.unassistedSuccess / tot) * 100}%` }}
                      title={`Sukses Murni: ${f.unassistedSuccess} (${uPct}%)`}
                    >
                      {uPct >= 14 ? `${uPct}%` : ''}
                    </div>
                  )}
                  {f.assistedSuccess > 0 && (
                    <div
                      className="bg-amber-400 text-amber-950 flex items-center justify-center overflow-hidden transition-[width] duration-200"
                      style={{ width: `${(f.assistedSuccess / tot) * 100}%` }}
                      title={`Sukses + Petunjuk: ${f.assistedSuccess} (${aPct}%)`}
                    >
                      {aPct >= 14 ? `${aPct}%` : ''}
                    </div>
                  )}
                  {failCount > 0 && (
                    <div
                      className="bg-rose-500 text-white flex items-center justify-center overflow-hidden transition-[width] duration-200"
                      style={{ width: `${(failCount / tot) * 100}%` }}
                      title={`Menyerah: ${f.giveUp} · Drop-off: ${f.dropOff} (${failPct}%)`}
                    >
                      {failPct >= 14 ? `${failPct}%` : ''}
                    </div>
                  )}
                </div>
                {isHovered && f.totalAttempts > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mz-muted tabular-nums pt-0.5">
                    <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                      Sukses Murni: {f.unassistedSuccess}
                    </span>
                    <span className="text-amber-800 dark:text-amber-300 font-medium">
                      +Petunjuk: {f.assistedSuccess}
                    </span>
                    <span className="text-rose-700 dark:text-rose-300 font-medium">
                      Menyerah: {f.giveUp}
                    </span>
                    <span className="text-rose-700 dark:text-rose-300 font-medium">
                      Drop-off: {f.dropOff}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Task Performance Quadrant Matrix (Success Rate vs Median Duration) */}
      {showQuadrant && (() => {
        const durations = populatedQuadrantTasks.map((t) =>
          t.medianDurationSec > 0 ? t.medianDurationSec : t.avgDurationSec,
        );
        const maxDur = Math.max(10, ...durations) * 1.15;
        const midDur = durations.reduce((a, b) => a + b, 0) / durations.length;
        const svgW = 560;
        const svgH = 220;
        const padL = 44;
        const padR = 20;
        const padT = 16;
        const padB = 30;
        const plotW = svgW - padL - padR;
        const plotH = svgH - padT - padB;
        const xOf = (d: number) => padL + Math.min(1, Math.max(0, d / maxDur)) * plotW;
        const yOf = (rate: number) => padT + (1 - Math.min(100, Math.max(0, rate)) / 100) * plotH;
        const midX = xOf(midDur);
        const midY = yOf(75);
        const hoveredTask = hoveredQuadIdx !== null ? populatedQuadrantTasks[hoveredQuadIdx] : null;

        return (
          <Card className="p-5 space-y-3 rounded-xl border-mz-border bg-mz-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-mz-accent" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-mz-ink">
                    Kuadran Performa Task (Keberhasilan vs Durasi)
                  </h2>
                  <p className="text-[11px] text-mz-muted">
                    Kiri atas = Lancar &amp; cepat · Kanan bawah = Kritis (lambat &amp; sering gagal). Klik titik untuk memeriksa task.
                  </p>
                </div>
              </div>
              {hoveredTask && (
                <div className="px-2.5 py-1 rounded-lg bg-mz-tile border border-mz-border text-[11px] text-mz-ink tabular-nums">
                  <strong>T{hoveredTask.orderIndex}:</strong> {hoveredTask.successRatePct}% sukses ·{' '}
                  {(hoveredTask.medianDurationSec || hoveredTask.avgDurationSec).toFixed(1)} dtk
                  {hoveredTask.avgSeqScore !== null ? ` · SEQ ${hoveredTask.avgSeqScore}/7` : ''}
                </div>
              )}
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                role="img"
                aria-label="Diagram kuadran performa task berdasarkan keberhasilan dan durasi"
                className="w-full min-w-[420px] h-auto select-none"
              >
                {/* Quadrant tint backgrounds */}
                <rect
                  x={padL}
                  y={padT}
                  width={Math.max(0, midX - padL)}
                  height={Math.max(0, midY - padT)}
                  className="fill-emerald-500/8"
                />
                <rect
                  x={midX}
                  y={padT}
                  width={Math.max(0, padL + plotW - midX)}
                  height={Math.max(0, midY - padT)}
                  className="fill-amber-500/8"
                />
                <rect
                  x={padL}
                  y={midY}
                  width={plotW}
                  height={Math.max(0, padT + plotH - midY)}
                  className="fill-rose-500/7"
                />

                {/* Grid & threshold guides */}
                <line
                  x1={padL}
                  y1={midY}
                  x2={padL + plotW}
                  y2={midY}
                  stroke="currentColor"
                  strokeDasharray="4 3"
                  className="text-mz-border-strong opacity-70"
                />
                <line
                  x1={midX}
                  y1={padT}
                  x2={midX}
                  y2={padT + plotH}
                  stroke="currentColor"
                  strokeDasharray="4 3"
                  className="text-mz-border-strong opacity-70"
                />

                {/* Axes */}
                <line
                  x1={padL}
                  y1={padT}
                  x2={padL}
                  y2={padT + plotH}
                  stroke="currentColor"
                  className="text-mz-border"
                />
                <line
                  x1={padL}
                  y1={padT + plotH}
                  x2={padL + plotW}
                  y2={padT + plotH}
                  stroke="currentColor"
                  className="text-mz-border"
                />

                {/* Labels */}
                <text x={padL + 6} y={padT + 12} className="fill-emerald-700 dark:fill-emerald-400 text-[9px] font-semibold">
                  Lancar &amp; Cepat
                </text>
                <text x={padL + plotW - 6} y={padT + 12} textAnchor="end" className="fill-amber-700 dark:fill-amber-400 text-[9px] font-semibold">
                  Sukses tapi Lambat
                </text>
                <text x={padL + plotW - 6} y={padT + plotH - 6} textAnchor="end" className="fill-rose-700 dark:fill-rose-400 text-[9px] font-semibold">
                  Kritis / Perlu Perbaikan
                </text>

                {[0, 50, 75, 100].map((v) => (
                  <text
                    key={v}
                    x={padL - 6}
                    y={yOf(v) + 3}
                    textAnchor="end"
                    className="fill-current text-mz-muted text-[9px]"
                  >
                    {v}%
                  </text>
                ))}
                <text
                  x={padL + plotW / 2}
                  y={svgH - 6}
                  textAnchor="middle"
                  className="fill-current text-mz-muted text-[9.5px]"
                >
                  Median Durasi Task (detik) · rata-rata {midDur.toFixed(1)} dtk
                </text>

                {/* Task Bubbles */}
                {populatedQuadrantTasks.map((t, qIdx) => {
                  const dur = t.medianDurationSec > 0 ? t.medianDurationSec : t.avgDurationSec;
                  const cx = xOf(dur);
                  const cy = yOf(t.successRatePct);
                  const r = Math.min(15, Math.max(9, 9 + Math.min(6, t.errorCount)));
                  const fillCls =
                    t.successRatePct >= 75
                      ? dur <= midDur
                        ? 'fill-emerald-600 dark:fill-emerald-400'
                        : 'fill-amber-500 dark:fill-amber-400'
                      : 'fill-rose-600 dark:fill-rose-400';
                  const originalIdx = funnel.findIndex((f) => f.orderIndex === t.orderIndex);
                  return (
                    <g
                      key={t.orderIndex}
                      className="cursor-pointer"
                      onClick={() => onOpenTaskTab(originalIdx >= 0 ? originalIdx : qIdx)}
                      onMouseEnter={() => setHoveredQuadIdx(qIdx)}
                      onMouseLeave={() => setHoveredQuadIdx(null)}
                    >
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        className={`${fillCls} opacity-90 hover:opacity-100 stroke-white dark:stroke-zinc-900 stroke-2 transition-all`}
                      />
                      <text
                        x={cx}
                        y={cy + 3.5}
                        textAnchor="middle"
                        className="fill-white dark:fill-zinc-950 text-[9.5px] font-bold pointer-events-none"
                      >
                        T{t.orderIndex}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </Card>
        );
      })()}

      {/* Recruitment & Response Trend Panel (cleanly below core findings) */}
      {showRecruitmentPanel && (
        <Card className="p-5 space-y-4 rounded-xl border-mz-border bg-mz-surface">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-mz-accent" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-mz-ink">
                Tren Responden, Sumber Undangan &amp; Kuota
              </h2>
              <p className="text-[11px] text-mz-muted">
                Pemantauan masuknya responden harian, saluran undangan, dan pemenuhan kuota segmen.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Daily Trend Bar Chart */}
            {responseTimeline.length > 0 && (() => {
              const maxDay = Math.max(1, ...responseTimeline.map((d) => d.started));
              const recent = responseTimeline.slice(-14);
              return (
                <div className="lg:col-span-6 rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-mz-ink">Tren Harian (14 Hari Terakhir)</span>
                    <div className="flex items-center gap-2.5 text-[10.5px] text-mz-muted">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-emerald-600 dark:bg-emerald-400" />
                        Selesai
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-zinc-300 dark:bg-zinc-600" />
                        Mulai
                      </span>
                    </div>
                  </div>
                  <div className="flex items-end gap-1.5 h-24 pt-2">
                    {recent.map((pt) => {
                      const totalH = Math.max(8, Math.round((pt.started / maxDay) * 100));
                      const compH =
                        pt.started > 0 ? Math.round((pt.completed / pt.started) * 100) : 0;
                      const shortDate = pt.date.slice(5);
                      return (
                        <div
                          key={pt.date}
                          className="flex-1 flex flex-col items-center gap-1 h-full justify-end min-w-0"
                          title={`${pt.date}: ${pt.started} masuk, ${pt.completed} selesai`}
                        >
                          <span className="text-[9.5px] font-semibold text-mz-muted tabular-nums">
                            {pt.started}
                          </span>
                          <div className="w-full max-w-[26px] flex-1 flex items-end">
                            <div
                              className="w-full rounded-t-md bg-zinc-200 dark:bg-zinc-700 overflow-hidden flex flex-col justify-end"
                              style={{ height: `${totalH}%` }}
                            >
                              <div
                                className="w-full bg-emerald-600 dark:bg-emerald-400 transition-all"
                                style={{ height: `${compH}%` }}
                              />
                            </div>
                          </div>
                          <span className="text-[9px] text-mz-muted tabular-nums truncate w-full text-center">
                            {shortDate}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Invite Sources */}
            {inviteSources.some((item) => item.started > 0) && (
              <div className="lg:col-span-6 rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-2">
                <div className="text-xs font-semibold text-mz-ink">Sumber Undangan</div>
                <div className="space-y-2 text-xs tabular-nums">
                  {inviteSources
                    .filter((item) => item.started > 0)
                    .map((item) => {
                      const rate = item.started
                        ? Math.round((100 * item.completed) / item.started)
                        : 0;
                      return (
                        <div key={item.source} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-mz-ink font-medium">
                              {INVITE_SOURCE_LABEL[item.source]}
                            </span>
                            <span className="text-mz-muted">
                              {item.completed}/{item.started} selesai ({rate}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-mz-tile overflow-hidden">
                            <div
                              className="h-full rounded-full bg-mz-accent"
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Segment Quotas with Progress Bars */}
            {segmentQuotas && segmentQuotas.length > 0 && (
              <div className="lg:col-span-12 rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-mz-ink">Progres Kuota Segmen</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs tabular-nums">
                  {segmentQuotas.map((row) => {
                    const pct =
                      row.limit > 0
                        ? Math.min(100, Math.round((row.completed / row.limit) * 100))
                        : 0;
                    return (
                      <div
                        key={row.segment}
                        className="rounded-lg border border-mz-border bg-mz-surface p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-mz-ink truncate">{row.segment}</span>
                          <span className="font-semibold text-mz-ink shrink-0">
                            {row.completed}/{row.limit}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-mz-tile overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 100
                                ? 'bg-emerald-600 dark:bg-emerald-400'
                                : 'bg-mz-accent'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-mz-muted">
                          <span>Aktif: {row.active}</span>
                          <span>Sisa: {row.remaining}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
