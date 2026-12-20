import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { parseThankYouMessage } from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { buttonClasses } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import { clearParticipantResumeSession } from '../../utils/participant-session.js';

export function ThankYouPage() {
  const { shortCode = '' } = useParams();
  useEffect(() => {
    clearParticipantResumeSession(shortCode);
  }, [shortCode]);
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
      className="min-h-dvh bg-ios-bg flex items-center justify-center p-4 relative"
    >
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggleButton />
      </div>

      <div className="w-full max-w-md bg-ios-surface border border-ios-sep rounded-lg p-6 text-center space-y-4 shadow-[var(--ios-shadow-card)]">
        <div className="flex justify-center">
          <UTestLogo />
        </div>
        <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/15 dark:border-emerald-500/30 flex items-center justify-center mx-auto">
          <CheckCircle2
            className="w-6 h-6 text-emerald-700 dark:text-emerald-300"
            aria-hidden="true"
          />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-ios-ink tracking-[-0.022em]">
            {data?.study.thankYouTitle ?? 'Terima kasih!'}
          </h1>
          {parsed.body && (
            <p className="text-sm text-ios-secondary leading-relaxed whitespace-pre-line">
              {parsed.body}
            </p>
          )}
        </div>

        {typeof missionCount === 'number' && missionCount > 0 && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-ios-fill-secondary border border-ios-sep text-xs text-ios-secondary tabular-nums">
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

        <p className="text-xs text-ios-secondary pt-1">Anda dapat menutup halaman ini sekarang.</p>
      </div>
    </main>
  );
}
