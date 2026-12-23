import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Radio,
  RefreshCw,
  Share2,
  Users,
  X,
} from 'lucide-react';
import type {
  MissionPathAnalysis,
  OpenTextInsights,
  SegmentCrossTabGroup,
  SegmentCrossTabRow,
  StudyDropoffFunnel,
  StudyIssueDto,
  SusInterpretation,
  UsabilityMetricsSummary,
  ViewportBucket,
} from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { AnalyticsSkeleton, TableSkeleton } from '../../components/Skeletons.js';
import type {
  CustomSurveySummary,
  SusAndProfileProps,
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
import { StudyDropoffFunnelCard } from '../../components/analytics/StudyDropoffFunnelCard.js';
import { OpenTextInsightsCard } from '../../components/analytics/OpenTextInsightsCard.js';
import type { ReplaySessionItem } from '../../components/analytics/SessionsReplayTab.js';
import {
  MazeBlockCard,
  MazeBlockIcon,
  StudyWorkspaceHeader,
  type MazeBlockIconKind,
} from '../../components/maze/index.js';
import {
  DropdownMenu,
  ErrorBoundary,
  ErrorState,
  Select,
  buttonClasses,
} from '../../components/ui/index.js';
import {
  loadHeatmapCanvas,
  loadIssueSynthesisTab,
  loadPathAnalysisCard,
  loadSessionsReplayTab,
  loadShareKitModal,
  loadSusReportTables,
  warmAnalyticsTabChunk,
} from '../../utils/routePreload.js';

const HeatmapCanvas = lazy(loadHeatmapCanvas);
const IssueSynthesisTab = lazy(loadIssueSynthesisTab);
const SessionsReplayTab = lazy(loadSessionsReplayTab);
const PathAnalysisCard = lazy(loadPathAnalysisCard);
const SusReportTables = lazy(loadSusReportTables);
const ShareKitModal = lazy(loadShareKitModal);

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
    studyFunnel?: StudyDropoffFunnel;
    textInsights?: OpenTextInsights;
    retestLink?: {
      sourceStudyId: string;
      sourceMissionId: string;
      targetMissionId: string;
    } | null;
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

interface AnalyticsBundleResponse extends AnalyticsOverviewResponse {
  tables: ReportTablesResponse;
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
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const prevSessionsRef = useRef<number | null>(null);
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
  const liveInterval = liveMode ? 15_000 : false;

  const bundleQuery = useQuery({
    queryKey: ['analytics-bundle', studyId, viewportFilter, profileFieldFilter, profileValueFilter],
    queryFn: () =>
      apiFetch<AnalyticsBundleResponse>(`/api/studies/${studyId}/analytics-bundle${segSuffix}`),
    enabled: Boolean(studyId),
    placeholderData: keepPreviousData,
    refetchInterval: liveInterval,
  });

  const pathsQuery = useQuery({
    queryKey: ['study-paths', studyId, viewportFilter, profileFieldFilter, profileValueFilter],
    queryFn: () =>
      apiFetch<{ tasks: MissionPathAnalysis[] }>(`/api/studies/${studyId}/paths${segSuffix}`),
    enabled: Boolean(studyId) && tab === 'tasks',
    placeholderData: keepPreviousData,
    refetchInterval: liveInterval,
  });

  const sessionsQuery = useQuery({
    queryKey: ['study-sessions', studyId],
    queryFn: () => apiFetch<{ sessions: ReplaySessionItem[] }>(`/api/studies/${studyId}/sessions`),
    enabled: Boolean(studyId) && tab === 'replay',
    refetchInterval: liveInterval,
  });

  const prefetchTab = (targetTab: 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay') => {
    warmAnalyticsTabChunk(targetTab);
    if (!studyId) return;
    if (targetTab === 'tasks') {
      void queryClient.prefetchQuery({
        queryKey: ['study-paths', studyId, viewportFilter, profileFieldFilter, profileValueFilter],
        queryFn: () =>
          apiFetch<{ tasks: MissionPathAnalysis[] }>(`/api/studies/${studyId}/paths${segSuffix}`),
        staleTime: 20_000,
      });
    } else if (targetTab === 'replay') {
      void queryClient.prefetchQuery({
        queryKey: ['study-sessions', studyId],
        queryFn: () => apiFetch<{ sessions: ReplaySessionItem[] }>(`/api/studies/${studyId}/sessions`),
        staleTime: 20_000,
      });
    }
  };

  useEffect(() => {
    const currentTotal = bundleQuery.data?.analytics.totalSessions;
    if (typeof currentTotal !== 'number') return;
    setLastRefreshedAt(new Date());
    if (
      liveMode &&
      prevSessionsRef.current !== null &&
      currentTotal > prevSessionsRef.current
    ) {
      const diff = currentTotal - prevSessionsRef.current;
      toast(`+${diff} responden baru masuk!`, 'success');
    }
    prevSessionsRef.current = currentTotal;
  }, [bundleQuery.data?.analytics.totalSessions, bundleQuery.dataUpdatedAt, liveMode, toast]);

  const handleManualRefresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['study-paths', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
    setLastRefreshedAt(new Date());
  };

  const invalidateSessionQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['checkpoints', studyId] });
    queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
    queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
    queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    queryClient.invalidateQueries({ queryKey: ['study-paths', studyId] });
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
      bundleQuery.data?.tables.profiles.find((p) => p.sessionId === target.sessionId)?.participantName;
    setDeleteDialog({
      mode: 'single',
      sessionId: target.sessionId,
      participantCode: target.participantCode,
      participantName: profileName,
    });
  };

  if (bundleQuery.isError) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader user={user} breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Analitik' }]} />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat analitik studi"
            message="Tidak dapat mengambil data laporan dari server."
            onRetry={() => {
              void bundleQuery.refetch();
            }}
          />
        </main>
      </div>
    );
  }

  if (bundleQuery.isLoading || !bundleQuery.data) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader user={user} breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Analitik' }]} />
        <AnalyticsSkeleton />
      </div>
    );
  }

  const { study, analytics, tables } = bundleQuery.data;
  const taskIconKind: MazeBlockIconKind =
    study.targetType === 'prototype' ? 'prototype_task' : 'web_task';

  type ResultNavItem = {
    key: string;
    tab: 'overview' | 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay';
    taskIdx?: number;
    icon: MazeBlockIconKind;
    title: string;
    subtitle: string;
  };

  const navSequence: ResultNavItem[] = [
    {
      key: 'overview',
      tab: 'overview',
      icon: 'overview',
      title: 'Overview',
      subtitle: `${analytics.completedCount} responden${analytics.avgSusScore !== null ? ` · SUS ${analytics.avgSusScore.toFixed(0)}` : ''}`,
    },
    ...tables.tasks.map((t, idx) => ({
      key: `task-${t.missionId}`,
      tab: 'tasks' as const,
      taskIdx: idx,
      icon: taskIconKind,
      title: t.title || `Task ${t.orderIndex}`,
      subtitle: `${t.summary.successRatePct}% sukses · ${t.summary.avgDurationSec.toFixed(1)}s`,
    })),
    {
      key: 'issues',
      tab: 'issues',
      icon: 'issues',
      title: 'Sintesis Isu',
      subtitle: `${tables.issues?.length ?? 0} temuan`,
    },
    {
      key: 'sus',
      tab: 'sus',
      icon: 'survey',
      title: 'SUS & Profil',
      subtitle:
        analytics.avgSusScore !== null
          ? `Skor ${analytics.avgSusScore.toFixed(1)}`
          : 'Kuesioner & Profil',
    },
    {
      key: 'heatmap',
      tab: 'heatmap',
      icon: 'heatmap',
      title: 'Heatmap',
      subtitle: 'Peta klik visual',
    },
    {
      key: 'replay',
      tab: 'replay',
      icon: 'replay',
      title: 'Sesi & Replay',
      subtitle: `${analytics.totalSessions} rekaman sesi`,
    },
  ];

  const activeNavIndex = navSequence.findIndex((item) =>
    item.tab === 'tasks' ? tab === 'tasks' && item.taskIdx === selectedTaskIdx : item.tab === tab,
  );
  const prevNavItem = activeNavIndex > 0 ? navSequence[activeNavIndex - 1] : null;
  const nextNavItem =
    activeNavIndex >= 0 && activeNavIndex < navSequence.length - 1
      ? navSequence[activeNavIndex + 1]
      : null;

  const hasSegFilter =
    viewportFilter !== 'all' || Boolean(profileFieldFilter && profileValueFilter);

  const activeFilterCount =
    (viewportFilter !== 'all' ? 1 : 0) + (profileFieldFilter && profileValueFilter ? 1 : 0);

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas text-mz-ink flex flex-col">
      <StudyWorkspaceHeader
        user={user}
        studyId={studyId}
        studyTitle={study.title}
        targetBadge={study.targetType === 'prototype' ? 'Figma' : 'Web'}
        activeSection="analyze"
        rightActions={
          <>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              aria-label="Bagikan studi"
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Bagikan</span>
            </button>
            <DropdownMenu
              variant="primary"
              size="sm"
              menuWidthClass="w-48"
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
          </>
        }
      />

      {/* MAZE 2-COLUMN MASTER-DETAIL RESULTS WORKSPACE */}
      <div className="flex-1 lg:h-[calc(100dvh-56px)] lg:overflow-hidden flex flex-col lg:flex-row bg-mz-surface">
        {/* LEFT RESULTS RAIL (Collapsible to icon rail like Maze 18.png) */}
        <aside
          aria-label="Navigasi hasil studi"
          className={`bg-mz-surface border-b lg:border-b-0 lg:border-r border-mz-border flex flex-col lg:h-full lg:overflow-hidden shrink-0 transition-[width] duration-200 ${
            railCollapsed ? 'lg:w-[72px]' : 'lg:w-[280px]'
          }`}
        >
          {/* Rail Header / Collapse Toggle */}
          <div
            className={`hidden lg:flex items-center border-b border-mz-border h-11 px-3 shrink-0 ${
              railCollapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            {!railCollapsed && (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                Hasil Studi
              </span>
            )}
            <button
              type="button"
              onClick={() => setRailCollapsed((v) => !v)}
              aria-label={railCollapsed ? 'Perlebar sidebar hasil' : 'Perkecil sidebar hasil'}
              title={railCollapsed ? 'Perlebar sidebar' : 'Perkecil ke mode ikon'}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
            >
              {railCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Mobile Horizontal Quick Strip + Desktop Vertical Block List */}
          <div className="flex lg:hidden items-center gap-1.5 px-3 py-2.5 overflow-x-auto">
            {navSequence.map((item) => {
              const active =
                item.tab === 'tasks'
                  ? tab === 'tasks' && item.taskIdx === selectedTaskIdx
                  : tab === item.tab;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.tab, item.taskIdx)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border cursor-pointer ${
                    active
                      ? 'border-mz-accent bg-mz-accent-soft text-mz-accent font-semibold'
                      : 'border-mz-border bg-mz-surface text-mz-ink'
                  }`}
                >
                  <MazeBlockIcon kind={item.icon} size="sm" className="w-5 h-5 rounded-md" />
                  <span>{item.title}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden lg:flex flex-col flex-1 overflow-y-auto p-3 space-y-4">
            {/* Group 1: Ringkasan */}
            <div className="space-y-1.5">
              {!railCollapsed && (
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-mz-muted">
                  Ringkasan
                </div>
              )}
              <MazeBlockCard
                icon="overview"
                title="Overview"
                subtitle={`${analytics.completedCount} responden${analytics.avgSusScore !== null ? ` · SUS ${analytics.avgSusScore.toFixed(0)}` : ''}`}
                active={tab === 'overview'}
                collapsed={railCollapsed}
                onClick={() => setTab('overview')}
              />
              <MazeBlockCard
                icon="issues"
                title="Sintesis Isu"
                subtitle={`${tables.issues?.length ?? 0} temuan`}
                active={tab === 'issues'}
                collapsed={railCollapsed}
                onPrefetch={() => prefetchTab('issues')}
                onClick={() => setTab('issues')}
              />
            </div>

            {/* Group 2: Per Task (Direct 1-click like Maze 16.png) */}
            {tables.tasks.length > 0 && (
              <div className="space-y-1.5">
                {!railCollapsed && (
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-mz-muted">
                    Task ({tables.tasks.length})
                  </div>
                )}
                {tables.tasks.map((t, idx) => {
                  const active = tab === 'tasks' && selectedTaskIdx === idx;
                  const issueCount = t.issueSummary.issueFlaggedCount;
                  return (
                    <MazeBlockCard
                      key={t.missionId}
                      icon={taskIconKind}
                      title={t.title || `Task ${t.orderIndex}`}
                      subtitle={`Task ${t.orderIndex} · ${t.summary.successRatePct}% sukses`}
                      active={active}
                      collapsed={railCollapsed}
                      badge={
                        !railCollapsed && issueCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 shrink-0">
                            {issueCount} isu
                          </span>
                        ) : undefined
                      }
                      onPrefetch={() => prefetchTab('tasks')}
                      onClick={() => setTab('tasks', idx)}
                    />
                  );
                })}
              </div>
            )}

            {/* Group 3: Survei & Rekaman */}
            <div className="space-y-1.5">
              {!railCollapsed && (
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-mz-muted">
                  Survei & Rekaman
                </div>
              )}
              <MazeBlockCard
                icon="survey"
                title="SUS & Profil"
                subtitle={
                  analytics.avgSusScore !== null
                    ? `SUS ${analytics.avgSusScore.toFixed(1)}`
                    : 'Kuesioner & Profil'
                }
                active={tab === 'sus'}
                collapsed={railCollapsed}
                onPrefetch={() => prefetchTab('sus')}
                onClick={() => setTab('sus')}
              />
              <MazeBlockCard
                icon="heatmap"
                title="Heatmap"
                subtitle="Peta klik visual"
                active={tab === 'heatmap'}
                collapsed={railCollapsed}
                onPrefetch={() => prefetchTab('heatmap')}
                onClick={() => setTab('heatmap')}
              />
              <MazeBlockCard
                icon="replay"
                title="Sesi & Replay"
                subtitle={`${analytics.totalSessions} sesi`}
                active={tab === 'replay'}
                collapsed={railCollapsed}
                onPrefetch={() => prefetchTab('replay')}
                onClick={() => setTab('replay')}
              />
            </div>
          </div>
        </aside>

        {/* RIGHT RESULTS MAIN AREA + STICKY BOTTOM PAGER */}
        <div className="flex-1 flex flex-col lg:h-full lg:overflow-hidden bg-mz-canvas">
          <main id="main-content" className="flex-1 overflow-y-auto">
            <div className="max-w-5xl mx-auto px-4 sm:px-7 py-6 space-y-5">
              {/* Top Utility Bar: Filters + Live Mode */}
              {(() => {
                const showFilters =
                  (tab === 'overview' || tab === 'tasks' || tab === 'sus') &&
                  Boolean(analytics.filterOptions) &&
                  (analytics.filterOptions?.totalUnfilteredSessions ?? 0) > 0;
                const opts = analytics.filterOptions;
                const fieldsWithValues =
                  showFilters && opts
                    ? study.profileFields.filter((f) => (opts.profileValues[f.id] ?? []).length > 0)
                    : [];
                const activeFieldId = profileFieldFilter || fieldsWithValues[0]?.id || '';
                const activeValues =
                  showFilters && opts && activeFieldId ? opts.profileValues[activeFieldId] ?? [] : [];

                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {showFilters && (
                        <>
                          <button
                            type="button"
                            onClick={() => setFilterOpen((v) => !v)}
                            aria-expanded={filterOpen}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              filterOpen || hasSegFilter
                                ? 'border-mz-accent/50 bg-mz-accent-soft text-mz-accent'
                                : 'border-mz-border bg-mz-surface text-mz-accent hover:bg-mz-accent-soft/40'
                            }`}
                          >
                            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{hasSegFilter ? `Filter (${activeFilterCount})` : 'Add filters'}</span>
                          </button>

                          {viewportFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent">
                              <span>Perangkat: {viewportFilter}</span>
                              <button
                                type="button"
                                onClick={() => setViewportFilter('all')}
                                aria-label="Hapus filter perangkat"
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          )}

                          {profileFieldFilter && profileValueFilter && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent">
                              <span>
                                {study.profileFields.find((f) => f.id === profileFieldFilter)?.label ?? 'Profil'}:{' '}
                                {profileValueFilter}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setProfileFieldFilter('');
                                  setProfileValueFilter('');
                                }}
                                aria-label="Hapus filter profil"
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          )}

                          {hasSegFilter && (
                            <button
                              type="button"
                              onClick={() => {
                                setViewportFilter('all');
                                setProfileFieldFilter('');
                                setProfileValueFilter('');
                              }}
                              className="text-xs text-mz-muted hover:text-mz-ink underline cursor-pointer"
                            >
                              Reset semua
                            </button>
                          )}
                        </>
                      )}

                      <div className="ml-auto flex items-center gap-1.5">
                        {liveMode && lastRefreshedAt && (
                          <span className="hidden sm:inline text-[11px] text-mz-muted tabular-nums">
                            Update {lastRefreshedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </span>
                        )}
                        <button
                          type="button"
                          aria-pressed={liveMode}
                          onClick={() => setLiveMode((v) => !v)}
                          title="Aktifkan pembaruan otomatis setiap 15 detik"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                            liveMode
                              ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile'
                          }`}
                        >
                          <span className="relative inline-flex h-2 w-2">
                            {liveMode && (
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            )}
                            <span
                              className={`relative inline-flex rounded-full h-2 w-2 ${
                                liveMode ? 'bg-emerald-500' : 'bg-mz-muted/50'
                              }`}
                            />
                          </span>
                          <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{liveMode ? 'Live · 15 dtk' : 'Live Mode'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleManualRefresh}
                          aria-label="Muat ulang data analitik"
                          title="Muat ulang data sekarang"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer transition-colors"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${bundleQuery.isFetching ? 'animate-spin text-mz-accent' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>

                    {showFilters && opts && filterOpen && (
                        <div className="bg-mz-surface border border-mz-border rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-mz-muted mr-1">
                              Perangkat:
                            </span>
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
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium cursor-pointer utest-pressable ${
                                      active
                                        ? 'bg-mz-accent text-white border-transparent'
                                        : 'bg-mz-tile text-mz-ink border-mz-border hover:border-mz-border-strong'
                                    }`}
                                  >
                                    <span>{item.label}</span>
                                    <span
                                      className={`text-[11px] tabular-nums ${
                                        active ? 'text-white/80' : 'text-mz-muted'
                                      }`}
                                    >
                                      {item.count}
                                    </span>
                                  </button>
                                );
                              })}
                          </div>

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
                        </div>
                      )}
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

              <span className="sr-only" role="status" aria-live="polite">
                {liveMode && lastRefreshedAt
                  ? `Live mode aktif, total ${analytics.totalSessions} sesi responden`
                  : ''}
              </span>

              {tab === 'overview' && (
                <div
                  id="analytics-panel-overview"
                  role="tabpanel"
                  className="space-y-5 mz-tab-enter"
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

                  {analytics.inviteSources?.some((item) => item.started > 0) && (
                    <section className="space-y-2 rounded-xl border border-mz-border bg-mz-surface p-4 text-sm">
                      <h2 className="font-semibold text-mz-ink">Sumber undangan</h2>
                      <p className="text-xs text-mz-muted">
                        Sumber mengikuti tautan yang dipakai peserta.
                      </p>
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="text-[11px] uppercase tracking-wider text-mz-muted">
                          <tr>
                            <th className="py-2">Sumber</th>
                            <th className="py-2">Mulai</th>
                            <th className="py-2">Selesai</th>
                            <th className="py-2">Rasio</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analytics.inviteSources.map((item) => (
                            <tr key={item.source} className="border-t border-mz-border">
                              <th scope="row" className="py-2 font-normal text-mz-ink">
                                {{
                                  direct: 'Tautan langsung',
                                  whatsapp: 'WhatsApp',
                                  qr: 'QR',
                                  unknown: 'Tidak diketahui',
                                }[item.source]}
                              </th>
                              <td>{item.started}</td>
                              <td>{item.completed}</td>
                              <td>
                                {item.started
                                  ? `${Math.round((100 * item.completed) / item.started)}%`
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  )}

                  {analytics.segmentQuotas && (
                    <section className="space-y-2 rounded-xl border border-mz-border bg-mz-surface p-4 text-sm">
                      <h2 className="font-semibold text-mz-ink">Kuota segmen</h2>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead className="text-[11px] uppercase tracking-wider text-mz-muted">
                            <tr>
                              <th className="py-2">Segmen</th>
                              <th className="py-2">Selesai</th>
                              <th className="py-2">Aktif</th>
                              <th className="py-2">Tersisa</th>
                              <th className="py-2">Batas</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analytics.segmentQuotas.map((row) => (
                              <tr key={row.segment} className="border-t border-mz-border">
                                <th scope="row" className="py-2 font-normal text-mz-ink">
                                  {row.segment}
                                </th>
                                <td>{row.completed}</td>
                                <td>{row.active}</td>
                                <td>{row.remaining}</td>
                                <td>{row.limit}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  <AnalyticsKpiGrid
                    studyTitle={study.title}
                    targetType={study.targetType ?? 'web'}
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

                  <StudyDropoffFunnelCard
                    funnel={analytics.studyFunnel}
                    onOpenSusTab={() => setTab('sus')}
                    onOpenTaskTab={(fIdx) => setTab('tasks', fIdx)}
                  />

                  <OpenTextInsightsCard
                    studyId={studyId}
                    insights={analytics.textInsights}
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
                  key={`tasks-${selectedTaskIdx}`}
                  id="analytics-panel-tasks"
                  role="tabpanel"
                  className="space-y-5 mz-tab-enter"
                >
                  <TaskReportTables
                    studyId={studyId}
                    tasks={tables.tasks}
                    initialTaskIdx={selectedTaskIdx}
                    targetType={study.targetType ?? 'web'}
                    hideTaskSelector
                    onSelectTask={(idx) => setTab('tasks', idx)}
                    renderCheckpointReport={
                      study.targetType === 'web'
                        ? (missionId, index) => (
                            <CheckpointTable
                              key={missionId + segSuffix}
                              studyId={studyId}
                              missionId={missionId}
                              filters={segSuffix}
                              taskIndex={index}
                            />
                          )
                        : undefined
                    }
                    onQualitativeUpdated={() => {
                      queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
                      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
                    }}
                    onRequestDeleteSession={requestDeleteSingle}
                  />

                  {(() => {
                    const safeTaskIdx = Math.min(selectedTaskIdx, Math.max(0, tables.tasks.length - 1));
                    const activeTask = tables.tasks[safeTaskIdx];
                    if (!activeTask) return null;
                    const taskPath = pathsQuery.data?.tasks.find(
                      (p) => p.missionId === activeTask.missionId,
                    );
                    return (
                      <Suspense fallback={<TableSkeleton rows={3} />}>
                        <PathAnalysisCard
                          studyId={studyId}
                          targetType={study.targetType ?? 'web'}
                          analysis={taskPath}
                          isLoading={pathsQuery.isLoading}
                          retestLink={analytics.retestLink}
                        />
                      </Suspense>
                    );
                  })()}
                </div>
              )}

              {tab === 'issues' && (
                <div id="analytics-panel-issues" role="tabpanel" className="mz-tab-enter">
                  <Suspense fallback={<TableSkeleton rows={4} />}>
                    <IssueSynthesisTab
                      studyId={studyId}
                      allowRetest={study.targetType === 'web'}
                      missions={tables.tasks.map((t) => ({
                        id: t.missionId,
                        orderIndex: t.orderIndex,
                        title: t.title,
                      }))}
                    />
                  </Suspense>
                </div>
              )}

              {tab === 'sus' && (
                <div id="analytics-panel-sus" role="tabpanel" className="mz-tab-enter">
                  <Suspense fallback={<TableSkeleton rows={5} />}>
                    <SusReportTables
                      studyId={studyId}
                      profileFields={study.profileFields}
                      profiles={tables.profiles}
                      sus={tables.sus}
                      customSurvey={tables.customSurvey}
                      onRequestDeleteSession={requestDeleteSingle}
                    />
                  </Suspense>
                </div>
              )}

              {tab === 'heatmap' && (
                <div id="analytics-panel-heatmap" role="tabpanel" className="mz-tab-enter">
                  <ErrorBoundary
                    compact
                    resetKey={studyId}
                    fallbackTitle="Gagal merender heatmap klik"
                  >
                    <Suspense fallback={<TableSkeleton rows={4} />}>
                      <HeatmapCanvas
                        studyId={studyId}
                        missions={tables.tasks.map((t) => ({
                          id: t.missionId,
                          orderIndex: t.orderIndex,
                          title: t.title,
                        }))}
                        retestLink={analytics.retestLink}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {tab === 'replay' && (
                <div id="analytics-panel-replay" role="tabpanel" className="mz-tab-enter">
                  <Suspense fallback={<TableSkeleton rows={5} />}>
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
                  </Suspense>
                </div>
              )}
            </div>
          </main>

          {/* Sticky Bottom Block Pager (Maze Report 17.png & 18.png) */}
          <footer className="h-14 border-t border-mz-border bg-mz-surface px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
            <div className="min-w-0">
              {prevNavItem && (
                <button
                  type="button"
                  onClick={() => setTab(prevNavItem.tab, prevNavItem.taskIdx)}
                  className="inline-flex items-center gap-2.5 text-left group cursor-pointer max-w-[240px]"
                >
                  <ChevronLeft
                    className="w-4 h-4 text-mz-muted group-hover:text-mz-ink shrink-0"
                    aria-hidden="true"
                  />
                  <MazeBlockIcon kind={prevNavItem.icon} size="sm" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-mz-muted leading-none">
                      Sebelumnya
                    </div>
                    <div className="text-xs font-medium text-mz-ink truncate mt-0.5">
                      {prevNavItem.title}
                    </div>
                  </div>
                </button>
              )}
            </div>

            <div className="min-w-0">
              {nextNavItem && (
                <button
                  type="button"
                  onClick={() => setTab(nextNavItem.tab, nextNavItem.taskIdx)}
                  className="inline-flex items-center gap-2.5 text-left group cursor-pointer max-w-[240px]"
                >
                  <MazeBlockIcon kind={nextNavItem.icon} size="sm" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-mz-muted leading-none">
                      Berikutnya
                    </div>
                    <div className="text-xs font-medium text-mz-ink truncate mt-0.5">
                      {nextNavItem.title}
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 text-mz-muted group-hover:text-mz-ink shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
          </footer>
        </div>
      </div>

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

      {shareOpen && (
        <Suspense fallback={null}>
          <ShareKitModal
            open={shareOpen}
            studyTitle={study.title}
            shareUrl={`${window.location.origin}/t/${study.shortCode}`}
            missionCount={tables.tasks.length}
            onClose={() => setShareOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
