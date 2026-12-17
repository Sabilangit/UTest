import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, Trash2 } from 'lucide-react';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import {
  ReplayViewer,
  formatOffset,
  type TimelineMarker,
} from '../../components/ReplayViewer.js';
import { AnalyticsSkeleton } from '../../components/Skeletons.js';
import {
  MissionStatusBadge,
  SeqScoreBadge,
  SessionStatusBadge,
  ViewportBadge,
} from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';
import { ErrorBoundary, ErrorState } from '../../components/ui/index.js';

interface ReplayResponse {
  studyTitle?: string;
  adjacentSessions?: {
    prev: { id: string; participantCode: string } | null;
    next: { id: string; participantCode: string } | null;
  };
  session: {
    id: string;
    participantCode: string;
    participantName: string;
    status: string;
    viewportBucket: string;
    susScore: number | null;
  };
  events: unknown[];
  missionMarkers: TimelineMarker[];
  missionResults: {
    id: string;
    missionId: string;
    orderIndex: number;
    missionTitle: string;
    status: string;
    durationMs: number | null;
    startedAtMs?: number;
    seqScore: number | null;
    feedbackText: string | null;
    usabilityIssue: string;
    researcherNote: string;
    autoFlags?: string[];
    wrongClickCount: number;
    rageClickCount: number;
    deadClickCount: number;
    usedHint: boolean;
  }[];
}

