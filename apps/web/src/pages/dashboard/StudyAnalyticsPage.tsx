import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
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
  GitCompareArrows,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
  Presentation,
  Printer,
  Radio,
  RefreshCw,
  Share2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type {
  InviteSource,
  MissionPathAnalysis,
  OpenTextInsights,
  PersistedReportMeta,
  ResponseTimelinePoint,
  SegmentCrossTabGroup,
  SegmentCrossTabRow,
  SessionStatus,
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
import type { ReportShareState } from '../../components/ReportShareModal.js';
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
  loadReportShareModal,
  loadRespondentDetailDrawer,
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
const ReportShareModal = lazy(loadReportShareModal);
const RespondentDetailDrawer = lazy(loadRespondentDetailDrawer);

interface FilterOptionsDto {
  totalUnfilteredSessions: number;
  excludedCount?: number;
  viewports: { desktop: number; tablet: number; mobile: number };
  profileValues: Record<string, string[]>;
  inviteSources?: Record<string, number>;
  statuses?: Record<string, number>;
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
    responseTimeline?: ResponseTimelinePoint[];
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

interface ReportSettingsResponse {
  reportMeta: PersistedReportMeta | null;
  share: ReportShareState;
}

type DeleteDialogState =
  | { mode: 'single'; sessionId: string; participantCode: string; participantName?: string }
  | { mode: 'selected'; sessionIds: string[]; count: number }
  | { mode: 'all'; count: number }
  | null;

const INVITE_SOURCE_LABEL: Record<InviteSource | 'unknown', string> = {
  direct: 'Tautan langsung',
  whatsapp: 'WhatsApp',
  qr: 'QR Code',
  unknown: 'Tidak diketahui',
};

const STATUS_FILTER_LABEL: Record<SessionStatus, string> = {
  completed: 'Selesai',
  in_progress: 'Berjalan',
  abandoned: 'Drop-off',
};

function parseProfileFiltersFromParams(params: URLSearchParams): Record<string, string> {
  const result: Record<string, string> = {};
  const rawJson = params.get('profileFilters');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim()) {
            result[k] = v.trim();
          }
        }
      }
    } catch {
      // Ignore malformed query param
    }
  }
  const pf = params.get('profileField')?.trim();
  const pv = params.get('profileValue')?.trim();
  if (pf && pv && !result[pf]) {
    result[pf] = pv;
  }
  return result;
}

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
  const [reportShareOpen, setReportShareOpen] = useState(false);
  const [drawerSessionId, setDrawerSessionId] = useState<string | null>(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const prevSessionsRef = useRef<number | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>(null);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);

  // URL-synced multi-dimensional segmentation filters
  const rawVp = searchParams.get('viewport');
  const viewportFilter: 'all' | ViewportBucket =
    rawVp === 'desktop' || rawVp === 'mobile' || rawVp === 'tablet' ? rawVp : 'all';

  const rawSource = searchParams.get('inviteSource');
  const inviteSourceFilter: 'all' | InviteSource | 'unknown' =
    rawSource === 'direct' ||
    rawSource === 'whatsapp' ||
    rawSource === 'qr' ||
    rawSource === 'unknown'
      ? rawSource
      : 'all';

  const rawStatus = searchParams.get('sessionStatus');
  const sessionStatusFilter: 'all' | SessionStatus =
    rawStatus === 'completed' || rawStatus === 'in_progress' || rawStatus === 'abandoned'
      ? rawStatus
      : 'all';

  const dateFrom = searchParams.get('dateFrom') ?? '';
  const dateTo = searchParams.get('dateTo') ?? '';

  const profileFilters = useMemo(
    () => parseProfileFiltersFromParams(searchParams),
    [searchParams],
  );

  const patchFilterParams = (updater: (p: URLSearchParams) => void) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        updater(p);
        return p;
      },
      { replace: true },
    );
  };

  const setViewportFilter = (next: 'all' | ViewportBucket) =>
    patchFilterParams((p) => {
      if (next === 'all') p.delete('viewport');
      else p.set('viewport', next);
    });

  const setInviteSourceFilter = (next: 'all' | InviteSource | 'unknown') =>
    patchFilterParams((p) => {
      if (next === 'all') p.delete('inviteSource');
      else p.set('inviteSource', next);
    });

  const setSessionStatusFilter = (next: 'all' | SessionStatus) =>
    patchFilterParams((p) => {
      if (next === 'all') p.delete('sessionStatus');
      else p.set('sessionStatus', next);
    });

  const setDateFrom = (val: string) =>
    patchFilterParams((p) => {
      if (!val) p.delete('dateFrom');
      else p.set('dateFrom', val);
    });

  const setDateTo = (val: string) =>
    patchFilterParams((p) => {
      if (!val) p.delete('dateTo');
      else p.set('dateTo', val);
    });

  const setProfileFilterValue = (fieldId: string, value: string) =>
    patchFilterParams((p) => {
      const next = parseProfileFiltersFromParams(p);
      if (!value) delete next[fieldId];
      else next[fieldId] = value;
      const entries = Object.entries(next);
      p.delete('profileField');
      p.delete('profileValue');
      p.delete('profileFilters');
      if (entries.length === 1) {
        p.set('profileField', entries[0][0]);
        p.set('profileValue', entries[0][1]);
      } else if (entries.length > 1) {
        p.set('profileFilters', JSON.stringify(next));
      }
    });

  const resetAllFilters = () =>
    patchFilterParams((p) => {
      p.delete('viewport');
      p.delete('inviteSource');
      p.delete('sessionStatus');
      p.delete('dateFrom');
      p.delete('dateTo');
      p.delete('profileField');
      p.delete('profileValue');
      p.delete('profileFilters');
    });

  const segParams = new URLSearchParams();
  if (viewportFilter !== 'all') segParams.set('viewport', viewportFilter);
  if (inviteSourceFilter !== 'all') segParams.set('inviteSource', inviteSourceFilter);
  if (sessionStatusFilter !== 'all') segParams.set('sessionStatus', sessionStatusFilter);
  if (dateFrom) segParams.set('dateFrom', dateFrom);
  if (dateTo) segParams.set('dateTo', dateTo);
  const profileEntries = Object.entries(profileFilters);
  if (profileEntries.length === 1) {
    segParams.set('profileField', profileEntries[0][0]);
    segParams.set('profileValue', profileEntries[0][1]);
  } else if (profileEntries.length > 1) {
    segParams.set('profileFilters', JSON.stringify(profileFilters));
  }
  const segQueryStr = segParams.toString();
  const segSuffix = segQueryStr ? `?${segQueryStr}` : '';
  const liveInterval = liveMode ? 15_000 : false;

  const bundleQuery = useQuery({
    queryKey: ['analytics-bundle', studyId, segSuffix],
    queryFn: () =>
      apiFetch<AnalyticsBundleResponse>(`/api/studies/${studyId}/analytics-bundle${segSuffix}`),
    enabled: Boolean(studyId),
    placeholderData: keepPreviousData,
    refetchInterval: liveInterval,
  });

  const reportSettingsQuery = useQuery({
    queryKey: ['report-settings', studyId],
    queryFn: () =>
      apiFetch<ReportSettingsResponse>(`/api/studies/${studyId}/report-settings`),
    enabled: Boolean(studyId),
    staleTime: 60_000,
  });

  const pathsQuery = useQuery({
    queryKey: ['study-paths', studyId, segSuffix],
    queryFn: () =>
      apiFetch<{ tasks: MissionPathAnalysis[] }>(`/api/studies/${studyId}/paths${segSuffix}`),
    enabled: Boolean(studyId) && tab === 'tasks',
    placeholderData: keepPreviousData,
    refetchInterval: liveInterval,
  });

  const sessionsQuery = useQuery({
    queryKey: ['study-sessions', studyId, segSuffix],
    queryFn: () =>
      apiFetch<{ sessions: ReplaySessionItem[] }>(`/api/studies/${studyId}/sessions${segSuffix}`),
    enabled: Boolean(studyId) && tab === 'replay',
    placeholderData: keepPreviousData,
    refetchInterval: liveInterval,
  });

  const prefetchTab = (targetTab: 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay') => {
    warmAnalyticsTabChunk(targetTab);
    if (!studyId) return;
    if (targetTab === 'tasks') {
      void queryClient.prefetchQuery({
        queryKey: ['study-paths', studyId, segSuffix],
        queryFn: () =>
          apiFetch<{ tasks: MissionPathAnalysis[] }>(`/api/studies/${studyId}/paths${segSuffix}`),
        staleTime: 20_000,
      });
    } else if (targetTab === 'replay') {
      void queryClient.prefetchQuery({
        queryKey: ['study-sessions', studyId, segSuffix],
        queryFn: () =>
          apiFetch<{ sessions: ReplaySessionItem[] }>(`/api/studies/${studyId}/sessions${segSuffix}`),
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
    void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
    setLastRefreshedAt(new Date());
  };

  const invalidateSessionQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['checkpoints', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['study-paths', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['session-summary', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['studies'] });
  };

  const sessionsQueryKey = ['study-sessions', studyId, segSuffix] as const;

  const deleteSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onMutate: async (sessionId) => {
      await queryClient.cancelQueries({ queryKey: sessionsQueryKey });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>(
        sessionsQueryKey,
      );
      if (prevSessions) {
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(sessionsQueryKey, {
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
        queryClient.setQueryData(sessionsQueryKey, ctx.prevSessions);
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
      await queryClient.cancelQueries({ queryKey: sessionsQueryKey });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>(
        sessionsQueryKey,
      );
      const prevSelected = selectedSessionIds;
      if (prevSessions) {
        const removeSet = new Set(payload.sessionIds ?? []);
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(sessionsQueryKey, {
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
        queryClient.setQueryData(sessionsQueryKey, ctx.prevSessions);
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
      await queryClient.cancelQueries({ queryKey: sessionsQueryKey });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>(
        sessionsQueryKey,
      );
      if (prevSessions) {
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(sessionsQueryKey, {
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
        queryClient.setQueryData(sessionsQueryKey, ctx.prevSessions);
      }
      toast('Gagal memperbarui status pengecualian sesi', 'error');
    },
    onSettled: () => {
      invalidateSessionQueries();
    },
  });

  const bulkExcludeMutation = useMutation({
    mutationFn: ({ sessionIds, excluded }: { sessionIds: string[]; excluded: boolean }) =>
      apiFetch<{ ok: boolean; updatedCount: number }>(
        `/api/studies/${studyId}/sessions/bulk-exclude`,
        {
          method: 'POST',
          body: JSON.stringify({ sessionIds, excluded }),
        },
      ),
    onMutate: async ({ sessionIds, excluded }) => {
      await queryClient.cancelQueries({ queryKey: sessionsQueryKey });
      const prevSessions = queryClient.getQueryData<{ sessions: ReplaySessionItem[] }>(
        sessionsQueryKey,
      );
      if (prevSessions) {
        const idSet = new Set(sessionIds);
        queryClient.setQueryData<{ sessions: ReplaySessionItem[] }>(sessionsQueryKey, {
          sessions: prevSessions.sessions.map((s) =>
            idSet.has(s.id) ? { ...s, excludedFromStats: excluded } : s,
          ),
        });
      }
      setSelectedSessionIds([]);
      return { prevSessions };
    },
    onSuccess: (res, vars) => {
      toast(
        vars.excluded
          ? `${res.updatedCount} sesi dikecualikan dari statistik`
          : `${res.updatedCount} sesi disertakan kembali ke statistik`,
      );
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevSessions) {
        queryClient.setQueryData(sessionsQueryKey, ctx.prevSessions);
      }
      toast('Gagal memperbarui status sesi terpilih', 'error');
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

  const activeFilterCount =
    (viewportFilter !== 'all' ? 1 : 0) +
    (inviteSourceFilter !== 'all' ? 1 : 0) +
    (sessionStatusFilter !== 'all' ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0) +
    profileEntries.length;
  const hasSegFilter = activeFilterCount > 0;
  const reportShareEnabled = Boolean(reportSettingsQuery.data?.share?.enabled);

  const quadrantTasks = tables.tasks.map((t) => ({
    orderIndex: t.orderIndex,
    title: t.title,
    successRatePct: t.summary.successRatePct,
    medianDurationSec: t.summary.medianDurationSec ?? t.summary.avgDurationSec,
    avgDurationSec: t.summary.avgDurationSec,
    avgSeqScore: t.summary.avgSeqScore ?? null,
    errorCount: t.issueSummary.issueFlaggedCount,
    totalAttempts: t.quantitative.length,
  }));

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
              aria-label="Undang responden"
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Undang</span>
            </button>
            <button
              type="button"
              onClick={() => setReportShareOpen(true)}
              aria-label="Bagikan laporan read-only"
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <span className="relative inline-flex items-center">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                {reportShareEnabled && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 absolute -top-0.5 -right-0.5" />
                )}
              </span>
              <span className="hidden sm:inline">Bagikan Laporan</span>
            </button>
            <DropdownMenu
              variant="primary"
              size="sm"
              menuWidthClass="w-56"
              label={
                <>
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ekspor</span>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              }
              items={[
                {
                  id: 'print-executive',
                  label: 'Laporan Eksekutif',
                  icon: Sparkles,
                  to: `/studies/${studyId}/report-print?format=executive${segQueryStr ? `&${segQueryStr}` : ''}`,
                },
                {
                  id: 'print-academic',
                  label: 'PDF / Word / MD Akademik',
                  icon: FileText,
                  to: `/studies/${studyId}/report-print?format=academic${segQueryStr ? `&${segQueryStr}` : ''}`,
                },
                {
                  id: 'slides-16-9',
                  label: 'Slide Presentasi 16:9',
                  icon: Presentation,
                  to: `/studies/${studyId}/report-print?format=executive&download=slides${segQueryStr ? `&${segQueryStr}` : ''}`,
                },
                {
                  id: 'print',
                  label: 'Cetak Ringkas',
                  icon: Printer,
                  to: `/studies/${studyId}/report-print?format=summary${segQueryStr ? `&${segQueryStr}` : ''}`,
                },
                {
                  id: 'combined',
                  label: 'Gabung / Bandingkan Studi',
                  icon: GitCompareArrows,
                  to: `/studies/combined?ids=${studyId}`,
                },
                {
                  id: 'xlsx',
                  label: hasSegFilter ? 'Excel Terfilter (.xlsx)' : 'Excel (.xlsx)',
                  icon: FileSpreadsheet,
                  href: `/api/studies/${studyId}/export.xlsx${segSuffix}`,
                },
                {
                  id: 'csv',
                  label: hasSegFilter ? 'CSV Terfilter' : 'CSV Lengkap',
                  icon: Download,
                  href: `/api/studies/${studyId}/export.csv?type=all${segQueryStr ? `&${segQueryStr}` : ''}`,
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
              {/* Top Utility Bar: Filters (All Tabs) + Live Mode */}
              {(() => {
                const opts = analytics.filterOptions;
                const showFilters =
                  Boolean(opts) && (opts?.totalUnfilteredSessions ?? 0) > 0;
                const fieldsWithValues =
                  showFilters && opts
                    ? study.profileFields.filter((f) => (opts.profileValues[f.id] ?? []).length > 0)
                    : [];
                const sourceEntries = opts?.inviteSources
                  ? (Object.entries(opts.inviteSources) as [InviteSource | 'unknown', number][]).filter(
                      ([, count]) => count > 0,
                    )
                  : [];
                const statusEntries = opts?.statuses
                  ? (Object.entries(opts.statuses) as [SessionStatus, number][]).filter(
                      ([, count]) => count > 0,
                    )
                  : [];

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
                            <span>{hasSegFilter ? `Filter (${activeFilterCount})` : 'Filter Segmen'}</span>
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

                          {inviteSourceFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent">
                              <span>Sumber: {INVITE_SOURCE_LABEL[inviteSourceFilter]}</span>
                              <button
                                type="button"
                                onClick={() => setInviteSourceFilter('all')}
                                aria-label="Hapus filter sumber undangan"
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          )}

                          {sessionStatusFilter !== 'all' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent">
                              <span>Status: {STATUS_FILTER_LABEL[sessionStatusFilter]}</span>
                              <button
                                type="button"
                                onClick={() => setSessionStatusFilter('all')}
                                aria-label="Hapus filter status sesi"
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          )}

                          {(dateFrom || dateTo) && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent tabular-nums">
                              <span>
                                Tanggal: {dateFrom || '…'} – {dateTo || '…'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setDateFrom('');
                                  setDateTo('');
                                }}
                                aria-label="Hapus filter tanggal"
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          )}

                          {profileEntries.map(([fieldId, value]) => (
                            <span
                              key={fieldId}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-mz-accent/30 bg-mz-accent-soft/60 text-xs font-medium text-mz-accent"
                            >
                              <span>
                                {study.profileFields.find((f) => f.id === fieldId)?.label ?? 'Profil'}:{' '}
                                {value}
                              </span>
                              <button
                                type="button"
                                onClick={() => setProfileFilterValue(fieldId, '')}
                                aria-label={`Hapus filter ${fieldId}`}
                                className="hover:opacity-75 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </span>
                          ))}

                          {hasSegFilter && opts && (
                            <>
                              <span className="text-[11px] text-mz-muted tabular-nums">
                                {analytics.totalSessions}/{opts.totalUnfilteredSessions} sesi
                              </span>
                              <button
                                type="button"
                                onClick={resetAllFilters}
                                className="text-xs text-mz-muted hover:text-mz-ink underline cursor-pointer"
                              >
                                Reset semua
                              </button>
                            </>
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
                      <div className="bg-mz-surface border border-mz-border rounded-xl px-4 py-3 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-3">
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

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1 text-[11px] text-mz-muted">
                              <span>Dari</span>
                              <input
                                type="date"
                                value={dateFrom}
                                onChange={(e) => setDateFrom(e.target.value)}
                                className="px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-xs text-mz-ink"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1 text-[11px] text-mz-muted">
                              <span>Sampai</span>
                              <input
                                type="date"
                                value={dateTo}
                                onChange={(e) => setDateTo(e.target.value)}
                                className="px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-xs text-mz-ink"
                              />
                            </label>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-mz-border/70">
                          {statusEntries.length > 1 && (
                            <Select
                              controlSize="sm"
                              aria-label="Filter status sesi"
                              value={sessionStatusFilter}
                              onChange={(e) =>
                                setSessionStatusFilter(e.target.value as 'all' | SessionStatus)
                              }
                              className="py-1"
                            >
                              <option value="all">Semua Status Sesi</option>
                              {statusEntries.map(([st, count]) => (
                                <option key={st} value={st}>
                                  {STATUS_FILTER_LABEL[st]} ({count})
                                </option>
                              ))}
                            </Select>
                          )}

                          {sourceEntries.length > 0 && (
                            <Select
                              controlSize="sm"
                              aria-label="Filter sumber undangan"
                              value={inviteSourceFilter}
                              onChange={(e) =>
                                setInviteSourceFilter(
                                  e.target.value as 'all' | InviteSource | 'unknown',
                                )
                              }
                              className="py-1"
                            >
                              <option value="all">Semua Sumber</option>
                              {sourceEntries.map(([src, count]) => (
                                <option key={src} value={src}>
                                  {INVITE_SOURCE_LABEL[src] ?? src} ({count})
                                </option>
                              ))}
                            </Select>
                          )}

                          {fieldsWithValues.map((field) => (
                            <Select
                              key={field.id}
                              controlSize="sm"
                              aria-label={`Filter ${field.label}`}
                              value={profileFilters[field.id] ?? ''}
                              onChange={(e) => setProfileFilterValue(field.id, e.target.value)}
                              className="py-1"
                            >
                              <option value="">Semua {field.label}</option>
                              {(opts.profileValues[field.id] ?? []).map((val) => (
                                <option key={val} value={val}>
                                  {val}
                                </option>
                              ))}
                            </Select>
                          ))}
                        </div>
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

                  <RetestComparison studyId={studyId} />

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
                    quadrantTasks={quadrantTasks}
                    responseTimeline={analytics.responseTimeline}
                    inviteSources={analytics.inviteSources}
                    segmentQuotas={analytics.segmentQuotas}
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
                    issues={tables.issues}
                    onSelectRespondent={setDrawerSessionId}
                  />

                  {analytics.crossTabs && analytics.crossTabs.length > 0 && (
                    <CrossTabComparisonCard
                      groups={analytics.crossTabs}
                      activeViewport={viewportFilter}
                      activeInviteSource={inviteSourceFilter}
                      activeProfileFilters={profileFilters}
                      onSelectSegment={(filter: SegmentCrossTabRow['filterParam']) => {
                        if (filter.viewport) {
                          setViewportFilter(
                            viewportFilter === filter.viewport ? 'all' : filter.viewport,
                          );
                        } else if (filter.inviteSource) {
                          setInviteSourceFilter(
                            inviteSourceFilter === filter.inviteSource
                              ? 'all'
                              : filter.inviteSource,
                          );
                        } else if (filter.profileFieldId && filter.profileValue) {
                          const current = profileFilters[filter.profileFieldId];
                          setProfileFilterValue(
                            filter.profileFieldId,
                            current === filter.profileValue ? '' : filter.profileValue,
                          );
                        } else {
                          resetAllFilters();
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
                    segQuery={segSuffix}
                    studyIssues={tables.issues}
                    onSelectRespondent={setDrawerSessionId}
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
                      void queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
                      void queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
                      void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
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
                      allowRetest
                      segQuery={segSuffix}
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
                      segQuery={segSuffix}
                      onSelectRespondent={setDrawerSessionId}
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
                        segQuery={segSuffix}
                        defaultViewport={viewportFilter !== 'all' ? viewportFilter : undefined}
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
                      onBulkExclude={(sessionIds, excluded) =>
                        bulkExcludeMutation.mutate({ sessionIds, excluded })
                      }
                      onSelectRespondent={setDrawerSessionId}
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

      {reportShareOpen && (
        <Suspense fallback={null}>
          <ReportShareModal
            open={reportShareOpen}
            onClose={() => setReportShareOpen(false)}
            studyId={studyId}
            initialShare={reportSettingsQuery.data?.share ?? null}
            onUpdated={(next) => {
              queryClient.setQueryData<ReportSettingsResponse>(
                ['report-settings', studyId],
                (prev) => (prev ? { ...prev, share: next } : { reportMeta: null, share: next }),
              );
            }}
          />
        </Suspense>
      )}

      {drawerSessionId && (
        <Suspense fallback={null}>
          <RespondentDetailDrawer
            studyId={studyId}
            sessionId={drawerSessionId}
            onClose={() => setDrawerSessionId(null)}
            onToggleExclude={(sessionId, excluded) =>
              excludeSessionMutation.mutate({ sessionId, excluded })
            }
          />
        </Suspense>
      )}
    </div>
  );
}
