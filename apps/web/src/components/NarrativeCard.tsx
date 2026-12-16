import { Copy } from 'lucide-react';
import { useToast } from './ToastProvider.js';

export function NarrativeCard({ summary }: { summary: string }) {
  const { toast } = useToast();

  const handleCopy = async () => {
    await navigator.clipboard.writeText(summary);
    toast('Ringkasan narasi disalin');
  };

  return (
    <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-900">Ringkasan Narasi Otomatis</h2>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          Salin
        </button>
      </div>
      <div className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">{summary}</div>
    </div>
  );
}
