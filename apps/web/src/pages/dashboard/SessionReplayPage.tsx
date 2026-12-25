import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  HardDrive,
  Pencil,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_ISSUE_TAGS,
  NIELSEN_SEVERITY_LEVELS,
  PARTICIPANT_PIN_TAG_PREFIX,
  type NielsenSeverity,
  type ProfileFieldDef,
  type ReplayNoteDto,
} from '@utest/shared';
import { apiFetch, ApiError, type AuthUser } from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { MazeBlockIcon } from '../../components/maze/index.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import {
  ReplayViewer,
  formatOffset,
  type TimelineMarker,
} from '../../components/ReplayViewer.js';
import { AnalyticsSkeleton } from '../../components/Skeletons.js';
import {
  MissionStatusBadge,
  NielsenSeverityBadge,
  SeqScoreBadge,
  SessionStatusBadge,
  ViewportBadge,
} from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, ErrorBoundary, ErrorState, Input, Select, Textarea } from '../../components/ui/index.js';

interface ReplayResponse {
  studyTitle?: string;
  profileFields?: ProfileFieldDef[];
  adjacentSessions?: {
    prev: { id: string; participantCode: string } | null;
    next: { id: string; participantCode: string } | null;
    nextIssue?: { id: string; participantCode: string } | null;
  };
  session: {
    id: string;
    participantCode: string;
    participantName: string;
    participantProfile?: Record<string, string>;
    inviteSource?: string;
    status: string;
    viewportBucket: string;
    susScore: number | null;
    startedAt?: string;
    completedAt?: string | null;
    excludedFromStats?: boolean;
    replayBytesTotal?: number;
    maxReplayBytes?: number;
  };
  events: unknown[];
  replayRanges?: { start: number; end: number }[];
  missionMarkers: TimelineMarker[];
  missionResults: {
    id: string;
    missionId: string;
    orderIndex: number;
    missionTitle: string;
    status: string;
    durationMs: number | null;
    startedAtMs?: number;
    seqScore: number | null;
    feedbackText: string | null;
    feedbackTags?: string[];
    usabilityIssue: string;
    researcherNote: string;
    autoFlags?: string[];
    wrongClickCount: number;
    rageClickCount: number;
    deadClickCount: number;
    usedHint: boolean;
  }[];
  customAnswers?: {
    questionId: string;
    orderIndex: number;
    questionType: string;
    prompt: string;
    answerValue: string;
  }[];
  replayNotes?: ReplayNoteDto[];
  studyIssues?: {
    id: string;
    title: string;
    severity: number;
    tag: string;
    status: string;
  }[];
}

