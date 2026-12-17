import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FileSpreadsheet,
  Pencil,
  Play,
  Printer,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import type { SusInterpretation } from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { HeatmapCanvas } from '../../components/HeatmapCanvas.js';
import { NarrativeCard } from '../../components/NarrativeCard.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
import { SusReportTables, type SusAndProfileProps } from '../../components/SusReportTables.js';
import { TaskReportTables, type TaskTableData } from '../../components/TaskReportTables.js';
import { useToast } from '../../components/ToastProvider.js';

interface AnalyticsOverviewResponse {
  study: {
    id: string;
    shortCode: string;
    title: string;
    baseUrl: string;
    maxRespondents: number | null;
    profileFields: SusAndProfileProps['profileFields'];
  };
  analytics: {
    totalSessions: number;
    completedCount: number;
    maxRespondents: number | null;
    overallCompletionRate: number;
    avgTaskDurationSec: number;
    avgSusScore: number | null;
    susInterpretation: SusInterpretation | null;
    narrativeSummary: string;
    funnel: {
      orderIndex: number;
      title: string;
      totalAttempts: number;
      unassistedSuccess: number;
      assistedSuccess: number;
      giveUp: number;
      dropOff: number;
    }[];
  };
}

interface ReportTablesResponse {
  narrativeSummary: string;
  profiles: SusAndProfileProps['profiles'];
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
}

interface SessionListItem {
  id: string;
  participantCode: string;
  participantName: string;
  status: string;
  viewportBucket: string;
  susScore: number | null;
  startedAt: string;
  hasReplay: boolean;
}

