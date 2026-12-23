import { Suspense, lazy, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Award,
  BarChart3,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderInput,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, ApiError, type AuthUser, type StudyListItem } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { MazeBlockIcon, MazeRadioCard } from '../../components/maze/index.js';
import { Modal } from '../../components/Modal.js';
import { StudyListSkeleton } from '../../components/Skeletons.js';
import { StudyStatusBadge } from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';
import {
  Button,
  DropdownMenu,
  ErrorState,
  Input,
  Select,
  buttonClasses,
} from '../../components/ui/index.js';
import {
  loadShareKitModal,
  prefetchStudyAnalytics,
  prefetchStudyEditor,
} from '../../utils/routePreload.js';

const ShareKitModal = lazy(loadShareKitModal);
const CombinedReportModal = lazy(() =>
  import('../../components/CombinedReportModal.js').then((m) => ({
    default: m.CombinedReportModal,
  })),
);

type SortMode = 'newest' | 'respondents' | 'sus';
type ViewMode = 'grid' | 'table';

function susBadgeClasses(score: number | null): string {
  if (score === null) {
    return 'bg-ios-surface text-ios-secondary border-ios-sep';
  }
  if (score > 70) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
  }
  if (score >= 50) {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
}

export function StudyListPage({ user }: { user: AuthUser }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [targetType, setTargetType] = useState<'web' | 'prototype'>('web');
  const [prototypeViewport, setPrototypeViewport] = useState<'auto' | 'mobile' | 'desktop'>('auto');
  const [template, setTemplate] = useState<'web_sus_3tasks' | 'prototype_sus_3tasks' | 'blank'>(
    'web_sus_3tasks',
  );
  const [title, setTitle] = useState('');
  const [createProjectName, setCreateProjectName] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://localhost:5500');
  const [maxRespondents, setMaxRespondents] = useState('');
  const [createError, setCreateError] = useState('');
  const [copiedStudyId, setCopiedStudyId] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [projectModalTarget, setProjectModalTarget] = useState<StudyListItem | null>(null);
  const [projectDraft, setProjectDraft] = useState('');

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setCreateOpen(true);
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.delete('create');
          return p;
        },
        { replace: true },
      );
    }
  }, [searchParams, setSearchParams]);

  const [shareTarget, setShareTarget] = useState<StudyListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudyListItem | null>(null);
  const [combinedOpen, setCombinedOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'paused' | 'issues'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'web' | 'prototype'>('all');
  const [sortBy, setSortBy] = useState<SortMode>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      return localStorage.getItem('utest_study_view_mode') === 'table' ? 'table' : 'grid';
    } catch {
      return 'grid';
    }
  });

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('utest_study_view_mode', mode);
    } catch {
      // ignore storage failure
    }
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['studies'],
    queryFn: () => apiFetch<{ studies: StudyListItem[] }>('/api/studies'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ study: { id: string } }>('/api/studies', {
        method: 'POST',
        body: JSON.stringify({
          title,
          projectName: createProjectName.trim(),
          targetType,
          baseUrl: targetType === 'web' ? baseUrl : '',
          prototypeViewport,
          template:
            targetType === 'web'
              ? template === 'prototype_sus_3tasks'
                ? 'web_sus_3tasks'
                : template
              : template === 'web_sus_3tasks'
                ? 'prototype_sus_3tasks'
                : template,
          maxRespondents: maxRespondents ? Number(maxRespondents) : null,
        }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      toast('Studi berhasil dibuat');
      setCreateOpen(false);
      setTitle('');
      setCreateProjectName('');
      setMaxRespondents('');
      navigate(`/studies/${res.study.id}/edit`);
    },
    onError: (err) => {
      setCreateError(err instanceof ApiError ? err.message : 'Gagal membuat studi.');
    },
  });

  const updateStudyMetaMutation = useMutation({
    mutationFn: (payload: {
      studyId: string;
      projectName?: string;
      isArchived?: boolean;
      successMessage: string;
    }) =>
      apiFetch(`/api/studies/${payload.studyId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(payload.projectName !== undefined ? { projectName: payload.projectName } : {}),
          ...(payload.isArchived !== undefined ? { isArchived: payload.isArchived } : {}),
        }),
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      toast(vars.successMessage);
      setProjectModalTarget(null);
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal memperbarui studi', 'error');
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (studyId: string) =>
      apiFetch(`/api/studies/${studyId}/duplicate`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      toast('Studi berhasil diduplikasi');
    },
    onError: () => toast('Gagal menduplikasi studi', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (studyId: string) =>
      apiFetch(`/api/studies/${studyId}`, { method: 'DELETE' }),
    onMutate: async (studyId) => {
      await queryClient.cancelQueries({ queryKey: ['studies'] });
      const prev = queryClient.getQueryData<{ studies: StudyListItem[] }>(['studies']);
      if (prev) {
        queryClient.setQueryData<{ studies: StudyListItem[] }>(['studies'], {
          studies: prev.studies.filter((s) => s.id !== studyId),
        });
      }
      setDeleteTarget(null);
      return { prev };
    },
    onSuccess: () => {
      toast('Studi dihapus');
    },
    onError: (_err, _studyId, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['studies'], ctx.prev);
      }
      toast('Gagal menghapus studi', 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['studies'] });
    },
  });

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    setCreateError('');
    createMutation.mutate();
  };

  const copyStudyLink = async (study: StudyListItem) => {
    await navigator.clipboard.writeText(`${window.location.origin}/t/${study.shortCode}`);
    setCopiedStudyId(study.id);
    window.setTimeout(() => setCopiedStudyId((cur) => (cur === study.id ? null : cur)), 1600);
    toast('Link responden disalin');
  };

  const studies = data?.studies ?? [];
  const nonArchivedStudies = studies.filter((s) => !s.isArchived);
  const archivedStudies = studies.filter((s) => Boolean(s.isArchived));

  const projectMap = new Map<string, StudyListItem[]>();
  for (const s of nonArchivedStudies) {
    const name = (s.projectName ?? '').trim();
    if (!name) continue;
    const list = projectMap.get(name) ?? [];
    list.push(s);
    projectMap.set(name, list);
  }
  const projectNames = Array.from(projectMap.keys()).sort((a, b) => a.localeCompare(b, 'id'));
  const unassignedCount = nonArchivedStudies.filter((s) => !(s.projectName ?? '').trim()).length;

  useEffect(() => {
    if (projectFilter === 'all') return;
    if (projectFilter === '__archived__') {
      if (archivedStudies.length === 0) setProjectFilter('all');
      return;
    }
    if (projectFilter === '__unassigned__') {
      if (unassignedCount === 0) setProjectFilter('all');
      return;
    }
    if (!projectMap.has(projectFilter)) {
      setProjectFilter('all');
    }
  }, [projectFilter, archivedStudies.length, unassignedCount, studies]);

  const activeNamedProject =
    projectFilter !== 'all' &&
    projectFilter !== '__unassigned__' &&
    projectFilter !== '__archived__'
      ? projectFilter
      : null;

  const projectScopedStudies =
    projectFilter === '__archived__'
      ? archivedStudies
      : projectFilter === '__unassigned__'
        ? nonArchivedStudies.filter((s) => !(s.projectName ?? '').trim())
        : activeNamedProject
          ? (projectMap.get(activeNamedProject) ?? [])
          : nonArchivedStudies;

  const activeProjectCombinedIds =
    activeNamedProject && projectScopedStudies.length >= 2
      ? projectScopedStudies.map((s) => s.id)
      : null;

  const activeCount = projectScopedStudies.filter((s) => s.status === 'active').length;
  const draftCount = projectScopedStudies.filter((s) => s.status === 'draft').length;
  const pausedCount = projectScopedStudies.filter((s) => s.status === 'paused').length;
  const webCount = projectScopedStudies.filter((s) => (s.targetType ?? 'web') === 'web').length;
  const protoCount = projectScopedStudies.filter((s) => s.targetType === 'prototype').length;
  const issueStudiesCount = projectScopedStudies.filter((s) => (s.openIssueCount ?? 0) > 0).length;
  const totalOpenIssues = projectScopedStudies.reduce((sum, s) => sum + (s.openIssueCount ?? 0), 0);
  const totalRespondents = projectScopedStudies.reduce((sum, s) => sum + s.completedCount, 0);
  const susValues = projectScopedStudies
    .map((s) => s.avgSusScore)
    .filter((v): v is number => typeof v === 'number');
  const avgPortfolioSus =
    susValues.length > 0
      ? susValues.reduce((sum, v) => sum + v, 0) / susValues.length
      : null;

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasActiveFilter =
    statusFilter !== 'all' ||
    typeFilter !== 'all' ||
    normalizedQuery !== '' ||
    projectFilter !== 'all';
  const filteredStudies = projectScopedStudies
    .filter((s) => {
      const studyType = s.targetType ?? 'web';
      if (typeFilter !== 'all' && studyType !== typeFilter) return false;
      if (statusFilter === 'issues') {
        if ((s.openIssueCount ?? 0) <= 0) return false;
      } else if (statusFilter !== 'all' && s.status !== statusFilter) {
        return false;
      }
      if (
        normalizedQuery &&
        !s.title.toLowerCase().includes(normalizedQuery) &&
        !(s.projectName ?? '').toLowerCase().includes(normalizedQuery) &&
        !s.baseUrl.toLowerCase().includes(normalizedQuery) &&
        !(s.prototypeConfig?.figmaFileName ?? '').toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'respondents') {
        return b.completedCount - a.completedCount;
      }
      if (sortBy === 'sus') {
        return (b.avgSusScore ?? -1) - (a.avgSusScore ?? -1);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const openCreateModal = () => {
    if (activeNamedProject && !createProjectName) {
      setCreateProjectName(activeNamedProject);
    }
    setCreateOpen(true);
  };

  const openProjectModal = (study: StudyListItem) => {
    setProjectModalTarget(study);
    setProjectDraft(study.projectName ?? '');
  };

  const handleProjectModalSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!projectModalTarget) return;
    const trimmed = projectDraft.trim();
    updateStudyMetaMutation.mutate({
      studyId: projectModalTarget.id,
      projectName: trimmed,
      successMessage: trimmed ? `Dipindahkan ke proyek "${trimmed}"` : 'Studi dilepas dari proyek',
    });
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas text-mz-ink">
      <AppHeader user={user} />

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-7 sm:py-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-mz-ink tracking-[-0.025em]">Daftar Studi</h1>
            <p className="text-xs text-mz-muted mt-1">
              Kelola uji coba web live, prototype Figma, dan laporan usability dalam satu ruang kerja.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {studies.length >= 2 && (
              <Button variant="secondary" size="md" onClick={() => setCombinedOpen(true)}>
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                Gabungkan Laporan
              </Button>
            )}
            <Button variant="primary" size="md" onClick={openCreateModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Buat Study
            </Button>
          </div>
        </div>

        {/* Maze Workspace KPI Strip */}
        {!isLoading && studies.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setTypeFilter('all');
              }}
              className={`bg-mz-surface border rounded-xl p-4 text-left transition-colors cursor-pointer ${
                statusFilter === 'all' && typeFilter === 'all'
                  ? 'border-mz-accent/60 ring-1 ring-mz-accent/15'
                  : 'border-mz-border hover:border-mz-border-strong'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-mz-muted">
                <span>Total Studi</span>
                <FlaskConical className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              </div>
              <div className="text-2xl font-bold text-mz-ink tabular-nums mt-1.5">
                {projectScopedStudies.length}
              </div>
              <div className="text-[11px] text-mz-muted mt-0.5 tabular-nums">
                {webCount} Web · {protoCount} Figma
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'active' ? 'all' : 'active')}
              className={`bg-mz-surface border rounded-xl p-4 text-left transition-colors cursor-pointer ${
                statusFilter === 'active'
                  ? 'border-mz-accent/60 ring-1 ring-mz-accent/15'
                  : 'border-mz-border hover:border-mz-border-strong'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-mz-muted">
                <span>Studi Aktif</span>
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    activeCount > 0 ? 'bg-emerald-500' : 'bg-mz-border-strong'
                  }`}
                />
              </div>
              <div
                className={`text-2xl font-bold tabular-nums mt-1.5 ${
                  activeCount > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-mz-ink'
                }`}
              >
                {activeCount}
              </div>
              <div className="text-[11px] text-mz-muted mt-0.5 tabular-nums">
                {draftCount} draft · {pausedCount} dijeda
              </div>
            </button>

            <div className="bg-mz-surface border border-mz-border rounded-xl p-4">
              <div className="flex items-center justify-between text-xs text-mz-muted">
                <span>Total Responden</span>
                <Users className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              </div>
              <div className="text-2xl font-bold text-mz-ink tabular-nums mt-1.5">
                {totalRespondents}
              </div>
              <div className="text-[11px] text-mz-muted mt-0.5">Sesi selesai tercatat</div>
            </div>

            <button
              type="button"
              disabled={issueStudiesCount === 0}
              onClick={() => {
                if (issueStudiesCount > 0) {
                  setStatusFilter(statusFilter === 'issues' ? 'all' : 'issues');
                }
              }}
              className={`bg-mz-surface border rounded-xl p-4 text-left transition-colors ${
                issueStudiesCount > 0 ? 'cursor-pointer' : 'cursor-default'
              } ${
                statusFilter === 'issues'
                  ? 'border-amber-400 ring-1 ring-amber-400/20'
                  : 'border-mz-border hover:border-mz-border-strong'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-mz-muted">
                <span>Rata-rata SUS</span>
                <Award className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    avgPortfolioSus === null
                      ? 'text-mz-ink'
                      : avgPortfolioSus > 70
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : avgPortfolioSus >= 50
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {avgPortfolioSus !== null ? avgPortfolioSus.toFixed(1) : '—'}
                </span>
                {totalOpenIssues > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 tabular-nums">
                    <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                    {totalOpenIssues} isu
                  </span>
                )}
              </div>
              <div className="text-[11px] text-mz-muted mt-0.5 tabular-nums">
                {susValues.length > 0 ? `Dari ${susValues.length} studi` : 'Belum ada data SUS'}
              </div>
            </button>
          </div>
        )}

        {/* Project / Folder & Archive Strip */}
        {!isLoading && (projectNames.length > 0 || archivedStudies.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="group"
              aria-label="Filter proyek dan arsip"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={projectFilter === 'all'}
                onClick={() => setProjectFilter('all')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors utest-pressable ${
                  projectFilter === 'all'
                    ? 'bg-mz-ink text-mz-surface border-mz-ink font-semibold'
                    : 'bg-mz-surface text-mz-muted border-mz-border hover:text-mz-ink hover:border-mz-border-strong'
                }`}
              >
                <span>Semua Proyek</span>
                <span className="text-[11px] tabular-nums opacity-75">
                  {nonArchivedStudies.length}
                </span>
              </button>

              {projectNames.map((name) => {
                const count = projectMap.get(name)?.length ?? 0;
                const active = projectFilter === name;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setProjectFilter(active ? 'all' : name)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors utest-pressable ${
                      active
                        ? 'bg-mz-accent-soft text-mz-accent border-mz-accent/50 font-semibold'
                        : 'bg-mz-surface text-mz-ink border-mz-border hover:border-mz-border-strong'
                    }`}
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-[180px] truncate">{name}</span>
                    <span className="text-[11px] tabular-nums opacity-75">{count}</span>
                  </button>
                );
              })}

              {projectNames.length > 0 && unassignedCount > 0 && (
                <button
                  type="button"
                  aria-pressed={projectFilter === '__unassigned__'}
                  onClick={() =>
                    setProjectFilter(projectFilter === '__unassigned__' ? 'all' : '__unassigned__')
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors utest-pressable ${
                    projectFilter === '__unassigned__'
                      ? 'bg-mz-ink text-mz-surface border-mz-ink font-semibold'
                      : 'bg-mz-surface text-mz-muted border-mz-border hover:text-mz-ink hover:border-mz-border-strong'
                  }`}
                >
                  <span>Tanpa Proyek</span>
                  <span className="text-[11px] tabular-nums opacity-75">{unassignedCount}</span>
                </button>
              )}

              {archivedStudies.length > 0 && (
                <button
                  type="button"
                  aria-pressed={projectFilter === '__archived__'}
                  onClick={() =>
                    setProjectFilter(projectFilter === '__archived__' ? 'all' : '__archived__')
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors utest-pressable ${
                    projectFilter === '__archived__'
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 font-semibold'
                      : 'bg-mz-surface text-mz-muted border-mz-border hover:text-mz-ink hover:border-mz-border-strong'
                  }`}
                >
                  <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Arsip</span>
                  <span className="text-[11px] tabular-nums opacity-75">
                    {archivedStudies.length}
                  </span>
                </button>
              )}
            </div>

            {activeProjectCombinedIds && activeNamedProject && (
              <Link
                to={`/studies/combined-report?ids=${encodeURIComponent(activeProjectCombinedIds.join(','))}`}
                className={buttonClasses({ variant: 'primary', size: 'xs' })}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Laporan Gabungan Proyek ({activeProjectCombinedIds.length})</span>
              </Link>
            )}
          </div>
        )}

        {/* Filter & View Bar */}
        {!isLoading && studies.length > 0 && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 max-w-xs">
                <Search
                  className="w-3.5 h-3.5 text-mz-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul, proyek, URL, atau Figma..."
                  aria-label="Cari studi"
                  className="w-full pl-8 pr-8 py-1.5 text-xs sm:text-sm bg-mz-surface text-mz-ink placeholder:text-mz-muted border border-mz-border focus:border-mz-accent rounded-lg focus:outline-none transition-[background-color,border-color] duration-150"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Bersihkan pencarian"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-mz-muted hover:text-mz-ink cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {hasActiveFilter && (
                <span className="text-[11px] text-mz-muted tabular-nums whitespace-nowrap">
                  {filteredStudies.length} dari {projectScopedStudies.length} studi
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter status studi"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-mz-border bg-mz-tile p-0.5"
              >
                {(
                  [
                    { id: 'all', label: 'Semua', count: projectScopedStudies.length },
                    { id: 'active', label: 'Aktif', count: activeCount },
                    { id: 'draft', label: 'Draft', count: draftCount },
                    { id: 'paused', label: 'Dijeda', count: pausedCount },
                    ...(issueStudiesCount > 0
                      ? [{ id: 'issues' as const, label: 'Ada Isu', count: issueStudiesCount }]
                      : []),
                  ] as const
                ).map((item) => {
                  const active = statusFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(item.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-[background-color,color,box-shadow] duration-150 utest-pressable ${
                        active
                          ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                          : 'text-mz-muted hover:text-mz-ink'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-mz-accent/80' : 'text-mz-muted/80'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | 'web' | 'prototype')}
                aria-label="Filter tipe studi"
              >
                <option value="all">Semua Tipe</option>
                <option value="web">Web Live</option>
                <option value="prototype">Prototype Figma</option>
              </Select>

              <Select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                aria-label="Urutkan studi"
              >
                <option value="newest">Terbaru</option>
                <option value="respondents">Responden</option>
                <option value="sus">Skor SUS</option>
              </Select>

              <div
                role="group"
                aria-label="Mode tampilan daftar studi"
                className="inline-flex items-center rounded-lg border border-mz-border bg-mz-tile p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Tampilan grid"
                  title="Tampilan Grid"
                  onClick={() => changeViewMode('grid')}
                  className={`p-1.5 rounded-md cursor-pointer transition-[background-color,color] duration-150 ${
                    viewMode === 'grid'
                      ? 'bg-mz-surface text-mz-accent shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'table'}
                  aria-label="Tampilan tabel ringkas"
                  title="Tampilan Tabel"
                  onClick={() => changeViewMode('table')}
                  className={`p-1.5 rounded-md cursor-pointer transition-[background-color,color] duration-150 ${
                    viewMode === 'table'
                      ? 'bg-mz-surface text-mz-accent shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {isError ? (
          <ErrorState
            title="Gagal memuat daftar studi"
            message="Tidak dapat mengambil data studi dari server."
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <StudyListSkeleton />
        ) : studies.length === 0 ? (
          <EmptyState
            icon={FlaskConical}
            message="Belum ada studi usability yang dibuat."
            ctaLabel="Buat Study"
            onCta={() => setCreateOpen(true)}
          />
        ) : filteredStudies.length === 0 ? (
          <div className="bg-mz-surface border border-mz-border rounded-xl p-8 text-center space-y-3">
            <p className="text-sm text-mz-muted">
              {nonArchivedStudies.length === 0 && archivedStudies.length > 0 && projectFilter === 'all'
                ? 'Semua studi saat ini berada di Arsip.'
                : 'Tidak ada studi yang cocok dengan pencarian atau filter ini.'}
            </p>
            <div className="inline-flex items-center gap-2">
              {nonArchivedStudies.length === 0 && archivedStudies.length > 0 && projectFilter === 'all' ? (
                <Button variant="secondary" size="sm" onClick={() => setProjectFilter('__archived__')}>
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                  Buka Arsip ({archivedStudies.length})
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setTypeFilter('all');
                    setProjectFilter('all');
                  }}
                >
                  Reset Filter
                </Button>
              )}
            </div>
          </div>
        ) : viewMode === 'table' ? (
          <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-mz-tile border-b border-mz-border text-mz-muted text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Studi</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Tipe</th>
                    <th className="py-3 px-3 font-semibold text-right">Responden</th>
                    <th className="py-3 px-3 font-semibold text-right">Task</th>
                    <th className="py-3 px-3 font-semibold text-right">SUS</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-mz-border">
                  {filteredStudies.map((study) => {
                    const isDraftEmpty = study.status === 'draft' && study.completedCount === 0;
                    const titleLink = isDraftEmpty
                      ? `/studies/${study.id}/edit`
                      : `/studies/${study.id}/analytics`;
                    return (
                      <tr key={study.id} className="hover:bg-mz-tile/60 transition-colors">
                        <td className="py-3 px-4 max-w-[300px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <MazeBlockIcon
                              kind={study.targetType === 'prototype' ? 'prototype_task' : 'web_task'}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <Link
                                to={titleLink}
                                className="font-semibold text-mz-ink hover:text-mz-accent transition-colors block truncate"
                              >
                                {study.title}
                              </Link>
                              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                {study.projectName?.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => setProjectFilter(study.projectName!.trim())}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-mz-tile border border-mz-border text-[10px] font-medium text-mz-ink hover:border-mz-accent/50 shrink-0 cursor-pointer"
                                  >
                                    <Folder className="w-2.5 h-2.5 text-mz-muted" aria-hidden="true" />
                                    <span className="max-w-[110px] truncate">{study.projectName}</span>
                                  </button>
                                )}
                                {study.isArchived && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[10px] font-medium text-mz-muted shrink-0">
                                    Arsip
                                  </span>
                                )}
                                <span className="text-[11px] font-mono text-mz-muted truncate">
                                  {study.targetType === 'prototype'
                                    ? study.prototypeConfig?.figmaFileName || 'Prototype Figma'
                                    : study.baseUrl}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StudyStatusBadge status={study.status} />
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-mz-muted">
                          {study.targetType === 'prototype' ? 'Figma' : 'Web Live'}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-mz-ink whitespace-nowrap">
                          {study.completedCount}
                          {study.maxRespondents ? `/${study.maxRespondents}` : ''}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-mz-muted whitespace-nowrap">
                          {study.missionCount ?? 0}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border ${susBadgeClasses(
                              study.avgSusScore,
                            )}`}
                          >
                            {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '-'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isDraftEmpty ? (
                              <>
                                <Link
                                  to={`/studies/${study.id}/edit`}
                                  onMouseEnter={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                                  onFocus={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                                  className={buttonClasses({ variant: 'primary', size: 'xs' })}
                                >
                                  Lanjut Edit
                                </Link>
                                <Link
                                  to={`/studies/${study.id}/analytics`}
                                  onMouseEnter={() => prefetchStudyAnalytics(queryClient, study.id)}
                                  onFocus={() => prefetchStudyAnalytics(queryClient, study.id)}
                                  className={buttonClasses({ variant: 'secondary', size: 'xs' })}
                                >
                                  Hasil
                                </Link>
                              </>
                            ) : (
                              <>
                                <Link
                                  to={`/studies/${study.id}/analytics`}
                                  onMouseEnter={() => prefetchStudyAnalytics(queryClient, study.id)}
                                  onFocus={() => prefetchStudyAnalytics(queryClient, study.id)}
                                  className={buttonClasses({ variant: 'primary', size: 'xs' })}
                                >
                                  Hasil
                                </Link>
                                <Link
                                  to={`/studies/${study.id}/edit`}
                                  onMouseEnter={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                                  onFocus={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                                  className={buttonClasses({ variant: 'secondary', size: 'xs' })}
                                >
                                  Edit
                                </Link>
                              </>
                            )}
                            <DropdownMenu
                              variant="secondary"
                              size="xs"
                              align="right"
                              triggerAriaLabel={`Menu lainnya untuk ${study.title}`}
                              label={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
                              items={[
                                {
                                  id: 'report',
                                  label: 'Laporan PDF / Cetak',
                                  icon: FileText,
                                  to: `/studies/${study.id}/report-print`,
                                },
                                {
                                  id: 'copy',
                                  label: 'Salin Link',
                                  icon: Link2,
                                  onSelect: () => void copyStudyLink(study),
                                },
                                {
                                  id: 'share',
                                  label: 'Bagikan & QR',
                                  icon: Share2,
                                  onSelect: () => setShareTarget(study),
                                },
                                {
                                  id: 'project',
                                  label: study.projectName ? 'Ubah Proyek...' : 'Masukkan Proyek...',
                                  icon: FolderInput,
                                  onSelect: () => openProjectModal(study),
                                },
                                {
                                  id: 'archive',
                                  label: study.isArchived ? 'Keluarkan dari Arsip' : 'Arsipkan',
                                  icon: study.isArchived ? ArchiveRestore : Archive,
                                  disabled: updateStudyMetaMutation.isPending,
                                  onSelect: () =>
                                    updateStudyMetaMutation.mutate({
                                      studyId: study.id,
                                      isArchived: !study.isArchived,
                                      successMessage: study.isArchived
                                        ? 'Studi dikeluarkan dari arsip'
                                        : 'Studi diarsipkan',
                                    }),
                                },
                                {
                                  id: 'duplicate',
                                  label: 'Duplikat',
                                  icon: Copy,
                                  disabled: duplicateMutation.isPending,
                                  onSelect: () => duplicateMutation.mutate(study.id),
                                },
                                {
                                  id: 'delete',
                                  label: 'Hapus',
                                  icon: Trash2,
                                  destructive: true,
                                  onSelect: () => setDeleteTarget(study),
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredStudies.map((study, idx) => {
              const quotaPct = study.maxRespondents
                ? Math.min(100, Math.round((study.completedCount / study.maxRespondents) * 100))
                : null;
              const isDraftEmpty = study.status === 'draft' && study.completedCount === 0;
              const titleLink = isDraftEmpty
                ? `/studies/${study.id}/edit`
                : `/studies/${study.id}/analytics`;

              return (
                <div
                  key={study.id}
                  className="bg-mz-surface border border-mz-border utest-card-hover rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  {/* Zone 1: Header & Visual Identity */}
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        {study.targetType === 'prototype' && study.firstScreenImageUrl ? (
                          <img
                            src={study.firstScreenImageUrl}
                            alt=""
                            width={36}
                            height={44}
                            loading={idx < 6 ? 'eager' : 'lazy'}
                            decoding="async"
                            className="w-9 h-11 rounded-lg border border-mz-border object-cover bg-mz-tile shrink-0"
                          />
                        ) : (
                          <MazeBlockIcon
                            kind={study.targetType === 'prototype' ? 'prototype_task' : 'web_task'}
                            size="md"
                          />
                        )}
                        <div className="min-w-0">
                          <Link
                            to={titleLink}
                            onMouseEnter={() =>
                              isDraftEmpty
                                ? prefetchStudyEditor(queryClient, study.id, study.targetType)
                                : prefetchStudyAnalytics(queryClient, study.id)
                            }
                            onFocus={() =>
                              isDraftEmpty
                                ? prefetchStudyEditor(queryClient, study.id, study.targetType)
                                : prefetchStudyAnalytics(queryClient, study.id)
                            }
                            className="text-[15px] font-semibold leading-snug tracking-[-0.01em] text-mz-ink hover:text-mz-accent transition-colors line-clamp-2"
                          >
                            {study.title}
                          </Link>
                          <p className="text-xs font-mono text-mz-muted truncate inline-flex items-center gap-1 mt-0.5 max-w-full">
                            <span className={study.targetType === 'prototype' ? 'font-sans truncate' : 'truncate'}>
                              {study.targetType === 'prototype'
                                ? study.prototypeConfig?.figmaFileName || 'Prototype Figma'
                                : study.baseUrl}
                            </span>
                          </p>
                        </div>
                      </div>
                      <StudyStatusBadge status={study.status} />
                    </div>

                    {(study.verifiedAt || study.projectName?.trim() || study.isArchived) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {study.projectName?.trim() && (
                          <button
                            type="button"
                            onClick={() => setProjectFilter(study.projectName!.trim())}
                            title={`Filter proyek ${study.projectName}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-mz-tile text-mz-ink border border-mz-border hover:border-mz-accent/50 transition-colors cursor-pointer"
                          >
                            <Folder className="w-3 h-3 text-mz-muted shrink-0" aria-hidden="true" />
                            <span className="max-w-[160px] truncate">{study.projectName}</span>
                          </button>
                        )}
                        {study.isArchived && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700">
                            <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
                            Arsip
                          </span>
                        )}
                        {study.verifiedAt && (
                          <span
                            title="Tracker terverifikasi"
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30"
                          >
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                            />
                            Tracker terpasang
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Zone 2: Maze Telemetry Tiles */}
                  <div className="bg-mz-tile border border-mz-border/70 rounded-xl p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-3 items-start">
                      <div>
                        <div className="text-[11px] text-mz-muted">Responden</div>
                        <div className="text-sm font-bold text-mz-ink tabular-nums mt-0.5">
                          {study.completedCount}
                          {study.maxRespondents ? ` / ${study.maxRespondents}` : ''}
                          <span className="text-[11px] font-normal text-mz-muted ml-1.5">
                            · {study.missionCount ?? 0} Task
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-mz-muted">Skor SUS</div>
                        <div className="mt-0.5 inline-flex items-center justify-end gap-1.5 flex-wrap">
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-md border tabular-nums ${susBadgeClasses(
                              study.avgSusScore,
                            )}`}
                          >
                            {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '-'}
                          </span>
                          {(study.openIssueCount ?? 0) > 0 && (
                            <Link
                              to={`/studies/${study.id}/analytics?tab=tasks`}
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                            >
                              {study.openIssueCount} isu
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>

                    {quotaPct !== null && (
                      <div
                        role="progressbar"
                        aria-valuenow={quotaPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Kuota responden ${quotaPct}%`}
                        className="h-1.5 w-full bg-mz-border/80 rounded-full overflow-hidden"
                      >
                        <div
                          className={`h-full transition-[width] duration-200 ease-[var(--ease-out)] ${
                            quotaPct === 100
                              ? 'bg-emerald-600 dark:bg-emerald-400'
                              : 'bg-mz-accent'
                          }`}
                          style={{ width: `${quotaPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Zone 3: Context-Aware Action Footer */}
                  <div className="flex items-center gap-1.5 pt-2.5 border-t border-mz-border">
                    {isDraftEmpty ? (
                      <>
                        <Link
                          to={`/studies/${study.id}/edit`}
                          onMouseEnter={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                          onFocus={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                          className={buttonClasses({ variant: 'primary', size: 'sm' })}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Lanjut Edit
                        </Link>
                        <Link
                          to={`/studies/${study.id}/analytics`}
                          onMouseEnter={() => prefetchStudyAnalytics(queryClient, study.id)}
                          onFocus={() => prefetchStudyAnalytics(queryClient, study.id)}
                          className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                        >
                          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                          Hasil
                        </Link>
                      </>
                    ) : (
                      <>
                        <Link
                          to={`/studies/${study.id}/analytics`}
                          onMouseEnter={() => prefetchStudyAnalytics(queryClient, study.id)}
                          onFocus={() => prefetchStudyAnalytics(queryClient, study.id)}
                          className={buttonClasses({ variant: 'primary', size: 'sm' })}
                        >
                          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                          Lihat Hasil
                        </Link>
                        <Link
                          to={`/studies/${study.id}/edit`}
                          onMouseEnter={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                          onFocus={() => prefetchStudyEditor(queryClient, study.id, study.targetType)}
                          className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit
                        </Link>
                      </>
                    )}

                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => void copyStudyLink(study)}
                        title="Salin Link Responden"
                        aria-label={`Salin link studi ${study.title}`}
                        className={`ios-touch-target p-2 rounded-lg border cursor-pointer transition-colors utest-pressable ${
                          copiedStudyId === study.id
                            ? 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/15'
                            : 'text-mz-muted hover:text-mz-ink border-mz-border bg-mz-surface hover:bg-mz-tile'
                        }`}
                      >
                        {copiedStudyId === study.id ? (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>

                      <DropdownMenu
                        variant="secondary"
                        size="icon"
                        align="right"
                        triggerAriaLabel={`Opsi lainnya untuk ${study.title}`}
                        label={<MoreHorizontal className="w-4 h-4" aria-hidden="true" />}
                        items={[
                          {
                            id: 'report',
                            label: 'Laporan PDF / Cetak',
                            icon: FileText,
                            to: `/studies/${study.id}/report-print`,
                          },
                          {
                            id: 'share',
                            label: 'Bagikan & QR',
                            icon: Share2,
                            onSelect: () => setShareTarget(study),
                          },
                          {
                            id: 'project',
                            label: study.projectName ? 'Ubah Proyek...' : 'Masukkan Proyek...',
                            icon: FolderInput,
                            onSelect: () => openProjectModal(study),
                          },
                          {
                            id: 'archive',
                            label: study.isArchived ? 'Keluarkan dari Arsip' : 'Arsipkan',
                            icon: study.isArchived ? ArchiveRestore : Archive,
                            disabled: updateStudyMetaMutation.isPending,
                            onSelect: () =>
                              updateStudyMetaMutation.mutate({
                                studyId: study.id,
                                isArchived: !study.isArchived,
                                successMessage: study.isArchived
                                  ? 'Studi dikeluarkan dari arsip'
                                  : 'Studi diarsipkan',
                              }),
                          },
                          {
                            id: 'duplicate',
                            label: 'Duplikat',
                            icon: Copy,
                            disabled: duplicateMutation.isPending,
                            onSelect: () => duplicateMutation.mutate(study.id),
                          },
                          {
                            id: 'delete',
                            label: 'Hapus',
                            icon: Trash2,
                            destructive: true,
                            onSelect: () => setDeleteTarget(study),
                          },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <Modal open={createOpen} title="Buat Study Baru" onClose={() => setCreateOpen(false)}>
        {createError && (
          <div
            role="alert"
            className="px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300"
          >
            {createError}
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {/* Maze-style Study Target Type Cards */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-mz-ink">Target Uji Coba</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={targetType === 'web'}
                onClick={() => {
                  setTargetType('web');
                  setTemplate((prev) => (prev === 'blank' ? 'blank' : 'web_sus_3tasks'));
                }}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer utest-pressable flex items-start gap-2.5 ${
                  targetType === 'web'
                    ? 'border-[1.5px] border-mz-accent bg-mz-accent-soft/50'
                    : 'border-mz-border bg-mz-surface hover:border-mz-border-strong'
                }`}
              >
                <MazeBlockIcon kind="web_task" size="sm" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-mz-ink">Website Live</div>
                  <div className="text-[11px] text-mz-muted mt-0.5 leading-snug">
                    Uji situs aktif via tracker
                  </div>
                </div>
              </button>

              <button
                type="button"
                aria-pressed={targetType === 'prototype'}
                onClick={() => {
                  setTargetType('prototype');
                  setTemplate((prev) => (prev === 'blank' ? 'blank' : 'prototype_sus_3tasks'));
                }}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer utest-pressable flex items-start gap-2.5 ${
                  targetType === 'prototype'
                    ? 'border-[1.5px] border-mz-accent bg-mz-accent-soft/50'
                    : 'border-mz-border bg-mz-surface hover:border-mz-border-strong'
                }`}
              >
                <MazeBlockIcon kind="prototype_task" size="sm" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-mz-ink">Prototype Figma</div>
                  <div className="text-[11px] text-mz-muted mt-0.5 leading-snug">
                    Impor frame & hotspot
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Template Radio Cards */}
          {(() => {
            const presetId = targetType === 'web' ? 'web_sus_3tasks' : 'prototype_sus_3tasks';
            const isPresetSelected = template === presetId;
            return (
              <div role="radiogroup" aria-label="Pilih template awal" className="grid grid-cols-2 gap-2.5">
                <MazeRadioCard
                  selected={isPresetSelected}
                  onSelect={() => setTemplate(presetId)}
                  title={targetType === 'web' ? 'Template Web + SUS' : 'Template Figma + SUS'}
                  description="3 Task + Profil + SUS"
                />
                <MazeRadioCard
                  selected={template === 'blank'}
                  onSelect={() => setTemplate('blank')}
                  title="Mulai Kosong"
                  description="Susun block dari awal"
                />
              </div>
            );
          })()}

          <div>
            <label
              htmlFor="create-study-title"
              className="block text-xs font-medium text-mz-ink mb-1.5"
            >
              Judul Studi
            </label>
            <Input
              id="create-study-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                targetType === 'prototype'
                  ? 'Uji Prototype Checkout App'
                  : 'Uji Alur Checkout Web'
              }
            />
          </div>

          {targetType === 'web' ? (
            <div>
              <label
                htmlFor="create-study-url"
                className="block text-xs font-medium text-mz-ink mb-1.5"
              >
                URL Web Target
              </label>
              <Input
                id="create-study-url"
                type="url"
                required
                mono
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://app.contoh.com"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="create-study-viewport"
                className="block text-xs font-medium text-mz-ink mb-1.5"
              >
                Preset Layar Prototype
              </label>
              <Select
                id="create-study-viewport"
                controlSize="md"
                className="w-full"
                value={prototypeViewport}
                onChange={(e) =>
                  setPrototypeViewport(e.target.value as 'auto' | 'mobile' | 'desktop')
                }
              >
                <option value="auto">Otomatis (Ikuti Ukuran Frame)</option>
                <option value="mobile">Mobile Frame</option>
                <option value="desktop">Desktop Frame</option>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="create-study-project"
                className="block text-xs font-medium text-mz-ink mb-1.5"
              >
                Proyek / Folder
              </label>
              <Input
                id="create-study-project"
                type="text"
                maxLength={120}
                list="utest-project-list"
                value={createProjectName}
                onChange={(e) => setCreateProjectName(e.target.value)}
                placeholder="Opsional, misal: Checkout Q2"
              />
            </div>
            <div>
              <label
                htmlFor="create-study-max"
                className="block text-xs font-medium text-mz-ink mb-1.5"
              >
                Batas Responden
              </label>
              <Input
                id="create-study-max"
                type="number"
                min={1}
                max={10000}
                value={maxRespondents}
                onChange={(e) => setMaxRespondents(e.target.value)}
                placeholder="Kosongkan jika tanpa batas"
                className="tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-mz-border">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={createMutation.isPending}>
              {createMutation.isPending ? 'Membuat...' : 'Buat Study'}
            </Button>
          </div>
        </form>
      </Modal>

      <datalist id="utest-project-list">
        {projectNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <Modal
        open={Boolean(projectModalTarget)}
        title="Atur Proyek Studi"
        onClose={() => setProjectModalTarget(null)}
      >
        <form onSubmit={handleProjectModalSubmit} className="space-y-4">
          <div className="text-xs text-mz-muted">
            Studi: <span className="font-semibold text-mz-ink">{projectModalTarget?.title}</span>
          </div>
          <div>
            <label
              htmlFor="move-study-project"
              className="block text-xs font-medium text-mz-ink mb-1.5"
            >
              Nama Proyek / Folder
            </label>
            <Input
              id="move-study-project"
              type="text"
              maxLength={120}
              list="utest-project-list"
              value={projectDraft}
              onChange={(e) => setProjectDraft(e.target.value)}
              placeholder="Contoh: Redesign Checkout Q2"
              autoFocus
            />
          </div>

          {projectNames.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-mz-muted">Proyek Tersedia</div>
              <div className="flex flex-wrap gap-1.5">
                {projectNames.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setProjectDraft(name)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border cursor-pointer transition-colors ${
                      projectDraft.trim() === name
                        ? 'bg-mz-accent-soft text-mz-accent border-mz-accent/50 font-semibold'
                        : 'bg-mz-tile text-mz-ink border-mz-border hover:border-mz-border-strong'
                    }`}
                  >
                    <Folder className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {name}
                  </button>
                ))}
                {projectDraft.trim() !== '' && (
                  <button
                    type="button"
                    onClick={() => setProjectDraft('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-mz-border text-mz-muted hover:text-mz-ink cursor-pointer"
                  >
                    <X className="w-3 h-3 shrink-0" aria-hidden="true" />
                    Lepas Proyek
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-mz-border">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setProjectModalTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={updateStudyMetaMutation.isPending}
            >
              Simpan
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Studi"
        message={`Semua task dan data responden pada "${deleteTarget?.title ?? ''}" akan dihapus permanen.`}
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />

      {shareTarget && (
        <Suspense fallback={null}>
          <ShareKitModal
            open={true}
            studyTitle={shareTarget.title}
            shareUrl={`${window.location.origin}/t/${shareTarget.shortCode}`}
            missionCount={shareTarget.missionCount ?? 0}
            onClose={() => setShareTarget(null)}
          />
        </Suspense>
      )}

      {combinedOpen && (
        <Suspense fallback={null}>
          <CombinedReportModal
            open={combinedOpen}
            studies={studies}
            onClose={() => setCombinedOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
