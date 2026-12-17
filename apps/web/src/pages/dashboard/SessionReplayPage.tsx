import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { ReplayViewer, type TimelineMarker } from '../../components/ReplayViewer.js';
import { AnalyticsSkeleton } from '../../components/Skeletons.js';
import {
  MissionStatusBadge,
  SessionStatusBadge,
  ViewportBadge,
} from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';

interface ReplayResponse {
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
    orderIndex: number;
    missionTitle: string;
    status: string;
    durationMs: number | null;
    feedbackText: string | null;
  }[];
}

export function SessionReplayPage({ user }: { user: AuthUser }) {
  const { id: studyId = '', sessionId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const { data, isLoading } = useQuery({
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
      toast('Sesi dihapus');
      navigate(`/studies/${studyId}/analytics`);
    },
    onError: () => toast('Gagal menghapus sesi', 'error'),
  });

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

  return (
    <div className="min-h-dvh bg-zinc-50 pb-12">
      <AppHeader
        user={user}
        breadcrumb={[
          { label: 'Studi', to: '/studies' },
          { label: 'Analitik', to: `/studies/${studyId}/analytics?tab=replay` },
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

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        <ReplayViewer events={data.events} markers={data.missionMarkers} />

        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-zinc-900">Ringkasan Task Responden</h2>
          <div className="divide-y divide-zinc-100 text-xs">
            {data.missionResults.map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-semibold text-zinc-900">
                    Task {r.orderIndex}: {r.missionTitle}
                  </span>
                  {r.feedbackText && (
                    <p className="text-zinc-500 mt-0.5">"{r.feedbackText}"</p>
                  )}
                </div>
                <div className="flex items-center gap-2.5 text-zinc-600 tabular-nums shrink-0">
                  <MissionStatusBadge status={r.status} />
                  <span>
                    {r.durationMs !== null ? `${(r.durationMs / 1000).toFixed(1)} dtk` : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Hapus Sesi Responden"
        message={`Rekaman dan hasil task untuk ${data.session.participantCode} akan dihapus permanen.`}
        loading={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
