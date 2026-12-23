import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { parseThankYouMessage } from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { buttonClasses } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import {
  clearParticipantResumeSession,
  markParticipantStudyCompleted,
} from '../../utils/participant-session.js';

export function ThankYouPage() {
  const { shortCode = '' } = useParams();
  const [searchParams] = useSearchParams();
  const isPreview = searchParams.get('preview') === '1';

  useEffect(() => {
    clearParticipantResumeSession(shortCode);
    if (!isPreview) {
      markParticipantStudyCompleted(shortCode);
    }
  }, [shortCode, isPreview]);
  const { data } = useQuery({
    queryKey: ['public-study-thanks', shortCode],
    queryFn: () =>
      apiFetch<{
        study: {
          thankYouTitle: string;
          thankYouMessage: string;
          missionCount?: number;
          enableSus?: boolean;
        };
      }>(`/api/public/studies/${shortCode}`),
    enabled: Boolean(shortCode),
    staleTime: 5 * 60_000,
  });

  const parsed = parseThankYouMessage(
    data?.study.thankYouMessage ?? 'Jawaban Anda telah tersimpan.',
  );
  const missionCount = data?.study.missionCount;
  const enableSus = data?.study.enableSus;

  return (
    <main
      id="main-content"
      className="min-h-dvh mz-workspace bg-mz-canvas mz-dot-grid flex items-center justify-center p-4 relative"
    >
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
      </div>

      <div className="w-full max-w-md bg-mz-surface border border-mz-border rounded-2xl p-7 text-center space-y-5 shadow-[0_14px_38px_rgba(15,23,42,0.08)] mz-tab-enter">
        <div className="flex justify-center">
          <UTestLogo />
        </div>
        <div className="relative w-16 h-16 mx-auto flex items-center justify-center mz-pop-enter">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-emerald-500/12 dark:bg-emerald-400/15"
          />
          <div className="relative w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200/90 dark:bg-emerald-500/20 dark:border-emerald-500/35 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" aria-hidden="true">
              <path
                d="M5 12.5L9.5 17L19 7.5"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mz-check-draw"
              />
            </svg>
          </div>
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-mz-ink tracking-tight">
            {data?.study.thankYouTitle ?? 'Terima kasih!'}
          </h1>
          {parsed.body && (
            <p className="text-sm text-mz-muted leading-relaxed whitespace-pre-line">
              {parsed.body}
            </p>
          )}
        </div>

        {typeof missionCount === 'number' && missionCount > 0 && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-mz-tile border border-mz-border text-xs text-mz-muted tabular-nums">
            <span>
              {missionCount} Task
              {enableSus ? ' · Kuesioner SUS' : ''} selesai
            </span>
          </div>
        )}

        {parsed.ctaLabel && parsed.ctaUrl && (
          <div className="pt-1">
            <a
              href={parsed.ctaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: 'primary', size: 'md', className: 'w-full py-2.5' })}
            >
              <span>{parsed.ctaLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        )}

        <div className="pt-2 border-t border-mz-border flex items-center justify-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Jawaban tersimpan · Anda dapat menutup halaman ini.</span>
        </div>
      </div>
    </main>
  );
}
