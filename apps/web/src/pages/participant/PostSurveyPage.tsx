import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import {
  SUS_NEGATIVE_HIGHLIGHT_WORDS,
  SUS_QUESTIONS_ID,
  isSusStraightLining,
} from '@utest/shared';
import { apiFetch, ApiError, type SurveyQuestionItem } from '../../api/client.js';
import { MazeBlockIcon } from '../../components/maze/index.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { Button } from '../../components/ui/index.js';
import {
  clearParticipantResumeSession,
  markParticipantStudyCompleted,
} from '../../utils/participant-session.js';
import { loadThankYouPage } from '../../utils/routePreload.js';

function renderSusStatement(text: string, polarity: 'positive' | 'negative') {
  if (polarity !== 'negative') return text;
  const kw = SUS_NEGATIVE_HIGHLIGHT_WORDS.find((w) => text.includes(w));
  if (!kw) return text;
  const idx = text.indexOf(kw);
  return (
    <Fragment>
      {text.slice(0, idx)}
      <span className="underline decoration-zinc-300 underline-offset-2">{kw}</span>
      {text.slice(idx + kw.length)}
    </Fragment>
  );
}

interface PublicStudySurveyInfo {
  title: string;
  enableSus: boolean;
  surveyQuestions: SurveyQuestionItem[];
}