export function SessionReplayPage({ user }: { user: AuthUser }) {
  const { id: studyId = '', sessionId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedMissionId = searchParams.get('missionId');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [seekRequest, setSeekRequest] = useState<{ timestampMs: number; nonce: number } | null>(
    null,
  );
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<number | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['session-replay', studyId, sessionId],
    queryFn: () =>
      apiFetch<ReplayResponse>(`/api/studies/${studyId}/sessions/${sessionId}/replay`),
    enabled: Boolean(studyId && sessionId),
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
      queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
      queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      toast('Sesi dihapus');
      navigate(`/studies/${studyId}/analytics?tab=replay`);
    },
    onError: () => toast('Gagal menghapus sesi', 'error'),
  });

  const saveQualitative = async (
    resultId: string,
    payload: { usabilityIssue?: string; researcherNote?: string },
  ) => {
    setSaveStatus('saving');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    try {
      await apiFetch(`/api/studies/${studyId}/mission-results/${resultId}/qualitative`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSaveStatus('saved');
      saveTimerRef.current = window.setTimeout(() => setSaveStatus('idle'), 2500);
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
      queryClient.invalidateQueries({ queryKey: ['session-replay', studyId, sessionId] });
    } catch {
      setSaveStatus('idle');
      toast('Gagal menyimpan catatan', 'error');
    }
  };

  if (isError) {
    return (
      <div className="min-h-dvh bg-zinc-50">
        <AppHeader
          user={user}
          breadcrumb={[
            { label: 'Studi', to: '/studies' },
            { label: 'Analitik', to: `/studies/${studyId}/analytics?tab=replay` },
            { label: 'Replay' },
          ]}
        />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat rekaman sesi"
            message="Rekaman replay tidak dapat dimuat dari server."
            onRetry={() => void refetch()}
          />
        </main>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="min-h-dvh bg-zinc-50">
        <AppHeader
          user={user}
          breadcrumb={[
            { label: 'Studi', to: '/studies' },
            { label: 'Analitik', to: `/studies/${studyId}/analytics?tab=replay` },
            { label: 'Replay' },
          ]}
        />
        <AnalyticsSkeleton />
      </div>
    );
  }

  const firstEventTs =
    (data.events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const targetMission = requestedMissionId
    ? data.missionResults.find((r) => r.missionId === requestedMissionId)
    : null;
  const initialSeekTimestampMs = targetMission?.startedAtMs ?? null;
  const prevSess = data.adjacentSessions?.prev ?? null;
  const nextSess = data.adjacentSessions?.next ?? null;

  return (
    <div className="min-h-dvh bg-zinc-50 pb-12">
      <AppHeader
        user={user}
        breadcrumb={[
          { label: 'Studi', to: '/studies' },
          {
            label: data.studyTitle || 'Analitik',
            to: `/studies/${studyId}/analytics?tab=replay`,
          },
          { label: data.session.participantCode },
        ]}
      />

      <div className="bg-white border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 min-h-14 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to={`/studies/${studyId}/analytics?tab=replay`}
              aria-label="Kembali ke analitik"
              className="p-1.5 rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="space-y-0.5">
              <h1 className="text-sm font-semibold text-zinc-900 tabular-nums">
                {data.session.participantCode} — {data.session.participantName}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                <ViewportBadge bucket={data.session.viewportBucket} />
                <SessionStatusBadge status={data.session.status} />
                <span>
                  SUS {data.session.susScore !== null ? data.session.susScore.toFixed(1) : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(prevSess || nextSess) && (
              <div className="inline-flex items-center rounded-md border border-zinc-200 bg-white overflow-hidden text-xs tabular-nums">
                {prevSess ? (
                  <Link
                    to={`/studies/${studyId}/sessions/${prevSess.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50 border-r border-zinc-200"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    {prevSess.participantCode}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-300 border-r border-zinc-200">
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </span>
                )}
                {nextSess ? (
                  <Link
                    to={`/studies/${studyId}/sessions/${nextSess.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50"
                  >
                    {nextSess.participantCode}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-300">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Sesi
            </button>
          </div>
        </div>
      </div>

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 cols: Replay Player */}
          <div className="lg:col-span-8">
            <ErrorBoundary
              compact
              resetKey={sessionId}
              fallbackTitle="Gagal merender pemutar replay"
            >
              <ReplayViewer
                events={data.events}
                markers={data.missionMarkers}
                seekRequest={seekRequest}
                initialSeekTimestampMs={initialSeekTimestampMs}
              />
            </ErrorBoundary>
          </div>

          {/* Right 4 cols: Watch & Annotate Panel */}
          <aside className="lg:col-span-4 lg:sticky lg:top-4 bg-white border border-zinc-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-zinc-900">
                Catatan & Task ({data.missionResults.length})
              </h2>
              {saveStatus === 'saving' ? (
                <span className="text-[11px] text-zinc-500">Menyimpan...</span>
              ) : saveStatus === 'saved' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                  Tersimpan
                </span>
              ) : null}
            </div>

            <div className="divide-y divide-zinc-100 max-h-[75vh] overflow-y-auto">
              {data.missionResults.map((r) => {
                const offsetLabel =
                  typeof r.startedAtMs === 'number' && firstEventTs > 0
                    ? formatOffset(Math.max(0, r.startedAtMs - firstEventTs))
                    : null;
                const isFocused = requestedMissionId === r.missionId;
                return (
                  <div
                    key={r.id}
                    className={`p-3.5 space-y-2.5 text-xs ${isFocused ? 'bg-zinc-50/90' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900">
                          Task {r.orderIndex}: {r.missionTitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 tabular-nums">
                          <MissionStatusBadge status={r.status} />
                          <span className="text-[11px] text-zinc-500">
                            {r.durationMs !== null ? `${(r.durationMs / 1000).toFixed(1)} dtk` : '—'}
                          </span>
                          <SeqScoreBadge score={r.seqScore} />
                        </div>
                      </div>

                      {typeof r.startedAtMs === 'number' && data.events.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSeekRequest({
                              timestampMs: r.startedAtMs!,
                              nonce: Date.now(),
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 shrink-0 cursor-pointer tabular-nums"
                        >
                          <Clock className="w-3 h-3 text-zinc-400" />
                          {offsetLabel ?? 'Lompat'}
                        </button>
                      )}
                    </div>

                    {r.autoFlags && r.autoFlags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {r.autoFlags.map((flag) => (
                          <span
                            key={flag}
                            className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-50 text-amber-800 border border-amber-200"
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}

                    {r.feedbackText && (
                      <p className="text-[11px] text-zinc-600 bg-zinc-50 border border-zinc-200/80 rounded px-2.5 py-1.5">
                        "{r.feedbackText}"
                      </p>
                    )}

                    <div className="space-y-1.5">
                      <input
                        key={`${r.id}-issue-${r.usabilityIssue}`}
                        type="text"
                        defaultValue={r.usabilityIssue}
                        aria-label={`Label isu Task ${r.orderIndex}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        onBlur={(e) => {
                          if (e.target.value !== r.usabilityIssue) {
                            void saveQualitative(r.id, { usabilityIssue: e.target.value });
                          }
                        }}
                        placeholder="Label isu UX..."
                        className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded bg-white focus:outline-none focus:border-zinc-900"
                      />
                      <textarea
                        key={`${r.id}-note-${r.researcherNote}`}
                        rows={2}
                        defaultValue={r.researcherNote}
                        aria-label={`Catatan peneliti Task ${r.orderIndex}`}
                        onBlur={(e) => {
                          if (e.target.value !== r.researcherNote) {
                            void saveQualitative(r.id, { researcherNote: e.target.value });
                          }
                        }}
                        placeholder="Catatan observasi..."
                        className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded bg-white resize-y focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      </main>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Hapus Sesi Responden"
        message={`Rekaman dan hasil task untuk ${data.session.participantCode} akan dihapus permanen. Kode responden tersisa akan dirapikan ulang (R1, R2, ...).`}
        loading={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
