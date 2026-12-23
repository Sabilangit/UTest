import { AlertTriangle, ArrowDownRight, Filter, TrendingDown } from 'lucide-react';
import type { StudyDropoffFunnel } from '@utest/shared';

interface StudyDropoffFunnelCardProps {
  funnel?: StudyDropoffFunnel | null;
  onOpenTaskTab?: (taskIndex: number) => void;
  onOpenSusTab?: () => void;
}

export function StudyDropoffFunnelCard({
  funnel,
  onOpenTaskTab,
  onOpenSusTab,
}: StudyDropoffFunnelCardProps) {
  if (!funnel || funnel.totalStarted === 0 || funnel.stages.length === 0) {
    return null;
  }

  const biggestStage = funnel.biggestDropStageId
    ? funnel.stages.find((s) => s.id === funnel.biggestDropStageId)
    : null;

  return (
    <section
      aria-labelledby="study-dropoff-funnel-title"
      className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="w-4 h-4 text-mz-accent" aria-hidden="true" />
            <h2 id="study-dropoff-funnel-title" className="text-sm font-semibold text-mz-ink">
              End-to-End Drop-off Funnel Studi
            </h2>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-mz-tile border border-mz-border text-mz-ink tabular-nums">
              Retensi {funnel.overallRetentionPct}% ({funnel.totalCompleted}/{funnel.totalStarted})
            </span>
          </div>
          <p className="text-xs text-mz-muted">
            Perjalanan responden dari masuk sesi hingga selesai seluruh alur studi.
          </p>
        </div>

        {biggestStage && funnel.biggestDropCount > 0 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 tabular-nums">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Drop terbesar: −{funnel.biggestDropCount} di {biggestStage.shortLabel}
          </div>
        )}
      </div>

      <div className="space-y-2.5">
        {funnel.stages.map((stage, idx) => {
          const isBiggestDrop =
            funnel.biggestDropStageId === stage.id && stage.droppedFromPrev > 0;
          const isClickableTask = stage.kind === 'mission' && typeof stage.taskOrderIndex === 'number' && Boolean(onOpenTaskTab);
          const isClickableSus = stage.kind === 'post_survey' && Boolean(onOpenSusTab);
          const clickable = isClickableTask || isClickableSus;

          const barColor =
            stage.kind === 'completed'
              ? 'bg-emerald-600 dark:bg-emerald-400'
              : isBiggestDrop
                ? 'bg-rose-500 dark:bg-rose-400'
                : stage.kind === 'session_started'
                  ? 'bg-mz-ink'
                  : 'bg-mz-accent';

          const handleClick = () => {
            if (isClickableTask && onOpenTaskTab && typeof stage.taskOrderIndex === 'number') {
              onOpenTaskTab(Math.max(0, stage.taskOrderIndex - 1));
            } else if (isClickableSus && onOpenSusTab) {
              onOpenSusTab();
            }
          };

          return (
            <div
              key={stage.id}
              className={`rounded-xl border p-3 transition-colors ${
                isBiggestDrop
                  ? 'border-rose-200 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/5'
                  : 'border-mz-border bg-mz-canvas/45'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-mz-surface border border-mz-border text-[10px] font-bold text-mz-muted tabular-nums shrink-0">
                    {idx + 1}
                  </span>
                  {clickable ? (
                    <button
                      type="button"
                      onClick={handleClick}
                      className="font-semibold text-mz-ink hover:text-mz-accent hover:underline truncate text-left cursor-pointer"
                    >
                      {stage.label}
                    </button>
                  ) : (
                    <span className="font-semibold text-mz-ink truncate">{stage.label}</span>
                  )}
                  {stage.subtitle && (
                    <span className="hidden sm:inline text-[11px] text-mz-muted truncate">
                      · {stage.subtitle}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  {idx > 0 && stage.droppedFromPrev > 0 && (
                    <span
                      title={`Turun ${stage.droppedFromPrev} responden (${stage.dropPctFromPrev}%) dari tahap sebelumnya`}
                      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                        isBiggestDrop
                          ? 'bg-rose-100/90 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40'
                          : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      }`}
                    >
                      <TrendingDown className="w-3 h-3" aria-hidden="true" />
                      −{stage.droppedFromPrev} (−{stage.dropPctFromPrev}%)
                    </span>
                  )}
                  {idx > 0 && stage.droppedFromPrev === 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[10.5px] text-emerald-700 dark:text-emerald-400 font-medium">
                      <ArrowDownRight className="w-3 h-3" aria-hidden="true" />
                      100% lanjut
                    </span>
                  )}
                  <span className="font-bold text-mz-ink">{stage.count}</span>
                  <span className="text-[11px] text-mz-muted w-11 text-right">
                    {stage.pctOfStart}%
                  </span>
                </div>
              </div>

              <div className="h-2 w-full rounded-full bg-mz-tile overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${Math.max(stage.count > 0 ? 3 : 0, stage.pctOfStart)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
