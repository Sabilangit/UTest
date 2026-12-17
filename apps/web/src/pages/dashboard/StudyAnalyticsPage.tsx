import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Film,
  Pencil,
  Play,
  Printer,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { SusInterpretation, ViewportBucket } from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { HeatmapCanvas } from '../../components/HeatmapCanvas.js';
import { NarrativeCard } from '../../components/NarrativeCard.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { AnalyticsSkeleton, TableSkeleton } from '../../components/Skeletons.js';
import { SessionStatusBadge, ViewportBadge } from '../../components/StatusBadge.js';
import {
  SusReportTables,
  type CustomSurveySummary,
  type SusAndProfileProps,
} from '../../components/SusReportTables.js';
import {
  TaskReportTables,
  type DeleteSessionRequest,
  type TaskTableData,
} from '../../components/TaskReportTables.js';
import { useToast } from '../../components/ToastProvider.js';

interface FilterOptionsDto {
  totalUnfilteredSessions: number;
  viewports: { desktop: number; tablet: number; mobile: number };
  profileValues: Record<string, string[]>;
}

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
    filterOptions?: FilterOptionsDto;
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
  filterOptions?: FilterOptionsDto;
  profiles: SusAndProfileProps['profiles'];
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
  customSurvey?: CustomSurveySummary[];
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
  issueCount?: number;
  failedTaskCount?: number;
}

