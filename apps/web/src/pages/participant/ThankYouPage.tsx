import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../api/client.js';
import { UTestLogo } from '../../components/UTestLogo.js';

export function ThankYouPage() {
  const { shortCode = '' } = useParams();
  const { data } = useQuery({
    queryKey: ['public-study-thanks', shortCode],
    queryFn: () =>
      apiFetch<{
        study: { thankYouTitle: string; thankYouMessage: string };
      }>(`/api/public/studies/${shortCode}`),
    enabled: Boolean(shortCode),
  });

  return (
    <main
      id="main-content"
      className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-lg p-6 text-center space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] utest-scale-in">
        <div className="flex justify-center">
          <UTestLogo />
        </div>
        <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-6 h-6 text-emerald-700" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-zinc-900 tracking-tight">
            {data?.study.thankYouTitle ?? 'Terima kasih!'}
          </h1>
          <p className="text-sm text-zinc-600 leading-relaxed">
            {data?.study.thankYouMessage ?? 'Jawaban Anda telah tersimpan.'}
          </p>
        </div>
        <p className="text-xs text-zinc-400 pt-1">Anda dapat menutup halaman ini sekarang.</p>
      </div>
    </main>
  );
}
