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
  Pencil,
  Plus,
  Radio,
  Search,
  Share2,
  Trash2,
  Users,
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
import { Button, ErrorState, Input, Select, buttonClasses } from '../../components/ui/index.js';

type SortMode = 'newest' | 'respondents' | 'sus';
type ViewMode = 'grid' | 'table';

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
    <div className="min-h-dvh bg-zinc-50">
      <AppHeader user={user} />

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-8 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Daftar Studi</h1>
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
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-medium text-zinc-500">Total Studi</div>
                  <div className="text-xl font-semibold text-zinc-900 tabular-nums mt-0.5">
                    {studies.length}
                  </div>
                </div>
                <FlaskConical className="w-4 h-4 text-zinc-400" aria-hidden="true" />
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5">
                    {activeCount > 0 && (
                      <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                    )}
                    <span>Sedang Aktif</span>
                  </div>
                  <div className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
                    {activeCount}
                  </div>
                </div>
                <Radio className="w-4 h-4 text-zinc-400" aria-hidden="true" />
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-medium text-zinc-500">Total Responden</div>
                  <div className="text-xl font-semibold text-zinc-900 tabular-nums mt-0.5">
                    {totalRespondents}
                  </div>
                </div>
                <Users className="w-4 h-4 text-zinc-400" aria-hidden="true" />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-1">
                <div className="relative flex-1 max-w-xs">
                  <Search
                    className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari judul atau URL..."
                    aria-label="Cari studi"
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Bersihkan pencarian"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {hasActiveFilter && (
                  <span className="text-[11px] text-zinc-500 tabular-nums whitespace-nowrap">
                    {filteredStudies.length} dari {studies.length} studi
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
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
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        active
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}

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
                  className="inline-flex items-center rounded-md border border-zinc-200 bg-white p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === 'grid'}
                    aria-label="Tampilan grid"
                    title="Tampilan Grid"
                    onClick={() => changeViewMode('grid')}
                    className={`p-1 rounded cursor-pointer transition-colors ${
                      viewMode === 'grid'
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-500 hover:text-zinc-900'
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
                    className={`p-1 rounded cursor-pointer transition-colors ${
                      viewMode === 'table'
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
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
          <div className="bg-white border border-zinc-200 rounded-lg p-8 text-center space-y-3">
            <p className="text-sm text-zinc-600">Tidak ada studi yang cocok dengan filter.</p>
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
          <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-600">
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
                <tbody className="divide-y divide-zinc-100">
                  {filteredStudies.map((study) => {
                    const titleLink =
                      study.status === 'draft'
                        ? `/studies/${study.id}/edit`
                        : `/studies/${study.id}/analytics`;
                    return (
                      <tr key={study.id} className="hover:bg-zinc-50/70 transition-colors">
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <Link
                            to={titleLink}
                            className="font-semibold text-zinc-900 hover:underline block truncate"
                          >
                            {study.title}
                          </Link>
                          <span className="text-[11px] font-mono text-zinc-500 truncate block">
                            {study.targetType === 'prototype'
                              ? study.prototypeConfig?.figmaFileName || 'Prototype Figma'
                              : study.baseUrl}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StudyStatusBadge status={study.status} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-zinc-600">
                          {study.targetType === 'prototype' ? 'Prototype' : 'Web Live'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-zinc-800 whitespace-nowrap">
                          {study.completedCount}
                          {study.maxRespondents ? `/${study.maxRespondents}` : ''}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-zinc-600 whitespace-nowrap">
                          {study.missionCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] font-medium px-1.5 py-0.5 rounded border ${
                              study.avgSusScore === null
                                ? 'bg-zinc-50 text-zinc-500 border-zinc-200'
                                : study.avgSusScore >= 68
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : study.avgSusScore >= 50
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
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
                            <button
                              type="button"
                              onClick={() => setShareTarget(study)}
                              title="Bagikan"
                              aria-label={`Bagikan studi ${study.title}`}
                              className="p-1.5 rounded border border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(study)}
                              title="Hapus"
                              aria-label={`Hapus studi ${study.title}`}
                              className="p-1.5 rounded border border-zinc-200 bg-white text-zinc-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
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
            {filteredStudies.map((study) => {
              const quotaPct = study.maxRespondents
                ? Math.min(100, Math.round((study.completedCount / study.maxRespondents) * 100))
                : null;
              const titleLink =
                study.status === 'draft'
                  ? `/studies/${study.id}/edit`
                  : `/studies/${study.id}/analytics`;
              const susPillCls =
                study.avgSusScore === null
                  ? 'bg-zinc-50 text-zinc-500 border-zinc-200'
                  : study.avgSusScore >= 68
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : study.avgSusScore >= 50
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200';
              return (
                <div
                  key={study.id}
                  className="bg-white border border-zinc-200 utest-card-hover rounded-lg overflow-hidden flex flex-col justify-between"
                >
                  <div
                    aria-hidden="true"
                    className={`h-[2px] w-full ${
                      study.status === 'active'
                        ? 'bg-emerald-500'
                        : study.status === 'paused'
                          ? 'bg-amber-400'
                          : 'bg-zinc-200'
                    }`}
                  />
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {study.targetType === 'prototype' && study.firstScreenImageUrl && (
                          <img
                            src={study.firstScreenImageUrl}
                            alt=""
                            loading="lazy"
                            className="w-9 h-12 rounded border border-zinc-200 object-cover bg-zinc-50 shrink-0"
                          />
                        )}
                        <Link
                          to={titleLink}
                          className="text-sm font-semibold text-zinc-900 hover:underline line-clamp-2"
                        >
                          {study.title}
                        </Link>
                      </div>
                      <StudyStatusBadge status={study.status} />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-mono text-zinc-500 truncate inline-flex items-center gap-1.5">
                        {study.targetType === 'prototype' ? (
                          <>
                            <Layers className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                            <span className="font-sans">
                              {study.prototypeConfig?.figmaFileName || 'Prototype Figma'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                            <span className="truncate">{study.baseUrl}</span>
                          </>
                        )}
                      </p>
                      {study.verifiedAt && (
                        <span
                          title="Tracker terverifikasi"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-700 shrink-0"
                        >
                          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                          Terpasang
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-600 tabular-nums">
                        <span className="inline-flex items-center gap-1.5 flex-wrap">
                          <span>
                            {study.completedCount}
                            {study.maxRespondents ? `/${study.maxRespondents}` : ''} Responden
                          </span>
                          <span className="text-zinc-300">•</span>
                          <span>{study.missionCount ?? 0} Task</span>
                          {(study.openIssueCount ?? 0) > 0 && (
                            <Link
                              to={`/studies/${study.id}/analytics?tab=tasks`}
                              className="px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                            >
                              {study.openIssueCount} isu
                            </Link>
                          )}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-1.5 py-0.5 rounded border tabular-nums shrink-0 ${susPillCls}`}
                        >
                          SUS {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '—'}
                        </span>
                      </div>
                      {quotaPct !== null && (
                        <div
                          role="progressbar"
                          aria-valuenow={quotaPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Kuota responden ${quotaPct}%`}
                          className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden"
                        >
                          <div
                            className={`h-1 transition-all ${
                              quotaPct === 100 ? 'bg-emerald-600' : 'bg-zinc-900'
                            }`}
                            style={{ width: `${quotaPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-3 border-t border-zinc-100">
                    <Link
                      to={`/studies/${study.id}/analytics`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      Hasil
                    </Link>
                    <Link
                      to={`/studies/${study.id}/edit`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </Link>
                    <div className="flex items-center gap-1 ml-auto">
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/t/${study.shortCode}`,
                          );
                          setCopiedStudyId(study.id);
                          window.setTimeout(
                            () => setCopiedStudyId((cur) => (cur === study.id ? null : cur)),
                            1600,
                          );
                          toast('Link responden disalin');
                        }}
                        title="Salin Link"
                        aria-label={`Salin link studi ${study.title}`}
                        className={`p-2 rounded-md border bg-white cursor-pointer transition-colors ${
                          copiedStudyId === study.id
                            ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                            : 'text-zinc-500 hover:text-zinc-900 border-zinc-200 hover:bg-zinc-50'
                        }`}
                      >
                        {copiedStudyId === study.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShareTarget(study)}
                        title="Bagikan"
                        aria-label={`Bagikan studi ${study.title}`}
                        className="p-2 text-zinc-500 hover:text-zinc-900 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={duplicateMutation.isPending}
                        onClick={() => duplicateMutation.mutate(study.id)}
                        title="Duplikat"
                        aria-label={`Duplikat studi ${study.title}`}
                        className="p-2 text-zinc-500 hover:text-zinc-900 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(study)}
                        title="Hapus"
                        aria-label={`Hapus studi ${study.title}`}
                        className="p-2 text-zinc-500 hover:text-rose-700 hover:border-rose-200 rounded-md border border-zinc-200 bg-white hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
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
            className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700"
          >
            {createError}
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-zinc-100 p-1">
            <button
              type="button"
              aria-pressed={targetType === 'web'}
              onClick={() => {
                setTargetType('web');
                setTemplate((prev) => (prev === 'blank' ? 'blank' : 'web_sus_3tasks'));
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                targetType === 'web'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Website Live
            </button>
            <button
              type="button"
              aria-pressed={targetType === 'prototype'}
              onClick={() => {
                setTargetType('prototype');
                setTemplate((prev) => (prev === 'blank' ? 'blank' : 'prototype_sus_3tasks'));
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                targetType === 'prototype'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Prototype Figma
            </button>
          </div>

          {(() => {
            const presetId =
              targetType === 'web' ? 'web_sus_3tasks' : 'prototype_sus_3tasks';
            const isPresetSelected = template === presetId;
            return (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={isPresetSelected}
                  onClick={() => setTemplate(presetId)}
                  className={`relative p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    isPresetSelected
                      ? 'border-zinc-900 bg-zinc-50'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50'
                  }`}
                >
                  {isPresetSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-zinc-900 text-white inline-flex items-center justify-center"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <div className="text-xs font-semibold text-zinc-900 pr-5">
                    {targetType === 'web' ? 'Template Web + SUS' : 'Template Prototype + SUS'}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">3 Task + Profil + SUS</div>
                </button>
                <button
                  type="button"
                  aria-pressed={template === 'blank'}
                  onClick={() => setTemplate('blank')}
                  className={`relative p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    template === 'blank'
                      ? 'border-zinc-900 bg-zinc-50'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50'
                  }`}
                >
                  {template === 'blank' && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-zinc-900 text-white inline-flex items-center justify-center"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <div className="text-xs font-semibold text-zinc-900 pr-5">Kosong</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">Mulai dari awal</div>
                </button>
              </div>
            );
          })()}

          <div>
            <label
              htmlFor="create-study-title"
              className="block text-xs font-medium text-zinc-700 mb-1"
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
                className="block text-xs font-medium text-zinc-700 mb-1"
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
                className="block text-xs font-medium text-zinc-700 mb-1"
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
              className="block text-xs font-medium text-zinc-700 mb-1"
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

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100">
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
