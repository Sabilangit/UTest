import { Award, CheckCircle2, ChevronRight, Clock, Users } from 'lucide-react';
import type { SusInterpretation } from '@utest/shared';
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
  totalSessions: number;
  completedCount: number;
  maxRespondents: number | null;
  overallCompletionRate: number;
  avgTaskDurationSec: number;
  avgSusScore: number | null;
  susInterpretation: SusInterpretation | null;
  funnel: FunnelItem[];
  onOpenSusTab: () => void;
  onOpenTaskTab: (taskIdx: number) => void;
}

export function AnalyticsKpiGrid({
  totalSessions,
  completedCount,
  maxRespondents,
  overallCompletionRate,
  avgTaskDurationSec,
  avgSusScore,
  susInterpretation,
  funnel,
  onOpenSusTab,
  onOpenTaskTab,
}: AnalyticsKpiGridProps) {
  const quotaPct = maxRespondents
    ? Math.min(100, Math.round((completedCount / maxRespondents) * 100))
    : null;

  const completionLevel =
    overallCompletionRate >= 80
      ? { bar: 'bg-emerald-600', text: 'text-emerald-700', label: 'Baik' }
      : overallCompletionRate >= 50
        ? { bar: 'bg-amber-500', text: 'text-amber-700', label: 'Cukup' }
        : { bar: 'bg-rose-600', text: 'text-rose-700', label: 'Rendah' };

  const clampedSus = avgSusScore !== null ? Math.max(0, Math.min(100, avgSusScore)) : null;
  const susBarCls =
    avgSusScore === null
      ? 'bg-zinc-300'
      : avgSusScore >= 68
        ? 'bg-emerald-600'
        : avgSusScore >= 50
          ? 'bg-amber-500'
          : 'bg-rose-600';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Responden</span>
            <Users className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
            {completedCount}
            {maxRespondents ? ` / ${maxRespondents}` : ''}
          </div>
          {quotaPct !== null && (
            <div
              role="progressbar"
              aria-valuenow={quotaPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Kuota responden ${quotaPct}%`}
              className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden mt-2"
            >
              <div
                className={`h-1 transition-all ${
                  quotaPct === 100 ? 'bg-emerald-600' : 'bg-zinc-900'
                }`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          )}
          <div className="text-[11px] text-zinc-500 tabular-nums mt-1">
            {totalSessions} total sesi masuk
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Completion Rate</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-1">
            <span className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight">
              {overallCompletionRate}%
            </span>
            {totalSessions > 0 && (
              <span className={`text-[11px] font-medium ${completionLevel.text}`}>
                {completionLevel.label}
              </span>
            )}
          </div>
          {totalSessions > 0 && (
            <div
              role="progressbar"
              aria-valuenow={overallCompletionRate}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Completion rate ${overallCompletionRate}%`}
              className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden mt-2"
            >
              <div
                className={`h-1 transition-all ${completionLevel.bar}`}
                style={{ width: `${Math.min(100, Math.max(0, overallCompletionRate))}%` }}
              />
            </div>
          )}
          <div className="text-[11px] text-zinc-500 mt-1">Sesi selesai penuh</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Rata-rata Durasi Task</span>
            <Clock className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
            {avgTaskDurationSec} dtk
          </div>
          <div className="text-[11px] text-zinc-500 mt-1">Waktu aktif per task</div>
        </Card>

        <button
          type="button"
          onClick={onOpenSusTab}
          className="bg-white border border-zinc-200 utest-card-hover rounded-lg p-4 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Skor SUS</span>
            <Award className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight">
              {avgSusScore !== null ? avgSusScore.toFixed(1) : '—'}
            </span>
            {avgSusScore !== null && susInterpretation && (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  avgSusScore >= 68
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : avgSusScore >= 50
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                Grade {susInterpretation.grade} • {susInterpretation.adjective}
              </span>
            )}
          </div>
          {clampedSus !== null && (
            <div
              className="relative h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden mt-2"
              title="Skor 0–100 (ambang baik 68)"
            >
              <div
                className={`h-full transition-all ${susBarCls}`}
                style={{ width: `${clampedSus}%` }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 left-[68%] w-px bg-zinc-900/40"
              />
            </div>
          )}
          <div className="text-[11px] text-zinc-500 mt-1 flex items-center justify-between">
            <span>{susInterpretation ? susInterpretation.acceptability : 'Belum ada data SUS'}</span>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* Funnel per Task */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-900">Funnel per Task</h2>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" /> Sukses
              Murni
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" aria-hidden="true" /> Sukses +
              Petunjuk
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" aria-hidden="true" /> Menyerah
              / Drop-off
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
            return (
              <button
                key={f.orderIndex}
                type="button"
                aria-label={`Task ${f.orderIndex}: ${f.title}. Murni ${uPct}%, Petunjuk ${aPct}%, Gagal ${failPct}%`}
                onClick={() => onOpenTaskTab(fIdx)}
                className="w-full text-left space-y-1.5 hover:bg-zinc-50 rounded-md p-2.5 -mx-2.5 transition-colors cursor-pointer group"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-800">
                    Task {f.orderIndex}: {f.title}
                  </span>
                  <span className="inline-flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                    <span>
                      Murni {uPct}% · Petunjuk {aPct}% · Gagal {failPct}%
                    </span>
                    <span className="font-medium text-zinc-700">
                      ({f.unassistedSuccess + f.assistedSuccess}/{f.totalAttempts})
                    </span>
                    <ChevronRight
                      className="w-3.5 h-3.5 text-zinc-400 group-hover:translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </span>
                </div>
                <div className="h-3 w-full bg-zinc-100 rounded-full overflow-hidden flex">
                  <div
                    className="bg-emerald-600"
                    style={{ width: `${(f.unassistedSuccess / tot) * 100}%` }}
                    title={`Sukses Murni: ${f.unassistedSuccess} (${uPct}%)`}
                  />
                  <div
                    className="bg-amber-400"
                    style={{ width: `${(f.assistedSuccess / tot) * 100}%` }}
                    title={`Sukses + Petunjuk: ${f.assistedSuccess} (${aPct}%)`}
                  />
                  <div
                    className="bg-rose-500"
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
