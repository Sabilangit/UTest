import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Eye, EyeOff, Film, Play, Search, Trash2 } from 'lucide-react';
import type { SessionQualityFlag } from '@utest/shared';
import { EmptyState } from '../EmptyState.js';
import { MazeBlockIcon, MazeStatTile } from '../maze/index.js';
import { TableSkeleton } from '../Skeletons.js';
import { SessionStatusBadge, ViewportBadge } from '../StatusBadge.js';
import { Button, ErrorState, buttonClasses } from '../ui/index.js';
import { prefetchSessionReplay } from '../../utils/routePreload.js';

export interface ReplaySessionItem {
  id: string;
  participantCode: string;
  participantName: string;
  status: string;
  viewportBucket: string;
  susScore: number | null;
  startedAt: string;
  hasReplay: boolean;
  excludedFromStats?: boolean;
  qualityFlags?: SessionQualityFlag[];
  avgTaskDurationSec?: number | null;
  issueCount?: number;
  failedTaskCount?: number;
  replayBytesTotal?: number;
  maxReplayBytes?: number;
}

export type ReplayDeleteRequest =
  | { mode: 'single'; sessionId: string; participantCode: string; participantName?: string }
  | { mode: 'selected'; sessionIds: string[]; count: number }
  | { mode: 'all'; count: number };

interface SessionsReplayTabProps {
  studyId: string;
  sessions: ReplaySessionItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  selectedSessionIds: string[];
  onChangeSelectedSessionIds: (next: string[] | ((prev: string[]) => string[])) => void;
  onRequestDelete: (req: ReplayDeleteRequest) => void;
  onToggleExclude?: (sessionId: string, excluded: boolean) => void;
}

