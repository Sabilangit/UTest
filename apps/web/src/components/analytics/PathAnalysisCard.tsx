import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Columns2,
  GitBranch,
  List,
  Network,
  Play,
  Repeat2,
  XCircle,
} from 'lucide-react';
import type { MissionPathAnalysis, PathOutcome } from '@utest/shared';

type PathGroup = MissionPathAnalysis['paths'][number];
import { apiFetch } from '../../api/client.js';
import { prefetchSessionReplay } from '../../utils/routePreload.js';

interface PathAnalysisCardProps {
  studyId: string;
  targetType: 'web' | 'prototype';
  analysis?: MissionPathAnalysis | null;
  isLoading?: boolean;
  readOnly?: boolean;
  retestLink?: {
    sourceStudyId: string;
    sourceMissionId: string;
    targetMissionId: string;
  } | null;
}

function PathFlowDiagram({ analysis }: { analysis: MissionPathAnalysis }) {
  const transitions = analysis.transitions ?? [];

  const graph = useMemo(() => {
    const colMap = new Map<
      number,
      Map<string, { key: string; label: string; count: number; issueClicks: number }>
    >();
    const touchNode = (depth: number, key: string, label: string, count: number, issue: number) => {
      let col = colMap.get(depth);
      if (!col) {
        col = new Map();
        colMap.set(depth, col);
      }
      const prev = col.get(key);
      if (prev) {
        prev.count = Math.max(prev.count, count);
        prev.issueClicks += issue;
      } else {
        col.set(key, { key, label, count, issueClicks: issue });
      }
    };

    const incomingCount = new Map<string, number>();
    const outgoingCount = new Map<string, number>();
    for (const e of transitions) {
      const fId = `${e.fromDepth}:${e.fromKey}`;
      const tId = `${e.toDepth}:${e.toKey}`;
      outgoingCount.set(fId, (outgoingCount.get(fId) ?? 0) + e.count);
      incomingCount.set(tId, (incomingCount.get(tId) ?? 0) + e.count);
    }

    for (const e of transitions) {
      const fId = `${e.fromDepth}:${e.fromKey}`;
      const tId = `${e.toDepth}:${e.toKey}`;
      touchNode(
        e.fromDepth,
        e.fromKey,
        e.fromLabel,
        Math.max(outgoingCount.get(fId) ?? e.count, incomingCount.get(fId) ?? 0),
        e.issueClicks,
      );
      touchNode(
        e.toDepth,
        e.toKey,
        e.toLabel,
        Math.max(incomingCount.get(tId) ?? e.count, outgoingCount.get(tId) ?? 0),
        0,
      );
    }

    const depths = Array.from(colMap.keys()).sort((a, b) => a - b).slice(0, 6);
    const colW = 165;
    const gapX = 56;
    const nodeH = 44;
    const gapY = 14;
    const padX = 16;
    const padY = 26;

    const positions = new Map<
      string,
      { x: number; y: number; w: number; h: number; label: string; count: number; issueClicks: number }
    >();
    let maxRows = 1;

    depths.forEach((d, cIdx) => {
      const items = Array.from(colMap.get(d)!.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
      maxRows = Math.max(maxRows, items.length);
      items.forEach((node, rIdx) => {
        positions.set(`${d}:${node.key}`, {
          x: padX + cIdx * (colW + gapX),
          y: padY + rIdx * (nodeH + gapY),
          w: colW,
          h: nodeH,
          label: node.label,
          count: node.count,
          issueClicks: node.issueClicks,
        });
      });
    });

    const width = Math.max(460, padX * 2 + depths.length * colW + Math.max(0, depths.length - 1) * gapX);
    const height = Math.max(150, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * gapY);
    return { depths, positions, width, height };
  }, [transitions]);

  if (transitions.length === 0) {
    return (
      <div className="text-xs text-mz-muted text-center py-6 border border-dashed border-mz-border rounded-xl">
        Belum ada transisi antar langkah yang tercatat untuk diagram alur.
      </div>
    );
  }

  const maxEdge = Math.max(1, ...transitions.map((t) => t.count));

  return (
    <div className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3 overflow-x-auto">
      <svg
        width={graph.width}
        height={graph.height}
        viewBox={`0 0 ${graph.width} ${graph.height}`}
        role="img"
        aria-label="Diagram alur transisi langkah responden"
        className="block select-none"
      >
        {graph.depths.map((d, cIdx) => (
          <text
            key={`hdr-${d}`}
            x={16 + cIdx * (165 + 56) + 82}
            y={14}
            textAnchor="middle"
            className="fill-current text-mz-muted text-[10px] font-semibold uppercase"
          >
            Langkah {d + 1}
          </text>
        ))}

        {/* Curved weighted edges */}
        {transitions.map((edge, idx) => {
          const fromPos = graph.positions.get(`${edge.fromDepth}:${edge.fromKey}`);
          const toPos = graph.positions.get(`${edge.toDepth}:${edge.toKey}`);
          if (!fromPos || !toPos) return null;
          const x1 = fromPos.x + fromPos.w;
          const y1 = fromPos.y + fromPos.h / 2;
          const x2 = toPos.x;
          const y2 = toPos.y + toPos.h / 2;
          const cx = (x1 + x2) / 2;
          const strokeW = Math.max(1.5, Math.min(10, (edge.count / maxEdge) * 9));
          return (
            <g key={`edge-${idx}`}>
              <path
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={edge.issueClicks > 0 ? '#E11D48' : '#2563EB'}
                strokeOpacity={0.32}
                strokeWidth={strokeW}
              />
              <title>{`${edge.fromLabel} → ${edge.toLabel}: ${edge.count} responden (${edge.pct}%)`}</title>
              <text
                x={cx}
                y={(y1 + y2) / 2 - 4}
                textAnchor="middle"
                className="fill-current text-mz-ink text-[9.5px] font-semibold"
              >
                {edge.count} ({edge.pct}%)
              </text>
            </g>
          );
        })}

        {/* Nodes */}
        {Array.from(graph.positions.entries()).map(([id, pos]) => {
          const hasIssue = pos.issueClicks > 0;
          const shortLabel = pos.label.length > 21 ? `${pos.label.slice(0, 19)}…` : pos.label;
          return (
            <g key={id}>
              <rect
                x={pos.x}
                y={pos.y}
                width={pos.w}
                height={pos.h}
                rx={8}
                className={
                  hasIssue
                    ? 'fill-rose-50 dark:fill-rose-950/60 stroke-rose-300 dark:stroke-rose-500/50'
                    : 'fill-white dark:fill-zinc-900 stroke-zinc-200 dark:stroke-zinc-700'
                }
                strokeWidth={1.25}
              />
              <title>{`${pos.label} · ${pos.count} kunjungan${hasIssue ? ` · ${pos.issueClicks} klik bermasalah` : ''}`}</title>
              <text
                x={pos.x + 10}
                y={pos.y + 18}
                className="fill-current text-mz-ink text-[10.5px] font-semibold"
              >
                {shortLabel}
              </text>
              <text
                x={pos.x + 10}
                y={pos.y + 33}
                className="fill-current text-mz-muted text-[9.5px]"
              >
                {pos.count} resp.{hasIssue ? ` · !${pos.issueClicks} friksi` : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

type PathCompareMode = 'off' | 'device' | 'outcome' | 'retest';

const OUTCOME_META: Record<
  PathOutcome,
  {
    label: string;
    pillCls: string;
    barCls: string;
    icon: typeof CheckCircle2;
  }
> = {
  direct_success: {
    label: 'Sukses Langsung',
    pillCls:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    barCls: 'bg-emerald-600 dark:bg-emerald-400',
    icon: CheckCircle2,
  },
  indirect_success: {
    label: 'Sukses Tidak Langsung',
    pillCls:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    barCls: 'bg-amber-400 dark:bg-amber-400',
    icon: Repeat2,
  },
  failed: {
    label: 'Gagal / Drop-off',
    pillCls:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    barCls: 'bg-rose-500 dark:bg-rose-400',
    icon: XCircle,
  },
};

function CompactPathColumn({
  title,
  badgeTone,
  totalSessions,
  directPct,
  indirectPct,
  failedPct,
  paths,
  loading,
  emptyLabel,
}: {
  title: string;
  badgeTone: 'accent' | 'emerald' | 'rose' | 'neutral';
  totalSessions: number;
  directPct?: number;
  indirectPct?: number;
  failedPct?: number;
  paths: PathGroup[];
  loading?: boolean;
  emptyLabel: string;
}) {
  const pillCls =
    badgeTone === 'emerald'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : badgeTone === 'rose'
        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
        : badgeTone === 'accent'
          ? 'bg-mz-accent-soft text-mz-accent border-mz-accent-border'
          : 'bg-mz-tile text-mz-ink border-mz-border';

  return (
    <div className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border font-semibold ${pillCls}`}>
          {title}
        </span>
        <span className="text-[11px] text-mz-muted tabular-nums">
          <strong className="text-mz-ink">{totalSessions}</strong> sesi
        </span>
      </div>

      {loading ? (
        <div className="space-y-2">
          <div className="h-2.5 w-full bg-mz-tile animate-pulse rounded-full" />
          <div className="h-16 w-full bg-mz-tile animate-pulse rounded-lg" />
        </div>
      ) : (
        <>
          {typeof directPct === 'number' &&
            typeof indirectPct === 'number' &&
            typeof failedPct === 'number' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Langsung {directPct}%
                  </span>
                  <span className="text-amber-700 dark:text-amber-400">
                    Muter {indirectPct}%
                  </span>
                  <span className="text-rose-700 dark:text-rose-400">
                    Gagal {failedPct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-mz-tile overflow-hidden flex">
                  {directPct > 0 && (
                    <div className="bg-emerald-600 dark:bg-emerald-400" style={{ width: `${directPct}%` }} />
                  )}
                  {indirectPct > 0 && (
                    <div className="bg-amber-400" style={{ width: `${indirectPct}%` }} />
                  )}
                  {failedPct > 0 && (
                    <div className="bg-rose-500" style={{ width: `${failedPct}%` }} />
                  )}
                </div>
              </div>
            )}

          {paths.length === 0 ? (
            <div className="text-xs text-mz-muted text-center py-5 border border-dashed border-mz-border rounded-lg">
              {emptyLabel}
            </div>
          ) : (
            <div className="space-y-2">
              {paths.slice(0, 4).map((path, i) => (
                <div
                  key={path.signature}
                  className="rounded-lg border border-mz-border bg-mz-surface p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="font-semibold text-mz-ink">
                      #{i + 1} · {path.pct}% ({path.respondentCount} resp.)
                    </span>
                    <span className="text-mz-muted">
                      {path.steps.length} langkah · {path.avgDurationSec} dtk
                    </span>
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[10.5px]">
                    {path.steps.map((st, sIdx) => (
                      <div key={`${st.key}-${sIdx}`} className="flex items-center gap-1 shrink-0">
                        <span
                          title={st.label}
                          className={`px-2 py-0.5 rounded border max-w-[130px] truncate ${
                            st.issueClicks > 0
                              ? 'border-rose-300 bg-rose-50/70 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200'
                              : 'border-mz-border bg-mz-tile/70 text-mz-ink'
                          }`}
                        >
                          {st.label}
                        </span>
                        {sIdx < path.steps.length - 1 && (
                          <ArrowRight className="w-3 h-3 text-mz-muted shrink-0" aria-hidden="true" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PathAnalysisCard({
  studyId,
  targetType,
  analysis,
  isLoading = false,
  readOnly = false,
  retestLink = null,
}: PathAnalysisCardProps) {
  const queryClient = useQueryClient();
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | PathOutcome>('all');
  const [compareMode, setCompareMode] = useState<PathCompareMode>('off');
  const [viewMode, setViewMode] = useState<'list' | 'flow'>('list');
  const [showAllPaths, setShowAllPaths] = useState(false);
  const [expandedSig, setExpandedSig] = useState<string | null>(null);

  const canCompareRetest = Boolean(
    retestLink && analysis && retestLink.targetMissionId === analysis.missionId,
  );

  const desktopQuery = useQuery({
    queryKey: ['paths-compare', studyId, analysis?.missionId, 'desktop'],
    queryFn: () =>
      apiFetch<{ tasks: MissionPathAnalysis[] }>(
        `/api/studies/${studyId}/paths?missionId=${encodeURIComponent(analysis!.missionId)}&viewport=desktop`,
      ),
    enabled: compareMode === 'device' && Boolean(analysis?.missionId),
    staleTime: 30_000,
  });

  const mobileQuery = useQuery({
    queryKey: ['paths-compare', studyId, analysis?.missionId, 'mobile'],
    queryFn: () =>
      apiFetch<{ tasks: MissionPathAnalysis[] }>(
        `/api/studies/${studyId}/paths?missionId=${encodeURIComponent(analysis!.missionId)}&viewport=mobile`,
      ),
    enabled: compareMode === 'device' && Boolean(analysis?.missionId),
    staleTime: 30_000,
  });

  const retestBeforeQuery = useQuery({
    queryKey: ['paths-compare-retest', retestLink?.sourceStudyId, retestLink?.sourceMissionId],
    queryFn: () =>
      apiFetch<{ tasks: MissionPathAnalysis[] }>(
        `/api/studies/${retestLink!.sourceStudyId}/paths?missionId=${encodeURIComponent(retestLink!.sourceMissionId)}`,
      ),
    enabled: compareMode === 'retest' && canCompareRetest,
    staleTime: 30_000,
  });

  if (isLoading) {
    return (
      <section className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
        <div className="h-5 w-44 bg-mz-tile animate-pulse rounded-md" />
        <div className="h-3 w-full bg-mz-tile animate-pulse rounded-full" />
        <div className="h-24 w-full bg-mz-tile animate-pulse rounded-xl" />
      </section>
    );
  }

  if (!analysis || analysis.totalSessions === 0) {
    return null;
  }

  const filteredPaths =
    outcomeFilter === 'all'
      ? analysis.paths
      : analysis.paths.filter((p) => p.outcome === outcomeFilter);

  return (
    <section className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-mz-accent" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-mz-ink">
              Analisis Jalur (Path Analysis)
            </h3>
            {analysis.expectedShortestSteps !== null && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-mz-tile border border-mz-border text-mz-muted tabular-nums">
                Jalur optimal: ≤{analysis.expectedShortestSteps} layar
              </span>
            )}
          </div>
          <p className="text-xs text-mz-muted">
            Memetakan jalur nyata responden ({targetType === 'prototype' ? 'layar ke layar' : 'URL ke URL'}) dan mengelompokkan rute paling sering ditempuh.
          </p>
        </div>

        {/* Compare Mode + View Mode + Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <div
              role="group"
              aria-label="Mode perbandingan jalur"
              className="inline-flex flex-wrap items-center rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
            >
              <span className="inline-flex items-center px-1.5 text-mz-muted">
                <Columns2 className="w-3 h-3" aria-hidden="true" />
              </span>
              {(
                [
                  { id: 'off', label: 'Tunggal' },
                  { id: 'device', label: 'Desktop vs Mobile' },
                  { id: 'outcome', label: 'Sukses vs Gagal' },
                  ...(canCompareRetest ? [{ id: 'retest' as const, label: 'Before vs After' }] : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={compareMode === opt.id}
                  onClick={() => setCompareMode(opt.id)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    compareMode === opt.id
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {compareMode === 'off' && (
            <div
              role="group"
              aria-label="Tampilan jalur"
              className="inline-flex items-center rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <List className="w-3 h-3" aria-hidden="true" />
                Daftar Rute
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'flow'}
                onClick={() => setViewMode('flow')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                  viewMode === 'flow'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Network className="w-3 h-3" aria-hidden="true" />
                Diagram Alur
              </button>
            </div>
          )}

          {compareMode === 'off' && viewMode === 'list' && (
            <div
              role="group"
              aria-label="Filter tipe jalur"
              className="inline-flex flex-wrap rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
            >
              {(
                [
                  { id: 'all', label: `Semua (${analysis.paths.length})` },
                  { id: 'direct_success', label: `Langsung (${analysis.directSuccessCount})` },
                  { id: 'indirect_success', label: `Muter / Hint (${analysis.indirectSuccessCount})` },
                  { id: 'failed', label: `Gagal (${analysis.failedCount})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={outcomeFilter === item.id}
                  onClick={() => setOutcomeFilter(item.id)}
                  className={`px-2.5 py-1 rounded-md font-medium tabular-nums cursor-pointer transition-colors ${
                    outcomeFilter === item.id
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Side-by-Side Comparison View */}
      {compareMode === 'device' && (() => {
        const dPath = desktopQuery.data?.tasks[0] ?? null;
        const mPath = mobileQuery.data?.tasks[0] ?? null;
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <CompactPathColumn
              title="Desktop"
              badgeTone="accent"
              totalSessions={dPath?.totalSessions ?? 0}
              directPct={dPath?.directSuccessPct ?? 0}
              indirectPct={dPath?.indirectSuccessPct ?? 0}
              failedPct={dPath?.failedPct ?? 0}
              paths={dPath?.paths ?? []}
              loading={desktopQuery.isLoading}
              emptyLabel="Belum ada sesi Desktop pada task ini."
            />
            <CompactPathColumn
              title="Mobile"
              badgeTone="neutral"
              totalSessions={mPath?.totalSessions ?? 0}
              directPct={mPath?.directSuccessPct ?? 0}
              indirectPct={mPath?.indirectSuccessPct ?? 0}
              failedPct={mPath?.failedPct ?? 0}
              paths={mPath?.paths ?? []}
              loading={mobileQuery.isLoading}
              emptyLabel="Belum ada sesi Mobile pada task ini."
            />
          </div>
        );
      })()}

      {compareMode === 'outcome' && (() => {
        const successPaths = analysis.paths.filter((p) => p.outcome !== 'failed');
        const failedPaths = analysis.paths.filter((p) => p.outcome === 'failed');
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <CompactPathColumn
              title="Jalur Sukses (Langsung + Dibantu)"
              badgeTone="emerald"
              totalSessions={analysis.directSuccessCount + analysis.indirectSuccessCount}
              paths={successPaths}
              emptyLabel="Belum ada jalur sukses pada task ini."
            />
            <CompactPathColumn
              title="Jalur Gagal / Drop-off"
              badgeTone="rose"
              totalSessions={analysis.failedCount}
              paths={failedPaths}
              emptyLabel="Tidak ada responden yang gagal pada task ini."
            />
          </div>
        );
      })()}

      {compareMode === 'retest' && canCompareRetest && (() => {
        const beforePath = retestBeforeQuery.data?.tasks[0] ?? null;
        const deltaDirect =
          beforePath && beforePath.totalSessions > 0 && analysis.totalSessions > 0
            ? Math.round((analysis.directSuccessPct - beforePath.directSuccessPct) * 10) / 10
            : null;
        return (
          <div className="space-y-2.5">
            {deltaDirect !== null && (
              <div className="text-xs text-mz-muted tabular-nums flex items-center gap-2">
                <span>Perubahan Direct Success:</span>
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    deltaDirect >= 0
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                  }`}
                >
                  {deltaDirect >= 0 ? `+${deltaDirect}%` : `${deltaDirect}%`}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <CompactPathColumn
                title="Before (Studi Awal)"
                badgeTone="neutral"
                totalSessions={beforePath?.totalSessions ?? 0}
                directPct={beforePath?.directSuccessPct ?? 0}
                indirectPct={beforePath?.indirectSuccessPct ?? 0}
                failedPct={beforePath?.failedPct ?? 0}
                paths={beforePath?.paths ?? []}
                loading={retestBeforeQuery.isLoading}
                emptyLabel="Belum ada data jalur pada studi awal."
              />
              <CompactPathColumn
                title="After (Retest Saat Ini)"
                badgeTone="emerald"
                totalSessions={analysis.totalSessions}
                directPct={analysis.directSuccessPct}
                indirectPct={analysis.indirectSuccessPct}
                failedPct={analysis.failedPct}
                paths={analysis.paths}
                emptyLabel="Belum ada data jalur pada studi retest."
              />
            </div>
          </div>
        );
      })()}

      {/* Single Mode Breakdown + Grouped Paths */}
      {compareMode === 'off' && (
        <>

      {/* 3-Column Maze Outcome Breakdown */}
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl border border-mz-border bg-mz-tile/60 px-3.5 py-2.5">
            <div className="text-[11px] text-mz-muted">Direct Success</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
              <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {analysis.directSuccessPct}%
              </span>
              <span className="text-xs text-mz-muted">({analysis.directSuccessCount})</span>
            </div>
          </div>
          <div className="rounded-xl border border-mz-border bg-mz-tile/60 px-3.5 py-2.5">
            <div className="text-[11px] text-mz-muted">Indirect / Assisted</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
              <span className="text-lg font-bold text-amber-700 dark:text-amber-400">
                {analysis.indirectSuccessPct}%
              </span>
              <span className="text-xs text-mz-muted">({analysis.indirectSuccessCount})</span>
            </div>
          </div>
          <div className="rounded-xl border border-mz-border bg-mz-tile/60 px-3.5 py-2.5">
            <div className="text-[11px] text-mz-muted">Give-up / Drop-off</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
              <span className="text-lg font-bold text-rose-700 dark:text-rose-400">
                {analysis.failedPct}%
              </span>
              <span className="text-xs text-mz-muted">({analysis.failedCount})</span>
            </div>
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-mz-tile overflow-hidden flex">
          {analysis.directSuccessPct > 0 && (
            <div
              className="bg-emerald-600 dark:bg-emerald-400"
              style={{ width: `${analysis.directSuccessPct}%` }}
            />
          )}
          {analysis.indirectSuccessPct > 0 && (
            <div
              className="bg-amber-400"
              style={{ width: `${analysis.indirectSuccessPct}%` }}
            />
          )}
          {analysis.failedPct > 0 && (
            <div
              className="bg-rose-500"
              style={{ width: `${analysis.failedPct}%` }}
            />
          )}
        </div>
      </div>

      {/* Flow Diagram or Grouped Paths List */}
      {viewMode === 'flow' ? (
        <PathFlowDiagram analysis={analysis} />
      ) : (
        <div className="space-y-2.5">
          {filteredPaths.length === 0 ? (
            <div className="text-xs text-mz-muted text-center py-6 border border-dashed border-mz-border rounded-xl">
              Tidak ada jalur responden pada kategori ini.
            </div>
          ) : (
            (showAllPaths ? filteredPaths : filteredPaths.slice(0, 8)).map((path, idx) => {
              const meta = OUTCOME_META[path.outcome];
              const OutcomeIcon = meta.icon;
              const isExpanded = expandedSig === path.signature;
              return (
                <div
                  key={path.signature}
                  className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-mz-muted tabular-nums">
                        #{idx + 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.pillCls}`}
                      >
                        <OutcomeIcon className="w-3 h-3" aria-hidden="true" />
                        {meta.label}
                      </span>
                      {path.hasLoop && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                          Bolak-balik
                        </span>
                      )}
                      <span className="text-mz-muted tabular-nums">
                        {path.steps.length} langkah · rata-rata {path.avgDurationSec} dtk
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 tabular-nums">
                      <span className="font-bold text-mz-ink">
                        {path.pct}%{' '}
                        <span className="font-normal text-mz-muted">
                          ({path.respondentCount} resp.)
                        </span>
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => setExpandedSig(isExpanded ? null : path.signature)}
                          className="text-[11px] font-semibold text-mz-accent hover:underline cursor-pointer"
                        >
                          {isExpanded ? 'Tutup Responden' : 'Lihat Responden'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Horizontal Visual Step Flow */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {path.steps.map((step, sIdx) => (
                      <div key={`${step.key}-${sIdx}`} className="flex items-center gap-1.5 shrink-0">
                        {step.imageUrl ? (
                          <div
                            className={`w-[86px] rounded-lg border overflow-hidden bg-mz-surface ${
                              step.issueClicks > 0
                                ? 'border-rose-300 dark:border-rose-500/50'
                                : 'border-mz-border'
                            }`}
                          >
                            <div className="h-[64px] bg-mz-tile flex items-center justify-center overflow-hidden p-1">
                              <img
                                src={step.imageUrl}
                                alt={step.label}
                                loading="lazy"
                                className="max-h-full max-w-full object-contain rounded-xs"
                              />
                            </div>
                            <div className="px-1.5 py-1 border-t border-mz-border">
                              <div
                                className="text-[10px] font-medium text-mz-ink truncate"
                                title={step.label}
                              >
                                {step.label}
                              </div>
                              <div className="text-[9px] text-mz-muted tabular-nums flex items-center justify-between">
                                <span>{step.clickCount} klik</span>
                                {step.issueClicks > 0 && (
                                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                    !{step.issueClicks}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`px-2.5 py-1.5 rounded-lg border text-xs bg-mz-surface max-w-[200px] ${
                              step.issueClicks > 0
                                ? 'border-rose-300 dark:border-rose-500/50'
                                : 'border-mz-border'
                            }`}
                          >
                            <div
                              className="font-mono text-[11px] font-medium text-mz-ink truncate"
                              title={step.label}
                            >
                              {step.label}
                            </div>
                            <div className="text-[10px] text-mz-muted tabular-nums mt-0.5 flex items-center gap-1.5">
                              <span>{step.clickCount} klik</span>
                              {step.issueClicks > 0 && (
                                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                  · {step.issueClicks} isu
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                        {sIdx < path.steps.length - 1 && (
                          <ArrowRight
                            className="w-3.5 h-3.5 text-mz-muted/70 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Expandable Respondent Replay Links (deep-linked to missionId) */}
                  {!readOnly && isExpanded && (
                    <div className="pt-2.5 border-t border-mz-border flex flex-wrap gap-1.5">
                      {path.participants.map((p) => (
                        <Link
                          key={p.sessionId}
                          to={`/studies/${studyId}/sessions/${p.sessionId}?missionId=${encodeURIComponent(analysis.missionId)}`}
                          onMouseEnter={() => prefetchSessionReplay(queryClient, studyId, p.sessionId)}
                          onFocus={() => prefetchSessionReplay(queryClient, studyId, p.sessionId)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface hover:border-mz-accent text-xs text-mz-ink transition-colors tabular-nums"
                        >
                          <Play className="w-3 h-3 text-mz-accent" aria-hidden="true" />
                          <span className="font-semibold">{p.participantCode}</span>
                          <span className="text-mz-muted">{p.durationSec} dtk</span>
                          {p.usedHint && (
                            <span className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">
                              +Hint
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {filteredPaths.length > 8 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowAllPaths((v) => !v)}
                className="text-xs font-semibold text-mz-accent hover:underline cursor-pointer"
              >
                {showAllPaths
                  ? 'Tampilkan 8 rute teratas'
                  : `Tampilkan semua ${filteredPaths.length} rute`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Drop-off / Friction Screen Hotspots */}
      {analysis.dropoffHotspots.length > 0 && (
        <div className="pt-3 border-t border-mz-border space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-mz-ink">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Titik Friksi &amp; Drop-off Tertinggi</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {analysis.dropoffHotspots.slice(0, 4).map((h) => (
              <div
                key={h.key}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-mz-border bg-mz-tile/60 text-xs tabular-nums"
              >
                <span className="font-medium text-mz-ink truncate max-w-[160px]" title={h.label}>
                  {h.label}
                </span>
                {h.dropOffCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                    {h.dropOffCount} berhenti
                  </span>
                )}
                {h.issueClickCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                    {h.issueClickCount} salah/rage klik
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}
