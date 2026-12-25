import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  GitMerge,
  Layers,
  Lightbulb,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_ISSUE_TAGS,
  NIELSEN_SEVERITY_LEVELS,
  type NielsenSeverity,
  type StudyIssueDto,
  type StudyIssueStatus,
  type UnclusteredFindingDto,
} from '@utest/shared';
import { apiFetch, ApiError } from '../../api/client.js';
import { ConfirmDialog } from '../ConfirmDialog.js';
import { EmptyState } from '../EmptyState.js';
import { MazeBlockIcon, MazeStatTile } from '../maze/index.js';
import { Modal } from '../Modal.js';
import { formatOffset } from '../ReplayViewer.js';
import { IssueStatusBadge, NielsenSeverityBadge } from '../StatusBadge.js';
import { useToast } from '../ToastProvider.js';
import { Button, ErrorState, Input, Select, Textarea } from '../ui/index.js';

interface IssuesResponse {
  issues: StudyIssueDto[];
  retests?: { issueId: string | null; studyId: string }[];
  unclusteredFindings: UnclusteredFindingDto[];
}

interface MissionOption {
  id: string;
  orderIndex: number;
  title: string;
}

interface IssueFormState {
  mode: 'create' | 'edit';
  issueId?: string;
  title: string;
  description: string;
  recommendation: string;
  severity: NielsenSeverity;
  status: StudyIssueStatus;
  missionId: string;
  tag: string;
}

function formatIssueMarkdown(iss: StudyIssueDto): string {
  const sevLabel =
    NIELSEN_SEVERITY_LEVELS.find((l) => l.level === iss.severity)?.label ?? `S${iss.severity}`;
  const statusLabel =
    iss.status === 'resolved'
      ? 'Selesai'
      : iss.status === 'wont_fix'
        ? 'Diabaikan'
        : 'Terbuka';
  const lines: string[] = [
    `### [S${iss.severity}] ${iss.title}`,
    `- **Severity:** ${sevLabel}`,
    `- **Status:** ${statusLabel}`,
  ];
  if (iss.missionOrderIndex !== null) {
    lines.push(
      `- **Task:** Task ${iss.missionOrderIndex}${iss.missionTitle ? ` — ${iss.missionTitle}` : ''}`,
    );
  }
  if (iss.tag) {
    lines.push(`- **Kategori:** ${iss.tag}`);
  }
  if ((iss.affectedRespondentCount ?? 0) > 0 && (iss.totalRespondents ?? 0) > 0) {
    const codes = (iss.affectedParticipantCodes ?? []).join(', ');
    lines.push(
      `- **Dampak:** ${iss.affectedRespondentCount}/${iss.totalRespondents} responden (${iss.affectedPct ?? 0}%)${codes ? ` [${codes}]` : ''}`,
    );
  }
  if (iss.description) {
    lines.push('', '**Akar Masalah / Observasi:**', iss.description);
  }
  if (iss.recommendation) {
    lines.push('', '**Rekomendasi Perbaikan:**', iss.recommendation);
  }
  if (iss.evidence.length > 0) {
    lines.push('', '**Bukti Replay:**');
    for (const ev of iss.evidence) {
      lines.push(`- ${ev.participantCode} (${formatOffset(ev.offsetMs)}): ${ev.note}`);
    }
  }
  return lines.join('\n');
}