export function StudyAnalyticsPage({ user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: 'overview' | 'tasks' | 'sus' | 'heatmap' | 'replay' =
    rawTab === 'tasks' || rawTab === 'sus' || rawTab === 'heatmap' || rawTab === 'replay'
      ? rawTab
      : 'overview';
  const rawTaskIdx = Number(searchParams.get('task'));
  const selectedTaskIdx =
    Number.isInteger(rawTaskIdx) && rawTaskIdx >= 0 ? rawTaskIdx : 0;

  const setTab = (next: 'overview' | 'tasks' | 'sus' | 'heatmap' | 'replay', taskIdx?: number) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('tab', next);
        if (typeof taskIdx === 'number') {
          p.set('task', String(taskIdx));
        } else if (next !== 'tasks') {
          p.delete('task');
        }
        return p;
      },
      { replace: true },
    );
  };

  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<SessionListItem | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);

  const overviewQuery = useQuery({
    queryKey: ['analytics', studyId],
    queryFn: () => apiFetch<AnalyticsOverviewResponse>(`/api/studies/${studyId}/analytics`),
    enabled: Boolean(studyId),
  });

  const tablesQuery = useQuery({
    queryKey: ['report-tables', studyId],
    queryFn: () => apiFetch<ReportTablesResponse>(`/api/studies/${studyId}/reports/tables`),
    enabled: Boolean(studyId),
  });

  const sessionsQuery = useQuery({
    queryKey: ['study-sessions', studyId],
    queryFn: () => apiFetch<{ sessions: SessionListItem[] }>(`/api/studies/${studyId}/sessions`),
    enabled: Boolean(studyId) && tab === 'replay',
  });

  const deleteSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
      queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
      setDeleteSessionTarget(null);
      toast('Sesi responden dihapus');
    },
    onError: () => toast('Gagal menghapus sesi', 'error'),
  });

  if (overviewQuery.isLoading || tablesQuery.isLoading || !overviewQuery.data || !tablesQuery.data) {
    return (
      <div className="min-h-screen bg-zinc-50">
        <AppHeader user={user} />
        <BuilderSkeleton />
      </div>
    );
  }

  const { study, analytics } = overviewQuery.data;
  const tables = tablesQuery.data;

  return (
    <div className="min-h-screen bg-zinc-50 pb-16">
      <AppHeader user={user} />

      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 min-h-14 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/studies"
              aria-label="Kembali ke daftar studi"
              className="p-1.5 rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-sm font-semibold text-zinc-900 truncate">{study.title}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={exportOpen}
                onClick={() => setExportOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {exportOpen && (
                <div className="absolute right-0 mt-1.5 w-44 bg-white border border-zinc-200 rounded-md py-1 z-30 shadow-sm utest-scale-in">
                  <Link
                    to={`/studies/${studyId}/report-print`}
                    onClick={() => setExportOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-700 hover:bg-zinc-50"
                  >
                    <Printer className="w-3.5 h-3.5 text-zinc-500" />
                    Cetak PDF
                  </Link>
                  <a
                    href={`/api/studies/${studyId}/export.xlsx`}
                    onClick={() => setExportOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-700 hover:bg-zinc-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500" />
                    Excel (.xlsx)
                  </a>
                  <a
                    href={`/api/studies/${studyId}/export.csv?type=all`}
                    onClick={() => setExportOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-700 hover:bg-zinc-50"
                  >
                    <Download className="w-3.5 h-3.5 text-zinc-500" />
                    CSV Lengkap
                  </a>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Bagikan
            </button>
            <Link
              to={`/studies/${studyId}/edit`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </Link>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Navigasi analitik studi"
          className="max-w-6xl mx-auto px-4 border-t border-zinc-100 flex items-center gap-5 overflow-x-auto"
        >
          {[
            { id: 'overview' as const, label: 'Overview' },
            { id: 'tasks' as const, label: `Tabel Task (${tables.tasks.length})` },
            { id: 'sus' as const, label: 'SUS & Profil' },
            { id: 'heatmap' as const, label: 'Heatmap' },
            { id: 'replay' as const, label: 'Session Replay' },
          ].map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-zinc-900 text-zinc-900'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        {tab === 'overview' && (
          <div className="space-y-5">
            <NarrativeCard summary={analytics.narrativeSummary} />

            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Responden</span>
                  <Users className="w-3.5 h-3.5 text-zinc-400" />
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
                  {analytics.completedCount}
                  {analytics.maxRespondents ? ` / ${analytics.maxRespondents}` : ''}
                </div>
                <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                  {analytics.totalSessions} total sesi masuk
                </div>
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Completion Rate</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" />
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
                  {analytics.overallCompletionRate}%
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">Sesi selesai penuh</div>
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Rata-rata Durasi Task</span>
                  <Clock className="w-3.5 h-3.5 text-zinc-400" />
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
                  {analytics.avgTaskDurationSec} dtk
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">Waktu aktif per task</div>
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Skor SUS</span>
                  <Award className="w-3.5 h-3.5 text-zinc-400" />
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight">
                    {analytics.avgSusScore !== null ? analytics.avgSusScore.toFixed(1) : '—'}
                  </span>
                  {analytics.avgSusScore !== null && analytics.susInterpretation && (
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                        analytics.avgSusScore >= 68
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : analytics.avgSusScore >= 50
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      Grade {analytics.susInterpretation.grade} •{' '}
                      {analytics.susInterpretation.adjective}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {analytics.susInterpretation
                    ? analytics.susInterpretation.acceptability
                    : 'Belum ada data SUS'}
                </div>
              </div>
            </div>

            {/* Funnel per Task */}
            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">Funnel per Task</h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Sukses Murni
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Sukses + Petunjuk
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Menyerah / Drop-off
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                {analytics.funnel.map((f, fIdx) => {
                  const tot = Math.max(1, f.totalAttempts);
                  const uPct = Math.round((f.unassistedSuccess / tot) * 100);
                  const aPct = Math.round((f.assistedSuccess / tot) * 100);
                  const failPct = Math.max(0, 100 - uPct - aPct);
                  return (
                    <button
                      key={f.orderIndex}
                      type="button"
                      onClick={() => setTab('tasks', fIdx)}
                      className="w-full text-left space-y-1 hover:bg-zinc-50 rounded-md p-2 -mx-2 transition-colors cursor-pointer"
                    >
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-zinc-800">
                          Task {f.orderIndex}: {f.title}
                        </span>
                        <span className="text-zinc-500 tabular-nums">
                          {f.unassistedSuccess + f.assistedSuccess}/{f.totalAttempts} selesai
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
                          style={{ width: `${((f.giveUp + f.dropOff) / tot) * 100}%` }}
                          title={`Menyerah / Drop-off: ${f.giveUp + f.dropOff} (${failPct}%)`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === 'tasks' && (
          <TaskReportTables
            studyId={studyId}
            tasks={tables.tasks}
            initialTaskIdx={selectedTaskIdx}
            onQualitativeUpdated={() => {
              queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
            }}
          />
        )}

        {tab === 'sus' && (
          <SusReportTables
            studyId={studyId}
            profileFields={study.profileFields}
            profiles={tables.profiles}
            sus={tables.sus}
          />
        )}

        {tab === 'heatmap' && (
          <HeatmapCanvas
            studyId={studyId}
            missions={tables.tasks.map((t) => ({
              id: t.missionId,
              orderIndex: t.orderIndex,
              title: t.title,
            }))}
          />
        )}

        {tab === 'replay' && (
          <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200">
              <h2 className="text-sm font-semibold text-zinc-900">Daftar Sesi Responden</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
                  <tr>
                    <th className="px-4 py-2.5">Responden</th>
                    <th className="px-4 py-2.5">Nama</th>
                    <th className="px-4 py-2.5">Perangkat</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Skor SUS</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 tabular-nums">
                  {(sessionsQuery.data?.sessions ?? []).map((s) => (
                    <tr key={s.id} className="hover:bg-zinc-50/70">
                      <td className="px-4 py-2.5 font-semibold text-zinc-900">
                        {s.participantCode}
                      </td>
                      <td className="px-4 py-2.5">{s.participantName}</td>
                      <td className="px-4 py-2.5">{s.viewportBucket}</td>
                      <td className="px-4 py-2.5">{s.status}</td>
                      <td className="px-4 py-2.5">
                        {s.susScore !== null ? s.susScore.toFixed(1) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        <Link
                          to={`/studies/${studyId}/sessions/${s.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white hover:bg-zinc-800"
                        >
                          <Play className="w-3 h-3" />
                          Putar
                        </Link>
                        <button
                          type="button"
                          onClick={() => setDeleteSessionTarget(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(deleteSessionTarget)}
        title="Hapus Sesi Responden"
        message={`Rekaman dan hasil task untuk ${deleteSessionTarget?.participantCode ?? ''} akan dihapus permanen.`}
        loading={deleteSessionMutation.isPending}
        onCancel={() => setDeleteSessionTarget(null)}
        onConfirm={() => {
          if (deleteSessionTarget) deleteSessionMutation.mutate(deleteSessionTarget.id);
        }}
      />

      <ShareKitModal
        open={shareOpen}
        studyTitle={study.title}
        shareUrl={`${window.location.origin}/t/${study.shortCode}`}
        missionCount={tables.tasks.length}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
