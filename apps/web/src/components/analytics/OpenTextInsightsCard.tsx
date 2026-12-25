import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookmarkPlus, MessageSquareText, Play, Search, Sparkles, X } from 'lucide-react';
import type {
  KeywordSentimentCue,
  OpenTextInsights,
  OpenTextQuoteItem,
  OpenTextSource,
  StudyIssueDto,
} from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { prefetchSessionReplay } from '../../utils/routePreload.js';
import { useToast } from '../ToastProvider.js';

interface OpenTextInsightsCardProps {
  studyId: string;
  insights?: OpenTextInsights | null;
  issues?: StudyIssueDto[];
  readOnly?: boolean;
  onSelectRespondent?: (sessionId: string) => void;
}

const SOURCE_LABELS: Record<'all' | OpenTextSource, string> = {
  all: 'Semua',
  task_feedback: 'Feedback Task',
  survey_open: 'Survei Terbuka',
  participant_pin: 'Pin Responden',
  replay_note: 'Catatan Replay',
  researcher_note: 'Catatan Peneliti',
};

function chipStyle(sentiment: KeywordSentimentCue, active: boolean): string {
  if (active) {
    return 'bg-mz-accent text-white border-mz-accent shadow-xs';
  }
  if (sentiment === 'friction') {
    return 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
  }
  if (sentiment === 'positive') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
  }
  return 'bg-mz-tile text-mz-ink border-mz-border hover:border-mz-accent-border hover:text-mz-accent';
}

