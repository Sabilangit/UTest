import { AlertTriangle, Award, ChevronRight, Clock, Layers, Trophy } from 'lucide-react';
import type { SusInterpretation, UsabilityMetricsSummary } from '@utest/shared';
import {
  MazeBlockIcon,
  MazeHeroMetricStrip,
  MazeStatTile,
} from '../maze/index.js';
import { NarrativeCard } from '../NarrativeCard.js';
import { Card } from '../ui/index.js';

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

  const clampedSus = avgSusScore !== null ? Math.max(0, Math.min(100, avgSusScore)) : null;
  const susBarCls =
    avgSusScore === null
      ? 'bg-ios-fill'
      : avgSusScore > 70
        ? 'bg-emerald-600 dark:bg-emerald-400'
        : avgSusScore >= 50
          ? 'bg-amber-500 dark:bg-amber-400'
          : 'bg-rose-600 dark:bg-rose-400';

  const susPillCls =
    avgSusScore === null
      ? 'bg-ios-fill-secondary text-ios-secondary border-ios-sep'
      : avgSusScore > 70
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
        : avgSusScore >= 50
          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';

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
            <div className="flex items-center justify-between text-xs text-mz-muted">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Award className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                Skor SUS Keseluruhan
              </span>
              <ChevronRight
                className="w-4 h-4 text-mz-muted group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </div>

            <div className="flex items-baseline justify-between gap-2 mt-2">
              <span className="text-3xl font-bold text-mz-ink tabular-nums tracking-[-0.03em]">
                {avgSusScore !== null ? avgSusScore.toFixed(1) : '-'}
              </span>
              {avgSusScore !== null && susInterpretation && (
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${susPillCls}`}
                >
                  Grade {susInterpretation.grade} · {susInterpretation.adjective}
                </span>
              )}
            </div>

            {clampedSus !== null ? (
              <div className="mt-3 space-y-1">
                <div
                  className="relative h-2 w-full bg-mz-tile rounded-full overflow-hidden"
                  title="Skor 0 sampai 100 (Acceptable > 70, Grade B >= 68)"
                >
                  <div
                    className={`h-full transition-[width] duration-200 ease-[var(--ease-out)] ${susBarCls}`}
                    style={{ width: `${clampedSus}%` }}
                  />
                  <span
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 left-[50%] w-px bg-mz-ink/30"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 left-[70%] w-0.5 bg-mz-ink/45"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-mz-muted tabular-nums">
                  <span>{susInterpretation ? susInterpretation.acceptability : 'Skala 0-100'}</span>
                  <span>Acceptable &gt; 70</span>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-mz-muted mt-2">Belum ada data SUS</div>
            )}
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
        <Card className="overflow-hidden">
          <div className="px-4 py-2.5 border-b border-ios-sep flex items-center justify-between">
            <h2 className="text-xs font-semibold text-ios-ink">
              Ringkasan 4 Metrik Usability
            </h2>
            <span className="text-[11px] text-ios-secondary tabular-nums">
              {usabilityMetrics.totalOpportunities} percobaan task
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-ios-sep">
            <div className="px-4 py-3">
              <div className="text-[11px] text-ios-secondary">Learnability</div>
              <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                {usabilityMetrics.learnabilityPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-ios-secondary tabular-nums">
                {usabilityMetrics.totalSuccesses}/{usabilityMetrics.totalOpportunities} berhasil
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-ios-secondary">Efficiency</div>
              <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                {usabilityMetrics.efficiencyAvgSec.toFixed(2)}{' '}
                <span className="text-xs font-normal text-ios-secondary">dtk</span>
              </div>
              <div className="text-[11px] text-ios-secondary tabular-nums">
                Rata-rata {usabilityMetrics.attemptedTaskCount} task
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-ios-secondary">Error Rate</div>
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
              <div className="text-[11px] text-ios-secondary tabular-nums">
                {usabilityMetrics.totalErrorAttempts}/{usabilityMetrics.totalOpportunities} ada error
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-ios-secondary">Satisfaction (SUS)</div>
              <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                {avgSusScore !== null ? avgSusScore.toFixed(1) : '-'}
              </div>
              <div className="text-[11px] text-ios-secondary">
                {susInterpretation
                  ? `${susInterpretation.acceptability} · Grade ${susInterpretation.grade}`
                  : 'Belum tersedia'}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Funnel per Task */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ios-ink">
              Task mana yang paling sering gagal atau butuh petunjuk?
            </h2>
            <p className="text-[11px] text-ios-secondary mt-0.5">
              Klik salah satu task untuk memeriksa tabel percobaan dan rekaman sesi.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ios-secondary">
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
            return (
              <button
                key={f.orderIndex}
                type="button"
                aria-label={`Task ${f.orderIndex}: ${f.title}. Murni ${uPct}%, Petunjuk ${aPct}%, Gagal ${failPct}%`}
                onClick={() => onOpenTaskTab(fIdx)}
                className={`w-full text-left space-y-1.5 rounded-xl p-2.5 transition-colors cursor-pointer group ${
                  isBottleneck
                    ? 'bg-ios-fill-secondary hover:bg-ios-fill'
                    : 'hover:bg-ios-fill-secondary'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ios-ink inline-flex items-center gap-2">
                    <span>
                      Task {f.orderIndex}: {f.title}
                    </span>
                    {isBottleneck && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                        Friksi tertinggi
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-2 text-[11px] text-ios-secondary tabular-nums">
                    <span>
                      Murni {uPct}% · Petunjuk {aPct}% · Gagal {failPct}%
                    </span>
                    <span className="font-semibold text-ios-ink">
                      ({f.unassistedSuccess + f.assistedSuccess}/{f.totalAttempts})
                    </span>
                    <ChevronRight
                      className="w-3.5 h-3.5 text-ios-secondary group-hover:translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </span>
                </div>
                <div className="h-3.5 w-full bg-ios-fill rounded-full overflow-hidden flex">
                  <div
                    className="bg-emerald-600 dark:bg-emerald-400 transition-[width] duration-200"
                    style={{ width: `${(f.unassistedSuccess / tot) * 100}%` }}
                    title={`Sukses Murni: ${f.unassistedSuccess} (${uPct}%)`}
                  />
                  <div
                    className="bg-amber-400 transition-[width] duration-200"
                    style={{ width: `${(f.assistedSuccess / tot) * 100}%` }}
                    title={`Sukses + Petunjuk: ${f.assistedSuccess} (${aPct}%)`}
                  />
                  <div
                    className="bg-rose-500 transition-[width] duration-200"
                    style={{ width: `${(failCount / tot) * 100}%` }}
                    title={`Menyerah / Drop-off: ${failCount} (${failPct}%)`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
