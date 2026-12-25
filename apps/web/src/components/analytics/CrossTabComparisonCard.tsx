import { useState } from 'react';
import { Grid3X3, Sparkles, Table2 } from 'lucide-react';
import type {
  InviteSource,
  SegmentCrossTabGroup,
  SegmentCrossTabRow,
  ViewportBucket,
} from '@utest/shared';

interface CrossTabComparisonCardProps {
  groups: SegmentCrossTabGroup[];
  activeViewport: 'all' | ViewportBucket;
  activeInviteSource?: 'all' | InviteSource | 'unknown';
  activeProfileFilters?: Record<string, string>;
  activeProfileField?: string;
  activeProfileValue?: string;
  onSelectSegment: (filter: SegmentCrossTabRow['filterParam']) => void;
}

function susTintClass(score: number | null): string {
  if (score === null) return 'text-ios-secondary';
  if (score > 70) {
    return 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
  }
  if (score >= 50) {
    return 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
  }
  return 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
}

function cellRateTint(rate: number, attempts: number): string {
  if (attempts === 0) return 'text-mz-muted';
  if (rate >= 80) {
    return 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  if (rate >= 50) {
    return 'bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200';
  }
  return 'bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300';
}

export function CrossTabComparisonCard({
  groups,
  activeViewport,
  activeInviteSource = 'all',
  activeProfileFilters = {},
  activeProfileField = '',
  activeProfileValue = '',
  onSelectSegment,
}: CrossTabComparisonCardProps) {
  const [selectedDimId, setSelectedDimId] = useState(groups[0]?.dimensionId ?? '');
  const [viewMode, setViewMode] = useState<'summary' | 'task_matrix'>('summary');

  if (groups.length === 0) return null;

  const activeGroup = groups.find((g) => g.dimensionId === selectedDimId) ?? groups[0];
  const sampleTasks = activeGroup.rows.find((r) => (r.taskBreakdown?.length ?? 0) > 0)?.taskBreakdown ?? [];
  const hasTaskMatrix = sampleTasks.length > 0;
  const sig = activeGroup.significance;

  const isRowActive = (row: SegmentCrossTabRow): boolean => {
    if (row.isTotal) {
      const hasProfile =
        Object.keys(activeProfileFilters).length > 0 || Boolean(activeProfileValue);
      return activeViewport === 'all' && activeInviteSource === 'all' && !hasProfile;
    }
    if (row.filterParam.viewport) {
      return activeViewport === row.filterParam.viewport;
    }
    if (row.filterParam.inviteSource) {
      return activeInviteSource === row.filterParam.inviteSource;
    }
    if (row.filterParam.profileFieldId && row.filterParam.profileValue) {
      return (
        activeProfileFilters[row.filterParam.profileFieldId] === row.filterParam.profileValue ||
        (activeProfileField === row.filterParam.profileFieldId &&
          activeProfileValue === row.filterParam.profileValue)
      );
    }
    return false;
  };

  return (
    <section className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-mz-border flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-mz-ink">Perbandingan Segmen (Cross-Tab)</h2>
          <span className="text-[11px] text-mz-muted">Klik baris untuk filter</span>
          {sig && (
            <span
              title={`${sig.bestLabel} vs ${sig.worstLabel}: selisih ${sig.gapPct}% (${sig.label})`}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold tabular-nums ${
                sig.significant
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                  : 'bg-mz-tile text-mz-muted border-mz-border'
              }`}
            >
              <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
              Gap {sig.gapPct}% · {sig.label}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasTaskMatrix && (
            <div
              role="group"
              aria-label="Tampilan cross-tab"
              className="inline-flex items-center rounded-lg bg-mz-tile border border-mz-border p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'summary'}
                onClick={() => setViewMode('summary')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                  viewMode === 'summary'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Table2 className="w-3 h-3" aria-hidden="true" />
                Ringkasan
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'task_matrix'}
                onClick={() => setViewMode('task_matrix')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                  viewMode === 'task_matrix'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Grid3X3 className="w-3 h-3" aria-hidden="true" />
                Per Task
              </button>
            </div>
          )}

          {groups.length > 1 && (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-mz-tile border border-mz-border p-0.5 text-xs">
              {groups.map((g) => {
                const active = g.dimensionId === activeGroup.dimensionId;
                return (
                  <button
                    key={g.dimensionId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedDimId(g.dimensionId)}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                        : 'text-mz-muted hover:text-mz-ink'
                    }`}
                  >
                    {g.dimensionLabel}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        {viewMode === 'task_matrix' && hasTaskMatrix ? (
          <table className="w-full text-xs text-left border-collapse tabular-nums">
            <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="sticky left-0 z-10 bg-mz-tile border-r border-mz-border px-4 py-2.5 font-semibold">
                  {activeGroup.dimensionLabel}
                </th>
                <th className="px-3 py-2.5 font-semibold text-right">n</th>
                {sampleTasks.map((t) => (
                  <th
                    key={t.missionId}
                    title={t.title}
                    className="px-3 py-2.5 font-semibold text-center whitespace-nowrap"
                  >
                    Task {t.orderIndex}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-semibold text-right">SUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mz-border">
              {activeGroup.rows.map((row) => {
                const selected = isRowActive(row);
                return (
                  <tr
                    key={row.segmentKey}
                    onClick={() => onSelectSegment(row.filterParam)}
                    className={`cursor-pointer transition-colors ${
                      row.isTotal
                        ? 'bg-mz-tile/70 font-semibold text-mz-ink'
                        : selected
                          ? 'bg-mz-accent-soft/50 font-medium text-mz-ink'
                          : 'hover:bg-mz-tile/50 text-mz-ink'
                    }`}
                  >
                    <td className="sticky left-0 z-10 bg-mz-surface border-r border-mz-border px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{row.segmentLabel}</span>
                        {selected && !row.isTotal && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-white font-medium">
                            Aktif
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{row.respondentCount}</td>
                    {(row.taskBreakdown ?? []).map((tb) => (
                      <td
                        key={tb.missionId}
                        title={`${tb.title}: ${tb.successCount}/${tb.attempts} sukses · rata-rata ${tb.avgDurationSec} dtk`}
                        className={`px-3 py-2 text-center ${cellRateTint(tb.successRatePct, tb.attempts)}`}
                      >
                        {tb.attempts > 0 ? (
                          <div className="leading-tight">
                            <div className="font-semibold">{tb.successRatePct}%</div>
                            <div className="text-[10px] opacity-75">{tb.avgDurationSec}s</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-right">
                      {row.avgSusScore !== null ? row.avgSusScore.toFixed(1) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs text-left border-collapse tabular-nums">
            <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="px-4 py-2.5 font-semibold">{activeGroup.dimensionLabel}</th>
                <th className="px-3 py-2.5 font-semibold text-right">Resp.</th>
                <th className="px-3 py-2.5 font-semibold text-right">Learnability</th>
                <th className="px-3 py-2.5 font-semibold text-right">Efficiency</th>
                <th className="px-3 py-2.5 font-semibold text-right">Error Rate</th>
                <th className="px-3 py-2.5 font-semibold text-right">SUS</th>
                <th className="px-3 py-2.5 font-semibold">Kategori</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mz-border">
              {activeGroup.rows.map((row) => {
                const selected = isRowActive(row);
                return (
                  <tr
                    key={row.segmentKey}
                    onClick={() => onSelectSegment(row.filterParam)}
                    className={`cursor-pointer transition-colors ${
                      row.isTotal
                        ? 'bg-mz-tile/70 font-semibold text-mz-ink'
                        : selected
                          ? 'bg-mz-accent-soft/50 font-medium text-mz-ink'
                          : 'hover:bg-mz-tile/50 text-mz-ink'
                    }`}
                  >
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{row.segmentLabel}</span>
                        {selected && !row.isTotal && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-white font-medium">
                            Aktif
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{row.respondentCount}</td>
                    <td className="px-3 py-2.5 text-right">{row.learnabilityPct.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right">{row.efficiencyAvgSec.toFixed(1)} dtk</td>
                    <td className="px-3 py-2.5 text-right">{row.errorRatePct.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right">
                      {row.avgSusScore !== null ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full font-medium ${susTintClass(row.avgSusScore)}`}
                        >
                          {row.avgSusScore.toFixed(1)}
                        </span>
                      ) : (
                        <span className="text-mz-muted">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-mz-muted whitespace-nowrap">
                      {row.avgSusScore !== null ? `${row.susGrade} · ${row.susAcceptability}` : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
