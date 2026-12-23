import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  Share2,
  Users,
  X,
} from 'lucide-react';
import type {
  SegmentCrossTabGroup,
  SegmentCrossTabRow,
  StudyIssueDto,
  SusInterpretation,
  UsabilityMetricsSummary,
  ViewportBucket,
} from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { HeatmapCanvas } from '../../components/HeatmapCanvas.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { AnalyticsSkeleton } from '../../components/Skeletons.js';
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
import {
  AnalyticsKpiGrid,
  type FunnelItem,
} from '../../components/analytics/AnalyticsKpiGrid.js';
import { RetestComparison } from '../../components/analytics/RetestComparison.js';
import { CheckpointTable } from '../../components/analytics/CheckpointTable.js';
import { CrossTabComparisonCard } from '../../components/analytics/CrossTabComparisonCard.js';
import { IssueSynthesisTab } from '../../components/analytics/IssueSynthesisTab.js';
import {
  SessionsReplayTab,
  type ReplaySessionItem,
} from '../../components/analytics/SessionsReplayTab.js';
import {
  DropdownMenu,
  ErrorBoundary,
  ErrorState,
  Select,
  TabList,
  buttonClasses,
} from '../../components/ui/index.js';

interface FilterOptionsDto {
  totalUnfilteredSessions: number;
  excludedCount?: number;
  viewports: { desktop: number; tablet: number; mobile: number };
  profileValues: Record<string, string[]>;
}

interface AnalyticsOverviewResponse {
  study: {
    id: string;
    shortCode: string;
    title: string;
    baseUrl: string;
    targetType?: 'web' | 'prototype';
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
    usabilityMetrics?: UsabilityMetricsSummary;
    filterOptions?: FilterOptionsDto;
    crossTabs?: SegmentCrossTabGroup[];
    funnel: FunnelItem[];
    segmentQuotas?: { segment: string; limit: number; completed: number; active: number; remaining: number }[] | null;
    inviteSources?: { source: 'direct' | 'whatsapp' | 'qr' | 'unknown'; started: number; completed: number }[];
  };
}

interface ReportTablesResponse {
  narrativeSummary: string;
  filterOptions?: FilterOptionsDto;
  profiles: SusAndProfileProps['profiles'];
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
  customSurvey?: CustomSurveySummary[];
  issues?: StudyIssueDto[];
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
  const tab: 'overview' | 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay' =
    rawTab === 'tasks' ||
    rawTab === 'issues' ||
    rawTab === 'sus' ||
    rawTab === 'heatmap' ||
    rawTab === 'replay'
      ? rawTab
      : 'overview';
  const rawTaskIdx = Number(searchParams.get('task'));
  const selectedTaskIdx =
    Number.isInteger(rawTaskIdx) && rawTaskIdx >= 0 ? rawTaskIdx : 0;