export function IssueSynthesisTab({
  studyId,
  missions,
  allowRetest = false,
  segQuery = '',
}: {
  studyId: string;
  missions: MissionOption[];
  allowRetest?: boolean;
  segQuery?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [retest, setRetest] = useState<{ issueId: string; missionId: string; requestId: string } | null>(null);
  const createRetest = useMutation({
    mutationFn: (request: NonNullable<typeof retest>) =>
      apiFetch<{ studyId: string; missionId: string }>(`/api/studies/${studyId}/issues/${request.issueId}/retests`, {
        method: 'POST', body: JSON.stringify({ missionId: request.missionId, requestId: request.requestId }),
      }),
    onSuccess: result => {
      void queryClient.invalidateQueries({ queryKey: ['studies'] });
      void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
      navigate(`/studies/${result.studyId}/edit`);
    },
    onError: () => toast('Gagal membuat uji ulang', 'error'),
  });

  const [severityFilter, setSeverityFilter] = useState<'all' | NielsenSeverity>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StudyIssueStatus>('all');
  const [missionFilter, setMissionFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formState, setFormState] = useState<IssueFormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudyIssueDto | null>(null);
  const [unclusteredOpen, setUnclusteredOpen] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const issuesQueryKey = ['study-issues', studyId, segQuery] as const;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: issuesQueryKey,
    queryFn: () => apiFetch<IssuesResponse>(`/api/studies/${studyId}/issues${segQuery}`),
    enabled: Boolean(studyId),
  });

  const invalidateIssues = () => {
    void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: IssueFormState) => {
      const body = {
        title: payload.title.trim(),
        description: payload.description.trim(),
        recommendation: payload.recommendation.trim(),
        severity: payload.severity,
        status: payload.status,
        missionId: payload.missionId || null,
        tag: payload.tag.trim(),
      };
      if (payload.mode === 'edit' && payload.issueId) {
        return apiFetch(`/api/studies/${studyId}/issues/${payload.issueId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      }
      return apiFetch(`/api/studies/${studyId}/issues`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    onSuccess: (_res, vars) => {
      invalidateIssues();
      setFormState(null);
      toast(vars.mode === 'edit' ? 'Isu UX diperbarui' : 'Isu UX ditambahkan');
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan isu UX', 'error');
    },
  });

  const quickStatusMutation = useMutation({
    mutationFn: ({ issueId, status }: { issueId: string; status: StudyIssueStatus }) =>
      apiFetch(`/api/studies/${studyId}/issues/${issueId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onMutate: async ({ issueId, status }) => {
      await queryClient.cancelQueries({ queryKey: issuesQueryKey });
      const prev = queryClient.getQueryData<IssuesResponse>(issuesQueryKey);
      if (prev) {
        queryClient.setQueryData<IssuesResponse>(issuesQueryKey, {
          ...prev,
          issues: prev.issues.map((item) =>
            item.id === issueId
              ? { ...item, status, updatedAt: new Date().toISOString() }
              : item,
          ),
        });
      }
      return { prev };
    },
    onSuccess: () => {
      toast('Status isu diperbarui');
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(issuesQueryKey, ctx.prev);
      }
      toast('Gagal mengubah status isu', 'error');
    },
    onSettled: () => {
      invalidateIssues();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (issueId: string) =>
      apiFetch(`/api/studies/${studyId}/issues/${issueId}`, { method: 'DELETE' }),
    onMutate: async (issueId) => {
      await queryClient.cancelQueries({ queryKey: issuesQueryKey });
      const prev = queryClient.getQueryData<IssuesResponse>(issuesQueryKey);
      if (prev) {
        queryClient.setQueryData<IssuesResponse>(issuesQueryKey, {
          ...prev,
          issues: prev.issues.filter((item) => item.id !== issueId),
        });
      }
      setDeleteTarget(null);
      return { prev };
    },
    onSuccess: () => {
      toast('Isu UX dihapus');
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(issuesQueryKey, ctx.prev);
      }
      toast('Gagal menghapus isu UX', 'error');
    },
    onSettled: () => {
      invalidateIssues();
    },
  });

  const promoteMutation = useMutation({
    mutationFn: (finding: UnclusteredFindingDto) =>
      apiFetch(`/api/studies/${studyId}/issues`, {
        method: 'POST',
        body: JSON.stringify({
          title: finding.usabilityIssue,
          description: finding.researcherNote
            ? `${finding.participantCode}: ${finding.researcherNote}`
            : '',
          recommendation: '',
          missionId: finding.missionId,
          severity: 2,
          status: 'open',
          tag: '',
        }),
      }),
    onMutate: async (finding) => {
      await queryClient.cancelQueries({ queryKey: issuesQueryKey });
      const prev = queryClient.getQueryData<IssuesResponse>(issuesQueryKey);
      if (prev) {
        const nowIso = new Date().toISOString();
        const tempIssue: StudyIssueDto = {
          id: `temp-${Date.now()}`,
          studyId,
          missionId: finding.missionId,
          missionOrderIndex: finding.missionOrderIndex,
          missionTitle: finding.missionTitle,
          title: finding.usabilityIssue,
          description: finding.researcherNote
            ? `${finding.participantCode}: ${finding.researcherNote}`
            : '',
          recommendation: '',
          severity: 2,
          status: 'open',
          tag: '',
          evidenceCount: 0,
          evidence: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        queryClient.setQueryData<IssuesResponse>(issuesQueryKey, {
          ...prev,
          issues: [tempIssue, ...prev.issues],
          unclusteredFindings: prev.unclusteredFindings.filter(
            (f) => f.resultId !== finding.resultId,
          ),
        });
      }
      return { prev };
    },
    onSuccess: () => {
      toast('Temuan dipromosikan ke Synthesis Board');
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(issuesQueryKey, ctx.prev);
      }
      toast('Gagal mempromosikan temuan', 'error');
    },
    onSettled: () => {
      invalidateIssues();
    },
  });

  const mergeMutation = useMutation({
    mutationFn: ({ targetIssueId, resultId }: { targetIssueId: string; resultId: string }) =>
      apiFetch(`/api/studies/${studyId}/issues/${targetIssueId}/merge-finding`, {
        method: 'POST',
        body: JSON.stringify({ resultId }),
      }),
    onSuccess: (_res, vars) => {
      setMergeTargets((prev) => {
        const next = { ...prev };
        delete next[vars.resultId];
        return next;
      });
      toast('Temuan digabungkan ke isu terpilih');
      invalidateIssues();
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menggabungkan temuan', 'error');
    },
  });

  const issues = data?.issues ?? [];
  const unclustered = data?.unclusteredFindings ?? [];

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const iss of issues) {
      if (iss.tag.trim()) set.add(iss.tag.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [issues]);

  const severityCounts = useMemo(() => {
    const counts: Record<number, number> = { 4: 0, 3: 0, 2: 0, 1: 0, 0: 0 };
    for (const iss of issues) {
      counts[iss.severity] = (counts[iss.severity] ?? 0) + 1;
    }
    return counts;
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issues.filter((iss) => {
      if (severityFilter !== 'all' && iss.severity !== severityFilter) return false;
      if (statusFilter !== 'all' && iss.status !== statusFilter) return false;
      if (missionFilter !== 'all' && (iss.missionId ?? '') !== missionFilter) return false;
      if (tagFilter !== 'all' && iss.tag.trim() !== tagFilter) return false;
      if (q) {
        const hay = `${iss.title} ${iss.description} ${iss.recommendation ?? ''} ${iss.tag} ${iss.missionTitle ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [issues, severityFilter, statusFilter, missionFilter, tagFilter, searchQuery]);

  const copyTicket = async (iss: StudyIssueDto) => {
    try {
      await navigator.clipboard.writeText(formatIssueMarkdown(iss));
      setCopiedId(iss.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === iss.id ? null : prev)), 1600);
      toast('Tiket isu (.md) disalin — siap tempel ke Jira / Linear / GitHub');
    } catch {
      toast('Gagal menyalin ke clipboard', 'error');
    }
  };

  const copyAllFiltered = async () => {
    if (filteredIssues.length === 0) return;
    try {
      const md = filteredIssues.map(formatIssueMarkdown).join('\n\n---\n\n');
      await navigator.clipboard.writeText(md);
      toast(`${filteredIssues.length} tiket isu (.md) disalin ke clipboard`);
    } catch {
      toast('Gagal menyalin daftar isu', 'error');
    }
  };

  if (isError) {
    return (
      <ErrorState
        title="Gagal memuat Synthesis Board"
        message="Daftar isu usability tidak dapat diambil dari server."
        onRetry={() => void refetch()}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse bg-ios-surface border border-ios-sep rounded-2xl"
          />
        ))}
      </div>
    );
  }

  const openCreateModal = () => {
    setFormState({
      mode: 'create',
      title: '',
      description: '',
      recommendation: '',
      severity: 3,
      status: 'open',
      missionId: '',
      tag: '',
    });
  };

  const openEditModal = (iss: StudyIssueDto) => {
    setFormState({
      mode: 'edit',
      issueId: iss.id,
      title: iss.title,
      description: iss.description,
      recommendation: iss.recommendation ?? '',
      severity: iss.severity,
      status: iss.status,
      missionId: iss.missionId ?? '',
      tag: iss.tag,
    });
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!formState || !formState.title.trim()) return;
    saveMutation.mutate(formState);
  };

  const openIssuesCount = issues.filter((i) => i.status === 'open').length;
  const resolvedIssuesCount = issues.filter((i) => i.status === 'resolved').length;

  return (
    <div className="space-y-4">
      {/* Maze Block Header */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <MazeBlockIcon kind="issues" size="lg" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-mz-ink tracking-tight leading-snug">
              Sintesis Isu UX
            </h2>
            <p className="text-xs text-mz-muted mt-0.5">
              Kelompokkan temuan berdasarkan skala severitas Nielsen (S0–S4) dan lacak status perbaikannya.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2 shrink-0">
          <MazeStatTile value={issues.length} label="Total Isu" />
          <MazeStatTile
            value={openIssuesCount}
            label="Terbuka"
            tone={openIssuesCount > 0 ? 'amber' : 'default'}
          />
          <MazeStatTile
            value={resolvedIssuesCount}
            label="Selesai"
            tone={resolvedIssuesCount > 0 ? 'emerald' : 'default'}
          />
        </div>
      </div>

      {/* Top Severity Summary + Create CTA */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {([4, 3, 2, 1] as const).map((lvl) => {
            const active = severityFilter === lvl;
            return (
              <button
                key={lvl}
                type="button"
                aria-pressed={active}
                onClick={() => setSeverityFilter(active ? 'all' : lvl)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors utest-pressable ${
                  active
                    ? 'bg-ios-primary text-ios-primary-fg border-transparent'
                    : 'bg-ios-fill-secondary text-ios-ink border-ios-sep hover:bg-ios-fill'
                }`}
              >
                <span className="font-semibold tabular-nums">S{lvl}</span>
                <span className="opacity-80">
                  {lvl === 4
                    ? 'Katastrofik'
                    : lvl === 3
                      ? 'Major'
                      : lvl === 2
                        ? 'Minor'
                        : 'Kosmetik'}
                </span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
                    active ? 'bg-white/20 text-ios-primary-fg' : 'bg-ios-surface text-ios-secondary'
                  }`}
                >
                  {severityCounts[lvl] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-mz-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari isu..."
              aria-label="Cari isu UX"
              className="w-40 sm:w-48 pl-8 pr-7 py-1.5 rounded-lg border border-mz-border bg-mz-surface text-xs text-mz-ink placeholder:text-mz-muted focus:outline-none focus:border-mz-accent"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian isu"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-mz-muted hover:text-mz-ink cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <Select
            controlSize="sm"
            aria-label="Filter status isu"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | StudyIssueStatus)}
          >
            <option value="all">Semua Status</option>
            <option value="open">Terbuka</option>
            <option value="resolved">Selesai</option>
            <option value="wont_fix">Diabaikan</option>
          </Select>

          <Select
            controlSize="sm"
            aria-label="Filter task isu"
            value={missionFilter}
            onChange={(e) => setMissionFilter(e.target.value)}
          >
            <option value="all">Semua Task</option>
            {missions.map((m) => (
              <option key={m.id} value={m.id}>
                Task {m.orderIndex}: {m.title}
              </option>
            ))}
          </Select>

          {availableTags.length > 0 && (
            <Select
              controlSize="sm"
              aria-label="Filter kategori isu"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
            >
              <option value="all">Semua Tag</option>
              {availableTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          )}

          {filteredIssues.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copyAllFiltered()}
              title="Salin semua isu terfilter sebagai Markdown (siap tempel ke Jira / Linear / GitHub)"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Salin .md
            </Button>
          )}

          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Tambah Isu
          </Button>
        </div>
      </div>

      {/* Unclustered per-task findings promotion drawer */}
      {unclustered.length > 0 && (
        <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
          <button
            type="button"
            onClick={() => setUnclusteredOpen((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-medium text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-ios-secondary" aria-hidden="true" />
              <span>Promosikan dari Catatan Task</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 text-[11px] tabular-nums">
                {unclustered.length} belum dikelompokkan
              </span>
            </span>
            {unclusteredOpen ? (
              <ChevronUp className="w-4 h-4 text-ios-secondary" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-ios-secondary" aria-hidden="true" />
            )}
          </button>

          {unclusteredOpen && (
            <div className="border-t border-ios-sep divide-y divide-ios-sep">
              {unclustered.map((f) => {
                const selectedMergeId = mergeTargets[f.resultId] ?? '';
                return (
                  <div
                    key={f.resultId}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium text-ios-ink">
                        <span className="text-ios-secondary tabular-nums mr-1.5">
                          {f.participantCode} · Task {f.missionOrderIndex}
                        </span>
                        {f.usabilityIssue}
                      </div>
                      {f.researcherNote && (
                        <p className="text-[11px] text-ios-secondary truncate max-w-2xl">
                          {f.researcherNote}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {issues.length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <Select
                            controlSize="sm"
                            aria-label={`Gabungkan temuan ${f.participantCode} ke isu`}
                            value={selectedMergeId}
                            onChange={(e) =>
                              setMergeTargets((prev) => ({
                                ...prev,
                                [f.resultId]: e.target.value,
                              }))
                            }
                            className="max-w-[170px] py-1 text-[11px]"
                          >
                            <option value="">Gabung ke isu...</option>
                            {issues.map((iss) => (
                              <option key={iss.id} value={iss.id}>
                                [S{iss.severity}] {iss.title}
                              </option>
                            ))}
                          </Select>
                          {selectedMergeId && (
                            <Button
                              variant="secondary"
                              size="xs"
                              disabled={mergeMutation.isPending}
                              onClick={() =>
                                mergeMutation.mutate({
                                  targetIssueId: selectedMergeId,
                                  resultId: f.resultId,
                                })
                              }
                            >
                              <GitMerge className="w-3 h-3" aria-hidden="true" />
                              Gabung
                            </Button>
                          )}
                        </div>
                      )}
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={promoteMutation.isPending}
                        onClick={() => promoteMutation.mutate(f)}
                      >
                        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        Jadikan Isu
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Issues List */}
      {filteredIssues.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          message={
            issues.length === 0
              ? 'Belum ada isu UX terstruktur. Tandai momen di Session Replay atau tambahkan isu secara manual.'
              : 'Tidak ada isu yang cocok dengan filter saat ini.'
          }
          ctaLabel={issues.length === 0 ? 'Tambah Isu UX' : undefined}
          onCta={issues.length === 0 ? openCreateModal : undefined}
        />
      ) : (
        <div className="space-y-3">
          {filteredIssues.map((iss) => {
            const affectedCount = iss.affectedRespondentCount ?? 0;
            const totalResp = iss.totalRespondents ?? 0;
            const affectedPct = iss.affectedPct ?? 0;
            const affectedCodes = iss.affectedParticipantCodes ?? [];
            const isCopied = copiedId === iss.id;

            return (
              <div
                key={iss.id}
                className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <NielsenSeverityBadge severity={iss.severity} />
                      <IssueStatusBadge status={iss.status} />
                      {iss.tag && (
                        <span className="px-2 py-0.5 rounded-full border border-ios-sep bg-ios-fill-secondary text-[11px] text-ios-secondary">
                          {iss.tag}
                        </span>
                      )}
                      {iss.missionOrderIndex !== null && (
                        <span className="px-2 py-0.5 rounded-full border border-ios-sep bg-ios-fill-secondary text-[11px] text-ios-ink tabular-nums">
                          Task {iss.missionOrderIndex}
                        </span>
                      )}
                      {affectedCount > 0 && totalResp > 0 && (
                        <span
                          title={
                            affectedCodes.length > 0
                              ? `Responden terdampak: ${affectedCodes.join(', ')}`
                              : undefined
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-mz-border bg-mz-tile text-[11px] font-medium text-mz-ink tabular-nums"
                        >
                          <Users className="w-3 h-3 text-mz-muted" aria-hidden="true" />
                          <span>
                            {affectedCount}/{totalResp} resp. ({affectedPct}%)
                          </span>
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-ios-ink">{iss.title}</h3>
                    {iss.description && (
                      <p className="text-xs text-ios-secondary leading-relaxed whitespace-pre-line">
                        {iss.description}
                      </p>
                    )}
                    {iss.recommendation && (
                      <div className="flex items-start gap-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-950 dark:text-emerald-200">
                        <Lightbulb
                          className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <span className="font-semibold">Rekomendasi: </span>
                          <span className="whitespace-pre-line">{iss.recommendation}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Select
                      controlSize="sm"
                      aria-label={`Ubah status ${iss.title}`}
                      value={iss.status}
                      onChange={(e) =>
                        quickStatusMutation.mutate({
                          issueId: iss.id,
                          status: e.target.value as StudyIssueStatus,
                        })
                      }
                    >
                      <option value="open">Terbuka</option>
                      <option value="resolved">Selesai</option>
                      <option value="wont_fix">Diabaikan</option>
                    </Select>
                    <button
                      type="button"
                      aria-label={`Salin tiket ${iss.title}`}
                      title="Salin sebagai tiket Markdown (Jira / Linear / GitHub)"
                      onClick={() => void copyTicket(iss)}
                      className="ios-touch-target p-1.5 rounded-xl border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit isu ${iss.title}`}
                      onClick={() => openEditModal(iss)}
                      className="ios-touch-target p-1.5 rounded-xl border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Hapus isu ${iss.title}`}
                      onClick={() => setDeleteTarget(iss)}
                      className="ios-touch-target p-1.5 rounded-xl border border-ios-sep bg-ios-surface text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {allowRetest && missions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setRetest({
                          issueId: iss.id,
                          missionId: iss.missionId ?? '',
                          requestId: crypto.randomUUID(),
                        })
                      }
                    >
                      Uji ulang
                    </Button>
                    {data?.retests
                      ?.filter((link) => link.issueId === iss.id)
                      .map((link, index) => (
                        <Link
                          key={link.studyId}
                          className="text-xs underline underline-offset-2"
                          to={`/studies/${link.studyId}/analytics`}
                        >
                          Hasil uji ulang {index + 1}
                        </Link>
                      ))}
                  </div>
                )}
                {/* Evidence Timestamp Replay Chips */}
                <div className="pt-2 border-t border-ios-sep flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-ios-secondary mr-1 tabular-nums">
                    Bukti Replay ({iss.evidenceCount}):
                  </span>
                  {iss.evidence.length === 0 ? (
                    <span className="text-[11px] text-ios-secondary">
                      Belum ada klip tertaut — tandai momen di pemutar Session Replay.
                    </span>
                  ) : (
                    iss.evidence.map((ev) => (
                      <Link
                        key={ev.noteId}
                        to={`/studies/${studyId}/sessions/${ev.sessionId}?t=${ev.timestampMs}`}
                        title={ev.note}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-ios-sep bg-ios-fill-secondary hover:bg-ios-fill text-[11px] text-ios-ink transition-colors"
                      >
                        <Play
                          className="w-2.5 h-2.5 text-sky-600 dark:text-sky-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-semibold tabular-nums">{ev.participantCode}</span>
                        <span className="font-mono text-ios-secondary tabular-nums">
                          {formatOffset(ev.offsetMs)}
                        </span>
                        <span className="max-w-[180px] truncate text-ios-secondary">
                          — {ev.note}
                        </span>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Issue Modal */}
      <Modal
        open={Boolean(formState)}
        title={formState?.mode === 'edit' ? 'Edit Isu UX' : 'Tambah Isu UX'}
        onClose={() => setFormState(null)}
        maxWidthClass="max-w-lg"
      >
        {formState && (
          <form onSubmit={handleFormSubmit} className="space-y-3 text-xs">
            <div>
              <label htmlFor="issue-title-input" className="block font-medium text-ios-ink mb-1">
                Judul Isu *
              </label>
              <Input
                id="issue-title-input"
                type="text"
                required
                value={formState.title}
                onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                placeholder="Contoh: Tombol Simpan kurang menonjol di bawah form"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="issue-severity-select" className="block font-medium text-ios-ink mb-1">
                  Severity (Nielsen 0–4)
                </label>
                <Select
                  id="issue-severity-select"
                  controlSize="sm"
                  value={String(formState.severity)}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      severity: Number(e.target.value) as NielsenSeverity,
                    })
                  }
                  className="w-full"
                >
                  {NIELSEN_SEVERITY_LEVELS.map((lvl) => (
                    <option key={lvl.level} value={lvl.level}>
                      {lvl.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="issue-mission-select" className="block font-medium text-ios-ink mb-1">
                  Task Terkait
                </label>
                <Select
                  id="issue-mission-select"
                  controlSize="sm"
                  value={formState.missionId}
                  onChange={(e) => setFormState({ ...formState, missionId: e.target.value })}
                  className="w-full"
                >
                  <option value="">Umum (Lintas Task)</option>
                  {missions.map((m) => (
                    <option key={m.id} value={m.id}>
                      Task {m.orderIndex}: {m.title}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="issue-tag-input" className="block font-medium text-ios-ink mb-1">
                  Kategori / Tag
                </label>
                <Input
                  id="issue-tag-input"
                  type="text"
                  list="utest-issue-tags"
                  controlSize="sm"
                  value={formState.tag}
                  onChange={(e) => setFormState({ ...formState, tag: e.target.value })}
                  placeholder="Navigasi, Tombol/CTA..."
                />
                <datalist id="utest-issue-tags">
                  {DEFAULT_ISSUE_TAGS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="issue-status-select" className="block font-medium text-ios-ink mb-1">
                  Status
                </label>
                <Select
                  id="issue-status-select"
                  controlSize="sm"
                  value={formState.status}
                  onChange={(e) =>
                    setFormState({ ...formState, status: e.target.value as StudyIssueStatus })
                  }
                  className="w-full"
                >
                  <option value="open">Terbuka</option>
                  <option value="resolved">Selesai</option>
                  <option value="wont_fix">Diabaikan</option>
                </Select>
              </div>
            </div>

            <div>
              <label htmlFor="issue-desc-input" className="block font-medium text-ios-ink mb-1">
                Akar Masalah / Observasi (Opsional)
              </label>
              <Textarea
                id="issue-desc-input"
                rows={3}
                value={formState.description}
                onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                placeholder="Jelaskan gejala, konteks halaman, dan akar masalah yang teramati..."
              />
            </div>

            <div>
              <label htmlFor="issue-rec-input" className="block font-medium text-ios-ink mb-1">
                Rekomendasi Perbaikan (Opsional)
              </label>
              <Textarea
                id="issue-rec-input"
                rows={2}
                value={formState.recommendation}
                onChange={(e) => setFormState({ ...formState, recommendation: e.target.value })}
                placeholder="Saran perbaikan konkret untuk tim desain / engineering..."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setFormState(null)}>
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={saveMutation.isPending}
                disabled={saveMutation.isPending || !formState.title.trim()}
              >
                {formState.mode === 'edit' ? 'Simpan Perubahan' : 'Buat Isu'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(retest)} title="Uji ulang tugas" onClose={() => setRetest(null)}>
        {retest && <form className="space-y-3" onSubmit={event => {
          event.preventDefault();
          if (retest.missionId) createRetest.mutate(retest);
        }}>
          <label className="block text-sm">
            Tugas fokus
            <Select value={retest.missionId}
              disabled={Boolean(data?.issues.find(issue => issue.id === retest.issueId)?.missionId)}
              onChange={event => setRetest({ ...retest, missionId: event.target.value, requestId: crypto.randomUUID() })}>
              <option value="">Pilih tugas</option>
              {missions.map(mission => <option key={mission.id} value={mission.id}>{mission.title}</option>)}
            </Select>
          </label>
          <Button type="submit" disabled={!retest.missionId} loading={createRetest.isPending}>Buat draft</Button>
        </form>}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Isu UX"
        message={`Isu "${deleteTarget?.title ?? ''}" akan dihapus. Catatan replay yang tertaut tetap aman tanpa tautan isu.`}
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
