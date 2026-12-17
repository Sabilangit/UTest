import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, Play, Search, Trash2 } from 'lucide-react';
import { EmptyState } from '../EmptyState.js';
import { TableSkeleton } from '../Skeletons.js';
import { SessionStatusBadge, ViewportBadge } from '../StatusBadge.js';
import { Button, ErrorState, buttonClasses } from '../ui/index.js';

export interface ReplaySessionItem {
  id: string;
  participantCode: string;
  participantName: string;
  status: string;
  viewportBucket: string;
  susScore: number | null;
  startedAt: string;
  hasReplay: boolean;
  issueCount?: number;
  failedTaskCount?: number;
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
}: SessionsReplayTabProps) {
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionQuickFilter, setSessionQuickFilter] = useState<
    'all' | 'issues' | 'low_sus' | 'mobile' | 'desktop'
  >('all');
  const selectAllRef = useRef<HTMLInputElement | null>(null);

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
    if (sessionQuickFilter === 'low_sus') {
      return s.susScore !== null && s.susScore < 68;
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

  return (
    <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-zinc-200 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-900">
            Daftar Sesi Responden
            <span className="ml-1.5 text-xs font-normal text-zinc-500 tabular-nums">
              ({filteredSessions.length}
              {filteredSessions.length !== sessions.length ? ` / ${sessions.length}` : ''})
            </span>
          </h2>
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Semua
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Cari R1 atau nama..."
              aria-label="Cari responden"
              className="w-full pl-8 pr-2.5 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded-md focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'issues', label: 'Bermasalah' },
                { id: 'low_sus', label: 'SUS < 68' },
                { id: 'mobile', label: 'Mobile' },
                { id: 'desktop', label: 'Desktop' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={sessionQuickFilter === f.id}
                onClick={() => setSessionQuickFilter(f.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                  sessionQuickFilter === f.id
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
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
          <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
            <tr>
              <th className="w-9 px-3 py-2.5">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allSessionsSelected}
                  onChange={toggleSelectAll}
                  aria-label="Pilih semua sesi responden"
                  className="cursor-pointer align-middle"
                />
              </th>
              <th className="px-4 py-2.5 font-medium">Responden</th>
              <th className="px-4 py-2.5 font-medium">Nama</th>
              <th className="px-4 py-2.5 font-medium">Perangkat</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Isu</th>
              <th className="px-4 py-2.5 font-medium">Skor SUS</th>
              <th className="px-4 py-2.5 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 tabular-nums">
            {filteredSessions.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-zinc-500">
                  Tidak ada sesi responden yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              filteredSessions.map((s) => {
                const isSelected = validSelectedIds.includes(s.id);
                const susPill =
                  s.susScore === null
                    ? 'text-zinc-500'
                    : s.susScore >= 68
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-medium'
                      : s.susScore >= 50
                        ? 'bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full font-medium'
                        : 'bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full font-medium';
                return (
                  <tr
                    key={s.id}
                    className={isSelected ? 'bg-zinc-50' : 'hover:bg-zinc-50/70'}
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
                    <td className="px-4 py-2.5 font-semibold text-zinc-900">
                      {s.participantCode}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-700">{s.participantName}</td>
                    <td className="px-4 py-2.5">
                      <ViewportBadge bucket={s.viewportBucket} />
                    </td>
                    <td className="px-4 py-2.5">
                      <SessionStatusBadge status={s.status} />
                    </td>
                    <td className="px-4 py-2.5">
                      {(s.issueCount ?? 0) > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                          {s.issueCount} isu
                        </span>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={susPill}>
                        {s.susScore !== null ? s.susScore.toFixed(1) : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <Link
                        to={`/studies/${studyId}/sessions/${s.id}`}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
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
  );
}
