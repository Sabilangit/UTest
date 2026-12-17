import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Copy,
  FileSpreadsheet,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { StudyStatus } from '@utest/shared';
import { apiFetch, ApiError, type AuthUser, type StudyListItem } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { CombinedReportModal } from '../../components/CombinedReportModal.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { EmptyState } from '../../components/EmptyState.js';
import { Modal } from '../../components/Modal.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { StudyListSkeleton } from '../../components/Skeletons.js';
import { useToast } from '../../components/ToastProvider.js';

const STATUS_BADGE: Record<StudyStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-zinc-100 text-zinc-700 border-zinc-200' },
  active: { label: 'Aktif', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  paused: { label: 'Dijeda', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  closed: { label: 'Ditutup', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export function StudyListPage({ user }: { user: AuthUser }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [template, setTemplate] = useState<'web_sus_3tasks' | 'blank'>('web_sus_3tasks');
  const [title, setTitle] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://localhost:5500');
  const [maxRespondents, setMaxRespondents] = useState('');
  const [createError, setCreateError] = useState('');

  const [shareTarget, setShareTarget] = useState<StudyListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudyListItem | null>(null);
  const [combinedOpen, setCombinedOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'paused'>('all');

  const { data, isLoading } = useQuery({
    queryKey: ['studies'],
    queryFn: () => apiFetch<{ studies: StudyListItem[] }>('/api/studies'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ study: { id: string } }>('/api/studies', {
        method: 'POST',
        body: JSON.stringify({
          title,
          baseUrl,
          template,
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      setDeleteTarget(null);
      toast('Studi dihapus');
    },
    onError: () => toast('Gagal menghapus studi', 'error'),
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
  const filteredStudies = studies.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (
      normalizedQuery &&
      !s.title.toLowerCase().includes(normalizedQuery) &&
      !s.baseUrl.toLowerCase().includes(normalizedQuery)
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-zinc-50">
      <AppHeader user={user} />

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Daftar Studi</h1>
          <div className="flex items-center gap-2">
            {studies.length >= 2 && (
              <button
                type="button"
                onClick={() => setCombinedOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Gabungkan
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Buat Study
            </button>
          </div>
        </div>

        {!isLoading && studies.length > 0 && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Total Studi</div>
                <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {studies.length}
                </div>
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Sedang Aktif</div>
                <div className="text-lg font-semibold text-emerald-700 tabular-nums mt-0.5">
                  {activeCount}
                </div>
              </div>
              <div className="bg-white border border-zinc-200 rounded-lg px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Total Responden</div>
                <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {totalRespondents}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul atau URL..."
                  aria-label="Cari studi"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                />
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
            </div>
          </div>
        )}

        {isLoading ? (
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
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredStudies.map((study) => {
              const badge = STATUS_BADGE[study.status];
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
                  className="bg-white border border-zinc-200 utest-card-hover rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={titleLink}
                        className="text-sm font-semibold text-zinc-900 hover:underline line-clamp-2"
                      >
                        {study.title}
                      </Link>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-mono text-zinc-500 truncate">{study.baseUrl}</p>
                      {study.verifiedAt && (
                        <span
                          title="Tracker terverifikasi"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-700 shrink-0"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                          Terpasang
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-600 tabular-nums">
                        <span>
                          {study.completedCount}
                          {study.maxRespondents ? `/${study.maxRespondents}` : ''} Responden
                        </span>
                        <span
                          className={`text-[11px] font-medium px-1.5 py-0.5 rounded border tabular-nums ${susPillCls}`}
                        >
                          SUS {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '—'}
                        </span>
                      </div>
                      {quotaPct !== null && (
                        <div className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className="h-1 bg-zinc-900 transition-all"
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
                        onClick={() => setShareTarget(study)}
                        title="Bagikan"
                        aria-label={`Bagikan studi ${study.title}`}
                        className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateMutation.mutate(study.id)}
                        title="Duplikat"
                        aria-label={`Duplikat studi ${study.title}`}
                        className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(study)}
                        title="Hapus"
                        aria-label={`Hapus studi ${study.title}`}
                        className="p-1.5 text-zinc-500 hover:text-rose-700 hover:border-rose-200 rounded-md border border-zinc-200 bg-white hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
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
          <div className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {createError}
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setTemplate('web_sus_3tasks')}
              className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                template === 'web_sus_3tasks'
                  ? 'border-zinc-900 bg-zinc-50'
                  : 'border-zinc-200 bg-white hover:bg-zinc-50'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-900">Template Web + SUS</div>
              <div className="text-[11px] text-zinc-500 mt-0.5">3 Task + Profil + SUS</div>
            </button>
            <button
              type="button"
              onClick={() => setTemplate('blank')}
              className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                template === 'blank'
                  ? 'border-zinc-900 bg-zinc-50'
                  : 'border-zinc-200 bg-white hover:bg-zinc-50'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-900">Kosong</div>
              <div className="text-[11px] text-zinc-500 mt-0.5">Mulai dari awal</div>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">Judul</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Uji Alur Checkout Web"
              className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">URL Web Target</label>
            <input
              type="url"
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://app.contoh.com"
              className="w-full px-3 py-2 text-sm font-mono border border-zinc-200 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Batas Responden
            </label>
            <input
              type="number"
              min={1}
              max={10000}
              value={maxRespondents}
              onChange={(e) => setMaxRespondents(e.target.value)}
              placeholder="Kosongkan jika tanpa batas"
              className="w-full px-3 py-2 text-sm tabular-nums border border-zinc-200 rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="px-4 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {createMutation.isPending ? 'Membuat...' : 'Buat'}
            </button>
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
          missionCount={3}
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