type DeleteDialogState =
  | { mode: 'single'; sessionId: string; participantCode: string; participantName?: string }
  | { mode: 'selected'; sessionIds: string[]; count: number }
  | { mode: 'all'; count: number }
  | null;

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
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>(null);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [viewportFilter, setViewportFilter] = useState<'all' | ViewportBucket>('all');
  const [profileFieldFilter, setProfileFieldFilter] = useState('');
  const [profileValueFilter, setProfileValueFilter] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionQuickFilter, setSessionQuickFilter] = useState<
    'all' | 'issues' | 'low_sus' | 'mobile' | 'desktop'
  >('all');
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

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

  const segParams = new URLSearchParams();
  if (viewportFilter !== 'all') segParams.set('viewport', viewportFilter);
  if (profileFieldFilter && profileValueFilter) {
    segParams.set('profileField', profileFieldFilter);
    segParams.set('profileValue', profileValueFilter);
  }
  const segSuffix = segParams.toString() ? `?${segParams.toString()}` : '';

  const overviewQuery = useQuery({
    queryKey: ['analytics', studyId, viewportFilter, profileFieldFilter, profileValueFilter],
    queryFn: () =>
      apiFetch<AnalyticsOverviewResponse>(`/api/studies/${studyId}/analytics${segSuffix}`),
    enabled: Boolean(studyId),
  });

  const tablesQuery = useQuery({
    queryKey: ['report-tables', studyId, viewportFilter, profileFieldFilter, profileValueFilter],
    queryFn: () =>
      apiFetch<ReportTablesResponse>(`/api/studies/${studyId}/reports/tables${segSuffix}`),
    enabled: Boolean(studyId),
  });

  const sessionsQuery = useQuery({
    queryKey: ['study-sessions', studyId],
    queryFn: () => apiFetch<{ sessions: SessionListItem[] }>(`/api/studies/${studyId}/sessions`),
    enabled: Boolean(studyId) && tab === 'replay',
  });

  const invalidateSessionQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
    queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
    queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
    queryClient.invalidateQueries({ queryKey: ['studies'] });
  };

  const deleteSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: (_res, sessionId) => {
      invalidateSessionQueries();
      setSelectedSessionIds((prev) => prev.filter((id) => id !== sessionId));
      setDeleteDialog(null);
      toast('Sesi responden dihapus');
    },
    onError: () => toast('Gagal menghapus sesi', 'error'),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (payload: { sessionIds?: string[]; deleteAll?: boolean }) =>
      apiFetch<{ ok: boolean; deletedCount: number }>(
        `/api/studies/${studyId}/sessions/bulk-delete`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: (res) => {
      invalidateSessionQueries();
      setSelectedSessionIds([]);
      setDeleteDialog(null);
      toast(`${res.deletedCount} sesi responden dihapus`);
    },
    onError: () => toast('Gagal menghapus sesi terpilih', 'error'),
  });

  const sessionsList = sessionsQuery.data?.sessions ?? [];
  const filteredSessions = sessionsList.filter((s) => {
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
      setSelectedSessionIds([]);
    } else {
      setSelectedSessionIds(filteredSessions.map((s) => s.id));
    }
  };

  const toggleSelectSession = (sessionId: string) => {
    setSelectedSessionIds((prev) =>
      prev.includes(sessionId) ? prev.filter((id) => id !== sessionId) : [...prev, sessionId],
    );
  };

  const requestDeleteSingle = (target: DeleteSessionRequest) => {
    const profileName =
      target.participantName ??
      tablesQuery.data?.profiles.find((p) => p.sessionId === target.sessionId)?.participantName;
    setDeleteDialog({
      mode: 'single',
      sessionId: target.sessionId,
      participantCode: target.participantCode,
      participantName: profileName,
    });
  };

  if (overviewQuery.isLoading || tablesQuery.isLoading || !overviewQuery.data || !tablesQuery.data) {
    return (
      <div className="min-h-dvh bg-zinc-50">
        <AppHeader user={user} breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Analitik' }]} />
        <AnalyticsSkeleton />
      </div>
    );
  }

  const { study, analytics } = overviewQuery.data;
  const tables = tablesQuery.data;
  const quotaPct = analytics.maxRespondents
    ? Math.min(100, Math.round((analytics.completedCount / analytics.maxRespondents) * 100))
    : null;
  const completionDotCls =
    analytics.overallCompletionRate >= 80
      ? 'bg-emerald-600'
      : analytics.overallCompletionRate >= 50
        ? 'bg-amber-500'
        : 'bg-rose-600';

  return (
    <div className="min-h-dvh bg-zinc-50 pb-16">
      <AppHeader
        user={user}
        breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: study.title }]}
      />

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
            { id: 'replay' as const, label: 'Sesi & Replay' },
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

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        {(tab === 'overview' || tab === 'tasks' || tab === 'sus') &&
          analytics.filterOptions &&
          analytics.filterOptions.totalUnfilteredSessions > 0 && (() => {
            const opts = analytics.filterOptions!;
            const fieldsWithValues = study.profileFields.filter(
              (f) => (opts.profileValues[f.id] ?? []).length > 0,
            );
            const activeFieldId = profileFieldFilter || fieldsWithValues[0]?.id || '';
            const activeValues = activeFieldId ? opts.profileValues[activeFieldId] ?? [] : [];
            const hasSegFilter =
              viewportFilter !== 'all' || Boolean(profileFieldFilter && profileValueFilter);

            return (
              <div className="bg-white border border-zinc-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-500 mr-1">Segmen:</span>
                  {(
                    [
                      { id: 'all', label: 'Semua', count: opts.totalUnfilteredSessions },
                      { id: 'desktop', label: 'Desktop', count: opts.viewports.desktop },
                      { id: 'mobile', label: 'Mobile', count: opts.viewports.mobile },
                      { id: 'tablet', label: 'Tablet', count: opts.viewports.tablet },
                    ] as const
                  )
                    .filter((item) => item.id === 'all' || item.count > 0)
                    .map((item) => {
                      const active = viewportFilter === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setViewportFilter(item.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border font-medium cursor-pointer ${
                            active
                              ? 'bg-zinc-900 text-white border-zinc-900'
                              : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          <span>{item.label}</span>
                          <span
                            className={`text-[10.5px] tabular-nums ${
                              active ? 'text-zinc-300' : 'text-zinc-400'
                            }`}
                          >
                            {item.count}
                          </span>
                        </button>
                      );
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {fieldsWithValues.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      {fieldsWithValues.length > 1 && (
                        <select
                          value={activeFieldId}
                          onChange={(e) => {
                            setProfileFieldFilter(e.target.value);
                            setProfileValueFilter('');
                          }}
                          aria-label="Pilih field profil"
                          className="px-2 py-1 text-xs border border-zinc-200 rounded bg-white"
                        >
                          {fieldsWithValues.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        value={profileValueFilter}
                        onChange={(e) => {
                          setProfileFieldFilter(activeFieldId);
                          setProfileValueFilter(e.target.value);
                        }}
                        aria-label="Filter nilai profil"
                        className="px-2 py-1 text-xs border border-zinc-200 rounded bg-white"
                      >
                        <option value="">
                          Semua {fieldsWithValues.find((f) => f.id === activeFieldId)?.label ?? 'Profil'}
                        </option>
                        {activeValues.map((val) => (
                          <option key={val} value={val}>
                            {val}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {hasSegFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewportFilter('all');
                        setProfileFieldFilter('');
                        setProfileValueFilter('');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

        {tab === 'overview' && (
          <div className="space-y-5">
            {analytics.totalSessions === 0 && (
              <EmptyState
                icon={Users}
                message="Belum ada responden yang menyelesaikan studi ini."
                ctaLabel="Bagikan Studi"
                onCta={() => setShareOpen(true)}
              />
            )}

            <NarrativeCard summary={analytics.narrativeSummary} />

            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Responden</span>
                  <Users className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
                  {analytics.completedCount}
                  {analytics.maxRespondents ? ` / ${analytics.maxRespondents}` : ''}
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
                  {analytics.totalSessions} total sesi masuk
                </div>
              </div>

              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Completion Rate</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                </div>
                <div className="flex items-center gap-2 mt-1">
                  {analytics.totalSessions > 0 && (
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full ${completionDotCls}`}
                    />
                  )}
                  <span className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight">
                    {analytics.overallCompletionRate}%
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">Sesi selesai penuh</div>
              </div>

              <div className="bg-white border border-zinc-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Rata-rata Durasi Task</span>
                  <Clock className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums tracking-tight mt-1">
                  {analytics.avgTaskDurationSec} dtk
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">Waktu aktif per task</div>
              </div>

              <button
                type="button"
                onClick={() => setTab('sus')}
                className="bg-white border border-zinc-200 utest-card-hover rounded-lg p-4 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Skor SUS</span>
                  <Award className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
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
                <div className="text-[11px] text-zinc-500 mt-1 flex items-center justify-between">
                  <span>
                    {analytics.susInterpretation
                      ? analytics.susInterpretation.acceptability
                      : 'Belum ada data SUS'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                </div>
              </button>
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
                  const uPct = f.totalAttempts > 0 ? Math.round((f.unassistedSuccess / tot) * 100) : 0;
                  const aPct = f.totalAttempts > 0 ? Math.round((f.assistedSuccess / tot) * 100) : 0;
                  const failCount = f.giveUp + f.dropOff;
                  const failPct = f.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;
                  return (
                    <button
                      key={f.orderIndex}
                      type="button"
                      aria-label={`Task ${f.orderIndex}: ${f.title}. Murni ${uPct}%, Petunjuk ${aPct}%, Gagal ${failPct}%`}
                      onClick={() => setTab('tasks', fIdx)}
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
            onRequestDeleteSession={requestDeleteSingle}
          />
        )}

        {tab === 'sus' && (
          <SusReportTables
            studyId={studyId}
            profileFields={study.profileFields}
            profiles={tables.profiles}
            sus={tables.sus}
            customSurvey={tables.customSurvey}
            onRequestDeleteSession={requestDeleteSingle}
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

        {tab === 'replay' &&
          (sessionsQuery.isLoading ? (
            <TableSkeleton rows={5} />
          ) : sessionsList.length === 0 ? (
            <EmptyState
              icon={Film}
              message="Belum ada sesi responden yang direkam."
            />
          ) : (
            <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900">
                    Daftar Sesi Responden
                    <span className="ml-1.5 text-xs font-normal text-zinc-500 tabular-nums">
                      ({filteredSessions.length}
                      {filteredSessions.length !== sessionsList.length
                        ? ` / ${sessionsList.length}`
                        : ''}
                      )
                    </span>
                  </h2>
                  <div className="flex items-center gap-2">
                    {validSelectedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteDialog({
                            mode: 'selected',
                            sessionIds: validSelectedIds,
                            count: validSelectedIds.length,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-rose-600 text-white hover:bg-rose-700 cursor-pointer tabular-nums"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Hapus Terpilih ({validSelectedIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteDialog({ mode: 'all', count: sessionsList.length })
                      }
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
                          className="accent-zinc-900 cursor-pointer align-middle"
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
                          ? 'text-zinc-400'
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
                              className="accent-zinc-900 cursor-pointer align-middle"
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
                              <span className="text-zinc-400">—</span>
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white hover:bg-zinc-800"
                            >
                              <Play className="w-3 h-3" />
                              Putar
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteDialog({
                                  mode: 'single',
                                  sessionId: s.id,
                                  participantCode: s.participantCode,
                                  participantName: s.participantName,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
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
          ))}
      </main>

      <ConfirmDialog
        open={Boolean(deleteDialog)}
        title={
          deleteDialog?.mode === 'all'
            ? 'Reset Semua Hasil Responden'
            : deleteDialog?.mode === 'selected'
              ? 'Hapus Sesi Terpilih'
              : 'Hapus Sesi Responden'
        }
        message={
          deleteDialog?.mode === 'all'
            ? `Seluruh ${deleteDialog.count} sesi responden pada studi ini akan dihapus permanen. Pengaturan studi dan task tetap aman.`
            : deleteDialog?.mode === 'selected'
              ? `${deleteDialog.count} sesi responden terpilih beserta rekaman dan seluruh hasilnya akan dihapus permanen. Kode responden tersisa akan dirapikan ulang (R1, R2, ...).`
              : deleteDialog?.mode === 'single'
                ? `Data rekaman, hasil task, klik, dan skor SUS untuk ${deleteDialog.participantCode}${
                    deleteDialog.participantName ? ` (${deleteDialog.participantName})` : ''
                  } akan dihapus permanen. Kode responden tersisa akan dirapikan ulang (R1, R2, ...).`
                : ''
        }
        confirmLabel={
          deleteDialog?.mode === 'all'
            ? 'Reset Semua'
            : deleteDialog?.mode === 'selected'
              ? `Hapus ${deleteDialog.count} Sesi`
              : 'Hapus'
        }
        loading={deleteSessionMutation.isPending || bulkDeleteMutation.isPending}
        onCancel={() => setDeleteDialog(null)}
        onConfirm={() => {
          if (!deleteDialog) return;
          if (deleteDialog.mode === 'single') {
            deleteSessionMutation.mutate(deleteDialog.sessionId);
          } else if (deleteDialog.mode === 'selected') {
            bulkDeleteMutation.mutate({ sessionIds: deleteDialog.sessionIds });
          } else {
            bulkDeleteMutation.mutate({ deleteAll: true });
          }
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
