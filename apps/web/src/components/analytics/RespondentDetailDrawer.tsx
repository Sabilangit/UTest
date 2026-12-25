import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bookmark,
  Clock,
  Eye,
  EyeOff,
  Play,
  User,
  X,
} from 'lucide-react';
import type { ProfileFieldDef, ReplayNoteDto, SusInterpretation } from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { formatOffset } from '../ReplayViewer.js';
import {
  HintSourceBadge,
  MissionStatusBadge,
  SeqScoreBadge,
  SessionStatusBadge,
  ViewportBadge,
} from '../StatusBadge.js';
import { Button, ErrorState, buttonClasses } from '../ui/index.js';

interface RespondentSummaryResponse {
  profileFields: ProfileFieldDef[];
  session: {
    id: string;
    participantCode: string;
    participantName: string;
    participantProfile: Record<string, string>;
    inviteSource: string;
    status: string;
    viewportBucket: string;
    viewportW: number;
    viewportH: number;
    startedAt: string;
    completedAt: string | null;
    hasReplay: boolean;
    excludedFromStats: boolean;
    susScore: number | null;
  };
  susBreakdown: {
    rawAnswers: number[];
    convertedScores: number[];
    rawSum: number;
    totalScore: number;
    interpretation: SusInterpretation;
  } | null;
  missionResults: {
    id: string;
    missionId: string;
    orderIndex: number;
    missionTitle: string;
    status: string;
    durationSec: number | null;
    clickCount: number;
    wrongClickCount: number;
    offPathCount: number;
    rageClickCount: number;
    deadClickCount: number;
    usedHint: boolean;
    hintSource: string;
    seqScore: number | null;
    feedbackText: string;
    feedbackTags: string[];
    usabilityIssue: string;
    researcherNote: string;
    autoFlags: string[];
  }[];
  customSurveyAnswers: {
    questionId: string;
    orderIndex: number;
    questionType: string;
    prompt: string;
    answerValue: string;
  }[];
  replayNotes: ReplayNoteDto[];
}

const INVITE_LABEL: Record<string, string> = {
  direct: 'Tautan langsung',
  whatsapp: 'WhatsApp',
  qr: 'QR Code',
  unknown: 'Tidak diketahui',
};