export function SessionReplayPage({ user }: { user: AuthUser }) {
  const { id: studyId = '', sessionId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedMissionId = searchParams.get('missionId');
  const checkpoint = searchParams.get('checkpoint');
  const returnParams = new URLSearchParams(searchParams);
  for (const key of ['missionId', 't', 'checkpoint']) returnParams.delete(key);
  returnParams.set('tab', checkpoint ? 'tasks' : 'replay');
  const analyticsUrl = `/studies/${studyId}/analytics?${returnParams}`;
  const requestedTimestampRaw = searchParams.get('t');
  const requestedTimestampMs =
    requestedTimestampRaw && Number.isFinite(Number(requestedTimestampRaw))
      ? Number(requestedTimestampRaw)
      : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [seekRequest, setSeekRequest] = useState<{ timestampMs: number; nonce: number } | null>(
    null,
  );
  const [panelTab, setPanelTab] = useState<'moments' | 'tasks' | 'profile'>(() =>
    requestedTimestampMs !== null ? 'moments' : 'tasks',
  );
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteDraft, setEditNoteDraft] = useState('');
  const [editNoteTag, setEditNoteTag] = useState('');
  const [editNoteIssueId, setEditNoteIssueId] = useState('');
  const [capturedTs, setCapturedTs] = useState<{ timestampMs: number; offsetMs: number } | null>(
    null,
  );
  const [noteText, setNoteText] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [noteMissionId, setNoteMissionId] = useState('');
  const [noteIssueSelect, setNoteIssueSelect] = useState('');
  const [newIssueTitle, setNewIssueTitle] = useState('');
  const [newIssueSeverity, setNewIssueSeverity] = useState<NielsenSeverity>(3);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<number | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (requestedMissionId) setNoteMissionId(requestedMissionId);
  }, [requestedMissionId]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['session-replay', studyId, sessionId],
    queryFn: () =>
      apiFetch<ReplayResponse>(`/api/studies/${studyId}/sessions/${sessionId}/replay`),
    enabled: Boolean(studyId && sessionId),
    staleTime: 2 * 60_000,
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/studies/${studyId}/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
      queryClient.invalidateQueries({ queryKey: ['analytics', studyId] });
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
      queryClient.invalidateQueries({ queryKey: ['study-paths', studyId] });
      queryClient.invalidateQueries({ queryKey: ['study-sessions', studyId] });
      queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
      queryClient.invalidateQueries({ queryKey: ['studies'] });
      toast('Sesi dihapus');
      navigate(`/studies/${studyId}/analytics?tab=replay`);
    },
    onError: () => toast('Gagal menghapus sesi', 'error'),
  });

  const createNoteMutation = useMutation({
    mutationFn: (payload: {
      timestampMs: number;
      note: string;
      tag: string;
      missionId: string | null;
      issueId: string | null;
      newIssueTitle?: string;
      newIssueSeverity?: NielsenSeverity;
    }) =>
      apiFetch<{ note: ReplayNoteDto | null }>(`/api/studies/${studyId}/sessions/${sessionId}/notes`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ['session-replay', studyId, sessionId] });
      const prev = queryClient.getQueryData<ReplayResponse>(['session-replay', studyId, sessionId]);
      const prevDraft = { noteText, noteTag, newIssueTitle, noteIssueSelect };
      if (prev) {
        const firstTs =
          (prev.events[0] as { timestamp?: number } | undefined)?.timestamp ?? payload.timestampMs;
        const mission = payload.missionId
          ? prev.missionResults.find((mr) => mr.missionId === payload.missionId)
          : undefined;
        const issue = payload.issueId
          ? prev.studyIssues?.find((iss) => iss.id === payload.issueId)
          : undefined;
        const tempNote: ReplayNoteDto = {
          id: `temp-${Date.now()}`,
          studyId,
          sessionId,
          participantCode: prev.session.participantCode,
          missionId: payload.missionId,
          missionOrderIndex: mission?.orderIndex ?? null,
          missionTitle: mission?.missionTitle ?? null,
          issueId: payload.issueId,
          issueTitle: payload.newIssueTitle || issue?.title || null,
          issueSeverity: (payload.newIssueSeverity ?? issue?.severity ?? null) as NielsenSeverity | null,
          timestampMs: payload.timestampMs,
          offsetMs: Math.max(0, payload.timestampMs - firstTs),
          note: payload.note,
          tag: payload.tag,
          createdAt: new Date().toISOString(),
        };
        const nextNotes = [...(prev.replayNotes ?? []), tempNote].sort(
          (a, b) => a.timestampMs - b.timestampMs,
        );
        queryClient.setQueryData<ReplayResponse>(['session-replay', studyId, sessionId], {
          ...prev,
          replayNotes: nextNotes,
        });
      }
      setNoteText('');
      setNoteTag('');
      setNewIssueTitle('');
      if (noteIssueSelect === '__new__') setNoteIssueSelect('');
      return { prev, prevDraft };
    },
    onSuccess: () => {
      toast('Momen replay disimpan');
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['session-replay', studyId, sessionId], ctx.prev);
      }
      if (ctx?.prevDraft) {
        setNoteText(ctx.prevDraft.noteText);
        setNoteTag(ctx.prevDraft.noteTag);
        setNewIssueTitle(ctx.prevDraft.newIssueTitle);
        setNoteIssueSelect(ctx.prevDraft.noteIssueSelect);
      }
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan momen', 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['session-replay', studyId, sessionId] });
      queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    },
  });

  const updateNoteMutation = useMutation({
    mutationFn: ({
      noteId,
      payload,
    }: {
      noteId: string;
      payload: { note?: string; tag?: string; issueId?: string | null };
    }) =>
      apiFetch(`/api/studies/${studyId}/notes/${noteId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setEditingNoteId(null);
      toast('Catatan momen diperbarui');
      queryClient.invalidateQueries({ queryKey: ['session-replay', studyId, sessionId] });
      queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
      queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
    },
    onError: () => {
      toast('Gagal memperbarui catatan momen', 'error');
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) =>
      apiFetch(`/api/studies/${studyId}/notes/${noteId}`, { method: 'DELETE' }),
    onMutate: async (noteId) => {
      await queryClient.cancelQueries({ queryKey: ['session-replay', studyId, sessionId] });
      const prev = queryClient.getQueryData<ReplayResponse>(['session-replay', studyId, sessionId]);
      if (prev) {
        queryClient.setQueryData<ReplayResponse>(['session-replay', studyId, sessionId], {
          ...prev,
          replayNotes: (prev.replayNotes ?? []).filter((n) => n.id !== noteId),
        });
      }
      return { prev };
    },
    onSuccess: () => {
      toast('Momen dihapus');
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['session-replay', studyId, sessionId], ctx.prev);
      }
      toast('Gagal menghapus momen', 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['session-replay', studyId, sessionId] });
      queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
    },
  });

  const saveQualitative = async (
    resultId: string,
    payload: { usabilityIssue?: string; researcherNote?: string },
  ) => {
    setSaveStatus('saving');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    try {
      await apiFetch(`/api/studies/${studyId}/mission-results/${resultId}/qualitative`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSaveStatus('saved');
      saveTimerRef.current = window.setTimeout(() => setSaveStatus('idle'), 2500);
      queryClient.invalidateQueries({ queryKey: ['report-tables', studyId] });
      queryClient.invalidateQueries({ queryKey: ['session-replay', studyId, sessionId] });
    } catch {
      setSaveStatus('idle');
      toast('Gagal menyimpan catatan', 'error');
    }
  };

  if (isError) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader
          user={user}
          breadcrumb={[
            { label: 'Studi', to: '/studies' },
            { label: 'Analitik', to: `/studies/${studyId}/analytics?tab=replay` },
            { label: 'Replay' },
          ]}
        />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat rekaman sesi"
            message="Rekaman replay tidak dapat dimuat dari server."
            onRetry={() => void refetch()}
          />
        </main>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader
          user={user}
          breadcrumb={[
            { label: 'Studi', to: '/studies' },
            { label: 'Analitik', to: `/studies/${studyId}/analytics?tab=replay` },
            { label: 'Replay' },
          ]}
        />
        <AnalyticsSkeleton />
      </div>
    );
  }

  const firstEventTs =
    (data.events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const targetMission = requestedMissionId
    ? data.missionResults.find((r) => r.missionId === requestedMissionId)
    : null;
  const missingMoment = checkpoint && requestedTimestampMs !== null && data.replayRanges &&
    !data.replayRanges.some(range => requestedTimestampMs >= range.start && requestedTimestampMs <= range.end);
  const initialSeekTimestampMs = missingMoment ? null : requestedTimestampMs ?? targetMission?.startedAtMs ?? null;
  const prevSess = data.adjacentSessions?.prev ?? null;
  const nextSess = data.adjacentSessions?.next ?? null;
  const nextIssueSess = data.adjacentSessions?.nextIssue ?? null;
  const autoStartHighlights = searchParams.get('highlights') === '1';
  const replayNotes = data.replayNotes ?? [];
  const studyIssues = data.studyIssues ?? [];
  const replayBytesTotal = data.session.replayBytesTotal ?? 0;
  const maxReplayBytes = data.session.maxReplayBytes ?? 2 * 1024 * 1024;
  const replayQuotaPct =
    maxReplayBytes > 0 ? Math.min(100, Math.round((replayBytesTotal / maxReplayBytes) * 100)) : 0;
  const formatReplayMb = (bytes: number) =>
    `${(bytes / (1024 * 1024)).toFixed(bytes >= 1024 * 1024 ? 1 : 2)} MB`;
  const isReplayQuotaTruncated = replayBytesTotal > 0 && replayQuotaPct >= 98;
  const isReplayQuotaHigh = replayBytesTotal > 0 && replayQuotaPct >= 80 && !isReplayQuotaTruncated;

  const activeCaptureTs = capturedTs?.timestampMs ?? requestedTimestampMs ?? (firstEventTs > 0 ? firstEventTs : Date.now());
  const activeCaptureOffset =
    capturedTs?.offsetMs ??
    (firstEventTs > 0 ? Math.max(0, activeCaptureTs - firstEventTs) : 0);

  const handleCaptureMoment = (timestampMs: number, offsetMs: number) => {
    setCapturedTs({ timestampMs, offsetMs });
    setPanelTab('moments');
    window.setTimeout(() => noteInputRef.current?.focus(), 40);
  };

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    if (noteIssueSelect === '__new__' && !newIssueTitle.trim()) {
      toast('Masukkan judul isu baru', 'error');
      return;
    }
    createNoteMutation.mutate({
      timestampMs: activeCaptureTs,
      note: noteText.trim(),
      tag: noteTag.trim(),
      missionId: noteMissionId || targetMission?.missionId || null,
      issueId: noteIssueSelect && noteIssueSelect !== '__new__' ? noteIssueSelect : null,
      ...(noteIssueSelect === '__new__'
        ? { newIssueTitle: newIssueTitle.trim(), newIssueSeverity }
        : {}),
    });
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas text-mz-ink pb-10 flex flex-col">
      {/* Single-Row Maze Replay Header */}
      <header className="sticky top-0 z-30 min-h-14 py-2 bg-mz-surface border-b border-mz-border">
        <div className="max-w-7xl mx-auto px-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to={analyticsUrl}
              aria-label="Kembali ke analitik"
              title="Kembali ke Analitik"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>
            <MazeBlockIcon kind="replay" size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm min-w-0">
                <Link
                  to={`/studies/${studyId}/analytics?tab=replay`}
                  className="hidden sm:inline text-mz-muted hover:text-mz-ink truncate max-w-[180px]"
                >
                  {data.studyTitle || 'Analitik'}
                </Link>
                <span aria-hidden="true" className="hidden sm:inline text-mz-muted/60">
                  /
                </span>
                <h1 className="font-semibold text-mz-ink truncate tabular-nums">
                  {data.session.participantCode} · {data.session.participantName}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-mz-muted tabular-nums mt-0.5">
                <ViewportBadge bucket={data.session.viewportBucket} />
                <SessionStatusBadge status={data.session.status} />
                <span className="px-1.5 py-0.2 rounded bg-mz-tile border border-mz-border text-mz-ink font-medium">
                  SUS {data.session.susScore !== null ? data.session.susScore.toFixed(1) : '-'}
                </span>
                {replayBytesTotal > 0 && (
                  <span
                    title={`Ukuran rekaman terkompresi: ${formatReplayMb(replayBytesTotal)} dari kuota ${formatReplayMb(maxReplayBytes)} (${replayQuotaPct}%)`}
                    className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border font-medium tabular-nums ${
                      isReplayQuotaTruncated
                        ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                        : isReplayQuotaHigh
                          ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300'
                          : 'bg-mz-tile border-mz-border text-mz-muted'
                    }`}
                  >
                    <HardDrive className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {formatReplayMb(replayBytesTotal)} / {formatReplayMb(maxReplayBytes)}
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden sm:inline-block w-9 h-1.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden"
                    >
                      <span
                        className={`block h-full rounded-full ${
                          isReplayQuotaTruncated
                            ? 'bg-rose-500'
                            : isReplayQuotaHigh
                              ? 'bg-amber-500'
                              : 'bg-mz-accent'
                        }`}
                        style={{ width: `${replayQuotaPct}%` }}
                      />
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {nextIssueSess && (
              <Link
                to={`/studies/${studyId}/sessions/${nextIssueSess.id}?highlights=1`}
                title={`Lompat langsung ke sesi bermasalah berikutnya (${nextIssueSess.participantCode})`}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 transition-colors tabular-nums"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                Friksi Berikutnya ({nextIssueSess.participantCode})
              </Link>
            )}

            {(prevSess || nextSess) && (
              <div className="inline-flex items-center rounded-lg border border-mz-border bg-mz-surface overflow-hidden text-xs tabular-nums">
                {prevSess ? (
                  <Link
                    to={`/studies/${studyId}/sessions/${prevSess.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-mz-ink hover:bg-mz-tile border-r border-mz-border"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    {prevSess.participantCode}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-mz-muted/40 border-r border-mz-border">
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                )}
                {nextSess ? (
                  <Link
                    to={`/studies/${studyId}/sessions/${nextSess.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-mz-ink hover:bg-mz-tile"
                  >
                    {nextSess.participantCode}
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-mz-muted/40">
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                )}
              </div>
            )}

            <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile" />

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 cursor-pointer utest-pressable"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Hapus Sesi</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="max-w-7xl w-full mx-auto px-4 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 cols: Replay Player */}
          <div className="lg:col-span-8">
            {missingMoment && (
              <p className="mb-3 rounded-xl border border-mz-border bg-mz-surface p-3 text-sm text-mz-ink">
                Momen checkpoint berada di luar rekaman yang tersedia.
              </p>
            )}
            {(isReplayQuotaTruncated || isReplayQuotaHigh) && (
              <div
                className={`mb-3 rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 tabular-nums ${
                  isReplayQuotaTruncated
                    ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200'
                    : 'border-amber-200 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isReplayQuotaTruncated
                    ? `Kuota rekaman sesi penuh (${formatReplayMb(replayBytesTotal)} / ${formatReplayMb(maxReplayBytes)}). Bagian akhir rekaman terpotong otomatis, namun metrik task & klik tetap utuh.`
                    : `Ukuran rekaman mendekati batas kuota (${replayQuotaPct}% · ${formatReplayMb(replayBytesTotal)} / ${formatReplayMb(maxReplayBytes)}).`}
                </span>
              </div>
            )}
            <ErrorBoundary
              compact
              resetKey={sessionId}
              fallbackTitle="Gagal merender pemutar replay"
            >
              <ReplayViewer
                events={data.events}
                markers={data.missionMarkers}
                seekRequest={seekRequest}
                initialSeekTimestampMs={initialSeekTimestampMs}
                onCaptureMoment={handleCaptureMoment}
                autoStartHighlights={autoStartHighlights}
                nextIssueSession={nextIssueSess}
                onAutoNextIssueSession={(nextId) =>
                  navigate(`/studies/${studyId}/sessions/${nextId}?highlights=1`)
                }
              />
            </ErrorBoundary>
          </div>

          {/* Right 4 cols: Maze Watch & Annotate Panel */}
          <aside className="lg:col-span-4 lg:sticky lg:top-18 bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
            <div className="px-4 h-11 border-b border-mz-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-4 h-full text-xs">
                <button
                  type="button"
                  onClick={() => setPanelTab('moments')}
                  className={`h-full inline-flex items-center font-medium border-b-2 cursor-pointer transition-colors ${
                    panelTab === 'moments'
                      ? 'border-mz-accent text-mz-accent font-semibold'
                      : 'border-transparent text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  Momen ({replayNotes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('tasks')}
                  className={`h-full inline-flex items-center font-medium border-b-2 cursor-pointer transition-colors ${
                    panelTab === 'tasks'
                      ? 'border-mz-accent text-mz-accent font-semibold'
                      : 'border-transparent text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  Task ({data.missionResults.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('profile')}
                  className={`h-full inline-flex items-center font-medium border-b-2 cursor-pointer transition-colors ${
                    panelTab === 'profile'
                      ? 'border-mz-accent text-mz-accent font-semibold'
                      : 'border-transparent text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  Profil
                </button>
              </div>
              {saveStatus === 'saving' ? (
                <span className="text-[11px] text-ios-secondary">Menyimpan...</span>
              ) : saveStatus === 'saved' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                  />
                  Tersimpan
                </span>
              ) : null}
            </div>

            {panelTab === 'moments' ? (
              <div className="divide-y divide-ios-sep max-h-[75vh] overflow-y-auto">
                <form onSubmit={handleNoteSubmit} className="p-3.5 space-y-2.5 text-xs bg-ios-fill-secondary/50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 font-mono text-[11px] tabular-nums">
                      <Bookmark className="w-3 h-3" aria-hidden="true" />
                      {formatOffset(activeCaptureOffset)}
                    </span>
                    <span className="text-[11px] text-ios-secondary">
                      Tekan <kbd className="px-1 py-0.5 rounded bg-ios-surface border border-ios-sep font-mono">N</kbd> di player
                    </span>
                  </div>

                  <Textarea
                    ref={noteInputRef}
                    rows={2}
                    controlSize="sm"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Tulis temuan di momen ini (misal: ragu klik tombol Simpan)..."
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      controlSize="sm"
                      aria-label="Task terkait momen"
                      value={noteMissionId}
                      onChange={(e) => setNoteMissionId(e.target.value)}
                    >
                      <option value="">Task (Opsional)</option>
                      {data.missionResults.map((r) => (
                        <option key={r.missionId} value={r.missionId}>
                          Task {r.orderIndex}
                        </option>
                      ))}
                    </Select>

                    <Input
                      type="text"
                      controlSize="sm"
                      list="utest-replay-note-tags"
                      value={noteTag}
                      onChange={(e) => setNoteTag(e.target.value)}
                      placeholder="Tag (Navigasi...)"
                    />
                    <datalist id="utest-replay-note-tags">
                      {DEFAULT_ISSUE_TAGS.map((t) => (
                        <option key={t} value={t} />
                      ))}
                    </datalist>
                  </div>

                  <Select
                    controlSize="sm"
                    aria-label="Hubungkan ke isu UX"
                    value={noteIssueSelect}
                    onChange={(e) => setNoteIssueSelect(e.target.value)}
                    className="w-full"
                  >
                    <option value="">Tanpa tautan Isu UX</option>
                    <option value="__new__">+ Buat Isu UX Baru...</option>
                    {studyIssues.map((iss) => (
                      <option key={iss.id} value={iss.id}>
                        [S{iss.severity}] {iss.title}
                      </option>
                    ))}
                  </Select>

                  {noteIssueSelect === '__new__' && (
                    <div className="p-2.5 rounded-xl border border-ios-sep bg-ios-surface space-y-2">
                      <Input
                        type="text"
                        controlSize="sm"
                        value={newIssueTitle}
                        onChange={(e) => setNewIssueTitle(e.target.value)}
                        placeholder="Judul isu UX baru..."
                      />
                      <Select
                        controlSize="sm"
                        aria-label="Severity isu baru"
                        value={String(newIssueSeverity)}
                        onChange={(e) =>
                          setNewIssueSeverity(Number(e.target.value) as NielsenSeverity)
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
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={createNoteMutation.isPending}
                    disabled={createNoteMutation.isPending || !noteText.trim()}
                    className="w-full"
                  >
                    Simpan Momen
                  </Button>
                </form>

                {replayNotes.length === 0 ? (
                  <div className="p-5 text-center text-xs text-ios-secondary">
                    Belum ada catatan ber-timestamp. Klik <strong>Tandai Momen</strong> di player saat menemukan kejadian penting.
                  </div>
                ) : (
                  replayNotes.map((n) => {
                    const isParticipantPin = n.tag.startsWith(PARTICIPANT_PIN_TAG_PREFIX);
                    const pinChipLabel = isParticipantPin
                      ? n.tag.slice(PARTICIPANT_PIN_TAG_PREFIX.length).replace(/^:\s*/, '').trim()
                      : '';
                    const isEditing = editingNoteId === n.id;
                    return (
                      <div key={n.id} className="p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setSeekRequest({ timestampMs: n.timestampMs, nonce: Date.now() })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-ios-sep bg-ios-fill-secondary hover:bg-ios-fill font-mono text-[11px] font-semibold text-ios-ink cursor-pointer tabular-nums"
                            >
                              <Clock className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                              {formatOffset(n.offsetMs)}
                            </button>
                            {n.missionOrderIndex !== null && (
                              <span className="text-[11px] text-ios-secondary tabular-nums">
                                Task {n.missionOrderIndex}
                              </span>
                            )}
                            {isParticipantPin ? (
                              <>
                                <span className="px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30 text-[11px] font-semibold">
                                  Pin Responden
                                </span>
                                {pinChipLabel && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 text-[11px]">
                                    {pinChipLabel}
                                  </span>
                                )}
                              </>
                            ) : (
                              n.tag && (
                                <span className="px-1.5 py-0.5 rounded-md bg-ios-fill-secondary border border-ios-sep text-[11px] text-ios-secondary">
                                  {n.tag}
                                </span>
                              )
                            )}
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label="Edit atau tautkan catatan momen"
                              title="Edit catatan / tautkan ke isu UX"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingNoteId(null);
                                } else {
                                  setEditingNoteId(n.id);
                                  setEditNoteDraft(n.note);
                                  setEditNoteTag(n.tag);
                                  setEditNoteIssueId(n.issueId ?? '');
                                }
                              }}
                              className="p-1 text-ios-secondary hover:text-ios-ink cursor-pointer"
                            >
                              {isEditing ? (
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label="Hapus catatan momen"
                              onClick={() => deleteNoteMutation.mutate(n.id)}
                              className="p-1 text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2 rounded-xl border border-mz-border bg-mz-tile/50 p-2.5">
                            <Textarea
                              rows={2}
                              controlSize="sm"
                              value={editNoteDraft}
                              onChange={(e) => setEditNoteDraft(e.target.value)}
                            />
                            {!isParticipantPin && (
                              <Input
                                type="text"
                                controlSize="sm"
                                list="utest-replay-note-tags"
                                value={editNoteTag}
                                onChange={(e) => setEditNoteTag(e.target.value)}
                                placeholder="Tag..."
                              />
                            )}
                            <Select
                              controlSize="sm"
                              aria-label="Tautkan ke isu UX"
                              value={editNoteIssueId}
                              onChange={(e) => setEditNoteIssueId(e.target.value)}
                              className="w-full"
                            >
                              <option value="">Tanpa tautan Isu UX</option>
                              {studyIssues.map((iss) => (
                                <option key={iss.id} value={iss.id}>
                                  [S{iss.severity}] {iss.title}
                                </option>
                              ))}
                            </Select>
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                onClick={() => setEditingNoteId(null)}
                              >
                                Batal
                              </Button>
                              <Button
                                type="button"
                                variant="primary"
                                size="xs"
                                loading={updateNoteMutation.isPending}
                                disabled={!editNoteDraft.trim()}
                                onClick={() =>
                                  updateNoteMutation.mutate({
                                    noteId: n.id,
                                    payload: {
                                      note: editNoteDraft.trim(),
                                      tag: isParticipantPin ? n.tag : editNoteTag.trim(),
                                      issueId: editNoteIssueId || null,
                                    },
                                  })
                                }
                              >
                                <Check className="w-3 h-3" aria-hidden="true" />
                                Simpan
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-ios-ink leading-relaxed">{n.note}</p>
                            {n.issueTitle && n.issueSeverity !== null ? (
                              <div className="flex items-center gap-1.5 pt-0.5">
                                <NielsenSeverityBadge severity={n.issueSeverity} />
                                <Link
                                  to={`/studies/${studyId}/analytics?tab=issues`}
                                  className="text-[11px] font-medium text-ios-secondary hover:text-ios-ink truncate underline underline-offset-2"
                                >
                                  {n.issueTitle}
                                </Link>
                              </div>
                            ) : studyIssues.length > 0 ? (
                              <Select
                                controlSize="sm"
                                aria-label={`Tautkan catatan ke isu UX`}
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    updateNoteMutation.mutate({
                                      noteId: n.id,
                                      payload: { issueId: e.target.value },
                                    });
                                  }
                                }}
                                className="w-full text-[11px]"
                              >
                                <option value="">+ Tautkan ke Isu UX...</option>
                                {studyIssues.map((iss) => (
                                  <option key={iss.id} value={iss.id}>
                                    [S{iss.severity}] {iss.title}
                                  </option>
                                ))}
                              </Select>
                            ) : null}
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : panelTab === 'tasks' ? (
              <div className="divide-y divide-ios-sep max-h-[75vh] overflow-y-auto">
              {data.missionResults.map((r) => {
                const offsetLabel =
                  typeof r.startedAtMs === 'number' && firstEventTs > 0
                    ? formatOffset(Math.max(0, r.startedAtMs - firstEventTs))
                    : null;
                const isFocused = requestedMissionId === r.missionId;
                return (
                  <div
                    key={r.id}
                    className={`p-3.5 space-y-2.5 text-xs ${isFocused ? 'bg-ios-fill-secondary' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-ios-ink">
                          Task {r.orderIndex}: {r.missionTitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 tabular-nums">
                          <MissionStatusBadge status={r.status} />
                          <span className="text-[11px] text-ios-secondary">
                            {r.durationMs !== null ? `${(r.durationMs / 1000).toFixed(1)} dtk` : '-'}
                          </span>
                          <SeqScoreBadge score={r.seqScore} />
                        </div>
                      </div>

                      {typeof r.startedAtMs === 'number' && data.events.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSeekRequest({
                              timestampMs: r.startedAtMs!,
                              nonce: Date.now(),
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-ios-sep bg-ios-surface text-[11px] font-medium text-ios-ink hover:bg-ios-fill-secondary shrink-0 cursor-pointer tabular-nums"
                        >
                          <Clock className="w-3 h-3 text-ios-secondary" aria-hidden="true" />
                          {offsetLabel ?? 'Lompat'}
                        </button>
                      )}
                    </div>

                    {r.autoFlags && r.autoFlags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {r.autoFlags.map((flag) => (
                          <span
                            key={flag}
                            className="px-1.5 py-0.5 text-[11px] font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}

                    {(r.feedbackTags && r.feedbackTags.length > 0) && (
                      <div className="flex flex-wrap gap-1">
                        {r.feedbackTags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-ios-fill-secondary border border-ios-sep text-ios-ink"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {r.feedbackText && (
                      <p className="text-[11px] text-ios-ink bg-ios-fill-secondary border border-ios-sep rounded-xl px-2.5 py-1.5">
                        "{r.feedbackText}"
                      </p>
                    )}

                    <div className="space-y-1.5">
                      <input
                        key={`${r.id}-issue-${r.usabilityIssue}`}
                        type="text"
                        defaultValue={r.usabilityIssue}
                        aria-label={`Label isu Task ${r.orderIndex}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        onBlur={(e) => {
                          if (e.target.value !== r.usabilityIssue) {
                            void saveQualitative(r.id, { usabilityIssue: e.target.value });
                          }
                        }}
                        placeholder="Label isu UX..."
                        className="w-full px-2.5 py-1.5 text-xs border border-ios-sep rounded-lg bg-ios-surface text-ios-ink placeholder:text-ios-secondary/75 focus:outline-none focus:border-ios-ink"
                      />
                      <textarea
                        key={`${r.id}-note-${r.researcherNote}`}
                        rows={2}
                        defaultValue={r.researcherNote}
                        aria-label={`Catatan peneliti Task ${r.orderIndex}`}
                        onBlur={(e) => {
                          if (e.target.value !== r.researcherNote) {
                            void saveQualitative(r.id, { researcherNote: e.target.value });
                          }
                        }}
                        placeholder="Catatan observasi..."
                        className="w-full px-2.5 py-1.5 text-xs border border-ios-sep rounded-lg bg-ios-surface text-ios-ink placeholder:text-ios-secondary/75 resize-y focus:outline-none focus:border-ios-ink"
                      />
                    </div>
                  </div>
                );
              })}
              </div>
            ) : (
              <div className="p-4 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                    Detail Responden
                  </div>
                  <div className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-mz-muted">Sumber Undangan</span>
                      <span className="font-medium text-mz-ink">
                        {{
                          direct: 'Tautan langsung',
                          whatsapp: 'WhatsApp',
                          qr: 'QR Code',
                          unknown: 'Tidak diketahui',
                        }[data.session.inviteSource ?? 'unknown'] ?? data.session.inviteSource}
                      </span>
                    </div>
                    {data.session.startedAt && (
                      <div className="flex items-center justify-between">
                        <span className="text-mz-muted">Mulai</span>
                        <span className="font-medium text-mz-ink tabular-nums">
                          {new Date(data.session.startedAt).toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-mz-muted">Skor SUS</span>
                      <span className="font-semibold text-mz-ink tabular-nums">
                        {data.session.susScore !== null ? data.session.susScore.toFixed(1) : '—'}
                      </span>
                    </div>
                    {(data.profileFields ?? []).map((pf) => (
                      <div key={pf.id} className="flex items-center justify-between gap-2">
                        <span className="text-mz-muted">{pf.label}</span>
                        <span className="font-medium text-mz-ink text-right">
                          {data.session.participantProfile?.[pf.id] || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {(data.customAnswers?.length ?? 0) > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                      Jawaban Survei Tambahan
                    </div>
                    <div className="space-y-2">
                      {data.customAnswers!.map((ans) => (
                        <div
                          key={ans.questionId}
                          className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3 space-y-1"
                        >
                          <div className="text-[11px] text-mz-muted font-medium">
                            {ans.orderIndex}. {ans.prompt}
                          </div>
                          <div className="text-mz-ink">{ans.answerValue || '—'}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </main>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Hapus Sesi Responden"
        message={`Rekaman dan hasil task untuk ${data.session.participantCode} akan dihapus permanen. Kode responden tersisa akan dirapikan ulang (R1, R2, ...).`}
        loading={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