function highlightMatch(text: string, term: string) {
  const clean = term.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, i) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={i}
        className="bg-amber-200/80 dark:bg-amber-400/30 text-mz-ink rounded px-0.5 font-medium"
      >
        {part}
      </mark>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function OpenTextInsightsCard({
  studyId,
  insights,
  issues = [],
  readOnly = false,
  onSelectRespondent,
}: OpenTextInsightsCardProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [selectedKeyword, setSelectedKeyword] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<'all' | OpenTextSource>('all');
  const [sentimentFilter, setSentimentFilter] = useState<'all' | KeywordSentimentCue>('all');
  const [taskFilter, setTaskFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [showAllQuotes, setShowAllQuotes] = useState(false);
  const [linkingQuoteId, setLinkingQuoteId] = useState<string | null>(null);

  const promoteQuoteMutation = useMutation({
    mutationFn: async ({
      quote,
      targetIssueId,
    }: {
      quote: OpenTextQuoteItem;
      targetIssueId?: string;
    }) => {
      if (targetIssueId) {
        return apiFetch(`/api/studies/${studyId}/issues/${targetIssueId}/merge-finding`, {
          method: 'POST',
          body: JSON.stringify({
            sessionId: quote.sessionId,
            missionId: quote.missionId ?? null,
            timestampMs: quote.timestampMs,
            noteText: quote.text,
          }),
        });
      }
      const shortTitle =
        quote.text.length > 90 ? `${quote.text.slice(0, 87).trim()}...` : quote.text;
      return apiFetch(`/api/studies/${studyId}/issues`, {
        method: 'POST',
        body: JSON.stringify({
          title: shortTitle,
          description: `${quote.participantCode} (${quote.sourceLabel}): "${quote.text}"`,
          missionId: quote.missionId ?? null,
          severity: quote.sentiment === 'friction' ? 3 : 2,
          status: 'open',
          tag: quote.source === 'participant_pin' ? 'Pin Responden' : '',
        }),
      });
    },
    onSuccess: (_res, vars) => {
      setLinkingQuoteId(null);
      void queryClient.invalidateQueries({ queryKey: ['study-issues', studyId] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-bundle', studyId] });
      toast(
        vars.targetIssueId
          ? 'Kutipan ditautkan ke isu UX'
          : 'Kutipan dipromosikan ke Sintesis Isu UX',
      );
    },
    onError: () => {
      toast('Gagal menautkan kutipan ke isu UX', 'error');
    },
  });

  const selectedKwObj = useMemo(
    () => insights?.keywords.find((k) => k.term === selectedKeyword) ?? null,
    [insights, selectedKeyword],
  );

  const availableSources = useMemo(() => {
    if (!insights) return ['all'] as ('all' | OpenTextSource)[];
    const present = new Set<OpenTextSource>(insights.quotes.map((q) => q.source));
    const ordered: ('all' | OpenTextSource)[] = ['all'];
    for (const s of [
      'task_feedback',
      'participant_pin',
      'survey_open',
      'replay_note',
      'researcher_note',
    ] as const) {
      if (present.has(s) || s === 'task_feedback' || s === 'survey_open') {
        ordered.push(s);
      }
    }
    return ordered;
  }, [insights]);

  const availableTasks = useMemo(() => {
    if (!insights) return [];
    const seen = new Map<number, string>();
    for (const q of insights.quotes) {
      if (typeof q.taskOrderIndex === 'number' && !seen.has(q.taskOrderIndex)) {
        seen.set(q.taskOrderIndex, `Task ${q.taskOrderIndex}`);
      }
    }
    return Array.from(seen.entries()).sort(([a], [b]) => a - b);
  }, [insights]);

  const filteredQuotes = useMemo(() => {
    if (!insights) return [];
    const kwQuoteIds = selectedKwObj ? new Set(selectedKwObj.quoteIds) : null;
    const q = query.trim().toLowerCase();

    return insights.quotes.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (sentimentFilter !== 'all' && item.sentiment !== sentimentFilter) return false;
      if (taskFilter !== 'all' && String(item.taskOrderIndex ?? '') !== taskFilter) return false;
      if (kwQuoteIds && !kwQuoteIds.has(item.id)) return false;
      if (
        q &&
        !item.text.toLowerCase().includes(q) &&
        !item.sourceLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [insights, selectedKwObj, sourceFilter, sentimentFilter, taskFilter, query]);

  if (!insights || insights.totalQuotes === 0) {
    return null;
  }

  const activeHighlight = selectedKeyword ?? query.trim();
  const visibleQuotes = showAllQuotes ? filteredQuotes : filteredQuotes.slice(0, 8);

  return (
    <section
      aria-labelledby="open-text-insights-title"
      className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-mz-accent" aria-hidden="true" />
            <h2 id="open-text-insights-title" className="text-sm font-semibold text-mz-ink">
              Eksplorasi Kata Kunci &amp; Kutipan
            </h2>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-mz-tile border border-mz-border text-mz-muted">
              <Sparkles className="w-3 h-3 text-mz-accent" aria-hidden="true" />
              Deterministik · ID/EN
            </span>
          </div>
          <p className="text-xs text-mz-muted tabular-nums">
            {insights.totalQuotes} kutipan terbuka ·{' '}
            <span className="text-rose-700 dark:text-rose-400 font-medium">
              {insights.frictionQuoteCount} indikasi friksi
            </span>{' '}
            ·{' '}
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {insights.positiveQuoteCount} positif
            </span>
          </p>
        </div>

        {/* Source filter pills */}
        <div
          role="group"
          aria-label="Filter sumber kutipan"
          className="inline-flex flex-wrap rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
        >
          {availableSources.map((src) => (
            <button
              key={src}
              type="button"
              aria-pressed={sourceFilter === src}
              onClick={() => {
                setSourceFilter(src);
                setShowAllQuotes(false);
              }}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                sourceFilter === src
                  ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                  : 'text-mz-muted hover:text-mz-ink'
              }`}
            >
              {SOURCE_LABELS[src]}
            </button>
          ))}
        </div>
      </div>

      {/* Keyword Theme Chips */}
      {insights.keywords.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-mz-muted">
            <span>Klik kata kunci untuk menyaring kutipan &amp; lompat ke replay:</span>
            {selectedKeyword && (
              <button
                type="button"
                onClick={() => setSelectedKeyword(null)}
                className="inline-flex items-center gap-1 text-mz-accent font-semibold hover:underline cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                Reset filter &ldquo;{selectedKeyword}&rdquo;
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {insights.keywords.map((kw) => {
              const isActive = selectedKeyword === kw.term;
              return (
                <button
                  key={kw.term}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setSelectedKeyword((prev) => (prev === kw.term ? null : kw.term));
                    setShowAllQuotes(false);
                  }}
                  title={`Disebut ${kw.count}x oleh ${kw.sessionCount} responden`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${chipStyle(
                    kw.sentiment,
                    isActive,
                  )}`}
                >
                  <span>{kw.term}</span>
                  <span
                    className={`text-[10.5px] font-semibold tabular-nums ${
                      isActive ? 'text-white/90' : 'opacity-75'
                    }`}
                  >
                    {kw.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search + Sentiment + Task Filter Row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 text-mz-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowAllQuotes(false);
            }}
            aria-label="Cari kutipan responden"
            placeholder="Cari kata atau frasa di seluruh kutipan..."
            className="w-full h-9 pl-8 pr-8 rounded-lg border border-mz-border bg-mz-canvas/60 text-xs text-mz-ink placeholder:text-mz-muted focus:outline-none focus:border-mz-accent"
          />
          {query && (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-mz-muted hover:text-mz-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter sentimen kutipan"
          className="inline-flex rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
        >
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'friction', label: 'Friksi' },
              { id: 'positive', label: 'Positif' },
              { id: 'neutral', label: 'Netral' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={sentimentFilter === s.id}
              onClick={() => {
                setSentimentFilter(s.id);
                setShowAllQuotes(false);
              }}
              className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                sentimentFilter === s.id
                  ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                  : 'text-mz-muted hover:text-mz-ink'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {availableTasks.length > 1 && (
          <select
            aria-label="Filter task kutipan"
            value={taskFilter}
            onChange={(e) => {
              setTaskFilter(e.target.value);
              setShowAllQuotes(false);
            }}
            className="h-9 px-2.5 rounded-lg border border-mz-border bg-mz-surface text-xs text-mz-ink"
          >
            <option value="all">Semua Task</option>
            {availableTasks.map(([idx, lbl]) => (
              <option key={idx} value={String(idx)}>
                {lbl}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Quotes List */}
      {filteredQuotes.length === 0 ? (
        <div className="text-xs text-mz-muted text-center py-6 border border-dashed border-mz-border rounded-xl">
          Tidak ada kutipan yang cocok dengan filter saat ini.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {visibleQuotes.map((q) => {
              const replayParams = new URLSearchParams();
              if (q.missionId) replayParams.set('missionId', q.missionId);
              if (typeof q.timestampMs === 'number' && q.timestampMs > 0) {
                replayParams.set('t', String(q.timestampMs));
              }
              const replayHref = `/studies/${studyId}/sessions/${q.sessionId}${replayParams.toString() ? `?${replayParams.toString()}` : ''}`;

              return (
                <article
                  key={q.id}
                  className="rounded-xl border border-mz-border bg-mz-canvas/45 p-3 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            q.sentiment === 'friction'
                              ? 'bg-rose-500'
                              : q.sentiment === 'positive'
                                ? 'bg-emerald-500'
                                : 'bg-zinc-400'
                          }`}
                          aria-hidden="true"
                        />
                        {onSelectRespondent ? (
                          <button
                            type="button"
                            onClick={() => onSelectRespondent(q.sessionId)}
                            className="font-semibold text-mz-ink hover:text-mz-accent hover:underline tabular-nums cursor-pointer"
                          >
                            {q.participantCode}
                          </button>
                        ) : (
                          <span className="font-semibold text-mz-ink tabular-nums">
                            {q.participantCode}
                          </span>
                        )}
                        <span className="text-mz-muted truncate">{q.sourceLabel}</span>
                      </div>
                      {typeof q.seqScore === 'number' && (
                        <span className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-[10px] font-semibold text-mz-muted tabular-nums shrink-0">
                          SEQ {q.seqScore}/7
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-mz-ink leading-relaxed">
                      &ldquo;{highlightMatch(q.text, activeHighlight)}&rdquo;
                    </p>
                  </div>

                  <div className="space-y-2 pt-1.5 border-t border-mz-border/60 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-mz-muted">{SOURCE_LABELS[q.source]}</span>
                      <div className="flex items-center gap-2.5">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              setLinkingQuoteId((prev) => (prev === q.id ? null : q.id))
                            }
                            className="inline-flex items-center gap-1 font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
                          >
                            <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                            Ke Isu
                          </button>
                        )}
                        {!readOnly && (
                          <Link
                            to={replayHref}
                            onMouseEnter={() =>
                              prefetchSessionReplay(queryClient, studyId, q.sessionId)
                            }
                            className="inline-flex items-center gap-1 font-semibold text-mz-accent hover:underline"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            Replay
                          </Link>
                        )}
                      </div>
                    </div>

                    {!readOnly && linkingQuoteId === q.id && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={promoteQuoteMutation.isPending}
                          onClick={() => promoteQuoteMutation.mutate({ quote: q })}
                          className="px-2 py-1 rounded-md bg-zinc-900 text-white text-[10.5px] font-medium hover:bg-zinc-800 cursor-pointer"
                        >
                          + Buat Isu Baru
                        </button>
                        {issues.length > 0 && (
                          <select
                            aria-label="Tautkan ke isu yang ada"
                            defaultValue=""
                            disabled={promoteQuoteMutation.isPending}
                            onChange={(e) => {
                              if (e.target.value) {
                                promoteQuoteMutation.mutate({
                                  quote: q,
                                  targetIssueId: e.target.value,
                                });
                              }
                            }}
                            className="flex-1 min-w-[140px] px-2 py-1 rounded-md border border-mz-border bg-mz-surface text-[10.5px] text-mz-ink"
                          >
                            <option value="">Tautkan ke isu yang ada...</option>
                            {issues.map((iss) => (
                              <option key={iss.id} value={iss.id}>
                                [S{iss.severity}] {iss.title}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {filteredQuotes.length > 8 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowAllQuotes((v) => !v)}
                className="text-xs font-semibold text-mz-accent hover:underline cursor-pointer"
              >
                {showAllQuotes
                  ? 'Tampilkan lebih sedikit'
                  : `Tampilkan semua ${filteredQuotes.length} kutipan`}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
