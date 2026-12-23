import { useState } from 'react';
import type { SegmentCrossTabGroup, SegmentCrossTabRow, ViewportBucket } from '@utest/shared';

interface CrossTabComparisonCardProps {
  groups: SegmentCrossTabGroup[];
  activeViewport: 'all' | ViewportBucket;
  activeProfileField: string;
  activeProfileValue: string;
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

export function CrossTabComparisonCard({
  groups,
  activeViewport,
  activeProfileField,
  activeProfileValue,
  onSelectSegment,
}: CrossTabComparisonCardProps) {
  const [selectedDimId, setSelectedDimId] = useState(groups[0]?.dimensionId ?? '');
  if (groups.length === 0) return null;

  const activeGroup = groups.find((g) => g.dimensionId === selectedDimId) ?? groups[0];

  const isRowActive = (row: SegmentCrossTabRow): boolean => {
    if (row.isTotal) {
      return activeViewport === 'all' && !activeProfileValue;
    }
    if (row.filterParam.viewport) {
      return activeViewport === row.filterParam.viewport;
    }
    if (row.filterParam.profileFieldId && row.filterParam.profileValue) {
      return (
        activeProfileField === row.filterParam.profileFieldId &&
        activeProfileValue === row.filterParam.profileValue
      );
    }
    return false;
  };

  return (
    <section className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
      <div className="px-4 py-3 border-b border-ios-sep flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-ios-ink">Perbandingan Segmen (Cross-Tab)</h2>
          <span className="text-[11px] text-ios-secondary">Klik baris untuk filter</span>
        </div>

        {groups.length > 1 && (
          <div className="inline-flex items-center gap-1 rounded-xl bg-ios-fill p-0.5 text-xs">
            {groups.map((g) => {
              const active = g.dimensionId === activeGroup.dimensionId;
              return (
                <button
                  key={g.dimensionId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedDimId(g.dimensionId)}
                  className={`px-2.5 py-1 rounded-[9px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                      : 'text-ios-secondary hover:text-ios-ink'
                  }`}
                >
                  {g.dimensionLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse tabular-nums">
          <thead className="bg-ios-fill-secondary text-ios-secondary border-b border-ios-sep">
            <tr>
              <th className="px-4 py-2 font-medium">{activeGroup.dimensionLabel}</th>
              <th className="px-3 py-2 font-medium text-right">Resp.</th>
              <th className="px-3 py-2 font-medium text-right">Learnability</th>
              <th className="px-3 py-2 font-medium text-right">Efficiency</th>
              <th className="px-3 py-2 font-medium text-right">Error Rate</th>
              <th className="px-3 py-2 font-medium text-right">SUS</th>
              <th className="px-3 py-2 font-medium">Kategori</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ios-sep">
            {activeGroup.rows.map((row) => {
              const selected = isRowActive(row);
              return (
                <tr
                  key={row.segmentKey}
                  onClick={() => onSelectSegment(row.filterParam)}
                  className={`cursor-pointer transition-colors ${
                    row.isTotal
                      ? 'bg-ios-fill-secondary/70 font-semibold text-ios-ink'
                      : selected
                        ? 'bg-zinc-100 dark:bg-ios-fill font-medium text-ios-ink'
                        : 'hover:bg-ios-fill-secondary text-ios-ink'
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
                      <span className="text-ios-secondary">-</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-ios-secondary whitespace-nowrap">
                    {row.avgSusScore !== null ? `${row.susGrade} · ${row.susAcceptability}` : '-'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
