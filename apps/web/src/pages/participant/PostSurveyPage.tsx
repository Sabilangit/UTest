import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { SUS_QUESTIONS_ID } from '@utest/shared';
import { apiFetch, ApiError, type SurveyQuestionItem } from '../../api/client.js';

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
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['public-study-survey', shortCode],
    queryFn: () =>
      apiFetch<{ study: PublicStudySurveyInfo }>(`/api/public/studies/${shortCode}`),
    enabled: Boolean(shortCode),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-50 max-w-xl mx-auto px-4 py-10 space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse bg-zinc-200/70 rounded-lg" />
        ))}
      </div>
    );
  }

  const study = data?.study;
  const answeredCount = susAnswers.filter((v) => v !== null).length;
  const allSusAnswered = !study?.enableSus || answeredCount === 10;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    if (study?.enableSus && !allSusAnswered) {
      setError('Mohon jawab seluruh 10 pernyataan SUS.');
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
      navigate(`/t/${shortCode}/thanks`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim jawaban.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 pb-14">
      {isPreview && (
        <div className="bg-violet-50 border-b border-violet-200 px-4 py-2 text-center text-xs font-semibold text-violet-700">
          MODE PREVIEW — Jawaban tidak disimpan
        </div>
      )}

      {/* Sticky Progress Bar */}
      {study?.enableSus && (
        <div className="sticky top-0 z-20 bg-white border-b border-zinc-200">
          <div className="max-w-xl mx-auto px-4 py-2.5 flex items-center justify-between text-xs text-zinc-600 tabular-nums">
            <span className="font-medium text-zinc-900">Kuesioner Akhir</span>
            <span>{answeredCount} / 10 terjawab</span>
          </div>
          <div className="h-1 bg-zinc-100">
            <div
              className="h-1 bg-zinc-900 transition-all duration-200"
              style={{ width: `${(answeredCount / 10) * 100}%` }}
            />
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="max-w-xl mx-auto px-4 py-6 space-y-4">
        {study?.enableSus &&
          SUS_QUESTIONS_ID.map((q, idx) => {
            const val = susAnswers[idx];
            const isActive = activeIndex === idx;
            return (
              <div
                key={q.code}
                onClick={() => setActiveIndex(idx)}
                className={`bg-white rounded-lg p-4 border transition-colors ${
                  isActive ? 'border-zinc-900' : 'border-zinc-200'
                }`}
              >
                <div className="flex items-start gap-2.5 mb-3">
                  <span className="text-xs font-semibold text-zinc-500 tabular-nums mt-0.5">
                    {q.index}.
                  </span>
                  <p className="text-sm font-medium text-zinc-900 leading-snug">{q.text}</p>
                </div>

                <div className="grid grid-cols-5 gap-2">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        const next = [...susAnswers];
                        next[idx] = num;
                        setSusAnswers(next);
                        if (idx < 9) setActiveIndex(idx + 1);
                      }}
                      className={`min-h-[44px] rounded-md border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                        val === num
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-zinc-500 mt-1.5">
                  <span>Sangat Tidak Setuju</span>
                  <span>Sangat Setuju</span>
                </div>
              </div>
            );
          })}

        {(study?.surveyQuestions ?? []).map((q) => (
          <div key={q.id} className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2">
            <label className="block text-sm font-medium text-zinc-900">{q.prompt}</label>
            {q.questionType === 'scale_5' ? (
              <div className="grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() =>
                      setCustomAnswers((prev) => ({ ...prev, [q.id]: String(n) }))
                    }
                    className={`min-h-[44px] rounded-md border text-sm font-semibold tabular-nums cursor-pointer ${
                      customAnswers[q.id] === String(n)
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-800 border-zinc-200'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            ) : (
              <textarea
                rows={3}
                required={q.isRequired}
                value={customAnswers[q.id] ?? ''}
                onChange={(e) =>
                  setCustomAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
              />
            )}
          </div>
        ))}

        {error && (
          <div className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !allSusAnswered}
          className="w-full py-3 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Mengirim...' : 'Kirim Jawaban'}
        </button>
      </form>
    </div>
  );
}
