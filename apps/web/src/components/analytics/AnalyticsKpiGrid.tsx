import { useState } from 'react';
import { AlertTriangle, Award, ChevronRight, Clock, Layers, Trophy } from 'lucide-react';
import type { SusInterpretation, UsabilityMetricsSummary } from '@utest/shared';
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
  onOpenSusTab: () => void;
  onOpenTaskTab: (taskIdx: number) => void;
}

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
  onOpenSusTab,
  onOpenTaskTab,
}: AnalyticsKpiGridProps) {
  const [hoveredFunnelIdx, setHoveredFunnelIdx] = useState<number | null>(null);
  const quotaPct = maxRespondents
    ? Math.min(100, Math.round((completedCount / maxRespondents) * 100))
    : null;

  const completionLevel =
    overallCompletionRate >= 80
      ? {
          bar: 'bg-emerald-600 dark:bg-emerald-400',
          text: 'text-emerald-700 dark:text-emerald-300',
          label: 'Baik',
        }
      : overallCompletionRate >= 50
        ? {
            bar: 'bg-amber-500 dark:bg-amber-400',
            text: 'text-amber-800 dark:text-amber-300',
            label: 'Cukup',
          }
        : {
            bar: 'bg-rose-600 dark:bg-rose-400',
            text: 'text-rose-700 dark:text-rose-300',
            label: 'Rendah',
          };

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

  return (
    <div className="space-y-5">
      {/* Maze Report Intro & Overview Header Card (17.png & 18.png) */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <MazeBlockIcon kind="overview" size="lg" />
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-mz-ink tracking-tight leading-snug">
                {studyTitle || 'Ringkasan Studi'}
              </h2>
              <div className="text-xs text-mz-muted mt-0.5 tabular-nums">
                {targetType === 'prototype' ? 'Figma Prototype Study' : 'Web Usability Study'} ·{' '}
                {funnel.length} task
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
              label="Responses"
            />
            <MazeStatTile
              value={`${avgTaskDurationSec}s`}
              label="Avg. duration"
            />
            <MazeStatTile
              value={funnel.length}
              label="Tasks"
            />
          </div>
        </div>

        <MazeHeroMetricStrip
          items={[
            {
              id: 'completion',
              icon: Trophy,
              value: `${overallCompletionRate}%`,
              label: 'Completion rate',
              sublabel: totalSessions > 0 ? `${completionLevel.label} · ${totalSessions} sesi masuk` : 'Belum ada sesi',
              tone:
                totalSessions === 0
                  ? 'default'
                  : overallCompletionRate >= 80
                    ? 'emerald'
                    : overallCompletionRate >= 50
                      ? 'amber'
                      : 'rose',
            },
            {
              id: 'sus',
              icon: Award,
              value: avgSusScore !== null ? avgSusScore.toFixed(1) : '—',
              label: 'Skor SUS',
              sublabel: susInterpretation
                ? `Grade ${susInterpretation.grade} · ${susInterpretation.acceptability}`
                : 'Belum ada data SUS',
              tone:
                avgSusScore === null
                  ? 'default'
                  : avgSusScore > 70
                    ? 'emerald'
                    : avgSusScore >= 50
                      ? 'amber'
                      : 'rose',
            },
            {
              id: 'efficiency',
              icon: usabilityMetrics ? Layers : Clock,
              value: usabilityMetrics
                ? `${usabilityMetrics.errorRatePct.toFixed(1)}%`
                : `${avgTaskDurationSec}s`,
              label: usabilityMetrics ? 'Error rate' : 'Durasi rata-rata',
              sublabel: usabilityMetrics
                ? `${usabilityMetrics.totalErrorAttempts}/${usabilityMetrics.totalOpportunities} percobaan ada error`
                : 'Per task',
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
                  <div className="text-[11px] font-semibold text-mz-muted">
                    Titik Friksi Utama
                  </div>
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

        {/* Unified Study Health Scorecard */}
        <Card className="lg:col-span-5 overflow-hidden rounded-xl border-mz-border">
          <button
            type="button"
            onClick={onOpenSusTab}
            className="w-full p-5 text-left hover:bg-mz-tile/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between text-xs text-mz-muted mb-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Award className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                Skor SUS Keseluruhan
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

          <div className="grid grid-cols-3 divide-x divide-mz-border border-t border-mz-border bg-mz-tile">
            <div className="p-3.5">
              <div className="text-[11px] text-mz-muted">Responden</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {completedCount}
                {maxRespondents ? (
                  <span className="text-xs font-normal text-mz-muted">/{maxRespondents}</span>
                ) : null}
              </div>
              {quotaPct !== null ? (
                <div
                  role="progressbar"
                  aria-valuenow={quotaPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Kuota responden ${quotaPct}%`}
                  className="h-1 w-full bg-mz-border rounded-full overflow-hidden mt-1.5"
                >
                  <div
                    className={`h-full transition-[width] duration-200 ease-[var(--ease-out)] ${
                      quotaPct === 100
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-mz-accent'
                    }`}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              ) : (
                <div className="text-[11px] text-mz-muted tabular-nums mt-0.5">
                  {totalSessions} masuk
                </div>
              )}
            </div>

            <div className="p-3.5">
              <div className="text-[11px] text-mz-muted">Completion</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {overallCompletionRate}%
              </div>
              {totalSessions > 0 ? (
                <div className={`text-[11px] font-medium mt-0.5 ${completionLevel.text}`}>
                  {completionLevel.label}
                </div>
              ) : (
                <div className="text-[11px] text-mz-muted mt-0.5">Sesi selesai</div>
              )}
            </div>

            <div className="p-3.5">
              <div className="text-[11px] text-mz-muted">Durasi Rata-rata</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {avgTaskDurationSec}{' '}
                <span className="text-xs font-normal text-mz-muted">dtk</span>
              </div>
              <div className="text-[11px] text-mz-muted mt-0.5">Per task</div>
            </div>
          </div>
        </Card>
      </div>

      {/* Ringkasan 4 Metrik Usability */}
      {usabilityMetrics && usabilityMetrics.totalOpportunities > 0 && (
        <Card className="overflow-hidden rounded-xl border-mz-border bg-mz-surface">
          <div className="px-4 py-2.5 border-b border-mz-border flex items-center justify-between">
            <h2 className="text-xs font-semibold text-mz-ink">
              Ringkasan 4 Metrik Usability
            </h2>
            <span className="text-[11px] text-mz-muted tabular-nums">
              {usabilityMetrics.totalOpportunities} percobaan task
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-mz-border">
            <div className="px-4 py-3">
              <div className="text-[11px] text-mz-muted">Learnability</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {usabilityMetrics.learnabilityPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-mz-muted tabular-nums">
                {usabilityMetrics.totalSuccesses}/{usabilityMetrics.totalOpportunities} berhasil
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-mz-muted">Efficiency</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {usabilityMetrics.efficiencyAvgSec.toFixed(2)}{' '}
                <span className="text-xs font-normal text-mz-muted">dtk</span>
              </div>
              <div className="text-[11px] text-mz-muted tabular-nums">
                Rata-rata {usabilityMetrics.attemptedTaskCount} task
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-mz-muted">Error Rate</div>
              <div
                className={`text-lg font-semibold tabular-nums mt-0.5 ${
                  usabilityMetrics.errorRatePct > 25
                    ? 'text-rose-700 dark:text-rose-300'
                    : usabilityMetrics.errorRatePct > 0
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {usabilityMetrics.errorRatePct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-mz-muted tabular-nums">
                {usabilityMetrics.totalErrorAttempts}/{usabilityMetrics.totalOpportunities} ada error
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-mz-muted">Satisfaction (SUS)</div>
              <div className="text-lg font-semibold text-mz-ink tabular-nums mt-0.5">
                {avgSusScore !== null ? avgSusScore.toFixed(1) : '-'}
              </div>
              <div className="text-[11px] text-mz-muted">
                {susInterpretation
                  ? `${susInterpretation.acceptability} · Grade ${susInterpretation.grade}`
                  : 'Belum tersedia'}
              </div>
            </div>
          </div>
        </Card>
      )}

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
              <span
                className="w-2.5 h-2.5 rounded-sm bg-amber-400"
                aria-hidden="true"
              />
              Sukses + Petunjuk
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm bg-rose-500"
                aria-hidden="true"
              />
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
    </div>
  );
}
