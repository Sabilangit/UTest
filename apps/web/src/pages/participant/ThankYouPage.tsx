import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../api/client.js';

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
    <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-lg p-6 text-center space-y-3">
        <CheckCircle2 className="w-9 h-9 text-emerald-700 mx-auto" />
        <h1 className="text-lg font-semibold text-zinc-900">
          {data?.study.thankYouTitle ?? 'Terima kasih!'}
        </h1>
        <p className="text-sm text-zinc-600">
          {data?.study.thankYouMessage ?? 'Jawaban Anda telah tersimpan.'}
        </p>
      </div>
    </div>
  );
}