  const setTab = (
    next: 'overview' | 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay',
    taskIdx?: number,
  ) => {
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
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>(null);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [viewportFilter, setViewportFilter] = useState<'all' | ViewportBucket>(() => {
    const value = searchParams.get('viewport');
    return value === 'desktop' || value === 'mobile' || value === 'tablet' ? value : 'all';
  });
  const [profileFieldFilter, setProfileFieldFilter] = useState(searchParams.get('profileField') ?? '');
  const [profileValueFilter, setProfileValueFilter] = useState(searchParams.get('profileValue') ?? '');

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
    queryFn: () => apiFetch<{ sessions: ReplaySessionItem[] }>(`/api/studies/${studyId}/sessions`),
    enabled: Boolean(studyId) && tab === 'replay',
  });

  const invalidateSessionQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['checkpoints', studyId] });
    queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
    queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
    queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
    queryClient.invalidateQueries({ queryKey: ['studies'] });
  };

  const deleteSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onMutate: async (sessionId) => {
      await queryClient.cancelQueries({ queryKey: ['study-sessions', studyId] });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>([
        'study-sessions',
        studyId,
      ]);
      if (prevSessions) {
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(['study-sessions', studyId], {
          sessions: prevSessions.sessions.filter((s) => s.id !== sessionId),
        });
      }
      setSelectedSessionIds((prev) => prev.filter((id) => id !== sessionId));
      setDeleteDialog(null);
      return { prevSessions };
    },
    onSuccess: () => {
      toast('Sesi responden dihapus');
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevSessions) {
        queryClient.setQueryData(['study-sessions', studyId], ctx.prevSessions);
      }
      toast('Gagal menghapus sesi', 'error');
    },
    onSettled: () => {
      invalidateSessionQueries();
    },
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
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ['study-sessions', studyId] });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>([
        'study-sessions',
        studyId,
      ]);
      const prevSelected = selectedSessionIds;
      if (prevSessions) {
        const removeSet = new Set(payload.sessionIds ?? []);
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(['study-sessions', studyId], {
          sessions: payload.deleteAll
            ? []
            : prevSessions.sessions.filter((s) => !removeSet.has(s.id)),
        });
      }
      setSelectedSessionIds([]);
      setDeleteDialog(null);
      return { prevSessions, prevSelected };
    },
    onSuccess: (res) => {
      toast(`${res.deletedCount} sesi responden dihapus`);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevSessions) {
        queryClient.setQueryData(['study-sessions', studyId], ctx.prevSessions);
      }
      if (ctx?.prevSelected) {
        setSelectedSessionIds(ctx.prevSelected);
      }
      toast('Gagal menghapus sesi terpilih', 'error');
    },
    onSettled: () => {
      invalidateSessionQueries();
    },
  });

  const excludeSessionMutation = useMutation({
    mutationFn: ({ sessionId, excluded }: { sessionId: string; excluded: boolean }) =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}/exclude`, {
        method: 'PATCH',
        body: JSON.stringify({ excluded }),
      }),
    onMutate: async ({ sessionId, excluded }) => {
      await queryClient.cancelQueries({ queryKey: ['study-sessions', studyId] });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>([
        'study-sessions',
        studyId,
      ]);
      if (prevSessions) {
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(['study-sessions', studyId], {
          sessions: prevSessions.sessions.map((s) =>
            s.id === sessionId ? { ...s, excludedFromStats: excluded } : s,
          ),
        });
      }
      return { prevSessions };
    },
    onSuccess: (_res, vars) => {
      toast(
        vars.excluded
          ? 'Sesi dikecualikan dari statistik & laporan'
          : 'Sesi disertakan kembali ke statistik & laporan',
      );
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevSessions) {
        queryClient.setQueryData(['study-sessions', studyId], ctx.prevSessions);
      }
      toast('Gagal memperbarui status pengecualian sesi', 'error');
    },
    onSettled: () => {
      invalidateSessionQueries();
    },
  });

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

  if (overviewQuery.isError || tablesQuery.isError) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader user={user} breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Analitik' }]} />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat analitik studi"
            message="Tidak dapat mengambil data laporan dari server."
            onRetry={() => {
              void overviewQuery.refetch();
              void tablesQuery.refetch();
            }}
          />
        </main>
      </div>
    );
  }

  if (overviewQuery.isLoading || tablesQuery.isLoading || !overviewQuery.data || !tablesQuery.data) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader user={user} breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Analitik' }]} />
        <AnalyticsSkeleton />
      </div>
    );
  }

  const { study, analytics } = overviewQuery.data;
  const tables = tablesQuery.data;

  return (
    <div className="min-h-dvh bg-ios-bg pb-16">
      <AppHeader
        user={user}
        breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: study.title }]}
      />

      <div className="bg-ios-surface border-b border-ios-sep">
        <div className="max-w-6xl mx-auto px-4 min-h-14 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/studies"
              aria-label="Kembali ke daftar studi"
              className="ios-touch-target p-1.5 rounded-xl border border-ios-sep text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary shrink-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>
            <h1 className="text-base font-semibold text-ios-ink tracking-tight truncate">
              {study.title}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <DropdownMenu
              variant="primary"
              size="sm"
              menuWidthClass="w-44"
              label={
                <>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ekspor</span>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              }
              items={[
                {
                  id: 'print-academic',
                  label: 'PDF / Word / MD Akademik',
                  icon: FileText,
                  to: `/studies/${studyId}/report-print?format=academic${segParams.toString() ? `&${segParams.toString()}` : ''}`,
                },
                {
                  id: 'print',
                  label: 'Cetak Ringkas',
                  icon: Printer,
                  to: `/studies/${studyId}/report-print?format=summary${segParams.toString() ? `&${segParams.toString()}` : ''}`,
                },
                {
                  id: 'xlsx',
                  label: 'Excel (.xlsx)',
                  icon: FileSpreadsheet,
                  href: `/api/studies/${studyId}/export.xlsx`,
                },
                {
                  id: 'csv',
                  label: 'CSV Lengkap',
                  icon: Download,
                  href: `/api/studies/${studyId}/export.csv?type=all`,
                },
              ]}
            />
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              aria-label="Bagikan studi"
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Bagikan</span>
            </button>
            <Link
              to={`/studies/${studyId}/edit`}
              aria-label="Edit studi"
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Edit</span>
            </Link>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 pb-3 pt-0.5 overflow-x-auto">
          <TabList
            variant="segmented"
            idPrefix="analytics"
            ariaLabel="Navigasi analitik studi"
            value={tab}
            onChange={(next) => setTab(next)}
            items={[
              { id: 'overview', label: 'Overview' },
              { id: 'tasks', label: `Tabel Task (${tables.tasks.length})` },
              {
                id: 'issues',
                label:
                  (tables.issues?.length ?? 0) > 0
                    ? `Sintesis Isu (${tables.issues!.length})`
                    : 'Sintesis Isu',
              },
              { id: 'sus', label: 'SUS & Profil' },
              { id: 'heatmap', label: 'Heatmap' },
              { id: 'replay', label: 'Sesi & Replay' },
            ]}
          />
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
              <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-ios-secondary mr-1">Segmen:</span>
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
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border font-medium cursor-pointer utest-pressable ${
                            active
                              ? 'bg-ios-primary text-ios-primary-fg border-transparent'
                              : 'bg-ios-fill-secondary text-ios-ink border-ios-sep hover:bg-ios-fill'
                          }`}
                        >
                          <span>{item.label}</span>
                          <span
                            className={`text-[11px] tabular-nums ${
                              active ? 'text-ios-primary-fg opacity-75' : 'text-ios-secondary'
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
                        <Select
                          controlSize="sm"
                          value={activeFieldId}
                          onChange={(e) => {
                            setProfileFieldFilter(e.target.value);
                            setProfileValueFilter('');
                          }}
                          aria-label="Pilih field profil"
                          className="py-1"
                        >
                          {fieldsWithValues.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </Select>
                      )}
                      <Select
                        controlSize="sm"
                        value={profileValueFilter}
                        onChange={(e) => {
                          setProfileFieldFilter(activeFieldId);
                          setProfileValueFilter(e.target.value);
                        }}
                        aria-label="Filter nilai profil"
                        className="py-1"
                      >
                        <option value="">
                          Semua {fieldsWithValues.find((f) => f.id === activeFieldId)?.label ?? 'Profil'}
                        </option>
                        {activeValues.map((val) => (
                          <option key={val} value={val}>
                            {val}
                          </option>
                        ))}
                      </Select>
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

        {analytics.filterOptions && (analytics.filterOptions.excludedCount ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
            <span className="tabular-nums">
              {analytics.filterOptions.excludedCount} sesi ditandai outlier / dikecualikan dari statistik &amp; laporan.
            </span>
            <button
              type="button"
              onClick={() => setTab('replay')}
              className="font-semibold underline hover:opacity-80 cursor-pointer"
            >
              Kelola di Sesi &amp; Replay
            </button>
          </div>
        )}

        {tab === 'overview' && (
          <div
            id="analytics-panel-overview"
            role="tabpanel"
            aria-labelledby="analytics-tab-overview"
            className="space-y-5"
          >
            {analytics.totalSessions === 0 && (
              <EmptyState
                icon={Users}
                message="Belum ada responden yang menyelesaikan studi ini."
                ctaLabel="Bagikan Studi"
                onCta={() => setShareOpen(true)}
              />
            )}

            {study.targetType === 'web' && <RetestComparison studyId={studyId} />}
            {analytics.inviteSources?.some(item => item.started > 0) && (
              <section className="space-y-2 rounded-xl border border-ios-sep bg-ios-surface p-4 text-sm">
                <h2 className="font-semibold">Sumber undangan</h2>
                <p className="text-xs text-ios-secondary">Sumber mengikuti tautan yang dipakai peserta.</p>
                <table className="w-full text-left tabular-nums">
                  <thead><tr><th>Sumber</th><th>Mulai</th><th>Selesai</th><th>Rasio</th></tr></thead>
                  <tbody>{analytics.inviteSources.map(item => (
                    <tr key={item.source} className="border-t border-ios-sep">
                      <th scope="row" className="py-2 font-normal">{{
                        direct: 'Tautan langsung', whatsapp: 'WhatsApp', qr: 'QR', unknown: 'Tidak diketahui',
                      }[item.source]}</th>
                      <td>{item.started}</td><td>{item.completed}</td>
                      <td>{item.started ? `${Math.round(100 * item.completed / item.started)}%` : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </section>
            )}
            {analytics.segmentQuotas && (
              <section className="space-y-2 rounded-xl border border-ios-sep bg-ios-surface p-4 text-sm">
                <h2 className="font-semibold">Kuota segmen</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left tabular-nums">
                    <thead><tr><th>Segmen</th><th>Selesai</th><th>Aktif</th><th>Tersisa</th><th>Batas</th></tr></thead>
                    <tbody>{analytics.segmentQuotas.map(row => (
                      <tr key={row.segment} className="border-t border-ios-sep">
                        <th scope="row" className="py-2 font-normal">{row.segment}</th>
                        <td>{row.completed}</td><td>{row.active}</td><td>{row.remaining}</td><td>{row.limit}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
            )}
            <AnalyticsKpiGrid
              narrativeSummary={analytics.narrativeSummary}
              totalSessions={analytics.totalSessions}
              completedCount={analytics.completedCount}
              maxRespondents={analytics.maxRespondents}
              overallCompletionRate={analytics.overallCompletionRate}
              avgTaskDurationSec={analytics.avgTaskDurationSec}
              avgSusScore={analytics.avgSusScore}
              susInterpretation={analytics.susInterpretation}
              usabilityMetrics={analytics.usabilityMetrics}
              funnel={analytics.funnel}
              onOpenSusTab={() => setTab('sus')}
              onOpenTaskTab={(fIdx) => setTab('tasks', fIdx)}
            />

            {analytics.crossTabs && analytics.crossTabs.length > 0 && (
              <CrossTabComparisonCard
                groups={analytics.crossTabs}
                activeViewport={viewportFilter}
                activeProfileField={profileFieldFilter}
                activeProfileValue={profileValueFilter}
                onSelectSegment={(filter: SegmentCrossTabRow['filterParam']) => {
                  if (filter.viewport) {
                    setViewportFilter(filter.viewport);
                    setProfileFieldFilter('');
                    setProfileValueFilter('');
                  } else if (filter.profileFieldId && filter.profileValue) {
                    setViewportFilter('all');
                    setProfileFieldFilter(filter.profileFieldId);
                    setProfileValueFilter(filter.profileValue);
                  } else {
                    setViewportFilter('all');
                    setProfileFieldFilter('');
                    setProfileValueFilter('');
                  }
                }}
              />
            )}
          </div>
        )}

        {tab === 'tasks' && (
          <div
            id="analytics-panel-tasks"
            role="tabpanel"
            aria-labelledby="analytics-tab-tasks"
          >
            <TaskReportTables
              studyId={studyId}
              tasks={tables.tasks}
              initialTaskIdx={selectedTaskIdx}
              onSelectTask={idx => setTab('tasks', idx)}
              renderCheckpointReport={study.targetType === 'web' ? (missionId, index) => (
                <CheckpointTable key={missionId + segSuffix} studyId={studyId}
                  missionId={missionId} filters={segSuffix} taskIndex={index} />
              ) : undefined}
              onQualitativeUpdated={() => {
                queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
              }}
              onRequestDeleteSession={requestDeleteSingle}
            />
          </div>
        )}

        {tab === 'issues' && (
          <div
            id="analytics-panel-issues"
            role="tabpanel"
            aria-labelledby="analytics-tab-issues"
          >
            <IssueSynthesisTab
              studyId={studyId}
              allowRetest={study.targetType === 'web'}
              missions={tables.tasks.map((t) => ({
                id: t.missionId,
                orderIndex: t.orderIndex,
                title: t.title,
              }))}
            />
          </div>
        )}

        {tab === 'sus' && (
          <div
            id="analytics-panel-sus"
            role="tabpanel"
            aria-labelledby="analytics-tab-sus"
          >
            <SusReportTables
              studyId={studyId}
              profileFields={study.profileFields}
              profiles={tables.profiles}
              sus={tables.sus}
              customSurvey={tables.customSurvey}
              onRequestDeleteSession={requestDeleteSingle}
            />
          </div>
        )}

        {tab === 'heatmap' && (
          <div
            id="analytics-panel-heatmap"
            role="tabpanel"
            aria-labelledby="analytics-tab-heatmap"
          >
            <ErrorBoundary
              compact
              resetKey={studyId}
              fallbackTitle="Gagal merender heatmap klik"
            >
              <HeatmapCanvas
                studyId={studyId}
                missions={tables.tasks.map((t) => ({
                  id: t.missionId,
                  orderIndex: t.orderIndex,
                  title: t.title,
                }))}
              />
            </ErrorBoundary>
          </div>
        )}

        {tab === 'replay' && (
          <div
            id="analytics-panel-replay"
            role="tabpanel"
            aria-labelledby="analytics-tab-replay"
          >
            <SessionsReplayTab
              studyId={studyId}
              sessions={sessionsQuery.data?.sessions ?? []}
              isLoading={sessionsQuery.isLoading}
              isError={sessionsQuery.isError}
              onRetry={() => void sessionsQuery.refetch()}
              selectedSessionIds={selectedSessionIds}
              onChangeSelectedSessionIds={setSelectedSessionIds}
              onRequestDelete={setDeleteDialog}
              onToggleExclude={(sessionId, excluded) =>
                excludeSessionMutation.mutate({ sessionId, excluded })
              }
            />
          </div>
        )}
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