export function RespondentDetailDrawer({
  studyId,
  sessionId,
  onClose,
  onToggleExclude,
}: {
  studyId: string;
  sessionId: string | null;
  onClose: () => void;
  onToggleExclude?: (sessionId: string, excluded: boolean) => void;
}) {
  const open = Boolean(sessionId);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const query = useQuery({
    queryKey: ['session-summary', studyId, sessionId],
    queryFn: () =>
      apiFetch<RespondentSummaryResponse>(
        `/api/studies/${studyId}/sessions/${sessionId}/summary`,
      ),
    enabled: Boolean(studyId && sessionId),
  });

  if (!open) return null;

  const data = query.data;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Detail responden 360 derajat"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl h-full bg-mz-surface border-l border-mz-border shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-mz-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-mz-tile border border-mz-border flex items-center justify-center shrink-0">
              <User className="w-4 h-4 text-mz-ink" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-mz-ink truncate tabular-nums">
                {data
                  ? `${data.session.participantCode} · ${data.session.participantName}`
                  : 'Profil Responden'}
              </h2>
              {data && (
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-mz-muted">
                  <ViewportBadge bucket={data.session.viewportBucket} />
                  <SessionStatusBadge status={data.session.status} />
                  <span className="tabular-nums">
                    {data.session.viewportW}×{data.session.viewportH}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {data && onToggleExclude && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onToggleExclude(data.session.id, !data.session.excludedFromStats)}
              >
                {data.session.excludedFromStats ? (
                  <>
                    <Eye className="w-3 h-3" aria-hidden="true" />
                    Sertakan
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                    Kecualikan
                  </>
                )}
              </Button>
            )}
            {data && (
              <Link
                to={`/studies/${studyId}/sessions/${data.session.id}`}
                onClick={onClose}
                className={buttonClasses({ variant: 'primary', size: 'xs' })}
              >
                <Play className="w-3 h-3" aria-hidden="true" />
                Replay
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel responden"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {query.isLoading && (
            <div className="space-y-3">
              <div className="h-16 bg-mz-tile animate-pulse rounded-xl" />
              <div className="h-32 bg-mz-tile animate-pulse rounded-xl" />
              <div className="h-24 bg-mz-tile animate-pulse rounded-xl" />
            </div>
          )}

          {query.isError && (
            <ErrorState
              compact
              title="Gagal memuat profil responden"
              message="Tidak dapat mengambil ringkasan sesi ini."
              onRetry={() => void query.refetch()}
            />
          )}

          {data && (
            <>
              {data.session.excludedFromStats && (
                <div className="px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200">
                  Sesi ini sedang dikecualikan dari statistik &amp; laporan.
                </div>
              )}

              {/* Metadata & Profile Fields */}
              <section className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                  Metadata &amp; Profil
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[10.5px] text-mz-muted">Sumber Undangan</div>
                    <div className="font-medium text-mz-ink">
                      {INVITE_LABEL[data.session.inviteSource] ?? data.session.inviteSource}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-mz-muted">Mulai Sesi</div>
                    <div className="font-medium text-mz-ink tabular-nums">
                      {new Date(data.session.startedAt).toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  {data.profileFields.map((pf) => (
                    <div key={pf.id}>
                      <div className="text-[10.5px] text-mz-muted">{pf.label}</div>
                      <div className="font-medium text-mz-ink">
                        {data.session.participantProfile[pf.id] || '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* SUS Breakdown */}
              <section className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                    Skor SUS
                  </span>
                  {data.susBreakdown ? (
                    <span className="font-bold text-mz-ink tabular-nums">
                      {data.susBreakdown.totalScore.toFixed(1)} · Grade{' '}
                      {data.susBreakdown.interpretation.grade} (
                      {data.susBreakdown.interpretation.acceptability})
                    </span>
                  ) : (
                    <span className="text-mz-muted">Belum mengisi SUS</span>
                  )}
                </div>
                {data.susBreakdown && (
                  <div className="grid grid-cols-10 gap-1 text-center tabular-nums">
                    {data.susBreakdown.rawAnswers.map((ans, idx) => (
                      <div
                        key={idx}
                        title={`Q${idx + 1}: jawaban ${ans}, skor konversi ${data.susBreakdown!.convertedScores[idx]}/4`}
                        className="rounded-md border border-mz-border bg-mz-surface py-1"
                      >
                        <div className="text-[9.5px] text-mz-muted">Q{idx + 1}</div>
                        <div className="font-semibold text-mz-ink">{ans}</div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* All Task Results */}
              <section className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                  Hasil Task ({data.missionResults.length})
                </div>
                {data.missionResults.length === 0 ? (
                  <div className="text-mz-muted">Belum ada percobaan task tercatat.</div>
                ) : (
                  <div className="space-y-2">
                    {data.missionResults.map((mr) => (
                      <div
                        key={mr.id}
                        className="rounded-xl border border-mz-border bg-mz-surface p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-mz-ink">
                            Task {mr.orderIndex}: {mr.missionTitle}
                          </div>
                          <Link
                            to={`/studies/${studyId}/sessions/${data.session.id}?missionId=${mr.missionId}`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-mz-accent hover:underline shrink-0"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            Putar
                          </Link>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          <MissionStatusBadge status={mr.status} />
                          <HintSourceBadge source={mr.hintSource} />
                          <SeqScoreBadge score={mr.seqScore} />
                          <span className="text-mz-muted">
                            {mr.durationSec !== null ? `${mr.durationSec} dtk` : '—'} · {mr.clickCount} klik
                          </span>
                          {(mr.wrongClickCount > 0 ||
                            mr.rageClickCount > 0 ||
                            mr.deadClickCount > 0 ||
                            mr.offPathCount > 0) && (
                            <span className="text-rose-700 dark:text-rose-300 font-medium">
                              ({mr.wrongClickCount} salah · {mr.rageClickCount} rage ·{' '}
                              {mr.deadClickCount} dead · {mr.offPathCount} nyasar)
                            </span>
                          )}
                        </div>

                        {mr.feedbackText && (
                          <p className="text-mz-ink bg-mz-tile/60 rounded-lg px-2.5 py-1.5 italic">
                            &ldquo;{mr.feedbackText}&rdquo;
                          </p>
                        )}
                        {(mr.usabilityIssue || mr.researcherNote) && (
                          <div className="text-[11px] text-mz-muted space-y-0.5">
                            {mr.usabilityIssue && (
                              <div>
                                <strong className="text-mz-ink">Isu:</strong> {mr.usabilityIssue}
                              </div>
                            )}
                            {mr.researcherNote && (
                              <div>
                                <strong className="text-mz-ink">Catatan:</strong> {mr.researcherNote}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Custom Survey Answers */}
              {data.customSurveyAnswers.length > 0 && (
                <section className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                    Jawaban Survei Tambahan
                  </div>
                  <div className="space-y-1.5">
                    {data.customSurveyAnswers.map((q) => (
                      <div
                        key={q.questionId}
                        className="rounded-xl border border-mz-border bg-mz-canvas/50 p-3 space-y-0.5"
                      >
                        <div className="font-medium text-mz-muted">
                          {q.orderIndex}. {q.prompt}
                        </div>
                        <div className="text-mz-ink font-medium">{q.answerValue || '—'}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Replay Notes */}
              {data.replayNotes.length > 0 && (
                <section className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
                    Catatan &amp; Pin Replay ({data.replayNotes.length})
                  </div>
                  <div className="space-y-1.5">
                    {data.replayNotes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-mz-border bg-mz-surface p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            to={`/studies/${studyId}/sessions/${data.session.id}?t=${n.timestampMs}`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-mz-accent hover:underline tabular-nums"
                          >
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatOffset(n.offsetMs)}
                          </Link>
                          {n.tag && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-[10.5px] text-mz-muted">
                              <Bookmark className="w-2.5 h-2.5" aria-hidden="true" />
                              {n.tag}
                            </span>
                          )}
                        </div>
                        <p className="text-mz-ink">{n.note}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
