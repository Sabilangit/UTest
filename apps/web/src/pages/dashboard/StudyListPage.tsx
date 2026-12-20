import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Check,
  Copy,
  FileSpreadsheet,
  FlaskConical,
  Globe,
  Layers,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiError, type AuthUser, type StudyListItem } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { CombinedReportModal } from '../../components/CombinedReportModal.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Modal } from '../../components/Modal.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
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

type SortMode = 'newest' | 'respondents' | 'sus';
type ViewMode = 'grid' | 'table';

function susBadgeClasses(score: number | null): string {
  if (score === null) {
    return 'bg-ios-surface text-ios-secondary border-ios-sep';
  }
  if (score >= 68) {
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
  const [baseUrl, setBaseUrl] = useState('http://localhost:5500');
  const [maxRespondents, setMaxRespondents] = useState('');
  const [createError, setCreateError] = useState('');
  const [copiedStudyId, setCopiedStudyId] = useState<string | null>(null);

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
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'paused'>('all');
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
      navigate(`/studies/${res.study.id}/edit`);
    },
    onError: (err) => {
      setCreateError(err instanceof ApiError ? err.message : 'Gagal membuat studi.');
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
  const activeCount = studies.filter((s) => s.status === 'active').length;
  const draftCount = studies.filter((s) => s.status === 'draft').length;
  const pausedCount = studies.filter((s) => s.status === 'paused').length;
  const totalRespondents = studies.reduce((sum, s) => sum + s.completedCount, 0);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasActiveFilter = statusFilter !== 'all' || typeFilter !== 'all' || normalizedQuery !== '';
  const filteredStudies = studies
    .filter((s) => {
      const studyType = s.targetType ?? 'web';
      if (typeFilter !== 'all' && studyType !== typeFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (
        normalizedQuery &&
        !s.title.toLowerCase().includes(normalizedQuery) &&
        !s.baseUrl.toLowerCase().includes(normalizedQuery)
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

  return (
    <div className="min-h-dvh bg-ios-bg">
      <AppHeader user={user} />

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-7 sm:py-8 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="ios-large-title text-ios-ink">Daftar Studi</h1>
            {!isLoading && studies.length > 0 && (
              <p className="text-xs text-ios-secondary tabular-nums mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{studies.length} Studi</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  {activeCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                    />
                  )}
                  <span className={activeCount > 0 ? 'text-emerald-700 dark:text-emerald-300 font-medium' : ''}>
                    {activeCount} Aktif
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{totalRespondents} Responden</span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {studies.length >= 2 && (
              <Button variant="secondary" size="md" onClick={() => setCombinedOpen(true)}>
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                Gabungkan
              </Button>
            )}
            <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Buat Study
            </Button>
          </div>
        </div>

        {!isLoading && studies.length > 0 && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 max-w-xs">
                <Search
                  className="w-3.5 h-3.5 text-ios-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul atau URL..."
                  aria-label="Cari studi"
                  className="w-full pl-8 pr-8 py-1.5 text-xs sm:text-sm bg-ios-surface text-ios-ink placeholder:text-ios-secondary border border-ios-sep focus:border-ios-ink rounded-md focus:outline-none transition-[background-color,border-color] duration-150"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Bersihkan pencarian"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ios-secondary hover:text-ios-ink cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {hasActiveFilter && (
                <span className="text-[11px] text-ios-secondary tabular-nums whitespace-nowrap">
                  {filteredStudies.length} dari {studies.length} studi
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter status studi"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-ios-sep bg-ios-fill p-0.5"
              >
                {(
                  [
                    { id: 'all', label: 'Semua', count: studies.length },
                    { id: 'active', label: 'Aktif', count: activeCount },
                    { id: 'draft', label: 'Draft', count: draftCount },
                    { id: 'paused', label: 'Dijeda', count: pausedCount },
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
                          ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                          : 'text-ios-secondary hover:text-ios-ink'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-ios-secondary' : 'text-ios-secondary/80'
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
                className="inline-flex items-center rounded-lg border border-ios-sep bg-ios-fill p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Tampilan grid"
                  title="Tampilan Grid"
                  onClick={() => changeViewMode('grid')}
                  className={`p-1.5 rounded-md cursor-pointer transition-[background-color,color] duration-150 ${
                    viewMode === 'grid'
                      ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                      : 'text-ios-secondary hover:text-ios-ink'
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
                      ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                      : 'text-ios-secondary hover:text-ios-ink'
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
          <div className="bg-ios-surface border border-ios-sep rounded-lg shadow-[var(--ios-shadow-card)] p-8 text-center space-y-3">
            <p className="text-sm text-ios-secondary">
              Tidak ada studi yang cocok dengan pencarian atau filter ini.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setTypeFilter('all');
              }}
            >
              Reset Filter
            </Button>
          </div>
        ) : viewMode === 'table' ? (
          <div className="bg-ios-surface border border-ios-sep rounded-lg shadow-[var(--ios-shadow-card)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-ios-fill-secondary border-b border-ios-sep text-ios-secondary">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Studi</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Tipe</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Responden</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Task</th>
                    <th className="py-2.5 px-3 font-semibold text-right">SUS</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ios-sep">
                  {filteredStudies.map((study) => {
                    const titleLink =
                      study.status === 'draft'
                        ? `/studies/${study.id}/edit`
                        : `/studies/${study.id}/analytics`;
                    return (
                      <tr key={study.id} className="hover:bg-ios-fill-secondary transition-colors">
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <Link
                            to={titleLink}
                            className="font-semibold text-ios-ink hover:underline block truncate"
                          >
                            {study.title}
                          </Link>
                          <span className="text-[11px] font-mono text-ios-secondary truncate block">
                            {study.targetType === 'prototype'
                              ? study.prototypeConfig?.figmaFileName || 'Prototype Figma'
                              : study.baseUrl}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StudyStatusBadge status={study.status} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-ios-secondary">
                          {study.targetType === 'prototype' ? 'Prototype' : 'Web Live'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-ios-ink whitespace-nowrap">
                          {study.completedCount}
                          {study.maxRespondents ? `/${study.maxRespondents}` : ''}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-ios-secondary whitespace-nowrap">
                          {study.missionCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-md border ${susBadgeClasses(
                              study.avgSusScore,
                            )}`}
                          >
                            {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '-'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to={`/studies/${study.id}/analytics`}
                              className={buttonClasses({ variant: 'primary', size: 'xs' })}
                            >
                              Hasil
                            </Link>
                            <Link
                              to={`/studies/${study.id}/edit`}
                              className={buttonClasses({ variant: 'secondary', size: 'xs' })}
                            >
                              Edit
                            </Link>
                            <DropdownMenu
                              variant="secondary"
                              size="xs"
                              align="right"
                              triggerAriaLabel={`Menu lainnya untuk ${study.title}`}
                              label={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
                              items={[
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
              const titleLink =
                study.status === 'draft'
                  ? `/studies/${study.id}/edit`
                  : `/studies/${study.id}/analytics`;

              return (
                <div
                  key={study.id}
                  className="bg-ios-surface border border-ios-sep utest-card-hover rounded-lg shadow-[var(--ios-shadow-card)] p-5 flex flex-col justify-between gap-4"
                >
                  {/* Zone 1: Header & Target Identity */}
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {study.targetType === 'prototype' && study.firstScreenImageUrl && (
                          <img
                            src={study.firstScreenImageUrl}
                            alt=""
                            width={36}
                            height={48}
                            loading={idx < 6 ? 'eager' : 'lazy'}
                            decoding="async"
                            className="w-9 h-12 rounded-lg border border-ios-sep object-cover bg-ios-fill-secondary shrink-0"
                          />
                        )}
                        <Link
                          to={titleLink}
                          className="text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ios-ink hover:underline line-clamp-2"
                        >
                          {study.title}
                        </Link>
                      </div>
                      <StudyStatusBadge status={study.status} />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-mono text-ios-secondary truncate inline-flex items-center gap-1.5 min-w-0">
                        {study.targetType === 'prototype' ? (
                          <>
                            <Layers
                              className="w-3.5 h-3.5 text-ios-secondary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-sans truncate">
                              {study.prototypeConfig?.figmaFileName || 'Prototype Figma'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Globe
                              className="w-3.5 h-3.5 text-ios-secondary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="truncate">{study.baseUrl}</span>
                          </>
                        )}
                      </p>
                      {study.verifiedAt && (
                        <span
                          title="Tracker terverifikasi"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 shrink-0"
                        >
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                          />
                          Terpasang
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Zone 2: Telemetry Band */}
                  <div className="bg-ios-fill-secondary border border-ios-sep/70 rounded-md p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-3 items-start">
                      <div>
                        <div className="text-[11px] text-ios-secondary">Responden</div>
                        <div className="text-sm font-semibold text-ios-ink tabular-nums mt-0.5">
                          {study.completedCount}
                          {study.maxRespondents ? ` / ${study.maxRespondents}` : ''}
                          <span className="text-[11px] font-normal text-ios-secondary ml-1.5">
                            · {study.missionCount ?? 0} Task
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-ios-secondary">Skor SUS</div>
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
                        className="h-1.5 w-full bg-ios-fill rounded-full overflow-hidden"
                      >
                        <div
                          className={`h-full transition-[width] duration-200 ease-[var(--ease-out)] ${
                            quotaPct === 100
                              ? 'bg-emerald-600 dark:bg-emerald-400'
                              : 'bg-ios-primary'
                          }`}
                          style={{ width: `${quotaPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Zone 3: Clean Action Footer */}
                  <div className="flex items-center gap-1.5 pt-2.5 border-t border-ios-sep">
                    <Link
                      to={`/studies/${study.id}/analytics`}
                      className={buttonClasses({ variant: 'primary', size: 'sm' })}
                    >
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Hasil
                    </Link>
                    <Link
                      to={`/studies/${study.id}/edit`}
                      className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </Link>

                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => void copyStudyLink(study)}
                        title="Salin Link"
                        aria-label={`Salin link studi ${study.title}`}
                        className={`ios-touch-target p-2 rounded-xl border cursor-pointer transition-colors utest-pressable ${
                          copiedStudyId === study.id
                            ? 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/15'
                            : 'text-ios-secondary hover:text-ios-ink border-ios-sep bg-ios-surface hover:bg-ios-fill-secondary'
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
                            id: 'share',
                            label: 'Bagikan & QR',
                            icon: Share2,
                            onSelect: () => setShareTarget(study),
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

      <Modal open={createOpen} title="Buat Study" onClose={() => setCreateOpen(false)}>
        {createError && (
          <div
            role="alert"
            className="px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300"
          >
            {createError}
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-ios-fill p-1">
            <button
              type="button"
              aria-pressed={targetType === 'web'}
              onClick={() => {
                setTargetType('web');
                setTemplate((prev) => (prev === 'blank' ? 'blank' : 'web_sus_3tasks'));
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer ${
                targetType === 'web'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              Website Live
            </button>
            <button
              type="button"
              aria-pressed={targetType === 'prototype'}
              onClick={() => {
                setTargetType('prototype');
                setTemplate((prev) => (prev === 'blank' ? 'blank' : 'prototype_sus_3tasks'));
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer ${
                targetType === 'prototype'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              Prototype Figma
            </button>
          </div>

          {(() => {
            const presetId = targetType === 'web' ? 'web_sus_3tasks' : 'prototype_sus_3tasks';
            const isPresetSelected = template === presetId;
            return (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={isPresetSelected}
                  onClick={() => setTemplate(presetId)}
                  className={`relative p-3.5 rounded-2xl border text-left transition-colors cursor-pointer utest-pressable ${
                    isPresetSelected
                      ? 'border-ios-ink bg-ios-fill-secondary'
                      : 'border-ios-sep bg-ios-surface hover:bg-ios-fill-secondary'
                  }`}
                >
                  {isPresetSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-ios-primary text-ios-primary-fg inline-flex items-center justify-center"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <div className="text-xs font-semibold text-ios-ink pr-5">
                    {targetType === 'web' ? 'Template Web + SUS' : 'Template Prototype + SUS'}
                  </div>
                  <div className="text-[11px] text-ios-secondary mt-0.5">3 Task + Profil + SUS</div>
                </button>
                <button
                  type="button"
                  aria-pressed={template === 'blank'}
                  onClick={() => setTemplate('blank')}
                  className={`relative p-3.5 rounded-2xl border text-left transition-colors cursor-pointer utest-pressable ${
                    template === 'blank'
                      ? 'border-ios-ink bg-ios-fill-secondary'
                      : 'border-ios-sep bg-ios-surface hover:bg-ios-fill-secondary'
                  }`}
                >
                  {template === 'blank' && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-ios-primary text-ios-primary-fg inline-flex items-center justify-center"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <div className="text-xs font-semibold text-ios-ink pr-5">Kosong</div>
                  <div className="text-[11px] text-ios-secondary mt-0.5">Mulai dari awal</div>
                </button>
              </div>
            );
          })()}

          <div>
            <label
              htmlFor="create-study-title"
              className="block text-xs font-medium text-ios-ink mb-1.5"
            >
              Judul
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
                className="block text-xs font-medium text-ios-ink mb-1.5"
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
                className="block text-xs font-medium text-ios-ink mb-1.5"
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

          <div>
            <label
              htmlFor="create-study-max"
              className="block text-xs font-medium text-ios-ink mb-1.5"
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

          <div className="flex justify-end gap-2 pt-3 border-t border-ios-sep">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={createMutation.isPending}>
              {createMutation.isPending ? 'Membuat...' : 'Buat'}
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
        <ShareKitModal
          open={true}
          studyTitle={shareTarget.title}
          shareUrl={`${window.location.origin}/t/${shareTarget.shortCode}`}
          missionCount={shareTarget.missionCount ?? 0}
          onClose={() => setShareTarget(null)}
        />
      )}

      <CombinedReportModal
        open={combinedOpen}
        studies={studies}
        onClose={() => setCombinedOpen(false)}
      />
    </div>
  );
}