export function SessionsReplayTab({
  studyId,
  sessions,
  isLoading,
  isError,
  onRetry,
  selectedSessionIds,
  onChangeSelectedSessionIds,
  onRequestDelete,
  onToggleExclude,
}: SessionsReplayTabProps) {
  const queryClient = useQueryClient();
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionQuickFilter, setSessionQuickFilter] = useState<
    'all' | 'issues' | 'quality' | 'excluded' | 'low_sus' | 'mobile' | 'desktop'
  >('all');
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const flaggedCount = sessions.filter((s) => (s.qualityFlags?.length ?? 0) > 0).length;
  const excludedCount = sessions.filter((s) => s.excludedFromStats).length;

  const filteredSessions = sessions.filter((s) => {
    const q = sessionSearch.trim().toLowerCase();
    if (
      q &&
      !s.participantCode.toLowerCase().includes(q) &&
      !s.participantName.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (sessionQuickFilter === 'issues') {
      return (s.issueCount ?? 0) > 0 || (s.failedTaskCount ?? 0) > 0;
    }
    if (sessionQuickFilter === 'quality') {
      return (s.qualityFlags?.length ?? 0) > 0;
    }
    if (sessionQuickFilter === 'excluded') {
      return Boolean(s.excludedFromStats);
    }
    if (sessionQuickFilter === 'low_sus') {
      return s.susScore !== null && s.susScore <= 70;
    }
    if (sessionQuickFilter === 'mobile') {
      return s.viewportBucket === 'mobile';
    }
    if (sessionQuickFilter === 'desktop') {
      return s.viewportBucket === 'desktop';
    }
    return true;
  });

  const sessionIdSet = new Set(filteredSessions.map((s) => s.id));
  const validSelectedIds = selectedSessionIds.filter((id) => sessionIdSet.has(id));
  const allSessionsSelected =
    filteredSessions.length > 0 && validSelectedIds.length === filteredSessions.length;
  const someSessionsSelected =
    validSelectedIds.length > 0 && validSelectedIds.length < filteredSessions.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSessionsSelected;
    }
  }, [someSessionsSelected]);

  const toggleSelectAll = () => {
    if (allSessionsSelected) {
      onChangeSelectedSessionIds([]);
    } else {
      onChangeSelectedSessionIds(filteredSessions.map((s) => s.id));
    }
  };

  const toggleSelectSession = (sessionId: string) => {
    onChangeSelectedSessionIds((prev) =>
      prev.includes(sessionId) ? prev.filter((id) => id !== sessionId) : [...prev, sessionId],
    );
  };

  if (isError) {
    return (
      <ErrorState
        compact
        title="Gagal memuat daftar sesi"
        message="Tidak dapat mengambil rekaman responden dari server."
        onRetry={onRetry}
      />
    );
  }

  if (isLoading) {
    return <TableSkeleton rows={5} />;
  }

  if (sessions.length === 0) {
    return <EmptyState icon={Film} message="Belum ada sesi responden yang direkam." />;
  }

  const replayReadyCount = sessions.filter((s) => s.hasReplay).length;

  return (
    <div className="space-y-4">
      {/* Maze Block Header */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <MazeBlockIcon kind="replay" size="lg" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-mz-ink tracking-tight leading-snug">
              Sesi & Replay Responden
            </h2>
            <p className="text-xs text-mz-muted mt-0.5">
              Putar rekaman layar, tandai momen penting, atau kecualikan sesi outlier dari statistik.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2 shrink-0">
          <MazeStatTile value={sessions.length} label="Total Sesi" />
          <MazeStatTile value={replayReadyCount} label="Ada Replay" />
          <MazeStatTile
            value={flaggedCount}
            label="Outlier"
            tone={flaggedCount > 0 ? 'amber' : 'default'}
          />
        </div>
      </div>

      <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-mz-border space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-mz-ink">
              Daftar Sesi
              <span className="ml-1.5 text-xs font-normal text-mz-muted tabular-nums">
                ({filteredSessions.length}
                {filteredSessions.length !== sessions.length ? ` / ${sessions.length}` : ''})
              </span>
            </h3>
            <div className="flex items-center gap-2">
              {validSelectedIds.length > 0 && (
                <Button
                  variant="destructive"
                  size="xs"
                  onClick={() =>
                    onRequestDelete({
                      mode: 'selected',
                      sessionIds: validSelectedIds,
                      count: validSelectedIds.length,
                    })
                  }
                  className="tabular-nums py-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Hapus Terpilih ({validSelectedIds.length})
                </Button>
              )}
              <button
                type="button"
                onClick={() => onRequestDelete({ mode: 'all', count: sessions.length })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-500/30 bg-mz-surface text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer utest-pressable"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Reset Semua
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search
                className="w-3.5 h-3.5 text-mz-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="Cari R1 atau nama..."
                aria-label="Cari responden"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-mz-tile text-mz-ink placeholder:text-mz-muted/75 border border-transparent rounded-lg focus:bg-mz-surface focus:outline-none focus:border-mz-accent"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-mz-border bg-mz-tile p-0.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'issues', label: 'Bermasalah' },
                  { id: 'quality', label: flaggedCount > 0 ? `Outlier (${flaggedCount})` : 'Outlier' },
                  {
                    id: 'excluded',
                    label: excludedCount > 0 ? `Dikecualikan (${excludedCount})` : 'Dikecualikan',
                  },
                  { id: 'low_sus', label: 'SUS <= 70' },
                  { id: 'mobile', label: 'Mobile' },
                  { id: 'desktop', label: 'Desktop' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={sessionQuickFilter === f.id}
                  onClick={() => setSessionQuickFilter(f.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer transition-[background-color,color] duration-150 ${
                    sessionQuickFilter === f.id
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="w-9 px-3 py-3">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSessionsSelected}
                    onChange={toggleSelectAll}
                    aria-label="Pilih semua sesi responden"
                    className="cursor-pointer align-middle"
                  />
                </th>
                <th className="px-4 py-3 font-semibold">Responden</th>
                <th className="px-4 py-3 font-semibold">Nama</th>
                <th className="px-4 py-3 font-semibold">Perangkat</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Isu</th>
                <th className="px-4 py-3 font-semibold">Kualitas</th>
                <th className="px-4 py-3 font-semibold">Skor SUS</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
          <tbody className="divide-y divide-ios-sep tabular-nums">
            {filteredSessions.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center text-ios-secondary">
                  Tidak ada sesi responden yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              filteredSessions.map((s) => {
                const isSelected = validSelectedIds.includes(s.id);
                const isExcluded = Boolean(s.excludedFromStats);
                const qualityFlags = s.qualityFlags ?? [];
                const replayBytesTotal = s.replayBytesTotal ?? 0;
                const maxReplayBytes = s.maxReplayBytes ?? 2 * 1024 * 1024;
                const replayQuotaPct =
                  s.hasReplay && maxReplayBytes > 0
                    ? Math.min(100, Math.round((replayBytesTotal / maxReplayBytes) * 100))
                    : 0;
                const showQuotaBadge = s.hasReplay && replayQuotaPct >= 80;
                const isQuotaTruncated = replayQuotaPct >= 98;
                const susPill =
                  s.susScore === null
                    ? 'text-ios-secondary'
                    : s.susScore > 70
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 px-2 py-0.5 rounded-full font-medium'
                      : s.susScore >= 50
                        ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 px-2 py-0.5 rounded-full font-medium'
                        : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 px-2 py-0.5 rounded-full font-medium';
                return (
                  <tr
                    key={s.id}
                    className={`${
                      isSelected ? 'bg-ios-fill-secondary' : 'hover:bg-ios-fill-secondary'
                    } ${isExcluded ? 'opacity-60' : ''}`}
                  >
                    <td className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectSession(s.id)}
                        aria-label={`Pilih ${s.participantCode}`}
                        className="cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-ios-ink whitespace-nowrap">
                      <span>{s.participantCode}</span>
                      {isExcluded && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
                          Dikecualikan
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ios-ink">{s.participantName}</td>
                    <td className="px-4 py-2.5">
                      <ViewportBadge bucket={s.viewportBucket} />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="inline-flex flex-wrap items-center gap-1">
                        <SessionStatusBadge status={s.status} />
                        {showQuotaBadge && (
                          <span
                            title={`Rekaman ${(replayBytesTotal / (1024 * 1024)).toFixed(2)} / ${(maxReplayBytes / (1024 * 1024)).toFixed(1)} MB (${replayQuotaPct}%)`}
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border tabular-nums ${
                              isQuotaTruncated
                                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                            }`}
                          >
                            {isQuotaTruncated ? 'Kuota Penuh' : `Kuota ${replayQuotaPct}%`}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {(s.issueCount ?? 0) > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                          {s.issueCount} isu
                        </span>
                      ) : (
                        <span className="text-ios-secondary">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {qualityFlags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {qualityFlags.map((flag) => {
                            const isHighRisk =
                              flag.code === 'duplicate_respondent' || flag.code === 'all_failed';
                            return (
                              <span
                                key={flag.code}
                                title={flag.detail}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                  isHighRisk
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                }`}
                              >
                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                {flag.label}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-ios-secondary text-[11px]">Normal</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={susPill}>
                        {s.susScore !== null ? s.susScore.toFixed(1) : '-'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {onToggleExclude && (
                        <button
                          type="button"
                          onClick={() => onToggleExclude(s.id, !isExcluded)}
                          title={
                            isExcluded
                              ? 'Sertakan kembali ke statistik & laporan'
                              : 'Kecualikan dari statistik & laporan tanpa menghapus'
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-ios-sep text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
                        >
                          {isExcluded ? (
                            <>
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              Sertakan
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3 h-3" aria-hidden="true" />
                              Kecualikan
                            </>
                          )}
                        </button>
                      )}
                      <Link
                        to={`/studies/${studyId}/sessions/${s.id}`}
                        onMouseEnter={() => prefetchSessionReplay(queryClient, studyId, s.id)}
                        onFocus={() => prefetchSessionReplay(queryClient, studyId, s.id)}
                        className={buttonClasses({ variant: 'primary', size: 'xs' })}
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        Putar
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestDelete({
                            mode: 'single',
                            sessionId: s.id,
                            participantCode: s.participantCode,
                            participantName: s.participantName,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-ios-sep text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Hapus
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </div>
    </div>
  );
}