export function PostSurveyPage() {
  const { shortCode = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const sessionToken = searchParams.get('sessionToken') || '';
  const isPreview = searchParams.get('preview') === '1';

  const [susAnswers, setSusAnswers] = useState<(number | null)[]>(
    Array(10).fill(null),
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [showMissingHighlights, setShowMissingHighlights] = useState(false);
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const customCardRefs = useRef<(HTMLDivElement | null)[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ['public-study-survey', shortCode],
    queryFn: () =>
      apiFetch<{ study: PublicStudySurveyInfo }>(`/api/public/studies/${shortCode}`),
    enabled: Boolean(shortCode),
    staleTime: 5 * 60_000,
  });

  const study = data?.study;
  const answeredCount = susAnswers.filter((v) => v !== null).length;
  const allSusAnswered = !study?.enableSus || answeredCount === 10;

  // Warm ThankYouPage chunk as participant approaches completion
  useEffect(() => {
    if (!study) return;
    if (!study.enableSus || answeredCount >= 7) {
      void loadThankYouPage();
    }
  }, [study, answeredCount]);

  const jumpToQuestion = useCallback((idx: number) => {
    setActiveIndex(idx);
    cardRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const selectSusScore = useCallback(
    (idx: number, num: number) => {
      setSusAnswers((prev) => {
        const next = [...prev];
        next[idx] = num;
        return next;
      });
      setError('');
      if (idx < 9) {
        const nextIdx = idx + 1;
        setActiveIndex(nextIdx);
        cardRefs.current[nextIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    [],
  );

  useEffect(() => {
    if (!study?.enableSus || submitting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
        return;
      }
      if (e.key >= '1' && e.key <= '5') {
        e.preventDefault();
        selectSusScore(activeIndex, Number(e.key));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        jumpToQuestion(Math.min(9, activeIndex + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        jumpToQuestion(Math.max(0, activeIndex - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [study?.enableSus, submitting, activeIndex, selectSusScore, jumpToQuestion]);

  if (isLoading) {
    return (
      <div className="min-h-dvh mz-workspace bg-mz-canvas max-w-xl mx-auto px-4 py-10 space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse bg-mz-surface border border-mz-border rounded-2xl" />
        ))}
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    if (study?.enableSus && !allSusAnswered) {
      const missingCount = 10 - answeredCount;
      const firstMissingIdx = susAnswers.findIndex((v) => v === null);
      setShowMissingHighlights(true);
      setError(`Masih ada ${missingCount} pernyataan SUS yang belum dijawab.`);
      if (firstMissingIdx >= 0) {
        jumpToQuestion(firstMissingIdx);
      }
      return;
    }

    const customQuestions = study?.surveyQuestions ?? [];
    const firstMissingCustomIdx = customQuestions.findIndex(
      (q) => q.isRequired && !(customAnswers[q.id] ?? '').trim(),
    );
    if (firstMissingCustomIdx >= 0) {
      setShowMissingHighlights(true);
      setError('Masih ada pertanyaan tambahan wajib yang belum dijawab.');
      customCardRefs.current[firstMissingCustomIdx]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await apiFetch(`/api/public/sessions/${encodeURIComponent(sessionToken)}/survey`, {
        method: 'POST',
        body: JSON.stringify({
          susAnswers: study?.enableSus ? (susAnswers as number[]) : null,
          customAnswers: (study?.surveyQuestions ?? []).map((q) => ({
            questionId: q.id,
            answerValue: customAnswers[q.id] ?? '',
          })),
        }),
      });
      clearParticipantResumeSession(shortCode);
      if (!isPreview) {
        markParticipantStudyCompleted(shortCode);
      }
      navigate(`/t/${shortCode}/thanks${isPreview ? '?preview=1' : ''}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim jawaban.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh mz-workspace bg-mz-canvas pb-14">
      {isPreview && (
        <div className="bg-violet-50 border-b border-violet-200 dark:bg-violet-500/15 dark:border-violet-500/30 px-4 py-2 text-center text-xs font-semibold text-violet-700 dark:text-violet-300">
          MODE PREVIEW: Jawaban tidak disimpan
        </div>
      )}

      {/* Sticky Progress Bar (Maze single clean chrome bar) */}
      {study?.enableSus && (
        <div className="sticky top-0 z-20 bg-mz-surface/95 backdrop-blur-md border-b border-mz-border">
          <div className="max-w-xl mx-auto px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-mz-muted tabular-nums">
            <div className="flex items-center gap-2 min-w-0">
              <MazeBlockIcon kind="survey" size="sm" />
              <span className="font-semibold text-mz-ink truncate">Kuesioner Akhir</span>
            </div>

            <div className="hidden sm:flex items-center gap-1" aria-label="Navigasi butir SUS">
              {susAnswers.map((ans, idx) => {
                const isCurrent = activeIndex === idx;
                const isMissingFlagged = showMissingHighlights && ans === null;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => jumpToQuestion(idx)}
                    aria-label={`Pernyataan ${idx + 1}${ans !== null ? ', sudah dijawab' : ''}`}
                    className={`min-w-8 min-h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      ans !== null
                        ? 'bg-mz-accent text-white'
                        : isMissingFlagged
                          ? 'border border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                          : isCurrent
                            ? 'border border-mz-accent bg-mz-accent-soft text-mz-accent'
                            : 'border border-mz-border bg-mz-tile text-mz-muted hover:border-mz-border-strong hover:text-mz-ink'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden md:inline text-[11px] text-mz-muted">
                <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-mz-muted font-mono">
                  1-5
                </kbd>
              </span>
              <span className="font-medium text-mz-ink">{answeredCount} / 10</span>
              <ThemeToggleButton className="w-7 h-7 rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
            </div>
          </div>
          <div className="h-1 bg-mz-tile">
            <div
              className="h-1 bg-mz-accent transition-[width] duration-200 ease-[var(--ease-out)]"
              style={{ width: `${(answeredCount / 10) * 100}%` }}
            />
          </div>
        </div>
      )}

      {!study?.enableSus && (
        <div className="max-w-xl mx-auto px-4 pt-4 flex justify-end">
          <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
        </div>
      )}

      <main id="main-content">
        <form onSubmit={handleSubmit} className="max-w-xl mx-auto px-4 py-6 space-y-4">
          {study?.enableSus &&
            SUS_QUESTIONS_ID.map((q, idx) => {
              const val = susAnswers[idx];
              const isActive = activeIndex === idx;
              const isMissing = showMissingHighlights && val === null;
              return (
                <div
                  key={q.code}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  onClick={() => setActiveIndex(idx)}
                  className={`bg-mz-surface rounded-2xl p-5 border transition-all ${
                    isMissing
                      ? 'border-rose-400 bg-rose-50/40 dark:border-rose-500/50 dark:bg-rose-500/10'
                      : isActive
                        ? 'border-mz-accent ring-2 ring-mz-accent/10 shadow-[0_4px_16px_rgba(0,104,255,0.06)]'
                        : 'border-mz-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-3.5">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`text-xs font-semibold tabular-nums mt-0.5 ${
                          isActive ? 'text-mz-accent' : 'text-mz-muted'
                        }`}
                      >
                        {q.index}.
                      </span>
                      <p className="text-sm font-medium text-mz-ink leading-snug">
                        {renderSusStatement(q.text, q.polarity)}
                      </p>
                    </div>
                    {val !== null && (
                      <span
                        aria-label="Sudah dijawab"
                        className="w-5 h-5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300 inline-flex items-center justify-center shrink-0"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {[1, 2, 3, 4, 5].map((num) => (
                      <button
                        key={num}
                        type="button"
                        aria-pressed={val === num}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          selectSusScore(idx, num);
                        }}
                        className={`min-h-[44px] rounded-xl border text-sm font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-150 utest-pressable cursor-pointer ${
                          val === num
                            ? 'bg-mz-accent text-white border-transparent shadow-xs'
                            : 'bg-mz-tile/70 text-mz-ink border-mz-border hover:border-mz-accent/50 hover:bg-mz-accent-soft/40'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 text-[11px] text-mz-muted mt-2">
                    <span>Sangat Tidak Setuju</span>
                    <span className="text-center">Netral</span>
                    <span className="text-right">Sangat Setuju</span>
                  </div>
                </div>
              );
            })}

          {(study?.surveyQuestions ?? []).map((q, cIdx) => {
            const val = customAnswers[q.id] ?? '';
            const isMissingCustom = showMissingHighlights && q.isRequired && !val.trim();
            return (
              <div
                key={q.id}
                ref={(el) => {
                  customCardRefs.current[cIdx] = el;
                }}
                className={`bg-mz-surface border rounded-2xl p-5 space-y-3 transition-colors ${
                  isMissingCustom
                    ? 'border-rose-400 bg-rose-50/40 dark:border-rose-500/50 dark:bg-rose-500/10'
                    : 'border-mz-border'
                }`}
              >
                <label htmlFor={`custom-q-${q.id}`} className="block text-sm font-medium text-mz-ink">
                  {q.prompt}
                  {q.isRequired && (
                    <span className="text-rose-600 dark:text-rose-400 ml-0.5">*</span>
                  )}
                </label>
                {q.questionType === 'scale_5' ? (
                  <div className="grid grid-cols-5 gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={customAnswers[q.id] === String(n)}
                        onClick={() => {
                          setError('');
                          setCustomAnswers((prev) => ({ ...prev, [q.id]: String(n) }));
                        }}
                        className={`min-h-[44px] rounded-xl border text-sm font-semibold tabular-nums transition-colors utest-pressable cursor-pointer ${
                          customAnswers[q.id] === String(n)
                            ? 'bg-mz-accent text-white border-transparent shadow-xs'
                            : 'bg-mz-tile/70 text-mz-ink border-mz-border hover:border-mz-accent/50 hover:bg-mz-accent-soft/40'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                ) : q.questionType === 'multiple_choice' && (q.options ?? []).length > 0 ? (
                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const selected = customAnswers[q.id] === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setError('');
                            setCustomAnswers((prev) => ({ ...prev, [q.id]: opt }));
                          }}
                          className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-sm transition-colors utest-pressable cursor-pointer ${
                            selected
                              ? 'bg-mz-accent text-white border-transparent font-medium shadow-xs'
                              : 'bg-mz-tile/70 text-mz-ink border-mz-border hover:border-mz-accent/50 hover:bg-mz-accent-soft/40'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <textarea
                    id={`custom-q-${q.id}`}
                    rows={3}
                    required={q.isRequired}
                    value={customAnswers[q.id] ?? ''}
                    onChange={(e) => {
                      setError('');
                      setCustomAnswers((prev) => ({ ...prev, [q.id]: e.target.value }));
                    }}
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-mz-surface text-mz-ink border border-mz-border rounded-xl focus:outline-none focus:border-mz-accent focus:ring-2 focus:ring-mz-accent/15"
                  />
                )}
              </div>
            );
          })}

          {study?.enableSus && isSusStraightLining(susAnswers) && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-500/15 dark:border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertCircle
                className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Sekadar pengingat: semua jawaban SUS bernilai sama ({susAnswers[0]}). Pernyataan bernomor ganjil bersifat positif dan genap bersifat negatif, pastikan sudah sesuai sebelum mengirim.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={submitting}
            className="w-full py-3"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Mengirim...' : 'Kirim Jawaban'}
          </Button>
        </form>
      </main>
    </div>
  );
}
